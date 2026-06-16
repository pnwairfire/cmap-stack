# ==============================================================================
# AWS Eventual Deployment Infrastructure
# ==============================================================================
# This configuration defines the complete infrastructure required to run the
# CMAP application stack in AWS using ECS Fargate, RDS SQL Server, and ALB.
# ==============================================================================

# Statically defined availability zones derived from region to enable local terraform plan

# ------------------------------------------------------------------------------
# 1. Networking Infrastructure (VPC, Subnets, Routing)
# ------------------------------------------------------------------------------

resource "aws_vpc" "cmap" {
  cidr_block           = var.aws_vpc_cidr
  enable_dns_hostnames = true
  enable_dns_support   = true

  tags = {
    Name        = "cmap-vpc"
    Environment = "production"
  }
}

resource "aws_subnet" "public_1" {
  vpc_id                  = aws_vpc.cmap.id
  cidr_block              = cidrsubnet(var.aws_vpc_cidr, 8, 1)
  availability_zone       = "${var.aws_region}a"
  map_public_ip_on_launch = true

  tags = {
    Name = "cmap-public-subnet-1"
  }
}

resource "aws_subnet" "public_2" {
  vpc_id                  = aws_vpc.cmap.id
  cidr_block              = cidrsubnet(var.aws_vpc_cidr, 8, 2)
  availability_zone       = "${var.aws_region}b"
  map_public_ip_on_launch = true

  tags = {
    Name = "cmap-public-subnet-2"
  }
}

resource "aws_subnet" "private_1" {
  vpc_id            = aws_vpc.cmap.id
  cidr_block        = cidrsubnet(var.aws_vpc_cidr, 8, 11)
  availability_zone = "${var.aws_region}a"

  tags = {
    Name = "cmap-private-subnet-1"
  }
}

resource "aws_subnet" "private_2" {
  vpc_id            = aws_vpc.cmap.id
  cidr_block        = cidrsubnet(var.aws_vpc_cidr, 8, 12)
  availability_zone = "${var.aws_region}b"

  tags = {
    Name = "cmap-private-subnet-2"
  }
}

resource "aws_internet_gateway" "gw" {
  vpc_id = aws_vpc.cmap.id

  tags = {
    Name = "cmap-igw"
  }
}

# Public routing
resource "aws_route_table" "public" {
  vpc_id = aws_vpc.cmap.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.gw.id
  }

  tags = {
    Name = "cmap-public-rt"
  }
}

resource "aws_route_table_association" "public_1" {
  subnet_id      = aws_subnet.public_1.id
  route_table_id = aws_route_table.public.id
}

resource "aws_route_table_association" "public_2" {
  subnet_id      = aws_subnet.public_2.id
  route_table_id = aws_route_table.public.id
}

# Private routing (Intra-VPC routing default, no NAT gateway defined to save cost;
# can be added for Fargate to pull from ECR if VPC endpoints are not used)
resource "aws_route_table" "private" {
  vpc_id = aws_vpc.cmap.id

  tags = {
    Name = "cmap-private-rt"
  }
}

resource "aws_route_table_association" "private_1" {
  subnet_id      = aws_subnet.private_1.id
  route_table_id = aws_route_table.private.id
}

resource "aws_route_table_association" "private_2" {
  subnet_id      = aws_subnet.private_2.id
  route_table_id = aws_route_table.private.id
}

# VPC Endpoints for ECS Fargate pulling from ECR without NAT Gateway
resource "aws_vpc_endpoint" "ecr_api" {
  vpc_id              = aws_vpc.cmap.id
  service_name        = "com.amazonaws.${var.aws_region}.ecr.api"
  vpc_endpoint_type   = "Interface"
  subnet_ids          = [aws_subnet.private_1.id, aws_subnet.private_2.id]
  private_dns_enabled = true
  security_group_ids  = [aws_security_group.ecs_tasks.id]
}

resource "aws_vpc_endpoint" "ecr_dkr" {
  vpc_id              = aws_vpc.cmap.id
  service_name        = "com.amazonaws.${var.aws_region}.ecr.dkr"
  vpc_endpoint_type   = "Interface"
  subnet_ids          = [aws_subnet.private_1.id, aws_subnet.private_2.id]
  private_dns_enabled = true
  security_group_ids  = [aws_security_group.ecs_tasks.id]
}

resource "aws_vpc_endpoint" "s3" {
  vpc_id            = aws_vpc.cmap.id
  service_name      = "com.amazonaws.${var.aws_region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = [aws_route_table.private.id]
}

