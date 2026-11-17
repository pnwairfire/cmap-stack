mock_provider "aws" {}

variables {
  environment            = "prod"
  aws_region             = "us-west-2"
  aws_vpc_cidr           = "10.0.0.0/16"
  create_private_subnets = true
  create_vpc_endpoints   = false
  enable_alb             = false
  enable_mcp_server      = true
  mcp_allowed_cidrs      = ["0.0.0.0/0"]
}

run "test_prod_mcp_networking" {
  command = plan

  assert {
    condition     = length(aws_security_group.alb) == 1
    error_message = "ALB security group must be created when enable_mcp_server is true"
  }

  assert {
    condition     = contains([for r in aws_security_group.alb[0].ingress : r.from_port], 443)
    error_message = "ALB security group must allow HTTPS (443)"
  }

  assert {
    condition     = contains([for r in aws_security_group.ecs.ingress : r.from_port], 3001)
    error_message = "ECS security group must allow port 3001 from ALB"
  }
}
