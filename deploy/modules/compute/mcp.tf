# ------------------------------------------------------------------------------
# AirFire CMAP MCP Server (cmap-mcp) Infrastructure
# ------------------------------------------------------------------------------

locals {
  mcp_fqdn = "${var.mcp_subdomain}.${var.mcp_zone_name}"
}

data "aws_caller_identity" "mcp" {
  count = var.enable_mcp_server ? 1 : 0
}

# 1. Dedicated KMS Key & Secrets Manager Secret (MSSQL_PASSWORD + MCP_API_KEY)
resource "aws_kms_key" "mcp_secrets" {
  count                   = var.enable_mcp_server ? 1 : 0
  description             = "KMS key for cmap-mcp Secrets Manager credentials (${var.environment})"
  enable_key_rotation     = true
  deletion_window_in_days = 7

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid       = "EnableRootAccountPermissions"
        Effect    = "Allow"
        Principal = { AWS = "arn:aws:iam::${data.aws_caller_identity.mcp[0].account_id}:root" }
        Action    = "kms:*"
        Resource  = "*"
      },
      {
        Sid    = "AllowSecretsManagerViaService"
        Effect = "Allow"
        Principal = {
          AWS = aws_iam_role.ecs_execution.arn
        }
        Action = [
          "kms:GenerateDataKey",
          "kms:Decrypt",
          "kms:DescribeKey"
        ]
        Resource = "*"
        Condition = {
          StringEquals = {
            "kms:ViaService" = "secretsmanager.${var.aws_region}.amazonaws.com"
          }
        }
      }
    ]
  })

  tags = {
    Name = var.environment == "prod" ? "cmap-mcp-secrets-kms" : "cmap-mcp-dev-secrets-kms"
  }
}

resource "aws_kms_alias" "mcp_secrets" {
  count         = var.enable_mcp_server ? 1 : 0
  name          = var.environment == "prod" ? "alias/cmap-mcp-secrets" : "alias/cmap-mcp-dev-secrets"
  target_key_id = aws_kms_key.mcp_secrets[0].key_id
}

resource "aws_secretsmanager_secret" "mcp" {
  count                   = var.enable_mcp_server ? 1 : 0
  name                    = "cmap-mcp/${var.environment}/credentials"
  description             = "JSON secret storing MSSQL_PASSWORD (uw_cmap_reader) and MCP_API_KEY for cmap-mcp"
  kms_key_id              = aws_kms_key.mcp_secrets[0].arn
  recovery_window_in_days = var.environment == "prod" ? 7 : 0
}

resource "aws_iam_policy" "mcp_secrets" {
  count       = var.enable_mcp_server ? 1 : 0
  name        = var.environment == "prod" ? "cmap-mcp-prod-secrets-policy" : "cmap-mcp-dev-secrets-policy"
  description = "Allows ECS execution role to read cmap-mcp Secrets Manager secret via KMS"

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["secretsmanager:GetSecretValue"]
        Resource = [aws_secretsmanager_secret.mcp[0].arn]
      },
      {
        Effect   = "Allow"
        Action   = ["kms:Decrypt", "kms:DescribeKey"]
        Resource = [aws_kms_key.mcp_secrets[0].arn]
        Condition = {
          StringEquals = {
            "kms:ViaService" = "secretsmanager.${var.aws_region}.amazonaws.com"
          }
        }
      }
    ]
  })
}

resource "aws_iam_role_policy_attachment" "mcp_secrets" {
  count      = var.enable_mcp_server ? 1 : 0
  role       = aws_iam_role.ecs_execution.name
  policy_arn = aws_iam_policy.mcp_secrets[0].arn
}

# 2. ECR Repository & CloudWatch Logs
resource "aws_ecr_repository" "mcp" {
  count                = var.enable_mcp_server ? 1 : 0
  name                 = var.environment == "prod" ? "cmap-mcp" : "cmap-mcp-dev"
  image_tag_mutability = "IMMUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }

  encryption_configuration {
    encryption_type = "KMS"
  }
}

