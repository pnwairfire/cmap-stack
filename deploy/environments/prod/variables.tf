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

variable "jwt_secret" {
  type        = string
  description = "JWT secret used by the API service"
  sensitive   = true
}

variable "skip_aws_checks" {
  type        = bool
  description = "Skip AWS provider validation checks (useful for local dry-run plans)"
  default     = false
}


