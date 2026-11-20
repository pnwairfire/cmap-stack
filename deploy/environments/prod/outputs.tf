output "ecs_cluster_name" {
  description = "The name of the production ECS cluster for running ingest tasks"
  value       = module.compute.ecs_cluster_name
}

output "ingest_task_definition_arn" {
  description = "The ARN of the production ingest ECS task definition"
  value       = module.compute.ingest_task_definition_arn
}

output "vpc_id" {
  description = "The ID of the shared CMAP VPC (cmap-vpc)"
  value       = module.networking.vpc_id
}

output "private_subnets" {
  description = "IDs of the private subnets"
  value       = module.networking.private_subnets
}

output "public_subnets" {
  description = "IDs of the public subnets for on-demand Fargate Spot RunTask"
  value       = module.networking.public_subnets
}

output "ecs_sg_id" {
  description = "Security group ID for ECS ingest RunTask"
  value       = module.networking.ecs_sg_id
}

output "prod_ingest_ecr_url" {
  description = "The ECR repository URL for the prod database ingestion container"
  value       = module.compute.ingest_ecr_url
}

output "ingest_s3_bucket" {
  description = "The S3 staging bucket name for ingestion datasets"
  value       = module.compute.ingest_s3_bucket
}

output "rds_endpoint" {
  description = "The endpoint of the RDS SQL Server database"
  value       = module.compute.rds_endpoint
}

output "sns_alerts_topic_arn" {
  description = "The ARN of the SNS alerts topic for production RDS alarms"
  value       = module.compute.sns_alerts_topic_arn
}

output "mcp_url" {
  description = "HTTPS endpoint URL for cmap-mcp"
  value       = module.compute.mcp_url
}

output "mcp_ecr_url" {
  description = "ECR repository URL for cmap-mcp"
  value       = module.compute.mcp_ecr_url
}

output "mcp_secrets_arn" {
  description = "Secrets Manager ARN for cmap-mcp MSSQL_PASSWORD and MCP_API_KEY"
  value       = module.compute.mcp_secrets_arn
}

output "mcp_name_servers" {
  description = "Route 53 NS records to delegate mcp_zone_name (mcp.airfire.org) from Cloudflare"
  value       = module.compute.mcp_name_servers
}


