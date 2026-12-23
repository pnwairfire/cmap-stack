# Terraform Deployments (`deploy/`)

Terraform configurations (`>= 1.15`, pinned to `1.15.6` in `.terraform-version`) for running CMAP locally with Docker and deploying `dev` and `prod` in AWS (`us-west-2`).

- `bootstrap/` — One-time S3 state bucket (`cmap-terraform-state`, native S3 lockfiles) and GitHub Actions OIDC role.
- `local/` — Local Docker provider mirror of the stack.
- `environments/dev/` — AWS development web stack (`cmap.dev.airfire.org`) sharing `prod`'s VPC.
- `environments/prod/` — AWS production Fire & Smoke Data Node (RDS SQL Server Web, S3 staging, Fargate Spot ingest, and `cmap-mcp` at `cmap.mcp.airfire.org`).
- `modules/networking/` and `modules/compute/` — Shared Terraform modules with native `.tftest.hcl` suites.

For step-by-step bootstrap, apply, and teardown instructions, see [Deploy to AWS](../docs/how-to/deploy-to-aws.md).
For inputs, outputs, costs, and GitHub Actions workflow specs, see [Infrastructure Reference](../docs/reference/infrastructure.md).
