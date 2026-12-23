locals {
  ecs_service_subnets = var.environment == "prod" ? var.private_subnets : var.public_subnets
  assign_public_ip    = var.environment == "prod" ? false : true

  db_server        = var.environment == "prod" ? (length(aws_db_instance.mssql) > 0 ? aws_db_instance.mssql[0].address : "") : "db.cmap.local"
  db_username      = var.environment == "prod" ? var.aws_db_username : "sa"
  db_password      = var.environment == "prod" ? var.aws_db_password : var.mssql_sa_password
  enable_web_https = var.enable_web_stack && var.web_zone_name != "" && var.web_subdomain != ""
  web_fqdn         = local.enable_web_https ? "${var.web_subdomain}.${trimsuffix(var.web_zone_name, ".")}" : ""
}

# ------------------------------------------------------------------------------
# 1. AWS ECS Cluster & Registries
# ------------------------------------------------------------------------------

resource "aws_ecs_cluster" "cmap" {
  name = var.environment == "prod" ? "cmap-ecs-cluster" : "cmap-dev-ecs-cluster"

  setting {
    name  = "containerInsights"
    value = "disabled"
  }

  tags = {
    Name = var.environment == "prod" ? "cmap-ecs-cluster" : "cmap-dev-ecs-cluster"
  }
}

resource "aws_ecs_cluster_capacity_providers" "cmap" {
  cluster_name = aws_ecs_cluster.cmap.name

  capacity_providers = ["FARGATE", "FARGATE_SPOT"]

  default_capacity_provider_strategy {
    base              = 0
    weight            = 1
    capacity_provider = var.environment == "prod" ? "FARGATE" : "FARGATE_SPOT"
  }
}

resource "aws_ecr_repository" "api" {
  count                = var.enable_web_stack ? 1 : 0
  name                 = var.environment == "prod" ? "cmap-api" : "cmap-api-dev"
  image_tag_mutability = "MUTABLE"
  force_delete         = true

  image_scanning_configuration {
    scan_on_push = true
  }

  tags = {
    Name = var.environment == "prod" ? "cmap-api-registry" : "cmap-api-dev-registry"
  }
}

resource "aws_ecr_repository" "frontend" {
  count                = var.enable_web_stack ? 1 : 0
  name                 = var.environment == "prod" ? "cmap-frontend" : "cmap-frontend-dev"
  image_tag_mutability = "MUTABLE"
  force_delete         = true

  image_scanning_configuration {
    scan_on_push = true
  }

  tags = {
    Name = var.environment == "prod" ? "cmap-frontend-registry" : "cmap-frontend-dev-registry"
  }
}

resource "aws_ecr_repository" "ingest" {
  name                 = var.environment == "prod" ? "cmap-ingest" : "cmap-ingest-dev"
  image_tag_mutability = var.environment == "prod" ? "IMMUTABLE" : "MUTABLE"
  force_delete         = var.environment == "prod" ? false : true

  image_scanning_configuration {
    scan_on_push = true
  }

  tags = {
    Name = var.environment == "prod" ? "cmap-ingest-registry" : "cmap-ingest-dev-registry"
  }
}

resource "aws_ecr_lifecycle_policy" "ingest" {
  repository = aws_ecr_repository.ingest.name

  policy = jsonencode({
    rules = [
      {
        rulePriority = 1
        description  = "Expire untagged images older than 7 days"
        selection = {
          tagStatus   = "untagged"
          countType   = "sinceImagePushed"
          countUnit   = "days"
          countNumber = 7
        }
        action = {
          type = "expire"
        }
      },
      {
        rulePriority = 2
        description  = "Keep last 10 tagged ingest images"
        selection = {
          tagStatus   = "any"
          countType   = "imageCountMoreThan"
          countNumber = 10
        }
        action = {
          type = "expire"
        }
      }
    ]
  })
}

# ------------------------------------------------------------------------------
# 2. IAM Roles & Logging
# ------------------------------------------------------------------------------

resource "aws_cloudwatch_log_group" "ecs" {
  name              = var.environment == "prod" ? "/ecs/cmap" : "/ecs/cmap-dev"
  retention_in_days = var.environment == "prod" ? 30 : 7
}

