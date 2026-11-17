variable "aws_region" {
  type        = string
  description = "AWS region for the resources"
}

variable "aws_vpc_cidr" {
  type        = string
  description = "The CIDR block for the VPC"
}

variable "create_private_subnets" {
  type        = bool
  description = "Whether to create private subnets"
  default     = false
}

variable "create_vpc_endpoints" {
  type        = bool
  description = "Whether to create ECR, S3, and CloudWatch VPC endpoints (usually for private subnet setups)"
  default     = false
}

variable "enable_alb" {
  type        = bool
  description = "Whether to create the ALB security group and ALB ingress rules on ECS tasks"
  default     = true
}

variable "enable_mcp_server" {
  type        = bool
  description = "Whether to open ALB HTTPS (443) and ECS MCP (3001) security group rules"
  default     = false
}

variable "environment" {
  type        = string
  description = "The deployment environment (e.g. dev, prod)"
}

variable "mcp_allowed_cidrs" {
  type        = list(string)
  description = "CIDR blocks allowed to reach the MCP ALB on ports 80/443"
  default     = ["0.0.0.0/0"]
}

