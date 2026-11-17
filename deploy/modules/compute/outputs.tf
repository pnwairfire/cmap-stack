output "alb_dns_name" {
  description = "The DNS name of the Application Load Balancer (empty when enable_web_stack is false)"
  value       = length(aws_lb.cmap) > 0 ? aws_lb.cmap[0].dns_name : ""
}

output "ecs_cluster_name" {
  description = "The name of the ECS cluster"
  value       = aws_ecs_cluster.cmap.name
}

output "ingest_ecr_url" {
  description = "The ECR repository URL for the database ingestion container"
  value       = aws_ecr_repository.ingest.repository_url
}

output "ingest_task_definition_arn" {
  description = "The ARN of the ingestion ECS task definition"
  value       = aws_ecs_task_definition.ingest.arn
}

output "rds_endpoint" {
  description = "The endpoint of the RDS SQL Server database (only in production)"
  value       = length(aws_db_instance.mssql) > 0 ? aws_db_instance.mssql[0].endpoint : ""
}

output "sns_alerts_topic_arn" {
  description = "The ARN of the SNS alerts topic (only in production)"
  value       = length(aws_sns_topic.alerts) > 0 ? aws_sns_topic.alerts[0].arn : ""
}