resource "aws_ecr_lifecycle_policy" "mcp" {
  count      = var.enable_mcp_server ? 1 : 0
  repository = aws_ecr_repository.mcp[0].name

  policy = jsonencode({
    rules = [
      {
        rulePriority = 1
        description  = "Keep last 10 cmap-mcp images"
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

resource "aws_cloudwatch_log_group" "mcp" {
  count             = var.enable_mcp_server ? 1 : 0
  name              = var.environment == "prod" ? "/ecs/cmap-mcp" : "/ecs/cmap-mcp-dev"
  retention_in_days = var.environment == "prod" ? 30 : 7
}

# 3. Secondary-Apex Route 53 Zone (mcp.airfire.org), Cloudflare NS Delegation, & ACM TLS Certificate
resource "aws_route53_zone" "mcp" {
  count   = var.enable_mcp_server ? 1 : 0
  name    = var.mcp_zone_name
  comment = "Delegated secondary-apex zone for AirFire MCP servers (e.g. cmap.mcp.airfire.org)"
}

resource "cloudflare_record" "mcp_ns" {
  count   = var.enable_mcp_server && var.cloudflare_zone_id != "" ? 4 : 0
  zone_id = var.cloudflare_zone_id
  name    = var.mcp_zone_name
  type    = "NS"
  content = aws_route53_zone.mcp[0].name_servers[count.index]
  ttl     = 3600
  comment = "Delegate ${var.mcp_zone_name} secondary-apex zone to AWS Route 53 (managed by Terraform)"
}

resource "aws_acm_certificate" "mcp" {
  count             = var.enable_mcp_server ? 1 : 0
  domain_name       = local.mcp_fqdn
  validation_method = "DNS"

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_route53_record" "mcp_cert_validation" {
  count = var.enable_mcp_server ? 1 : 0

  allow_overwrite = true
  name            = tolist(aws_acm_certificate.mcp[0].domain_validation_options)[0].resource_record_name
  records         = [tolist(aws_acm_certificate.mcp[0].domain_validation_options)[0].resource_record_value]
  ttl             = 60
  type            = tolist(aws_acm_certificate.mcp[0].domain_validation_options)[0].resource_record_type
  zone_id         = aws_route53_zone.mcp[0].zone_id
}

resource "aws_acm_certificate_validation" "mcp" {
  count                   = var.enable_mcp_server ? 1 : 0
  certificate_arn         = aws_acm_certificate.mcp[0].arn
  validation_record_fqdns = [aws_route53_record.mcp_cert_validation[0].fqdn]

  depends_on = [cloudflare_record.mcp_ns]
}

# 4. Public HTTPS Application Load Balancer
resource "aws_lb" "mcp" {
  count                      = var.enable_mcp_server ? 1 : 0
  name                       = var.environment == "prod" ? "cmap-mcp-alb" : "cmap-mcp-dev-alb"
  internal                   = false
  load_balancer_type         = "application"
  security_groups            = [var.alb_sg_id]
  subnets                    = var.public_subnets
  drop_invalid_header_fields = true
  enable_deletion_protection = var.environment == "prod"
}

resource "aws_lb_target_group" "mcp" {
  count       = var.enable_mcp_server ? 1 : 0
  name        = var.environment == "prod" ? "cmap-mcp-tg" : "cmap-mcp-dev-tg"
  port        = 3001
  protocol    = "HTTP"
  vpc_id      = var.vpc_id
  target_type = "ip"

  health_check {
    path                = "/health"
    protocol            = "HTTP"
    matcher             = "200"
    interval            = 30
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
  }
}

resource "aws_lb_listener" "mcp_http_redirect" {
  count             = var.enable_mcp_server ? 1 : 0
  load_balancer_arn = aws_lb.mcp[0].arn
  port              = 80
  protocol          = "HTTP"

  default_action {
    type = "redirect"
    redirect {
      port        = "443"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}

resource "aws_lb_listener" "mcp_https" {
  count             = var.enable_mcp_server ? 1 : 0
  load_balancer_arn = aws_lb.mcp[0].arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = aws_acm_certificate_validation.mcp[0].certificate_arn

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.mcp[0].arn
  }
}

resource "aws_route53_record" "mcp_alias_a" {
  count   = var.enable_mcp_server ? 1 : 0
  zone_id = aws_route53_zone.mcp[0].zone_id
  name    = local.mcp_fqdn
  type    = "A"

  alias {
    name                   = aws_lb.mcp[0].dns_name
    zone_id                = aws_lb.mcp[0].zone_id
    evaluate_target_health = true
  }
}

resource "aws_route53_record" "mcp_alias_aaaa" {
  count   = var.enable_mcp_server ? 1 : 0
  zone_id = aws_route53_zone.mcp[0].zone_id
  name    = local.mcp_fqdn
  type    = "AAAA"

  alias {
    name                   = aws_lb.mcp[0].dns_name
    zone_id                = aws_lb.mcp[0].zone_id
    evaluate_target_health = true
  }
}

# 5. ECS Fargate Spot Task Definition & Service
resource "aws_ecs_task_definition" "mcp" {
  count                    = var.enable_mcp_server ? 1 : 0
  family                   = var.environment == "prod" ? "cmap-mcp" : "cmap-mcp-dev"
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = tostring(var.mcp_cpu)
  memory                   = tostring(var.mcp_memory)
  execution_role_arn       = aws_iam_role.ecs_execution.arn
  task_role_arn            = aws_iam_role.ecs_task.arn

  container_definitions = jsonencode([
    {
      name      = "cmap-mcp"
      image     = "${aws_ecr_repository.mcp[0].repository_url}:${var.mcp_image_tag}"
      essential = true
      portMappings = [
        {
          containerPort = 3001
          protocol      = "tcp"
        }
      ]
      environment = [
        { name = "NODE_ENV", value = "production" },
        { name = "MCP_TRANSPORT", value = "http" },
        { name = "PORT", value = "3001" },
        { name = "MCP_TRUST_PROXY", value = "1" },
        { name = "MSSQL_HOST", value = local.db_server },
        { name = "MSSQL_PORT", value = "1433" },
        { name = "MSSQL_DATABASE", value = "Opedia" },
        { name = "MSSQL_USER", value = "uw_cmap_reader" },
        { name = "MSSQL_ENCRYPT", value = "true" },
        { name = "MSSQL_TRUST_SERVER_CERT", value = var.environment == "prod" ? "false" : "true" },
        { name = "MSSQL_CA_CERT_PATH", value = "/etc/ssl/certs/rds-us-west-2-bundle.pem" }
      ]
      secrets = [
        {
          name      = "MSSQL_PASSWORD"
          valueFrom = "${aws_secretsmanager_secret.mcp[0].arn}:MSSQL_PASSWORD::"
        },
        {
          name      = "MCP_API_KEY"
          valueFrom = "${aws_secretsmanager_secret.mcp[0].arn}:MCP_API_KEY::"
        }
      ]
      logConfiguration = {
        logDriver = "awslogs"
        options = {
          "awslogs-group"         = aws_cloudwatch_log_group.mcp[0].name
          "awslogs-region"        = var.aws_region
          "awslogs-stream-prefix" = "ecs"
        }
      }
    }
  ])
}

resource "aws_ecs_service" "mcp" {
  count           = var.enable_mcp_server ? 1 : 0
  name            = var.environment == "prod" ? "cmap-mcp-service" : "cmap-mcp-dev-service"
  cluster         = aws_ecs_cluster.cmap.id
  task_definition = aws_ecs_task_definition.mcp[0].arn
  desired_count   = var.mcp_desired_count

  capacity_provider_strategy {
    capacity_provider = "FARGATE_SPOT"
    weight            = 1
  }

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  network_configuration {
    subnets          = var.public_subnets
    security_groups  = [var.ecs_sg_id]
    assign_public_ip = true
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.mcp[0].arn
    container_name   = "cmap-mcp"
    container_port   = 3001
  }

  depends_on = [aws_lb_listener.mcp_https]
}
