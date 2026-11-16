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

variable "github_org" {
  type        = string
  description = "The GitHub organization name for OIDC subject claim validation"
  default     = "pnwairfire"
}

variable "github_org_id" {
  type        = string
  description = "The immutable GitHub organization ID for OIDC subject claim validation"
  default     = "11236785"
}

variable "github_repo" {
  type        = string
  description = "The GitHub repository name for OIDC subject claim validation"
  default     = "cmap-stack"
}

variable "github_repo_id" {
  type        = string
  description = "The immutable GitHub repository ID for OIDC subject claim validation"
  default     = "1263170154"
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
