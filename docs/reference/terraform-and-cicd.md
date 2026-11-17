# Terraform and CI/CD Reference

CMAP infrastructure is managed with **standard Terraform** (`>= 1.15`; `.terraform-version` pins `1.15.6`; GitHub Actions uses `1.15.0`) and automated through four GitHub Actions workflows using OpenID Connect (OIDC).

---

## 1. Terraform CLI Reference

### One-Time Bootstrap (`deploy/bootstrap/`)

Creates the S3 state bucket (`cmap-terraform-state`), DynamoDB lock table (`cmap-terraform-locks`), GitHub OIDC provider, and IAM role (`cmap-github-actions-deploy-role`).

```bash
cd deploy/bootstrap
terraform init
terraform plan -out=bootstrap.tfplan
terraform apply bootstrap.tfplan
```

### Local Docker Environment (`deploy/local/`)

Uses the Terraform Docker provider with local state (`terraform.tfstate`).

```bash
cp deploy/local/terraform.tfvars.example deploy/local/terraform.tfvars
# Set mssql_sa_password and jwt_secret in deploy/local/terraform.tfvars

cd deploy/local
terraform init
terraform plan
terraform apply -auto-approve

# Tear down
terraform destroy -auto-approve
```

### AWS `dev` and `prod` Environments (`deploy/environments/<env>/`)

Remote state is stored in S3 (`cmap-terraform-state`, keys `environments/dev/terraform.tfstate` and `environments/prod/terraform.tfstate`) with DynamoDB locking (`cmap-terraform-locks`).

```bash
cd deploy/environments/dev   # or deploy/environments/prod
terraform init
terraform fmt -check -recursive ../../modules
terraform fmt -check
terraform plan
```

### Module Unit Tests (`deploy/modules/`)

Both `networking` and `compute` include native `.tftest.hcl` test suites:

```bash
terraform -chdir=deploy/modules/networking init -backend=false
terraform -chdir=deploy/modules/networking test

terraform -chdir=deploy/modules/compute init -backend=false
terraform -chdir=deploy/modules/compute test
```

---

## 2. Terraform Inputs and Outputs

### `deploy/bootstrap/`

| Input Variable | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `aws_region` | `string` | `"us-west-2"` | AWS region for bootstrap resources. |
| `github_repository` | `string` | `"pnwairfire/cmap-stack"` | Repository (`owner/repo`) for OIDC trust policy. |
| `github_org` | `string` | `"pnwairfire"` | GitHub organization name for OIDC subject claim. |
| `github_org_id` | `string` | `"11236785"` | Immutable GitHub organization ID for OIDC subject claim. |
| `github_repo` | `string` | `"cmap-stack"` | GitHub repository name for OIDC subject claim. |
| `github_repo_id` | `string` | `"1263170154"` | Immutable GitHub repository ID for OIDC subject claim. |
| `lock_table_name` | `string` | `"cmap-terraform-locks"` | DynamoDB state lock table name. |
| `state_bucket_name` | `string` | `"cmap-terraform-state"` | S3 state bucket name. |

| Output | Description |
| :--- | :--- |
| `github_actions_role_arn` | ARN of `cmap-github-actions-deploy-role` for the `AWS_ROLE_ARN` GitHub secret. |

### `deploy/modules/networking/`

| Input Variable | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `aws_region` | `string` | *(required)* | AWS region. |
| `aws_vpc_cidr` | `string` | *(required)* | VPC CIDR block. |
| `environment` | `string` | *(required)* | Environment name (`dev` or `prod`). |
| `create_private_subnets` | `bool` | `false` | Create private subnets and private route table. |
| `create_vpc_endpoints` | `bool` | `false` | Create `ecr.api`, `ecr.dkr`, `s3`, `logs`, and `secretsmanager` VPC endpoints. |
| `enable_alb` | `bool` | `true` | Create ALB security group and ALB ingress rules on ECS SG. |

| Output | Description |
| :--- | :--- |
| `vpc_id` | VPC ID. |
| `public_subnets` | List of public subnet IDs. |
| `private_subnets` | List of private subnet IDs (empty when `create_private_subnets = false`). |
| `alb_sg_id` | ALB security group ID (empty when `enable_alb = false`). |
| `ecs_sg_id` | ECS tasks security group ID. |

### `deploy/modules/compute/`

| Input Variable | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `aws_region` | `string` | *(required)* | AWS region. |
| `environment` | `string` | *(required)* | Environment name (`dev` or `prod`). |
| `vpc_id` | `string` | *(required)* | VPC ID. |
| `public_subnets` | `list(string)` | *(required)* | Public subnet IDs. |
| `ecs_sg_id` | `string` | *(required)* | ECS tasks security group ID. |
| `enable_web_stack` | `bool` | `true` | Deploy ALB, API, and frontend ECS services (`false` in `prod`). |
| `alb_sg_id` | `string` | `""` | ALB security group ID (required when `enable_web_stack = true`). |
| `private_subnets` | `list(string)` | `[]` | Private subnet IDs. |
| `mssql_sa_password` | `string` (sensitive) | `""` | SQL Server `sa` password for `dev` container. |
| `jwt_secret` | `string` (sensitive) | `""` | JWT secret for API service (`enable_web_stack = true`). |
| `aws_db_username` | `string` | `"dbadmin"` | RDS SQL Server admin username (`prod`). |
| `aws_db_password` | `string` (sensitive) | `""` | RDS SQL Server admin password (`prod`). |
| `rds_storage_encrypted` | `bool` | `true` | Enable KMS encryption for RDS, Performance Insights, and DB secret. |
| `uw_allowed_cidrs` | `list(string)` | `[]` | CIDR blocks allowed to reach `prod` RDS on port `1433`. |
| `alert_email` | `string` | `""` | Optional email for CloudWatch SNS alerts and AWS Budget notifications. |
| `ingest_image_tag` | `string` | `"latest"` | Image tag for `cmap-ingest` / `cmap-ingest-dev` task definition. |

