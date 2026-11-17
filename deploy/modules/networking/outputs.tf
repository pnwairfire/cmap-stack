output "alb_sg_id" {
  description = "The security group ID of the Application Load Balancer (empty when ALB and MCP are disabled)"
  value       = var.enable_alb || var.enable_mcp_server ? aws_security_group.alb[0].id : ""
}

output "ecs_sg_id" {
  description = "The security group ID of the ECS Fargate tasks"
  value       = aws_security_group.ecs.id
}

output "private_subnets" {
  description = "IDs of the private subnets (empty in dev)"
  value       = var.create_private_subnets ? [aws_subnet.private_1[0].id, aws_subnet.private_2[0].id] : []
}

output "public_subnets" {
  description = "IDs of the public subnets"
  value       = [aws_subnet.public_1.id, aws_subnet.public_2.id]
}

output "vpc_id" {
  description = "The ID of the VPC"
  value       = aws_vpc.cmap.id
}