resource "aws_vpc_endpoint" "logs" {
  vpc_id              = aws_vpc.cmap.id
  service_name        = "com.amazonaws.${var.aws_region}.logs"
  vpc_endpoint_type   = "Interface"
  subnet_ids          = [aws_subnet.private_1.id, aws_subnet.private_2.id]
  private_dns_enabled = true
  security_group_ids  = [aws_security_group.ecs_tasks.id]
}


# ------------------------------------------------------------------------------
# 2. Security Groups
# ------------------------------------------------------------------------------

# ALB Security Group
resource "aws_security_group" "alb" {
  name        = "cmap-alb-sg"
  description = "Controls access to the ALB"
  vpc_id      = aws_vpc.cmap.id

  ingress {
    protocol    = "tcp"
    from_port   = 80
    to_port     = 80
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    protocol    = "-1"
    from_port   = 0
    to_port     = 0
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "cmap-alb-sg"
  }
}

# ECS Tasks Security Group
resource "aws_security_group" "ecs_tasks" {
  name        = "cmap-ecs-tasks-sg"
  description = "Allow inbound traffic from the ALB only"
  vpc_id      = aws_vpc.cmap.id

  ingress {
    protocol        = "tcp"
    from_port       = 80
    to_port         = 80
    security_groups = [aws_security_group.alb.id]
  }

  ingress {
    protocol        = "tcp"
    from_port       = 8080
    to_port         = 8080
    security_groups = [aws_security_group.alb.id]
  }

  # Allow tasks to communicate with each other
  ingress {
    protocol  = "-1"
    from_port = 0
    to_port   = 0
    self      = true
  }

  egress {
    protocol    = "-1"
    from_port   = 0
    to_port     = 0
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = "cmap-ecs-tasks-sg"
  }
}

