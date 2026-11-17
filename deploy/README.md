# CMAP Terraform Deployment Guide

This directory contains all Terraform configurations for running CMAP locally with Docker and deploying CMAP infrastructure to AWS (`us-west-2`). Configurations target Terraform `>= 1.15` (pinned to `1.15.6` in `.terraform-version`; GitHub Actions runs `1.15.0`).

---

## Directory Layout

```text
deploy/
├── .terraform-version          # Pinned Terraform CLI version (1.15.6)
├── bootstrap/                  # One-time AWS S3 state bucket, DynamoDB lock table, and GitHub OIDC role
│   └── ecr_target_setup.sh     # Helper script for ECR repository setup
├── local/                      # Local Docker provider Terraform configuration
│   ├── main.tf                 # Docker network (cmap_network) and volume (mssql_data)
│   ├── db.tf                   # Local MSSQL container
│   ├── api.tf                  # Local cmap-node-api container
│   ├── frontend.tf             # Local cmap-react container
│   └── terraform.tfvars.example
├── environments/
│   ├── dev/                    # AWS dev environment (S3 key: environments/dev/terraform.tfstate)
│   └── prod/                   # AWS prod environment (S3 key: environments/prod/terraform.tfstate)
└── modules/
    ├── networking/             # VPC, public/private subnets, IGW, security groups, optional ALB, tests/
    └── compute/                # ECS cluster, ECR repos, task definitions, RDS MSSQL (prod), CloudWatch/SNS, tests/
```

---

## Environment Comparison

| Environment | Directory | Target Platform | State Backend | Web Stack (`api` + `frontend`) | Database & Ingestion |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Local** | `local/` | Local Docker Daemon | Local `terraform.tfstate` | Enabled (Docker containers) | MSSQL container (`1433`); local host Python `DBIngest` |
| **AWS Dev** | `environments/dev/` | AWS ECS / Fargate Spot | S3 (`cmap-terraform-state`) | Enabled (`enable_web_stack = true`, public subnets + ALB) | MSSQL container (`db.cmap.local`) + `cmap-ingest-dev` ECR |
| **AWS Prod** | `environments/prod/` | AWS RDS + ECS Fargate | S3 (`cmap-terraform-state`) | **Disabled** (`enable_web_stack = false`, `enable_alb = false`) | Amazon RDS for SQL Server (public subnets, SG-restricted, TLS + KMS) + `cmap-ingest` ECR/ECS task runner |

---

## Quick CLI Workflows

### 1. One-Time AWS Bootstrap

Run `bootstrap/` once per AWS account to create the `cmap-terraform-state` S3 bucket, `cmap-terraform-locks` DynamoDB table, and the `cmap-github-actions-deploy-role` OIDC role:

```bash
cd deploy/bootstrap
terraform init
terraform plan -out=bootstrap.tfplan
terraform apply bootstrap.tfplan
```

For full details and required GitHub secrets/variables, see [Bootstrap AWS Infrastructure](../docs/how-to/bootstrap-aws.md).

### 2. Local Docker Environment

```bash
cp deploy/local/terraform.tfvars.example deploy/local/terraform.tfvars
# Edit deploy/local/terraform.tfvars to set mssql_sa_password and jwt_secret

cd deploy/local
terraform init
terraform plan
terraform apply -auto-approve

# Tear down when finished
terraform destroy -auto-approve
```

### 3. AWS `dev` and `prod` Environments

AWS deployments are normally executed automatically by GitHub Actions:
- Pull requests touching `deploy/**` trigger `.github/workflows/terraform-ci.yml` (`terraform fmt -check`, module unit tests, and `terraform plan` for `dev` and `prod`).
- Pushes to `main` touching `deploy/**` deploy to `dev` via `.github/workflows/terraform-cd.yml`.
- Version tags (`v*`) touching `deploy/**` deploy to `prod` via `.github/workflows/terraform-cd.yml`.
- Manual teardown is available via `.github/workflows/terraform-destroy.yml`.

To run `plan` locally against `dev` or `prod`:

```bash
cd deploy/environments/dev   # or deploy/environments/prod
terraform init
terraform plan
```

---

## Related Documentation

- [How-To: Bootstrap AWS Infrastructure](../docs/how-to/bootstrap-aws.md)
- [How-To: Deploy Environments](../docs/how-to/deploy-environments.md)
- [Reference: Terraform and CI/CD](../docs/reference/terraform-and-cicd.md)
