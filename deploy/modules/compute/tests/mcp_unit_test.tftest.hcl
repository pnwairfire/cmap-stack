mock_provider "aws" {}
mock_provider "cloudflare" {}

variables {
  environment        = "prod"
  enable_web_stack   = false
  enable_mcp_server  = true
  aws_region         = "us-west-2"
  vpc_id             = "vpc-12345"
  public_subnets     = ["subnet-123", "subnet-456"]
  private_subnets    = ["subnet-789", "subnet-012"]
  alb_sg_id          = "sg-123"
  ecs_sg_id          = "sg-456"
  aws_db_password    = "dummy-db-password-123!"
  uw_allowed_cidrs   = ["128.95.0.0/16"]
  cloudflare_zone_id = "8f49047801d72d4d5b369023c217cb7b"
  mcp_zone_name      = "mcp.airfire.org"
  mcp_subdomain      = "cmap"
  mcp_image_tag      = "sha-abc1234"
}

run "test_prod_mcp_compute" {
  command = plan

  assert {
    condition     = length(aws_ecr_repository.mcp) == 1 && aws_ecr_repository.mcp[0].image_tag_mutability == "IMMUTABLE"
    error_message = "MCP ECR repository must be created with IMMUTABLE tags"
  }

  assert {
    condition     = length(aws_kms_key.mcp_secrets) == 1 && aws_kms_key.mcp_secrets[0].enable_key_rotation == true
    error_message = "Dedicated KMS key for MCP secrets must have key rotation enabled"
  }

  assert {
    condition     = length(aws_route53_zone.mcp) == 1 && aws_route53_zone.mcp[0].name == "mcp.airfire.org"
    error_message = "Delegated secondary-apex Route 53 zone mcp.airfire.org must be created"
  }

  assert {
    condition     = length(cloudflare_record.mcp_ns) == 4 && cloudflare_record.mcp_ns[0].type == "NS"
    error_message = "Cloudflare NS delegation records must be created for mcp.airfire.org"
  }

  assert {
    condition     = output.mcp_url == "https://cmap.mcp.airfire.org"
    error_message = "MCP URL output must be https://cmap.mcp.airfire.org"
  }

  assert {
    condition     = length(aws_lb.mcp) == 1 && aws_lb.mcp[0].drop_invalid_header_fields == true
    error_message = "MCP ALB must drop invalid header fields"
  }

  assert {
    condition     = length(aws_ecs_service.mcp) == 1 && one(aws_ecs_service.mcp[0].capacity_provider_strategy).capacity_provider == "FARGATE_SPOT"
    error_message = "MCP ECS service must use FARGATE_SPOT"
  }
}
