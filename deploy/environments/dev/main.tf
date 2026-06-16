module "networking" {
  source = "../../modules/networking"

  environment            = "dev"
  aws_region             = var.aws_region
  aws_vpc_cidr           = var.aws_vpc_cidr
  create_private_subnets = false
  create_vpc_endpoints   = false
}

module "compute" {
  source = "../../modules/compute"

  environment       = "dev"
  aws_region        = var.aws_region
  vpc_id            = module.networking.vpc_id
  public_subnets    = module.networking.public_subnets
  private_subnets   = module.networking.private_subnets
  alb_sg_id         = module.networking.alb_sg_id
  ecs_sg_id         = module.networking.ecs_sg_id
  mssql_sa_password = var.mssql_sa_password
  jwt_secret        = var.jwt_secret
}