# Database Security Group
resource "aws_security_group" "db" {
  name        = "cmap-db-sg"
  description = "Allows database access from ECS tasks"
  vpc_id      = aws_vpc.cmap.id

  ingress {
    protocol        = "tcp"
    from_port       = 1433
    to_port         = 1433
    security_groups = [aws_security_group.ecs_tasks.id]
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


# ------------------------------------------------------------------------------
# 3. Amazon Elastic Container Registry (ECR)
# ------------------------------------------------------------------------------

resource "aws_ecr_repository" "api" {
  name                 = "cmap-api"
  image_tag_mutability = "MUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }

  tags = {
    Name = "cmap-api-registry"
  }
}

resource "aws_ecr_repository" "frontend" {
  name                 = "cmap-frontend"
  image_tag_mutability = "MUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }

  tags = {
    Name = "cmap-frontend-registry"
  }
}


# ------------------------------------------------------------------------------
# 4. Amazon RDS SQL Server (Database)
# ------------------------------------------------------------------------------

resource "aws_db_subnet_group" "cmap" {
  name       = "cmap-db-subnet-group"
  subnet_ids = [aws_subnet.private_1.id, aws_subnet.private_2.id]

  tags = {
    Name = "CMAP DB Subnet Group"
  }
}

resource "aws_db_instance" "mssql" {
  identifier             = "cmap-db-instance"
  engine                 = "sqlserver-ex"     # SQL Server Express Edition (cost-effective)
  engine_version         = "15.00.4073.23.v1" # SQL Server 2019
  instance_class         = "db.t3.medium"     # Minimum class for SQL Server in RDS
  allocated_storage      = 20
  max_allocated_storage  = 100
  storage_type           = "gp2"
  username               = var.aws_db_username
  password               = var.aws_db_password
  db_subnet_group_name   = aws_db_subnet_group.cmap.name
  vpc_security_group_ids = [aws_security_group.db.id]
  skip_final_snapshot    = true
  publicly_accessible    = false

  tags = {
    Name = "cmap-db-rds"
  }
}


# ------------------------------------------------------------------------------
# 5. Application Load Balancer
# ------------------------------------------------------------------------------

resource "aws_lb" "cmap" {
  name               = "cmap-alb"
  internal           = false
  load_balancer_type = "application"
  security_groups    = [aws_security_group.alb.id]
  subnets            = [aws_subnet.public_1.id, aws_subnet.public_2.id]

  tags = {
    Name = "cmap-alb"
  }
}

# Frontend Target Group
resource "aws_lb_target_group" "frontend" {
  name        = "cmap-frontend-tg"
  port        = 80
  protocol    = "HTTP"
  vpc_id      = aws_vpc.cmap.id
  target_type = "ip"

  health_check {
    path                = "/"
    matcher             = "200"
    interval            = 30
    timeout             = 5
    healthy_threshold   = 3
    unhealthy_threshold = 3
  }
}

# API Target Group
resource "aws_lb_target_group" "api" {
  name        = "cmap-api-tg"
  port        = 8080
  protocol    = "HTTP"
  vpc_id      = aws_vpc.cmap.id
  target_type = "ip"

  health_check {
    path                = "/health" # Ensure healthcheck endpoint is defined in API
    matcher             = "200"
    interval            = 30
    timeout             = 5
    healthy_threshold   = 3
    unhealthy_threshold = 3
  }
}

# ALB Listener (Exposes HTTP traffic)
resource "aws_lb_listener" "http" {
  load_balancer_arn = aws_lb.cmap.arn
  port              = "80"
  protocol          = "HTTP"

  # Default action serves the Frontend
  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.frontend.arn
  }
}

# ALB Path Routing Rule: Send any /api/* traffic to the API service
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
# 6. ECS Fargate Cluster & IAM Roles
# ------------------------------------------------------------------------------

resource "aws_ecs_cluster" "cmap" {
  name = "cmap-ecs-cluster"

  tags = {
    Name = "cmap-ecs-cluster"
  }
}

# CloudWatch logs group for Fargate tasks
resource "aws_cloudwatch_log_group" "ecs" {
  name              = "/ecs/cmap"
  retention_in_days = 7
}

# IAM Role for ECS Task Execution (for pulling images, posting logs)
resource "aws_iam_role" "ecs_execution" {
  name = "cmap-ecs-execution-role"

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

# IAM Role for ECS Task (permissions needed by the running app)
resource "aws_iam_role" "ecs_task" {
  name = "cmap-ecs-task-role"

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
# 7. ECS Fargate Tasks and Services
# ------------------------------------------------------------------------------

# API Task Definition
resource "aws_ecs_task_definition" "api" {
  family                   = "cmap-api"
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
      environment = [
        { name = "NODE_ENV", value = "production" },
        { name = "PORT", value = "8080" },
        { name = "DB_SERVER", value = aws_db_instance.mssql.address },
        { name = "DB_PORT", value = "1433" },
        { name = "DB_READ_ONLY_USER", value = var.aws_db_username },
        { name = "DB_READ_ONLY_PASSWORD", value = var.aws_db_password },
        { name = "DB_WRITE_USER", value = var.aws_db_username },
        { name = "DB_WRITE_PASSWORD", value = var.aws_db_password },
        { name = "MARIANA_SERVER", value = aws_db_instance.mssql.address },
        { name = "ROSSBY_SERVER", value = aws_db_instance.mssql.address },
        { name = "JWT_SECRET", value = var.jwt_secret }
      ]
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

# API ECS Fargate Service
resource "aws_ecs_service" "api" {
  name            = "cmap-api-service"
  cluster         = aws_ecs_cluster.cmap.id
  task_definition = aws_ecs_task_definition.api.arn
  desired_count   = 1
  launch_type     = "FARGATE"

  network_configuration {
    security_groups  = [aws_security_group.ecs_tasks.id]
    subnets          = [aws_subnet.private_1.id, aws_subnet.private_2.id]
    assign_public_ip = false
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 8080
  }

  depends_on = [
    aws_lb_listener.http,
    aws_db_instance.mssql
  ]
}

# Frontend Task Definition
resource "aws_ecs_task_definition" "frontend" {
  family                   = "cmap-frontend"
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
        { name = "NODE_ENV", value = "production" },
        # Dynamically point frontend to API route on the Load Balancer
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

# Frontend ECS Fargate Service
resource "aws_ecs_service" "frontend" {
  name            = "cmap-frontend-service"
  cluster         = aws_ecs_cluster.cmap.id
  task_definition = aws_ecs_task_definition.frontend.arn
  desired_count   = 1
  launch_type     = "FARGATE"

  network_configuration {
    security_groups  = [aws_security_group.ecs_tasks.id]
    subnets          = [aws_subnet.private_1.id, aws_subnet.private_2.id]
    assign_public_ip = false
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


# ------------------------------------------------------------------------------
# 8. Outputs
# ------------------------------------------------------------------------------

output "alb_dns_name" {
  description = "The DNS name of the Application Load Balancer to access the application"
  value       = aws_lb.cmap.dns_name
}

output "rds_endpoint" {
  description = "The endpoint of the RDS SQL Server database"
  value       = aws_db_instance.mssql.endpoint
}
