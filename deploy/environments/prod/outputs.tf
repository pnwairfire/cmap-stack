output "alb_dns_name" {
  description = "The DNS name of the Application Load Balancer to access the application"
  value       = module.compute.alb_dns_name
}

output "prod_ingest_ecr_url" {
  description = "The ECR repository URL for the prod database ingestion container"
  value       = module.compute.ingest_ecr_url
}

output "rds_endpoint" {
  description = "The endpoint of the RDS SQL Server database"
  value       = module.compute.rds_endpoint
}


