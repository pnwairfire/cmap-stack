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

variable "aws_db_username" {
  type        = string
  description = "Database administrator username for RDS SQL Server"
  default     = "dbadmin"
}

variable "aws_db_password" {
  type        = string
  description = "Database administrator password for RDS SQL Server"
  sensitive   = true
}

variable "jwt_secret" {
  type        = string
  description = "JWT secret used by the API service"
  sensitive   = true
}