resource "aws_iam_role" "ecs_execution" {
  name = var.environment == "prod" ? "cmap-ecs-execution-role" : "cmap-dev-ecs-execution-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Action = "sts:AssumeRole"
        Effect = "Allow"
        Principal = {
          Service = "ecs-tasks.amazonaws.com"
        }
      }
    ]
  })
}

resource "aws_iam_role_policy_attachment" "ecs_execution" {
  role       = aws_iam_role.ecs_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_policy" "ecs_secrets_policy" {
  count       = var.environment == "prod" ? 1 : 0
  name        = "cmap-prod-ecs-secrets-policy"
  description = "Allows ECS task execution role to fetch secrets from Secrets Manager"

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat(
      [
        {
          Effect = "Allow"
          Action = [
            "secretsmanager:GetSecretValue"
          ]
          Resource = concat(
            [aws_secretsmanager_secret.db_password[0].arn],
            var.enable_web_stack ? [aws_secretsmanager_secret.jwt_secret[0].arn] : []
          )
        }
      ],
      var.rds_storage_encrypted ? [
        {
          Effect = "Allow"
          Action = [
            "kms:Decrypt"
          ]
          Resource = [aws_kms_key.rds[0].arn]
        }
      ] : []
    )
  })
}

resource "aws_iam_role_policy_attachment" "ecs_execution_secrets" {
  count      = var.environment == "prod" ? 1 : 0
  role       = aws_iam_role.ecs_execution.name
  policy_arn = aws_iam_policy.ecs_secrets_policy[0].arn
}

resource "aws_iam_role" "ecs_task" {
  name = var.environment == "prod" ? "cmap-ecs-task-role" : "cmap-dev-ecs-task-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Action = "sts:AssumeRole"
        Effect = "Allow"
        Principal = {
          Service = "ecs-tasks.amazonaws.com"
        }
      }
    ]
  })
}

# S3 Staging Bucket for Ingestion Datasets (keeps Docker images small)
resource "aws_s3_bucket" "ingest_staging" {
  count         = var.environment == "prod" ? 1 : 0
  bucket_prefix = "cmap-prod-ingest-"
  force_destroy = false

  tags = {
    Name = "cmap-prod-ingest-staging"
  }
}

resource "aws_s3_bucket_versioning" "ingest_staging" {
  count  = var.environment == "prod" ? 1 : 0
  bucket = aws_s3_bucket.ingest_staging[0].id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "ingest_staging" {
  count  = var.environment == "prod" ? 1 : 0
  bucket = aws_s3_bucket.ingest_staging[0].id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_public_access_block" "ingest_staging" {
  count                   = var.environment == "prod" ? 1 : 0
  bucket                  = aws_s3_bucket.ingest_staging[0].id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_policy" "ingest_staging" {
  count  = var.environment == "prod" ? 1 : 0
  bucket = aws_s3_bucket.ingest_staging[0].id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "DenyInsecureTransport"
        Effect    = "Deny"
        Principal = "*"
        Action    = "s3:*"
        Resource = [
          aws_s3_bucket.ingest_staging[0].arn,
          "${aws_s3_bucket.ingest_staging[0].arn}/*"
        ]
        Condition = {
          Bool = {
            "aws:SecureTransport" = "false"
          }
        }
      }
    ]
  })
}

resource "aws_s3_bucket_lifecycle_configuration" "ingest_staging" {
  count  = var.environment == "prod" ? 1 : 0
  bucket = aws_s3_bucket.ingest_staging[0].id
  rule {
    id     = "expire-old-versions"
    status = "Enabled"
    filter {}
    noncurrent_version_expiration {
      noncurrent_days = 30
    }
  }
}

resource "aws_iam_policy" "ecs_task_s3_read" {
  count       = var.environment == "prod" ? 1 : 0
  name        = "cmap-prod-ecs-task-s3-read"
  description = "Allows ecs_task_role to read AirFire staging S3 bucket and AWS Open Data S3 buckets"

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "s3:GetObject",
          "s3:ListBucket"
        ]
        Resource = concat(
          [
            aws_s3_bucket.ingest_staging[0].arn,
            "${aws_s3_bucket.ingest_staging[0].arn}/*"
          ],
          var.ingest_extra_s3_bucket_arns,
          [for arn in var.ingest_extra_s3_bucket_arns : "${arn}/*"]
        )
      }
    ]
  })
}

