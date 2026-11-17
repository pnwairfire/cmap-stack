resource "aws_vpc" "cmap" {
  cidr_block           = var.aws_vpc_cidr
  enable_dns_hostnames = true
  enable_dns_support   = true

  tags = {
    Name        = var.environment == "prod" ? "cmap-vpc" : "cmap-dev-vpc"
    Environment = var.environment == "prod" ? "production" : "development"
  }
}

# Two public subnets in different Availability Zones (required for ALB)
resource "aws_subnet" "public_1" {
  vpc_id                  = aws_vpc.cmap.id
  cidr_block              = cidrsubnet(var.aws_vpc_cidr, 8, 1)
  availability_zone       = "${var.aws_region}a"
  map_public_ip_on_launch = true

  tags = {
    Name = var.environment == "prod" ? "cmap-public-subnet-1" : "cmap-dev-pub-1"
  }
}

resource "aws_subnet" "public_2" {
  vpc_id                  = aws_vpc.cmap.id
  cidr_block              = cidrsubnet(var.aws_vpc_cidr, 8, 2)
  availability_zone       = "${var.aws_region}b"
  map_public_ip_on_launch = true

  tags = {
    Name = var.environment == "prod" ? "cmap-public-subnet-2" : "cmap-dev-pub-2"
  }
}

# Two private subnets (only created for prod setup)
resource "aws_subnet" "private_1" {
  count             = var.create_private_subnets ? 1 : 0
  vpc_id            = aws_vpc.cmap.id
  cidr_block        = cidrsubnet(var.aws_vpc_cidr, 8, 11)
  availability_zone = "${var.aws_region}a"

  tags = {
    Name = "cmap-private-subnet-1"
  }
}

