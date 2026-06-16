component "networking" {
  source = "./modules/networking"

  inputs = {
    environment            = var.environment
    aws_region             = var.aws_region
    aws_vpc_cidr           = var.aws_vpc_cidr
    create_private_subnets = var.create_private_subnets
    create_vpc_endpoints   = var.create_vpc_endpoints
  }

  providers = {
    aws = provider.aws.this
  }
}

component "compute" {
  source = "./modules/compute"

  inputs = {
    environment       = var.environment
    aws_region        = var.aws_region
    vpc_id            = component.networking.vpc_id
    public_subnets    = component.networking.public_subnets
    private_subnets   = component.networking.private_subnets
    alb_sg_id         = component.networking.alb_sg_id
    ecs_sg_id         = component.networking.ecs_sg_id
    mssql_sa_password = var.mssql_sa_password
    jwt_secret        = var.jwt_secret
    aws_db_username   = var.aws_db_username
    aws_db_password   = var.aws_db_password
  }

  providers = {
    aws = provider.aws.this
  }
}