resource "aws_iam_role_policy_attachment" "ecs_task_s3_read" {
  count      = var.environment == "prod" ? 1 : 0
  role       = aws_iam_role.ecs_task.name
  policy_arn = aws_iam_policy.ecs_task_s3_read[0].arn
}

# ------------------------------------------------------------------------------
# 3. Development-only Resources (MSSQL Container + EFS persistence)
# ------------------------------------------------------------------------------

resource "aws_efs_file_system" "mssql_store" {
  count          = var.environment == "prod" ? 0 : 1
  creation_token = "cmap-dev-mssql-efs"
  encrypted      = true

  tags = {
    Name = "cmap-dev-mssql-efs"
  }
}

resource "aws_security_group" "efs" {
  count       = var.environment == "prod" ? 0 : 1
  name        = "cmap-dev-efs-sg"
  description = "Allows NFS access to EFS from ECS tasks"
  vpc_id      = var.vpc_id

  ingress {
    protocol        = "tcp"
    from_port       = 2049
    to_port         = 2049
    security_groups = [var.ecs_sg_id]
  }

  egress {
    protocol    = "-1"
    from_port   = 0
    to_port     = 0
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "cmap-dev-efs-sg"
  }
}

resource "aws_efs_mount_target" "mt_1" {
  count           = var.environment == "prod" ? 0 : 1
  file_system_id  = aws_efs_file_system.mssql_store[0].id
  subnet_id       = var.public_subnets[0]
  security_groups = [aws_security_group.efs[0].id]
}

resource "aws_efs_mount_target" "mt_2" {
  count           = var.environment == "prod" ? 0 : 1
  file_system_id  = aws_efs_file_system.mssql_store[0].id
  subnet_id       = var.public_subnets[1]
  security_groups = [aws_security_group.efs[0].id]
}

resource "aws_service_discovery_private_dns_namespace" "cmap" {
  count       = var.environment == "prod" ? 0 : 1
  name        = "cmap.local"
  description = "Private namespace for development services"
  vpc         = var.vpc_id
}

resource "aws_service_discovery_service" "db" {
  count = var.environment == "prod" ? 0 : 1
  name  = "db"

  dns_config {
    namespace_id = aws_service_discovery_private_dns_namespace.cmap[0].id

    dns_records {
      ttl  = 10
      type = "A"
    }

    routing_policy = "MULTIVALUE"
  }

  health_check_custom_config {
    failure_threshold = 1
  }
}

resource "aws_ecs_task_definition" "db" {
  count                    = var.environment == "prod" ? 0 : 1
  family                   = "cmap-db-dev"
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = "1024"
  memory                   = "4096"
  execution_role_arn       = aws_iam_role.ecs_execution.arn
  task_role_arn            = aws_iam_role.ecs_task.arn

  container_definitions = jsonencode([
    {
      name      = "db"
      image     = "mcr.microsoft.com/mssql/server:2017-latest"
      essential = true
      portMappings = [
        {
          containerPort = 1433
          hostPort      = 1433
        }
      ]
      environment = [
        { name = "ACCEPT_EULA", value = "Y" },
        { name = "MSSQL_SA_PASSWORD", value = var.mssql_sa_password },
        { name = "MSSQL_MEMORY_LIMIT_MB", value = "3072" }
      ]
      mountPoints = [
        {
          sourceVolume  = "mssql_volume"
          containerPath = "/var/opt/mssql"
          readOnly      = false
        }
      ]
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.ecs.name
          "awslogs-region"        = var.aws_region
          "awslogs-stream-prefix" = "db"
        }
      }
    }
  ])

  volume {
    name = "mssql_volume"
    efs_volume_configuration {
      file_system_id     = aws_efs_file_system.mssql_store[0].id
      root_directory     = "/"
      transit_encryption = "ENABLED"
      authorization_config {
        iam = "ENABLED"
      }
    }
  }
}

resource "aws_iam_policy" "ecs_efs_policy" {
  count       = var.environment == "prod" ? 0 : 1
  name        = "cmap-dev-ecs-efs-policy"
  description = "Allows ECS task to access EFS filesystem"

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "elasticfilesystem:ClientMount",
          "elasticfilesystem:ClientWrite",
          "elasticfilesystem:ClientRootAccess"
        ]
        Resource = aws_efs_file_system.mssql_store[0].arn
      }
    ]
  })
}

