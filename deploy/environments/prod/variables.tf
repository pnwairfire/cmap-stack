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

variable "ingest_image_tag" {
  type        = string
  description = "Immutable container image tag for the cmap-ingest ECR repository"
  default     = "latest"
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


