output "ecs_cluster_name" {
  description = "The name of the production ECS cluster for running ingest tasks"
  value       = module.compute.ecs_cluster_name
}

output "ingest_task_definition_arn" {
  description = "The ARN of the production ingest ECS task definition"
  value       = module.compute.ingest_task_definition_arn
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

output "rds_endpoint" {
  description = "The endpoint of the RDS SQL Server database"
  value       = module.compute.rds_endpoint
}

output "sns_alerts_topic_arn" {
  description = "The ARN of the SNS alerts topic for production RDS alarms"
  value       = module.compute.sns_alerts_topic_arn
}