resource "aws_iam_role_policy_attachment" "ecs_task_efs" {
  count      = var.environment == "prod" ? 0 : 1
  role       = aws_iam_role.ecs_task.name
  policy_arn = aws_iam_policy.ecs_efs_policy[0].arn
}

resource "aws_ecs_service" "db" {
  count                              = var.environment == "prod" ? 0 : 1
  name                               = "cmap-db-service"
  cluster                            = aws_ecs_cluster.cmap.id
  task_definition                    = aws_ecs_task_definition.db[0].arn
  desired_count                      = 1
  launch_type                        = "FARGATE"
  deployment_minimum_healthy_percent = 0
  deployment_maximum_percent         = 100

  network_configuration {
    security_groups  = [var.ecs_sg_id]
    subnets          = local.ecs_service_subnets
    assign_public_ip = local.assign_public_ip
  }

  service_registries {
    registry_arn = aws_service_discovery_service.db[0].arn
  }

  depends_on = [
    aws_efs_mount_target.mt_1,
    aws_efs_mount_target.mt_2
  ]
}

# ------------------------------------------------------------------------------
# 4. Production-only Resources (RDS SQL Server Database, KMS, Monitoring, Alerts)
# ------------------------------------------------------------------------------

resource "aws_kms_key" "rds" {
  count                   = var.environment == "prod" && var.rds_storage_encrypted ? 1 : 0
  description             = "KMS key for CMAP production RDS, Performance Insights, Secrets Manager, and SNS"
  enable_key_rotation     = true
  deletion_window_in_days = 30

  tags = {
    Name = "cmap-prod-rds-kms"
  }
}

resource "aws_kms_alias" "rds" {
  count         = var.environment == "prod" && var.rds_storage_encrypted ? 1 : 0
  name          = "alias/cmap-prod-rds"
  target_key_id = aws_kms_key.rds[0].key_id
}

resource "aws_db_parameter_group" "mssql" {
  count  = var.environment == "prod" ? 1 : 0
  name   = "cmap-prod-mssql-web-15"
  family = "sqlserver-web-15.0"

  parameter {
    name         = "rds.force_ssl"
    value        = "1"
    apply_method = "pending-reboot"
  }

  lifecycle {
    create_before_destroy = true
  }

  tags = {
    Name = "cmap-prod-mssql-params"
  }
}

resource "aws_iam_role" "rds_enhanced_monitoring" {
  count = var.environment == "prod" ? 1 : 0
  name  = "cmap-prod-rds-monitoring-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Action = "sts:AssumeRole"
        Effect = "Allow"
        Principal = {
          Service = "monitoring.rds.amazonaws.com"
        }
      }
    ]
  })
}

resource "aws_iam_role_policy_attachment" "rds_enhanced_monitoring" {
  count      = var.environment == "prod" ? 1 : 0
  role       = aws_iam_role.rds_enhanced_monitoring[0].name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonRDSEnhancedMonitoringRole"
}

resource "aws_security_group" "db" {
  count       = var.environment == "prod" ? 1 : 0
  name        = "cmap-db-sg"
  description = "Allows SQL Server (1433) access from ECS tasks and allowlisted UW CMAP CIDRs"
  vpc_id      = var.vpc_id

  ingress {
    description     = "MSSQL from ECS tasks"
    protocol        = "tcp"
    from_port       = 1433
    to_port         = 1433
    security_groups = [var.ecs_sg_id]
  }

  dynamic "ingress" {
    for_each = length(var.uw_allowed_cidrs) > 0 ? [1] : []
    content {
      description = "MSSQL from allowlisted UW CMAP API CIDRs"
      protocol    = "tcp"
      from_port   = 1433
      to_port     = 1433
      cidr_blocks = var.uw_allowed_cidrs
    }
  }

  egress {
    protocol    = "-1"
    from_port   = 0
    to_port     = 0
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "cmap-db-sg"
  }
}

