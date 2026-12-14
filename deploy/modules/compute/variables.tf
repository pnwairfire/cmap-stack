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

variable "cloudflare_zone_id" {
  type        = string
  description = "Cloudflare Zone ID for airfire.org to automate NS delegation of mcp_zone_name (optional)"
  default     = ""
}

variable "ecs_sg_id" {
  type        = string
  description = "Security group ID for the ECS tasks"
}

variable "enable_mcp_server" {
  type        = bool
  description = "Whether to deploy the cmap-mcp ECR repo, Secrets Manager secret, HTTPS ALB, and ECS Fargate Spot service"
  default     = false
}

variable "enable_web_stack" {
  type        = bool
  description = "Whether to deploy the ALB, API, and frontend ECS services (true in dev, false in DB-only prod)"
  default     = true
}

variable "mcp_cpu" {
  type        = number
  description = "Fargate CPU units for the cmap-mcp task"
  default     = 256
}

variable "mcp_desired_count" {
  type        = number
  description = "Desired number of running cmap-mcp ECS tasks"
  default     = 1
}

variable "mcp_image_tag" {
  type        = string
  description = "Container image tag for the cmap-mcp ECR repository"
  default     = "latest"
}

variable "mcp_memory" {
  type        = number
  description = "Fargate memory (MiB) for the cmap-mcp task"
  default     = 512
}

variable "mcp_subdomain" {
  type        = string
  description = "Subdomain under mcp_zone_name for this MCP server (e.g. 'cmap' -> cmap.mcp.airfire.org)"
  default     = "cmap"
}

variable "mcp_zone_name" {
  type        = string
  description = "Secondary-apex Route 53 hosted zone for AirFire MCP servers (e.g. 'mcp.airfire.org')"
  default     = "mcp.airfire.org"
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

variable "ingest_extra_s3_bucket_arns" {
  type        = list(string)
  description = "Additional S3 bucket ARNs (e.g., AirFire or AWS Open Data buckets) readable by ecs_task_role"
  default     = ["arn:aws:s3:::noaa-goes16", "arn:aws:s3:::noaa-goes18", "arn:aws:s3:::noaa-hrrr-bdp-pds"]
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

variable "web_subdomain" {
  type        = string
  description = "Optional subdomain under web_zone_name for the web stack HTTPS endpoint (e.g. 'cmap' -> cmap.dev.airfire.org)"
  default     = ""
}

variable "web_zone_name" {
  type        = string
  description = "Optional existing Route 53 hosted zone for the web stack HTTPS endpoint (e.g. 'dev.airfire.org')"
  default     = ""
}

