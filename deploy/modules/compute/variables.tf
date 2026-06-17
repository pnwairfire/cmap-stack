variable "alb_sg_id" {
  type        = string
  description = "Security group ID for the ALB"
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

variable "vpc_id" {
  type        = string
  description = "VPC ID where resources are deployed"
}

