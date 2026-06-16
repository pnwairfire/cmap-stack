output "dev_alb_dns_name" {
  description = "The DNS name of the Dev Load Balancer to access the development app"
  value       = module.compute.alb_dns_name
}
