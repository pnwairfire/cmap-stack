variables {
  environment       = "dev"
  aws_region        = "us-west-2"
  vpc_id            = "vpc-12345"
  public_subnets    = ["subnet-123", "subnet-456"]
  private_subnets   = []
  alb_sg_id         = "sg-123"
  ecs_sg_id         = "sg-456"
  mssql_sa_password = "dummy-sa-pass-123!"
  jwt_secret        = "dummy-jwt-secret-123"
}

provider "aws" {
  region                      = var.aws_region
  access_key                  = "mock_access_key"
  secret_key                  = "mock_secret_key"
  skip_credentials_validation = true
  skip_requesting_account_id  = true
  skip_metadata_api_check     = true
}

mock_provider "cloudflare" {}

run "test_dev_defaults" {
  command = plan

  assert {
    condition     = aws_ecs_cluster.cmap.name == "cmap-dev-ecs-cluster"
    error_message = "Dev ECS cluster should have the dev name"
  }

  assert {
    condition     = length(aws_ecr_repository.api) == 1 && aws_ecr_repository.api[0].name == "cmap-api-dev"
    error_message = "Dev API ECR repository should have the dev name"
  }

  assert {
    condition     = length(aws_db_instance.mssql) == 0
    error_message = "RDS SQL Server instance should not be created in dev environment"
  }
}

run "test_prod_defaults" {
  command = plan

  variables {
    environment      = "prod"
    enable_web_stack = false
    private_subnets  = ["subnet-789", "subnet-012"]
    aws_db_password  = "dummy-db-password-123!"
    uw_allowed_cidrs = ["128.95.0.0/16"]
  }

  assert {
    condition     = aws_ecs_cluster.cmap.name == "cmap-ecs-cluster"
    error_message = "Prod ECS cluster should have the prod name"
  }

  assert {
    condition     = length(aws_ecr_repository.api) == 0
    error_message = "Prod DB-only deployment should not create API ECR repository"
  }

  assert {
    condition     = length(aws_db_instance.mssql) == 1 && aws_db_instance.mssql[0].storage_encrypted == true && aws_db_instance.mssql[0].deletion_protection == true
    error_message = "Hardened RDS SQL Server instance should be created in prod environment"
  }
}