resource "aws_db_subnet_group" "cmap" {
  count      = var.environment == "prod" ? 1 : 0
  name       = "cmap-db-subnet-group"
  subnet_ids = var.public_subnets

  tags = {
    Name = "CMAP DB Subnet Group"
  }
}

resource "aws_db_instance" "mssql" {
  count                           = var.environment == "prod" ? 1 : 0
  identifier                      = "cmap-db-instance"
  engine                          = "sqlserver-web"
  engine_version                  = "15.00.4073.23.v1"
  instance_class                  = "db.t3.medium"
  allocated_storage               = 20
  max_allocated_storage           = 100
  storage_type                    = "gp3"
  storage_encrypted               = var.rds_storage_encrypted
  kms_key_id                      = var.rds_storage_encrypted ? aws_kms_key.rds[0].arn : null
  username                        = var.aws_db_username
  password                        = var.aws_db_password
  db_subnet_group_name            = aws_db_subnet_group.cmap[0].name
  vpc_security_group_ids          = [aws_security_group.db[0].id]
  parameter_group_name            = aws_db_parameter_group.mssql[0].name
  publicly_accessible             = true
  deletion_protection             = true
  skip_final_snapshot             = false
  final_snapshot_identifier       = "cmap-db-instance-final-snapshot"
  backup_retention_period         = 30
  performance_insights_enabled    = true
  performance_insights_kms_key_id = var.rds_storage_encrypted ? aws_kms_key.rds[0].arn : null
  monitoring_interval             = 60
  monitoring_role_arn             = aws_iam_role.rds_enhanced_monitoring[0].arn

  tags = {
    Name = "cmap-db-rds"
  }
}

# Secrets Manager containers and values for production environment.
# These variables are passed securely during the GitHub Actions deployment runs.
resource "aws_secretsmanager_secret" "db_password" {
  count                   = var.environment == "prod" ? 1 : 0
  name                    = "cmap-prod-db-password"
  recovery_window_in_days = 30
  kms_key_id              = var.rds_storage_encrypted ? aws_kms_key.rds[0].arn : null
}

resource "aws_secretsmanager_secret_version" "db_password" {
  count         = var.environment == "prod" ? 1 : 0
  secret_id     = aws_secretsmanager_secret.db_password[0].id
  secret_string = var.aws_db_password
}

resource "aws_secretsmanager_secret" "jwt_secret" {
  count                   = var.environment == "prod" && var.enable_web_stack ? 1 : 0
  name                    = "cmap-prod-jwt-secret"
  recovery_window_in_days = 30
}

resource "aws_secretsmanager_secret_version" "jwt_secret" {
  count         = var.environment == "prod" && var.enable_web_stack ? 1 : 0
  secret_id     = aws_secretsmanager_secret.jwt_secret[0].id
  secret_string = var.jwt_secret
}

# CloudWatch Alarms & SNS Notifications (Production)
resource "aws_sns_topic" "alerts" {
  count             = var.environment == "prod" ? 1 : 0
  name              = "cmap-prod-db-alerts"
  kms_master_key_id = "alias/aws/sns"
}

resource "aws_sns_topic_subscription" "alerts_email" {
  count     = var.environment == "prod" && var.alert_email != "" ? 1 : 0
  topic_arn = aws_sns_topic.alerts[0].arn
  protocol  = "email"
  endpoint  = var.alert_email
}

resource "aws_cloudwatch_metric_alarm" "rds_free_storage_low" {
  count               = var.environment == "prod" ? 1 : 0
  alarm_name          = "cmap-prod-rds-free-storage-low"
  comparison_operator = "LessThanThreshold"
  evaluation_periods  = 2
  metric_name         = "FreeStorageSpace"
  namespace           = "AWS/RDS"
  period              = 300
  statistic           = "Average"
  threshold           = 3221225472 # 3 GB
  alarm_description   = "RDS free storage space below 3 GB (monitor Express 10 GB DB cap and allocated storage)"
  alarm_actions       = [aws_sns_topic.alerts[0].arn]

  dimensions = {
    DBInstanceIdentifier = aws_db_instance.mssql[0].identifier
  }
}

