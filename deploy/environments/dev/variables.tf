variable "aws_region" {
  type        = string
  description = "AWS region for the dev deployment"
  default     = "us-west-2"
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

variable "web_subdomain" {
  type        = string
  description = "Subdomain under web_zone_name for the dev web UI"
  default     = "cmap"
}

variable "web_zone_name" {
  type        = string
  description = "Existing Route 53 hosted zone for the dev web UI"
  default     = "dev.airfire.org"
}


