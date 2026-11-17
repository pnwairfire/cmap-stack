variable "aws_region" {
  type        = string
  description = "AWS region for the dev deployment"
  default     = "us-west-2"
}

variable "aws_vpc_cidr" {
  type        = string
  description = "VPC CIDR block for the dev environment"
  default     = "10.0.0.0/16"
}

variable "cloudflare_api_token" {
  type        = string
  description = "Cloudflare API Token for DNS delegation (falls back to CLOUDFLARE_API_TOKEN env var)"
  default     = ""
  sensitive   = true
}

variable "jwt_secret" {
  type        = string
  description = "JWT secret used by the API service"
  sensitive   = true
}

variable "mssql_sa_password" {
  type        = string
  description = "The SA password for the MSSQL database container"
  sensitive   = true
}

variable "skip_aws_checks" {
  type        = bool
  description = "Skip AWS provider validation checks (useful for local dry-run plans)"
  default     = false
}