resource "aws_cloudwatch_metric_alarm" "rds_cpu_high" {
  count               = var.environment == "prod" ? 1 : 0
  alarm_name          = "cmap-prod-rds-cpu-high"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 3
  metric_name         = "CPUUtilization"
  namespace           = "AWS/RDS"
  period              = 300
  statistic           = "Average"
  threshold           = 80
  alarm_description   = "RDS CPU utilization above 80%"
  alarm_actions       = [aws_sns_topic.alerts[0].arn]

  dimensions = {
    DBInstanceIdentifier = aws_db_instance.mssql[0].identifier
  }
}

resource "aws_cloudwatch_metric_alarm" "rds_connections_high" {
  count               = var.environment == "prod" ? 1 : 0
  alarm_name          = "cmap-prod-rds-connections-high"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 2
  metric_name         = "DatabaseConnections"
  namespace           = "AWS/RDS"
  period              = 300
  statistic           = "Average"
  threshold           = 100
  alarm_description   = "RDS active database connections above 100"
  alarm_actions       = [aws_sns_topic.alerts[0].arn]

  dimensions = {
    DBInstanceIdentifier = aws_db_instance.mssql[0].identifier
  }
}

resource "aws_budgets_budget" "prod_monthly" {
  count        = var.environment == "prod" && var.alert_email != "" ? 1 : 0
  name         = "cmap-prod-monthly-budget"
  budget_type  = "COST"
  limit_amount = "150"
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  notification {
    comparison_operator        = "GREATER_THAN"
    threshold                  = 80
    threshold_type             = "PERCENTAGE"
    notification_type          = "FORECASTED"
    subscriber_email_addresses = [var.alert_email]
  }
}

# ------------------------------------------------------------------------------
# 5. Application Load Balancer (only created when enable_web_stack is true)
# ------------------------------------------------------------------------------

resource "aws_lb" "cmap" {
  count              = var.enable_web_stack ? 1 : 0
  name               = var.environment == "prod" ? "cmap-alb" : "cmap-dev-alb"
  internal           = false
  load_balancer_type = "application"
  security_groups    = [var.alb_sg_id]
  subnets            = var.public_subnets

  tags = {
    Name = var.environment == "prod" ? "cmap-alb" : "cmap-dev-alb"
  }
}

resource "aws_lb_target_group" "frontend" {
  count                = var.enable_web_stack ? 1 : 0
  name                 = var.environment == "prod" ? "cmap-frontend-tg" : "cmap-dev-frontend-tg"
  port                 = 80
  protocol             = "HTTP"
  vpc_id               = var.vpc_id
  target_type          = "ip"
  deregistration_delay = var.environment == "prod" ? 300 : 15

  health_check {
    path                = "/"
    matcher             = "200"
    interval            = 30
    timeout             = 5
    healthy_threshold   = 3
    unhealthy_threshold = 3
  }
}

resource "aws_lb_target_group" "api" {
  count                = var.enable_web_stack ? 1 : 0
  name                 = var.environment == "prod" ? "cmap-api-tg" : "cmap-dev-api-tg"
  port                 = 8080
  protocol             = "HTTP"
  vpc_id               = var.vpc_id
  target_type          = "ip"
  deregistration_delay = var.environment == "prod" ? 300 : 15

  health_check {
    path                = "/health"
    matcher             = "200"
    interval            = 30
    timeout             = 5
    healthy_threshold   = 3
    unhealthy_threshold = 3
  }
}

resource "aws_lb_listener" "http" {
  count             = var.enable_web_stack ? 1 : 0
  load_balancer_arn = aws_lb.cmap[0].arn
  port              = "80"
  protocol          = "HTTP"

  dynamic "default_action" {
    for_each = local.enable_web_https ? [1] : []
    content {
      type = "redirect"
      redirect {
        port        = "443"
        protocol    = "HTTPS"
        status_code = "HTTP_301"
      }
    }
  }

  dynamic "default_action" {
    for_each = local.enable_web_https ? [] : [1]
    content {
      type             = "forward"
      target_group_arn = aws_lb_target_group.frontend[0].arn
    }
  }
}

resource "aws_lb_listener_rule" "api_routing" {
  count        = var.enable_web_stack && !local.enable_web_https ? 1 : 0
  listener_arn = aws_lb_listener.http[0].arn
  priority     = 10

  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api[0].arn
  }

  condition {
    path_pattern {
      values = ["/api/*"]
    }
  }
}