| Output | Description |
| :--- | :--- |
| `alb_dns_name` | ALB DNS name (empty when `enable_web_stack = false`). |
| `ecs_cluster_name` | ECS cluster name. |
| `ingest_ecr_url` | ECR repository URL for the ingest image. |
| `ingest_task_definition_arn` | ARN of the ingest ECS task definition. |
| `rds_endpoint` | RDS SQL Server endpoint (`prod` only). |
| `sns_alerts_topic_arn` | SNS alerts topic ARN (`prod` only). |

### Environment Root Modules (`dev` and `prod`)

- **`deploy/environments/dev/`**:
  - **Inputs**: `aws_region` (`"us-west-2"`), `aws_vpc_cidr` (`"10.0.0.0/16"`), `jwt_secret` (sensitive), `mssql_sa_password` (sensitive), `skip_aws_checks` (`false`).
  - **Outputs**: `dev_alb_dns_name`, `dev_ingest_ecr_url`.
- **`deploy/environments/prod/`**:
  - **Inputs**: `aws_region` (`"us-west-2"`), `aws_vpc_cidr` (`"10.0.0.0/16"`), `aws_db_username` (`"dbadmin"`), `aws_db_password` (sensitive), `uw_allowed_cidrs` (`[]`), `alert_email` (`""`), `ingest_image_tag` (`"latest"`), `skip_aws_checks` (`false`).
  - **Outputs**: `ecs_cluster_name`, `ingest_task_definition_arn`, `private_subnets`, `public_subnets`, `ecs_sg_id`, `prod_ingest_ecr_url`, `rds_endpoint`, `sns_alerts_topic_arn`.

---

## 3. GitHub Actions Workflows Reference

All four workflows authenticate to AWS via OIDC (`aws-actions/configure-aws-credentials@v4` with `audience: sts.amazonaws.com` and `aws-region: us-west-2`), requiring `permissions: id-token: write` and `contents: read`.

### Workflow Summary

| Workflow | File | Triggers | Purpose |
| :--- | :--- | :--- | :--- |
| **Terraform CI** | `.github/workflows/terraform-ci.yml` | `pull_request` to `main` touching `deploy/**` | Runs `terraform fmt -check`, module unit tests, and `terraform plan` for `[dev, prod]`; posts `dev` plan as PR comment (`pull-requests: write`). |
| **Terraform CD** | `.github/workflows/terraform-cd.yml` | `push` to `main` or `v*` tags touching `deploy/**`; `workflow_dispatch` | Applies `dev` on `main` push (or `workflow_dispatch` non-tag ref) and `prod` on `v*` tag push. |
| **Terraform Destroy** | `.github/workflows/terraform-destroy.yml` | `workflow_dispatch` | Runs `terraform destroy -auto-approve` for the selected environment (`dev` or `prod`). |
| **Ingest Image & DB Task Runner** | `.github/workflows/ingest-build-and-run.yml` | `push` to `main` touching `DBIngest/**` or `DB/**`; `workflow_dispatch` | Runs `ruff` and `ty` via `uv`, builds/pushes `DBIngest/Dockerfile` to ECR tagged with `github.sha`, and optionally runs an ECS `FARGATE_SPOT` task. |

### `workflow_dispatch` Inputs

#### `.github/workflows/terraform-destroy.yml`

| Input | Type | Required | Default | Options |
| :--- | :--- | :--- | :--- | :--- |
| `environment` | `choice` | Yes | `dev` | `dev`, `prod` |

#### `.github/workflows/ingest-build-and-run.yml`

| Input | Type | Required | Default | Options |
| :--- | :--- | :--- | :--- | :--- |
| `environment` | `choice` | Yes | `prod` | `prod`, `dev` |
| `action` | `choice` | Yes | `build-only` | `build-only`, `init-db`, `ingest-airnow-2025`, `ingest-airnow-all` |

Action commands executed in ECS `RunTask` (when `action != build-only`):
- `init-db`: `uv run --no-dev python init_db.py`
- `ingest-airnow-2025`: `uv run --no-dev python ingest_airnow.py --years 2025`
- `ingest-airnow-all`: `uv run --no-dev python ingest_airnow.py`

### GitHub Secrets and Repository Variables

| Name | Kind | Used By | Purpose |
| :--- | :--- | :--- | :--- |
| `AWS_ROLE_ARN` | Secret | All 4 workflows | IAM role ARN (`cmap-github-actions-deploy-role`) assumed via OIDC. |
| `DEV_MSSQL_SA_PASSWORD` | Secret | `terraform-ci`, `terraform-cd`, `terraform-destroy` | Maps to `TF_VAR_mssql_sa_password`. |
| `JWT_SECRET` | Secret | `terraform-ci`, `terraform-cd`, `terraform-destroy` | Maps to `TF_VAR_jwt_secret`. |
| `PROD_DB_PASSWORD` | Secret | `terraform-ci`, `terraform-cd`, `terraform-destroy` | Maps to `TF_VAR_aws_db_password`. |
| `UW_READER_PASSWORD` | Secret | `ingest-build-and-run` | Injected as container override env var during `RunTask`. |
| `UW_ALLOWED_CIDRS` | Variable | `terraform-ci`, `terraform-cd` | Maps to `TF_VAR_uw_allowed_cidrs` (defaults to `[]`). |
| `ALERT_EMAIL` | Variable | `terraform-ci`, `terraform-cd` | Maps to `TF_VAR_alert_email` (defaults to `""`). |
