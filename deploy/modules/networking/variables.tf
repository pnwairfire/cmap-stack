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

variable "environment" {
  type        = string
  description = "The deployment environment (e.g. dev, prod)"
}

