output "alb_dns_name" {
  type        = string
  description = "The DNS name of the Application Load Balancer"
  value       = component.compute.alb_dns_name
}

output "rds_endpoint" {
  type        = string
  description = "The endpoint of the RDS SQL Server database"
  value       = component.compute.rds_endpoint
}
