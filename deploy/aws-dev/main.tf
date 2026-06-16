# ==============================================================================
# Tiny-Footprint AWS Development Environment Infrastructure
# ==============================================================================
# This setup optimizes for the lowest possible AWS cost by:
# 1. Running MSSQL in an ECS Fargate container (with EFS persistence) instead of RDS.
# 2. Deploying tasks in public subnets to pull images directly, avoiding NAT Gateway.
# 3. Using ECS Service Discovery (Cloud Map) for inter-container communication.
# 4. Sharing a single Application Load Balancer (ALB) for external web routing.
# ==============================================================================

# ------------------------------------------------------------------------------
# 1. Networking Infrastructure
# ------------------------------------------------------------------------------

resource "aws_vpc" "cmap_dev" {
  cidr_block           = var.aws_vpc_cidr
  enable_dns_hostnames = true
  enable_dns_support   = true

  tags = {
    Name        = "cmap-dev-vpc"
    Environment = "development"
  }
}

# Two public subnets in different Availability Zones (required for ALB)
resource "aws_subnet" "pub_1" {
  vpc_id            = aws_vpc.cmap_dev.id
  cidr_block        = cidrsubnet(var.aws_vpc_cidr, 8, 1)
  availability_zone = "${var.aws_region}a"
  map_public_ip_on_launch = true

  tags = {
    Name = "cmap-dev-pub-1"
  }
}

resource "aws_subnet" "pub_2" {
  vpc_id            = aws_vpc.cmap_dev.id
  cidr_block        = cidrsubnet(var.aws_vpc_cidr, 8, 2)
  availability_zone = "${var.aws_region}b"
  map_public_ip_on_launch = true

  tags = {
    Name = "cmap-dev-pub-2"
  }
}

resource "aws_internet_gateway" "gw" {
  vpc_id = aws_vpc.cmap_dev.id

  tags = {
    Name = "cmap-dev-igw"
  }
}

resource "aws_route_table" "pub" {
  vpc_id = aws_vpc.cmap_dev.id

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.gw.id
  }

  tags = {
    Name = "cmap-dev-pub-rt"
  }
}

resource "aws_route_table_association" "pub_1" {
  subnet_id      = aws_subnet.pub_1.id
  route_table_id = aws_route_table.pub.id
}

resource "aws_route_table_association" "pub_2" {
  subnet_id      = aws_subnet.pub_2.id
  route_table_id = aws_route_table.pub.id
}


# ------------------------------------------------------------------------------
# 2. Security Groups
# ------------------------------------------------------------------------------

# Public Load Balancer Security Group
resource "aws_security_group" "alb" {
  name        = "cmap-dev-alb-sg"
  description = "Allows public web access to the ALB"
  vpc_id      = aws_vpc.cmap_dev.id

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
    Name = "cmap-dev-alb-sg"
  }
}

# ECS Tasks Security Group (Fargate tasks run in public subnets with this SG)
resource "aws_security_group" "ecs" {
  name        = "cmap-dev-ecs-sg"
  description = "Security group for Fargate tasks"
  vpc_id      = aws_vpc.cmap_dev.id

  # Inbound HTTP (Frontend) from ALB
  ingress {
    protocol        = "tcp"
    from_port       = 80
    to_port         = 80
    security_groups = [aws_security_group.alb.id]
  }

  # Inbound API from ALB
  ingress {
    protocol        = "tcp"
    from_port       = 8080
    to_port         = 8080
    security_groups = [aws_security_group.alb.id]
  }

  # Allow task-to-task traffic (including API connecting to MSSQL on port 1433)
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
    Name = "cmap-dev-ecs-sg"
  }
}

# EFS Mount Target Security Group
resource "aws_security_group" "efs" {
  name        = "cmap-dev-efs-sg"
  description = "Allows NFS access to EFS from ECS tasks"
  vpc_id      = aws_vpc.cmap_dev.id

  ingress {
    protocol        = "tcp"
    from_port       = 2049
    to_port         = 2049
    security_groups = [aws_security_group.ecs.id]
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


# ------------------------------------------------------------------------------
# 3. AWS EFS (Cheap persistence for database container)
# ------------------------------------------------------------------------------

resource "aws_efs_file_system" "mssql_store" {
  creation_token = "cmap-dev-mssql-efs"
  encrypted      = true

  tags = {
    Name = "cmap-dev-mssql-efs"
  }
}

resource "aws_efs_mount_target" "mt_1" {
  file_system_id  = aws_efs_file_system.mssql_store.id
  subnet_id       = aws_subnet.pub_1.id
  security_groups = [aws_security_group.efs.id]
}

resource "aws_efs_mount_target" "mt_2" {
  file_system_id  = aws_efs_file_system.mssql_store.id
  subnet_id       = aws_subnet.pub_2.id
  security_groups = [aws_security_group.efs.id]
}


# ------------------------------------------------------------------------------
# 4. Amazon ECS Cluster & Registries
# ------------------------------------------------------------------------------

resource "aws_ecs_cluster" "cmap_dev" {
  name = "cmap-dev-ecs-cluster"

  tags = {
    Name = "cmap-dev-ecs-cluster"
  }
}

resource "aws_ecr_repository" "api" {
  name                 = "cmap-api-dev"
  image_tag_mutability = "MUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }

  tags = {
    Name = "cmap-api-dev-registry"
  }
}

resource "aws_ecr_repository" "frontend" {
  name                 = "cmap-frontend-dev"
  image_tag_mutability = "MUTABLE"

  image_scanning_configuration {
    scan_on_push = true
  }

  tags = {
    Name = "cmap-frontend-dev-registry"
  }
}


# ------------------------------------------------------------------------------
# 5. Service Discovery (Private DNS namespace)
# ------------------------------------------------------------------------------

resource "aws_service_discovery_private_dns_namespace" "cmap" {
  name        = "cmap.local"
  description = "Private namespace for development services"
  vpc         = aws_vpc.cmap_dev.id
}

resource "aws_service_discovery_service" "db" {
  name = "db"

  dns_config {
    namespace_id = aws_service_discovery_private_dns_namespace.cmap.id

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


# ------------------------------------------------------------------------------
# 6. IAM Roles & Logging
# ------------------------------------------------------------------------------

resource "aws_cloudwatch_log_group" "ecs" {
  name              = "/ecs/cmap-dev"
  retention_in_days = 3
}

resource "aws_iam_role" "ecs_execution" {
  name = "cmap-dev-ecs-execution-role"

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

resource "aws_iam_role" "ecs_task" {
  name = "cmap-dev-ecs-task-role"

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
# 7. ECS Task Definitions & Services
# ------------------------------------------------------------------------------

# --- Database Service (MSSQL in Container) ---

resource "aws_ecs_task_definition" "db" {
  family                   = "cmap-db-dev"
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = "512"
  memory                   = "2048" # SQL Server requires at least 2GB of RAM to start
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
      file_system_id          = aws_efs_file_system.mssql_store.id
      root_directory          = "/"
      transit_encryption      = "ENABLED"
      authorization_config {
        iam = "ENABLED"
      }
    }
  }
}

# IAM Policy to allow the Task Role to write to EFS
resource "aws_iam_policy" "ecs_efs_policy" {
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
        Resource = aws_efs_file_system.mssql_store.arn
      }
    ]
  })
}

