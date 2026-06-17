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

run "test_dev_defaults" {
  command = plan

  assert {
    condition     = aws_ecs_cluster.cmap.name == "cmap-dev-ecs-cluster"
    error_message = "Dev ECS cluster should have the dev name"
  }

  assert {
    condition     = aws_ecr_repository.api.name == "cmap-api-dev"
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
    environment     = "prod"
    private_subnets = ["subnet-789", "subnet-012"]
    aws_db_password = "dummy-db-password-123!"
  }

  assert {
    condition     = aws_ecs_cluster.cmap.name == "cmap-ecs-cluster"
    error_message = "Prod ECS cluster should have the prod name"
  }

  assert {
    condition     = aws_ecr_repository.api.name == "cmap-api"
    error_message = "Prod API ECR repository should have the prod name"
  }

  assert {
    condition     = length(aws_db_instance.mssql) == 1
    error_message = "RDS SQL Server instance should be created in prod environment"
  }
}
