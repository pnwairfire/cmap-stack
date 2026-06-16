variables {
  environment            = "dev"
  aws_region             = "us-west-2"
  aws_vpc_cidr           = "10.0.0.0/16"
  create_private_subnets = false
  create_vpc_endpoints   = false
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
    condition     = aws_vpc.cmap.cidr_block == "10.0.0.0/16"
    error_message = "VPC should have the correct CIDR block"
  }

  assert {
    condition     = length(output.public_subnets) == 2
    error_message = "Should have exactly 2 public subnets"
  }

  assert {
    condition     = length(output.private_subnets) == 0
    error_message = "Should have 0 private subnets in dev by default"
  }
}

run "test_prod_defaults" {
  command = plan

  variables {
    environment            = "prod"
    create_private_subnets = true
  }

  assert {
    condition     = length(output.private_subnets) == 2
    error_message = "Should have exactly 2 private subnets when create_private_subnets is true"
  }
}