resource "aws_subnet" "private_2" {
  count             = var.create_private_subnets ? 1 : 0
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
    Name = var.environment == "prod" ? "cmap-igw" : "cmap-dev-igw"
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
    Name = var.environment == "prod" ? "cmap-public-rt" : "cmap-dev-pub-rt"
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

# Private routing (only created for prod setup)
resource "aws_route_table" "private" {
  count  = var.create_private_subnets ? 1 : 0
  vpc_id = aws_vpc.cmap.id

  tags = {
    Name = "cmap-private-rt"
  }
}

resource "aws_route_table_association" "private_1" {
  count          = var.create_private_subnets ? 1 : 0
  subnet_id      = aws_subnet.private_1[0].id
  route_table_id = aws_route_table.private[0].id
}

resource "aws_route_table_association" "private_2" {
  count          = var.create_private_subnets ? 1 : 0
  subnet_id      = aws_subnet.private_2[0].id
  route_table_id = aws_route_table.private[0].id
}

# VPC Endpoints for ECS Fargate pulling from ECR without NAT Gateway
resource "aws_vpc_endpoint" "ecr_api" {
  count               = var.create_vpc_endpoints ? 1 : 0
  vpc_id              = aws_vpc.cmap.id
  service_name        = "com.amazonaws.${var.aws_region}.ecr.api"
  vpc_endpoint_type   = "Interface"
  subnet_ids          = [aws_subnet.private_1[0].id, aws_subnet.private_2[0].id]
  private_dns_enabled = true
  security_group_ids  = [aws_security_group.ecs.id]
}

resource "aws_vpc_endpoint" "ecr_dkr" {
  count               = var.create_vpc_endpoints ? 1 : 0
  vpc_id              = aws_vpc.cmap.id
  service_name        = "com.amazonaws.${var.aws_region}.ecr.dkr"
  vpc_endpoint_type   = "Interface"
  subnet_ids          = [aws_subnet.private_1[0].id, aws_subnet.private_2[0].id]
  private_dns_enabled = true
  security_group_ids  = [aws_security_group.ecs.id]
}

resource "aws_vpc_endpoint" "s3" {
  count             = var.create_vpc_endpoints ? 1 : 0
  vpc_id            = aws_vpc.cmap.id
  service_name      = "com.amazonaws.${var.aws_region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = [aws_route_table.private[0].id]
}

resource "aws_vpc_endpoint" "logs" {
  count               = var.create_vpc_endpoints ? 1 : 0
  vpc_id              = aws_vpc.cmap.id
  service_name        = "com.amazonaws.${var.aws_region}.logs"
  vpc_endpoint_type   = "Interface"
  subnet_ids          = [aws_subnet.private_1[0].id, aws_subnet.private_2[0].id]
  private_dns_enabled = true
  security_group_ids  = [aws_security_group.ecs.id]
}

resource "aws_vpc_endpoint" "secretsmanager" {
  count               = var.create_vpc_endpoints ? 1 : 0
  vpc_id              = aws_vpc.cmap.id
  service_name        = "com.amazonaws.${var.aws_region}.secretsmanager"
  vpc_endpoint_type   = "Interface"
  subnet_ids          = [aws_subnet.private_1[0].id, aws_subnet.private_2[0].id]
  private_dns_enabled = true
  security_group_ids  = [aws_security_group.ecs.id]
}

# Public Load Balancer Security Group (only created when ALB/web stack or MCP server is enabled)
resource "aws_security_group" "alb" {
  count       = var.enable_alb || var.enable_mcp_server ? 1 : 0
  name        = var.environment == "prod" ? "cmap-alb-sg" : "cmap-dev-alb-sg"
  description = var.environment == "prod" ? "Controls access to the ALB" : "Allows public web access to the ALB"
  vpc_id      = aws_vpc.cmap.id

  ingress {
    description = "HTTP (redirect to HTTPS)"
    protocol    = "tcp"
    from_port   = 80
    to_port     = 80
    cidr_blocks = var.enable_mcp_server && !var.enable_alb ? var.mcp_allowed_cidrs : ["0.0.0.0/0"]
  }

  dynamic "ingress" {
    for_each = var.enable_mcp_server ? [1] : []
    content {
      description = "HTTPS for MCP ALB"
      protocol    = "tcp"
      from_port   = 443
      to_port     = 443
      cidr_blocks = var.mcp_allowed_cidrs
    }
  }

  egress {
    protocol    = "-1"
    from_port   = 0
    to_port     = 0
    cidr_blocks = ["0.0.0.0/0"]
  }

  tags = {
    Name = var.environment == "prod" ? "cmap-alb-sg" : "cmap-dev-alb-sg"
  }
}

# ECS Tasks Security Group
resource "aws_security_group" "ecs" {
  name        = var.environment == "prod" ? "cmap-ecs-tasks-sg" : "cmap-dev-ecs-sg"
  description = var.environment == "prod" ? "Security group for Fargate tasks" : "Security group for Fargate tasks"
  vpc_id      = aws_vpc.cmap.id

  # Inbound HTTP (Frontend) from ALB when enabled
  dynamic "ingress" {
    for_each = var.enable_alb ? [1] : []
    content {
      protocol        = "tcp"
      from_port       = 80
      to_port         = 80
      security_groups = [aws_security_group.alb[0].id]
    }
  }

  # Inbound API from ALB when enabled
  dynamic "ingress" {
    for_each = var.enable_alb ? [1] : []
    content {
      protocol        = "tcp"
      from_port       = 8080
      to_port         = 8080
      security_groups = [aws_security_group.alb[0].id]
    }
  }

  # Inbound MCP Streamable HTTP from ALB when enabled
  dynamic "ingress" {
    for_each = var.enable_mcp_server ? [1] : []
    content {
      description     = "MCP Streamable HTTP from ALB"
      protocol        = "tcp"
      from_port       = 3001
      to_port         = 3001
      security_groups = [aws_security_group.alb[0].id]
    }
  }

  # Allow task-to-task traffic (including API connecting to MSSQL on port 1433 and VPC endpoints on 443)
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
    Name = var.environment == "prod" ? "cmap-ecs-tasks-sg" : "cmap-dev-ecs-sg"
  }
}
