output "alb_dns_name" {
  description = "The DNS name of the Application Load Balancer"
  value       = aws_lb.cmap.dns_name
}

output "ingest_ecr_url" {
  description = "The ECR repository URL for the database ingestion container"
  value       = aws_ecr_repository.ingest.repository_url
}

output "rds_endpoint" {
  description = "The endpoint of the RDS SQL Server database (only in production)"
  value       = length(aws_db_instance.mssql) > 0 ? aws_db_instance.mssql[0].endpoint : ""
}
