variable "alert_email" {
  type        = string
  description = "Optional email address for CloudWatch/SNS RDS alerts"
  default     = ""
}

variable "aws_db_password" {
  type        = string
  description = "Database administrator password for RDS SQL Server"
  sensitive   = true
}

variable "aws_db_username" {
  type        = string
  description = "Database administrator username for RDS SQL Server"
  default     = "dbadmin"
}

variable "aws_region" {
  type        = string
  description = "AWS region for the eventual production deployment"
  default     = "us-west-2"
}

variable "aws_vpc_cidr" {
  type        = string
  description = "VPC CIDR block for production AWS deployment"
  default     = "10.0.0.0/16"
}

variable "cloudflare_api_token" {
  type        = string
  description = "Cloudflare API Token for DNS delegation (falls back to CLOUDFLARE_API_TOKEN env var)"
  default     = ""
  sensitive   = true
}

variable "cloudflare_zone_id" {
  type        = string
  description = "Cloudflare Zone ID for airfire.org"
  default     = "8f49047801d72d4d5b369023c217cb7b"
}

variable "enable_mcp_server" {
  type        = bool
  description = "Deploy the cmap-mcp ECR repo, Secrets Manager secret, HTTPS ALB, and ECS Fargate Spot service"
  default     = true
}

variable "ingest_image_tag" {
  type        = string
  description = "Immutable container image tag for the cmap-ingest ECR repository"
  default     = "latest"
}

variable "mcp_allowed_cidrs" {
  type        = list(string)
  description = "CIDR blocks allowed to reach the cmap-mcp ALB on ports 80/443"
  default     = ["0.0.0.0/0"]
}

variable "mcp_image_tag" {
  type        = string
  description = "Immutable container image tag for the cmap-mcp ECR repository"
  default     = "latest"
}

variable "mcp_subdomain" {
  type        = string
  description = "Subdomain under mcp_zone_name for the CMAP MCP server (e.g. 'cmap' -> cmap.mcp.airfire.org)"
  default     = "cmap"
}

variable "mcp_zone_name" {
  type        = string
  description = "Secondary-apex Route 53 hosted zone for AirFire MCP servers (e.g. 'mcp.airfire.org')"
  default     = "mcp.airfire.org"
}

variable "skip_aws_checks" {
  type        = bool
  description = "Skip AWS provider validation checks (useful for local dry-run plans)"
  default     = false
}

variable "uw_allowed_cidrs" {
  type        = list(string)
  description = "CIDR blocks allowed to connect to production RDS SQL Server on port 1433 (e.g., UW CMAP API egress IPs)"
  default     = []
}


