locals {
  ecs_service_subnets = var.environment == "prod" ? var.private_subnets : var.public_subnets
  assign_public_ip    = var.environment == "prod" ? false : true

  db_server   = var.environment == "prod" ? (length(aws_db_instance.mssql) > 0 ? aws_db_instance.mssql[0].address : "") : "db.cmap.local"
  db_username = var.environment == "prod" ? var.aws_db_username : "sa"
  db_password = var.environment == "prod" ? var.aws_db_password : var.mssql_sa_password
}

# ------------------------------------------------------------------------------
# 1. AWS ECS Cluster & Registries
# ------------------------------------------------------------------------------

resource "aws_ecs_cluster" "cmap" {
  name = var.environment == "prod" ? "cmap-ecs-cluster" : "cmap-dev-ecs-cluster"

  tags = {
    Name = var.environment == "prod" ? "cmap-ecs-cluster" : "cmap-dev-ecs-cluster"
  }
}

resource "aws_ecr_repository" "api" {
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
  image_tag_mutability = "MUTABLE"
  force_delete         = true

  image_scanning_configuration {
    scan_on_push = true
  }

  tags = {
    Name = var.environment == "prod" ? "cmap-ingest-registry" : "cmap-ingest-dev-registry"
  }
}

# ------------------------------------------------------------------------------
# 2. IAM Roles & Logging
# ------------------------------------------------------------------------------

resource "aws_cloudwatch_log_group" "ecs" {
  name              = var.environment == "prod" ? "/ecs/cmap" : "/ecs/cmap-dev"
  retention_in_days = var.environment == "prod" ? 7 : 3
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
    Statement = [
      {
        Effect = "Allow"
        Action = [
          "secretsmanager:GetSecretValue"
        ]
        Resource = [
          aws_secretsmanager_secret.db_password[0].arn,
          aws_secretsmanager_secret.jwt_secret[0].arn
        ]
      }
    ]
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
  cpu                      = "512"
  memory                   = "2048"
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
        { name = "MSSQL_SA_PASSWORD", value = var.mssql_sa_password }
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
  count           = var.environment == "prod" ? 0 : 1
  name            = "cmap-db-service"
  cluster         = aws_ecs_cluster.cmap.id
  task_definition = aws_ecs_task_definition.db[0].arn
  desired_count   = 1
  launch_type     = "FARGATE"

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
# 4. Production-only Resources (RDS SQL Server Database)
# ------------------------------------------------------------------------------

resource "aws_security_group" "db" {
  count       = var.environment == "prod" ? 1 : 0
  name        = "cmap-db-sg"
  description = "Allows database access from ECS tasks"
  vpc_id      = var.vpc_id

  ingress {
    protocol        = "tcp"
    from_port       = 1433
    to_port         = 1433
    security_groups = [var.ecs_sg_id]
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
  subnet_ids = var.private_subnets

  tags = {
    Name = "CMAP DB Subnet Group"
  }
}

resource "aws_db_instance" "mssql" {
  count                  = var.environment == "prod" ? 1 : 0
  identifier             = "cmap-db-instance"
  engine                 = "sqlserver-ex"
  engine_version         = "15.00.4073.23.v1"
  instance_class         = "db.t3.medium"
  allocated_storage      = 20
  max_allocated_storage  = 100
  storage_type           = "gp2"
  username               = var.aws_db_username
  password               = var.aws_db_password
  db_subnet_group_name   = aws_db_subnet_group.cmap[0].name
  vpc_security_group_ids = [aws_security_group.db[0].id]
  skip_final_snapshot    = true
  publicly_accessible    = false

  tags = {
    Name = "cmap-db-rds"
  }
}

# Secrets Manager containers and values for production environment.
# These variables are passed securely during the GitHub Actions deployment runs.
resource "aws_secretsmanager_secret" "db_password" {
  count                   = var.environment == "prod" ? 1 : 0
  name                    = "cmap-prod-db-password"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "db_password" {
  count         = var.environment == "prod" ? 1 : 0
  secret_id     = aws_secretsmanager_secret.db_password[0].id
  secret_string = var.aws_db_password
}

resource "aws_secretsmanager_secret" "jwt_secret" {
  count                   = var.environment == "prod" ? 1 : 0
  name                    = "cmap-prod-jwt-secret"
  recovery_window_in_days = 0
}

resource "aws_secretsmanager_secret_version" "jwt_secret" {
  count         = var.environment == "prod" ? 1 : 0
  secret_id     = aws_secretsmanager_secret.jwt_secret[0].id
  secret_string = var.jwt_secret
}

# ------------------------------------------------------------------------------
# 5. Application Load Balancer
# ------------------------------------------------------------------------------

resource "aws_lb" "cmap" {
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
  load_balancer_arn = aws_lb.cmap.arn
  port              = "80"
  protocol          = "HTTP"

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.frontend.arn
  }
}

resource "aws_lb_listener_rule" "api_routing" {
  listener_arn = aws_lb_listener.http.arn
  priority     = 10

  action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.api.arn
  }

  condition {
    path_pattern {
      values = ["/api/*"]
    }
  }
}

# ------------------------------------------------------------------------------
# 6. ECS Task Definitions & Services
# ------------------------------------------------------------------------------

resource "aws_ecs_task_definition" "api" {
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
      image     = "${aws_ecr_repository.api.repository_url}:latest"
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
  name            = "cmap-api-service"
  cluster         = aws_ecs_cluster.cmap.id
  task_definition = aws_ecs_task_definition.api.arn
  desired_count   = 1
  launch_type     = "FARGATE"

  network_configuration {
    security_groups  = [var.ecs_sg_id]
    subnets          = local.ecs_service_subnets
    assign_public_ip = local.assign_public_ip
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 8080
  }

  depends_on = [
    aws_lb_listener.http,
    aws_ecs_service.db,
    aws_db_instance.mssql
  ]
}

resource "aws_ecs_task_definition" "frontend" {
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
      image     = "${aws_ecr_repository.frontend.repository_url}:latest"
      essential = true
      portMappings = [
        {
          containerPort = 80
          hostPort      = 80
        }
      ]
      environment = [
        { name = "NODE_ENV", value = var.environment == "prod" ? "production" : "development" },
        { name = "REACT_APP_API_URL", value = "http://${aws_lb.cmap.dns_name}" }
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
  name            = "cmap-frontend-service"
  cluster         = aws_ecs_cluster.cmap.id
  task_definition = aws_ecs_task_definition.frontend.arn
  desired_count   = 1
  launch_type     = "FARGATE"

  network_configuration {
    security_groups  = [var.ecs_sg_id]
    subnets          = local.ecs_service_subnets
    assign_public_ip = local.assign_public_ip
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.frontend.arn
    container_name   = "frontend"
    container_port   = 80
  }

  depends_on = [
    aws_lb_listener.http,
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
      image     = "${aws_ecr_repository.ingest.repository_url}:latest"
      essential = true
      environment = concat(
        [
          { name = "DB_SERVER", value = local.db_server },
          { name = "DB_PORT", value = "1433" },
          { name = "DB_USER", value = local.db_username }
        ],
        var.environment == "prod" ? [] : [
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
