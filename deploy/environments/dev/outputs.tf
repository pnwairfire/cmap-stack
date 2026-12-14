output "dev_alb_dns_name" {
  description = "The DNS name of the Dev Load Balancer to access the development app"
  value       = module.compute.alb_dns_name
}

output "dev_web_url" {
  description = "The HTTPS URL for the development web app"
  value       = module.compute.web_url
}

output "dev_ingest_ecr_url" {
  description = "The ECR repository URL for the dev database ingestion container"
  value       = module.compute.ingest_ecr_url
}
