variable "aws_db_password" {
  type        = string
  description = "Database administrator password for RDS SQL Server"
  sensitive   = true
  default     = ""
}

variable "aws_db_username" {
  type        = string
  description = "Database administrator username for RDS SQL Server"
  default     = "dbadmin"
}

variable "aws_region" {
  type        = string
  description = "AWS region for deployments"
  default     = "us-west-2"
}

variable "aws_vpc_cidr" {
  type        = string
  description = "The CIDR block for the VPC"
  default     = "10.0.0.0/16"
}

variable "create_private_subnets" {
  type        = bool
  description = "Whether to create private subnets"
  default     = false
}

variable "create_vpc_endpoints" {
  type        = bool
  description = "Whether to create ECR, S3, and CloudWatch VPC endpoints"
  default     = false
}

variable "environment" {
  type        = string
  description = "The deployment environment (e.g. dev, prod)"
}

variable "jwt_secret" {
  type        = string
  description = "JWT secret used by the API service"
  sensitive   = true
}

variable "mssql_sa_password" {
  type        = string
  description = "The SA password for the dev database container"
  sensitive   = true
  default     = ""
}

