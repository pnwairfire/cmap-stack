variable "alb_sg_id" {
  type        = string
  description = "Security group ID for the ALB (optional when enable_web_stack is false)"
  default     = ""
}

variable "alert_email" {
  type        = string
  description = "Optional email address to subscribe to CloudWatch SNS operational alerts"
  default     = ""
}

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
  description = "AWS region for the resources"
}

variable "ecs_sg_id" {
  type        = string
  description = "Security group ID for the ECS tasks"
}

variable "enable_web_stack" {
  type        = bool
  description = "Whether to deploy the ALB, API, and frontend ECS services (true in dev, false in DB-only prod)"
  default     = true
}

variable "environment" {
  type        = string
  description = "The deployment environment (e.g. dev, prod)"
}

variable "ingest_image_tag" {
  type        = string
  description = "Container image tag for the cmap-ingest ECR repository"
  default     = "latest"
}

variable "jwt_secret" {
  type        = string
  description = "JWT secret used by the API service (required when enable_web_stack is true)"
  sensitive   = true
  default     = ""
}

variable "mssql_sa_password" {
  type        = string
  description = "The SA password for the dev database container (MSSQL)"
  sensitive   = true
  default     = ""
}

variable "private_subnets" {
  type        = list(string)
  description = "List of private subnet IDs"
  default     = []
}

variable "public_subnets" {
  type        = list(string)
  description = "List of public subnet IDs"
}

variable "rds_storage_encrypted" {
  type        = bool
  description = "Enable KMS encryption at rest for the production RDS SQL Server instance"
  default     = true
}

variable "uw_allowed_cidrs" {
  type        = list(string)
  description = "CIDR blocks allowed to connect to production RDS SQL Server on port 1433 (e.g., UW CMAP API egress IPs)"
  default     = []
}

variable "vpc_id" {
  type        = string
  description = "VPC ID where resources are deployed"
}

