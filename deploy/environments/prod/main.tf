module "networking" {
  source = "../../modules/networking"

  environment            = "prod"
  aws_region             = var.aws_region
  aws_vpc_cidr           = var.aws_vpc_cidr
  create_private_subnets = true
  create_vpc_endpoints   = true
}

module "compute" {
  source = "../../modules/compute"

  environment     = "prod"
  aws_region      = var.aws_region
  vpc_id          = module.networking.vpc_id
  public_subnets  = module.networking.public_subnets
  private_subnets = module.networking.private_subnets
  alb_sg_id       = module.networking.alb_sg_id
  ecs_sg_id       = module.networking.ecs_sg_id
  aws_db_username = var.aws_db_username
  aws_db_password = var.aws_db_password
  jwt_secret      = var.jwt_secret
}
