output "alb_dns_name" {
  description = "The DNS name of the Application Load Balancer (empty when enable_web_stack is false)"
  value       = length(aws_lb.cmap) > 0 ? aws_lb.cmap[0].dns_name : ""
}

output "web_url" {
  description = "Web UI URL (HTTPS custom domain when configured, otherwise ALB HTTP URL)"
  value       = local.enable_web_https ? "https://${local.web_fqdn}" : (length(aws_lb.cmap) > 0 ? "http://${aws_lb.cmap[0].dns_name}" : "")
}

output "ecs_cluster_name" {
  description = "The name of the ECS cluster"
  value       = aws_ecs_cluster.cmap.name
}

output "ingest_ecr_url" {
  description = "The ECR repository URL for the database ingestion container"
  value       = aws_ecr_repository.ingest.repository_url
}

output "ingest_s3_bucket" {
  description = "The S3 staging bucket name for ingestion datasets (only in production)"
  value       = length(aws_s3_bucket.ingest_staging) > 0 ? aws_s3_bucket.ingest_staging[0].id : ""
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

output "mcp_url" {
  description = "HTTPS endpoint URL for cmap-mcp (empty when enable_mcp_server is false)"
  value       = var.enable_mcp_server ? "https://${local.mcp_fqdn}" : ""
}

output "mcp_ecr_url" {
  description = "ECR repository URL for cmap-mcp"
  value       = var.enable_mcp_server ? aws_ecr_repository.mcp[0].repository_url : ""
}

output "mcp_secrets_arn" {
  description = "Secrets Manager ARN for cmap-mcp MSSQL_PASSWORD and MCP_API_KEY"
  value       = var.enable_mcp_server ? aws_secretsmanager_secret.mcp[0].arn : ""
}

output "mcp_name_servers" {
  description = "Route 53 NS records to delegate mcp_zone_name from Cloudflare"
  value       = var.enable_mcp_server ? aws_route53_zone.mcp[0].name_servers : []
}

output "mcp_service_name" {
  description = "ECS service name for cmap-mcp"
  value       = var.enable_mcp_server ? aws_ecs_service.mcp[0].name : ""
}
