variable "aws_region" {
  type        = string
  description = "AWS region for the bootstrap resources"
  default     = "us-west-2"
}

variable "github_repository" {
  type        = string
  description = "The GitHub repository to trust (format: 'owner/repo')"
  default     = "pnwairfire/cmap-stack"
}

variable "lock_table_name" {
  type        = string
  description = "The name of the DynamoDB table for state locking"
  default     = "cmap-terraform-locks"
}

variable "state_bucket_name" {
  type        = string
  description = "The name of the S3 bucket to store Terraform state"
  default     = "cmap-terraform-state"
}
