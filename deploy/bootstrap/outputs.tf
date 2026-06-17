# Output the assumed role ARN so users can configure it in their GitHub Secrets/Workflows
output "github_actions_role_arn" {
  value       = aws_iam_role.github_actions.arn
  description = "The ARN of the IAM role to configure in GitHub Actions workflow"
}