data "aws_route53_zone" "web" {
  count        = local.enable_web_https ? 1 : 0
  name         = "${trimsuffix(var.web_zone_name, ".")}."
  private_zone = false
}

resource "aws_acm_certificate" "web" {
  count             = local.enable_web_https ? 1 : 0
  domain_name       = local.web_fqdn
  validation_method = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_route53_record" "web_cert_validation" {
  count = local.enable_web_https ? 1 : 0

  allow_overwrite = true
  name            = tolist(aws_acm_certificate.web[0].domain_validation_options)[0].resource_record_name
  records         = [tolist(aws_acm_certificate.web[0].domain_validation_options)[0].resource_record_value]
  ttl             = 60
  type            = tolist(aws_acm_certificate.web[0].domain_validation_options)[0].resource_record_type
  zone_id         = data.aws_route53_zone.web[0].zone_id
}

resource "aws_acm_certificate_validation" "web" {
  count                   = local.enable_web_https ? 1 : 0
  certificate_arn         = aws_acm_certificate.web[0].arn
  validation_record_fqdns = [aws_route53_record.web_cert_validation[0].fqdn]
}

resource "aws_lb_listener" "https" {
  count             = local.enable_web_https ? 1 : 0
  load_balancer_arn = aws_lb.cmap[0].arn
  port              = "443"
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = aws_acm_certificate_validation.web[0].certificate_arn

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.frontend[0].arn
  }
}

resource "aws_lb_listener_rule" "api_routing_https" {
  count        = local.enable_web_https ? 1 : 0
  listener_arn = aws_lb_listener.https[0].arn
  priority     = 10

  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api[0].arn
  }

  condition {
    path_pattern {
      values = ["/api/*"]
    }
  }
}

resource "aws_route53_record" "web_alias_a" {
  count   = local.enable_web_https ? 1 : 0
  zone_id = data.aws_route53_zone.web[0].zone_id
  name    = local.web_fqdn
  type    = "A"

  alias {
    name                   = aws_lb.cmap[0].dns_name
    zone_id                = aws_lb.cmap[0].zone_id
    evaluate_target_health = true
  }
}

resource "aws_route53_record" "web_alias_aaaa" {
  count   = local.enable_web_https ? 1 : 0
  zone_id = data.aws_route53_zone.web[0].zone_id
  name    = local.web_fqdn
  type    = "AAAA"

  alias {
    name                   = aws_lb.cmap[0].dns_name
    zone_id                = aws_lb.cmap[0].zone_id
    evaluate_target_health = true
  }
}

# ------------------------------------------------------------------------------
# 6. ECS Task Definitions & Services
# ------------------------------------------------------------------------------

resource "aws_ecs_task_definition" "api" {
  count                    = var.enable_web_stack ? 1 : 0
  family                   = var.environment == "prod" ? "cmap-api" : "cmap-api-dev"
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = "256"
  memory                   = "512"
  execution_role_arn       = aws_iam_role.ecs_execution.arn
  task_role_arn            = aws_iam_role.ecs_task.arn

  container_definitions = jsonencode([
    {
      name      = "api"
      image     = "${aws_ecr_repository.api[0].repository_url}:latest"
      essential = true
      portMappings = [
        {
          containerPort = 8080
          hostPort      = 8080
        }
      ]
      environment = concat(
        [
          { name = "NODE_ENV", value = var.environment == "prod" ? "production" : "development" },
          { name = "PORT", value = "8080" },
          { name = "DB_SERVER", value = local.db_server },
          { name = "DB_PORT", value = "1433" },
          { name = "DB_READ_ONLY_USER", value = local.db_username },
          { name = "DB_WRITE_USER", value = local.db_username },
          { name = "MARIANA_SERVER", value = local.db_server },
          { name = "ROSSBY_SERVER", value = local.db_server }
        ],
        var.environment == "prod" ? [] : [
          { name = "DB_READ_ONLY_PASSWORD", value = local.db_password },
          { name = "DB_WRITE_PASSWORD", value = local.db_password },
          { name = "JWT_SECRET", value = var.jwt_secret }
        ]
      )
      secrets = var.environment == "prod" ? [
        { name = "DB_READ_ONLY_PASSWORD", valueFrom = aws_secretsmanager_secret.db_password[0].arn },
        { name = "DB_WRITE_PASSWORD", valueFrom = aws_secretsmanager_secret.db_password[0].arn },
        { name = "JWT_SECRET", valueFrom = aws_secretsmanager_secret.jwt_secret[0].arn }
      ] : null
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.ecs.name
          "awslogs-region"        = var.aws_region
          "awslogs-stream-prefix" = "api"
        }
      }
    }
  ])
}

