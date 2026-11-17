# AWS provider configuration for production.
# Mock credentials and skip flags enable local dry-run plans without needing live AWS credentials.
provider "aws" {
  region                      = var.aws_region
  skip_credentials_validation = var.skip_aws_checks
  skip_requesting_account_id  = var.skip_aws_checks
  skip_metadata_api_check     = var.skip_aws_checks

  default_tags {
    tags = {
      Project     = "cmap"
      Environment = "prod"
      ManagedBy   = "terraform"
    }
  }
}

provider "cloudflare" {
  api_token = var.cloudflare_api_token != "" ? var.cloudflare_api_token : null
}
