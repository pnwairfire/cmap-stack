data "terraform_remote_state" "prod" {
  backend = "s3"

  config = {
    bucket = "cmap-terraform-state"
    key    = "environments/prod/terraform.tfstate"
    region = "us-west-2"
  }
}

# Derive the shared prod VPC ID from prod's public subnet so dev works without requiring a prior prod apply.
data "aws_subnet" "prod_public" {
  id = data.terraform_remote_state.prod.outputs.public_subnets[0]
}

locals {
  vpc_id         = data.aws_subnet.prod_public.vpc_id
  public_subnets = data.terraform_remote_state.prod.outputs.public_subnets
}

resource "aws_security_group" "alb" {
  name        = "cmap-dev-alb-sg"
  description = "Allows public web access to the dev ALB"
  vpc_id      = local.vpc_id

  ingress {
    description = "HTTP"
    protocol    = "tcp"
    from_port   = 80
    to_port     = 80
    cidr_blocks = ["0.0.0.0/0"]
  }

  ingress {
    description = "HTTPS"
    protocol    = "tcp"
    from_port   = 443
    to_port     = 443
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

resource "aws_security_group" "ecs" {
  name        = "cmap-dev-ecs-sg"
  description = "Security group for dev Fargate tasks"
  vpc_id      = local.vpc_id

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

module "compute" {
  source = "../../modules/compute"

  environment       = "dev"
  aws_region        = var.aws_region
  vpc_id            = local.vpc_id
  public_subnets    = local.public_subnets
  private_subnets   = []
  alb_sg_id         = aws_security_group.alb.id
  ecs_sg_id         = aws_security_group.ecs.id
  mssql_sa_password = var.mssql_sa_password
  jwt_secret        = var.jwt_secret
  web_zone_name     = var.web_zone_name
  web_subdomain     = var.web_subdomain
}
