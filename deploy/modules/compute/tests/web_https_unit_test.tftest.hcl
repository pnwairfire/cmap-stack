mock_provider "aws" {}
mock_provider "cloudflare" {}

variables {
  environment       = "dev"
  enable_web_stack  = true
  aws_region        = "us-west-2"
  vpc_id            = "vpc-12345"
  public_subnets    = ["subnet-123", "subnet-456"]
  private_subnets   = []
  alb_sg_id         = "sg-123"
  ecs_sg_id         = "sg-456"
  mssql_sa_password = "dummy-sa-pass-123!"
  jwt_secret        = "dummy-jwt-secret-123"
  web_zone_name     = "dev.airfire.org"
  web_subdomain     = "cmap"
}

run "test_dev_web_https" {
  command = plan

  assert {
    condition     = output.web_url == "https://cmap.dev.airfire.org"
    error_message = "Dev web URL output must be https://cmap.dev.airfire.org"
  }

  assert {
    condition     = length(aws_acm_certificate.web) == 1 && aws_acm_certificate.web[0].domain_name == "cmap.dev.airfire.org"
    error_message = "ACM certificate must be requested for cmap.dev.airfire.org"
  }

  assert {
    condition     = length(aws_lb_listener.https) == 1 && aws_lb_listener.https[0].port == 443
    error_message = "HTTPS 443 ALB listener must be created"
  }

  assert {
    condition     = length(aws_lb_listener_rule.api_routing_https) == 1 && length(aws_lb_listener_rule.api_routing) == 0
    error_message = "API routing rule must attach to HTTPS listener when custom domain is enabled"
  }

  assert {
    condition     = length(aws_route53_record.web_alias_a) == 1 && length(aws_route53_record.web_alias_aaaa) == 1
    error_message = "Route 53 A and AAAA alias records must be created for cmap.dev.airfire.org"
  }
}
