output "alb_dns_name" {
  description = "The DNS name of the Application Load Balancer"
  value       = aws_lb.cmap.dns_name
}

output "rds_endpoint" {
  description = "The endpoint of the RDS SQL Server database (only in production)"
  value       = length(aws_db_instance.mssql) > 0 ? aws_db_instance.mssql[0].endpoint : ""
}