resource "aws_ecs_service" "api" {
  count           = var.enable_web_stack ? 1 : 0
  name            = "cmap-api-service"
  cluster         = aws_ecs_cluster.cmap.id
  task_definition = aws_ecs_task_definition.api[0].arn
  desired_count   = 1
  launch_type     = "FARGATE"

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  network_configuration {
    security_groups  = [var.ecs_sg_id]
    subnets          = local.ecs_service_subnets
    assign_public_ip = local.assign_public_ip
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.api[0].arn
    container_name   = "api"
    container_port   = 8080
  }

  depends_on = [
    aws_lb_listener.http,
    aws_lb_listener.https,
    aws_ecs_service.db,
    aws_db_instance.mssql
  ]
}

resource "aws_ecs_task_definition" "frontend" {
  count                    = var.enable_web_stack ? 1 : 0
  family                   = var.environment == "prod" ? "cmap-frontend" : "cmap-frontend-dev"
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = "256"
  memory                   = "512"
  execution_role_arn       = aws_iam_role.ecs_execution.arn
  task_role_arn            = aws_iam_role.ecs_task.arn

  container_definitions = jsonencode([
    {
      name      = "frontend"
      image     = "${aws_ecr_repository.frontend[0].repository_url}:latest"
      essential = true
      portMappings = [
        {
          containerPort = 80
          hostPort      = 80
        }
      ]
      environment = [
        { name = "NODE_ENV", value = var.environment == "prod" ? "production" : "development" },
        { name = "REACT_APP_API_URL", value = local.enable_web_https ? "https://${local.web_fqdn}" : "http://${aws_lb.cmap[0].dns_name}" }
      ]
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.ecs.name
          "awslogs-region"        = var.aws_region
          "awslogs-stream-prefix" = "frontend"
        }
      }
    }
  ])
}

resource "aws_ecs_service" "frontend" {
  count           = var.enable_web_stack ? 1 : 0
  name            = "cmap-frontend-service"
  cluster         = aws_ecs_cluster.cmap.id
  task_definition = aws_ecs_task_definition.frontend[0].arn
  desired_count   = 1
  launch_type     = "FARGATE"

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  network_configuration {
    security_groups  = [var.ecs_sg_id]
    subnets          = local.ecs_service_subnets
    assign_public_ip = local.assign_public_ip
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.frontend[0].arn
    container_name   = "frontend"
    container_port   = 80
  }

  depends_on = [
    aws_lb_listener.http,
    aws_lb_listener.https,
    aws_ecs_service.api
  ]
}

resource "aws_ecs_task_definition" "ingest" {
  family                   = var.environment == "prod" ? "cmap-ingest" : "cmap-ingest-dev"
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = "512"
  memory                   = "2048"
  execution_role_arn       = aws_iam_role.ecs_execution.arn
  task_role_arn            = aws_iam_role.ecs_task.arn

  container_definitions = jsonencode([
    {
      name      = "ingest"
      image     = "${aws_ecr_repository.ingest.repository_url}:${var.ingest_image_tag}"
      essential = true
      environment = concat(
        [
          { name = "DB_SERVER", value = local.db_server },
          { name = "DB_PORT", value = "1433" },
          { name = "DB_USER", value = local.db_username }
        ],
        var.environment == "prod" ? [
          { name = "INGEST_S3_BUCKET", value = aws_s3_bucket.ingest_staging[0].id }
          ] : [
          { name = "DB_PASSWORD", value = local.db_password }
        ]
      )
      secrets = var.environment == "prod" ? [
        { name = "DB_PASSWORD", valueFrom = aws_secretsmanager_secret.db_password[0].arn }
      ] : null
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.ecs.name
          "awslogs-region"        = var.aws_region
          "awslogs-stream-prefix" = "ingest"
        }
      }
    }
  ])
}
