# --- Local / Common Variables ---
# The variables below require user input. You should provide their values
# in a local "terraform.tfvars" file. See "terraform.tfvars.example" for reference.

variable "jwt_secret" {
  type        = string
  description = "JWT secret used by the API service"
  sensitive   = true
}

variable "mssql_sa_password" {
  type        = string
  description = "The SA password for the MSSQL database (used locally)"
  sensitive   = true
}
