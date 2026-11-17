module "networking" {
  source = "../../modules/networking"

  environment            = "prod"
  aws_region             = var.aws_region
  aws_vpc_cidr           = var.aws_vpc_cidr
  create_private_subnets = true
  create_vpc_endpoints   = false
  enable_alb             = false
}

module "compute" {
  source = "../../modules/compute"

  environment      = "prod"
  enable_web_stack = false
  aws_region       = var.aws_region
  vpc_id           = module.networking.vpc_id
  public_subnets   = module.networking.public_subnets
  private_subnets  = module.networking.private_subnets
  ecs_sg_id        = module.networking.ecs_sg_id
  aws_db_username  = var.aws_db_username
  aws_db_password  = var.aws_db_password
  uw_allowed_cidrs = var.uw_allowed_cidrs
  alert_email      = var.alert_email
  ingest_image_tag = var.ingest_image_tag
}