resource "aws_iam_role_policy_attachment" "ecs_task_efs" {
  role       = aws_iam_role.ecs_task.name
  policy_arn = aws_iam_policy.ecs_efs_policy.arn
}

resource "aws_ecs_service" "db" {
  name            = "cmap-db-service"
  cluster         = aws_ecs_cluster.cmap_dev.id
  task_definition = aws_ecs_task_definition.db.arn
  desired_count   = 1
  launch_type     = "FARGATE"

  network_configuration {
    security_groups  = [aws_security_group.ecs.id]
    subnets          = [aws_subnet.pub_1.id, aws_subnet.pub_2.id]
    assign_public_ip = true # Direct internet access to pull the image and mount EFS
  }

  service_registries {
    registry_arn = aws_service_discovery_service.db.arn
  }

  depends_on = [
    aws_efs_mount_target.mt_1,
    aws_efs_mount_target.mt_2
  ]
}


# --- API Service ---

resource "aws_ecs_task_definition" "api" {
  family                   = "cmap-api-dev"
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
        { name = "NODE_ENV", value = "development" },
        { name = "PORT", value = "8080" },
        # Connect to DB task via Service Discovery hostname
        { name = "DB_SERVER", value = "db.cmap.local" },
        { name = "DB_PORT", value = "1433" },
        { name = "DB_READ_ONLY_USER", value = "sa" },
        { name = "DB_READ_ONLY_PASSWORD", value = var.mssql_sa_password },
        { name = "DB_WRITE_USER", value = "sa" },
        { name = "DB_WRITE_PASSWORD", value = var.mssql_sa_password },
        { name = "MARIANA_SERVER", value = "db.cmap.local" },
        { name = "ROSSBY_SERVER", value = "db.cmap.local" },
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

resource "aws_ecs_service" "api" {
  name            = "cmap-api-service"
  cluster         = aws_ecs_cluster.cmap_dev.id
  task_definition = aws_ecs_task_definition.api.arn
  desired_count   = 1
  launch_type     = "FARGATE"

  network_configuration {
    security_groups  = [aws_security_group.ecs.id]
    subnets          = [aws_subnet.pub_1.id, aws_subnet.pub_2.id]
    assign_public_ip = true
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 8080
  }

  depends_on = [
    aws_lb_listener.http,
    aws_ecs_service.db
  ]
}


# --- Frontend Service ---

resource "aws_ecs_task_definition" "frontend" {
  family                   = "cmap-frontend-dev"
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
        { name = "NODE_ENV", value = "development" },
        # Point the browser-side code to the Load Balancer endpoint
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
  cluster         = aws_ecs_cluster.cmap_dev.id
  task_definition = aws_ecs_task_definition.frontend.arn
  desired_count   = 1
  launch_type     = "FARGATE"

  network_configuration {
    security_groups  = [aws_security_group.ecs.id]
    subnets          = [aws_subnet.pub_1.id, aws_subnet.pub_2.id]
    assign_public_ip = true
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
# 8. Load Balancing Routing (Single minimal ALB)
# ------------------------------------------------------------------------------

resource "aws_lb" "cmap" {
  name               = "cmap-dev-alb"
  internal           = false
  load_balancer_type = "application"
  security_groups    = [aws_security_group.alb.id]
  subnets            = [aws_subnet.pub_1.id, aws_subnet.pub_2.id]

  tags = {
    Name = "cmap-dev-alb"
  }
}

resource "aws_lb_target_group" "frontend" {
  name        = "cmap-dev-frontend-tg"
  port        = 80
  protocol    = "HTTP"
  vpc_id      = aws_vpc.cmap_dev.id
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

resource "aws_lb_target_group" "api" {
  name        = "cmap-dev-api-tg"
  port        = 8080
  protocol    = "HTTP"
  vpc_id      = aws_vpc.cmap_dev.id
  target_type = "ip"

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
# 9. Outputs
# ------------------------------------------------------------------------------

output "dev_alb_dns_name" {
  description = "The DNS name of the Dev Load Balancer to access the development app"
  value       = aws_lb.cmap.dns_name
}
