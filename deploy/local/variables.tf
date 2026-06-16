# --- Local / Common Variables ---

variable "mssql_sa_password" {
  type        = string
  description = "The SA password for the MSSQL database (used locally)"
  sensitive   = true
}

variable "jwt_secret" {
  type        = string
  description = "JWT secret used by the API service"
  sensitive   = true
}
