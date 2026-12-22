# Terraform and CI/CD Reference

CMAP infrastructure is managed with **standard Terraform** (`>= 1.15`; `.terraform-version` pins `1.15.6`; GitHub Actions uses `1.15.0`) and automated through five GitHub Actions workflows running on UW AWS CodeBuild runners with OpenID Connect (OIDC).

---

## 1. Terraform CLI Reference

### One-Time Bootstrap (`deploy/bootstrap/`)

Creates the hardened S3 state bucket (`cmap-terraform-state`, with `AES256` + S3 Bucket Keys, `DenyInsecureTransport` policy, multipart upload cleanup, and native S3 lockfiles), GitHub OIDC provider, and IAM role (`cmap-github-actions-deploy-role`).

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

Remote state is stored in S3 (`cmap-terraform-state`, keys `environments/dev/terraform.tfstate` and `environments/prod/terraform.tfstate`) with server-side encryption (`encrypt = true`) and native S3 state locking (`use_lockfile = true`).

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
| `enable_mcp_server` | `bool` | `false` | Open ALB HTTPS (`443`) and ECS MCP (`3001`) security group rules. |
| `mcp_allowed_cidrs` | `list(string)` | `["0.0.0.0/0"]` | CIDR blocks allowed to reach the MCP ALB on ports `80`/`443`. |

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
| `enable_mcp_server` | `bool` | `false` | Deploy `cmap-mcp` ECR repo, Secrets Manager/KMS, Route 53/Cloudflare/ACM, HTTPS ALB, and ECS Fargate Spot service (`true` in `prod`). |
| `alb_sg_id` | `string` | `""` | ALB security group ID (required when `enable_web_stack = true` or `enable_mcp_server = true`). |
| `private_subnets` | `list(string)` | `[]` | Private subnet IDs. |
| `mssql_sa_password` | `string` (sensitive) | `""` | SQL Server `sa` password for `dev` container. |
| `jwt_secret` | `string` (sensitive) | `""` | JWT secret for API service (`enable_web_stack = true`). |
| `aws_db_username` | `string` | `"dbadmin"` | RDS SQL Server admin username (`prod`). |
| `aws_db_password` | `string` (sensitive) | `""` | RDS SQL Server admin password (`prod`). |
| `rds_storage_encrypted` | `bool` | `true` | Enable KMS encryption for RDS, Performance Insights, and DB secret. |
| `uw_allowed_cidrs` | `list(string)` | `[]` | CIDR blocks allowed to reach `prod` RDS on port `1433`. |
| `alert_email` | `string` | `""` | Optional email for CloudWatch SNS alerts and AWS Budget notifications. |
| `ingest_image_tag` | `string` | `"latest"` | Image tag for `cmap-ingest` / `cmap-ingest-dev` task definition. |
| `ingest_extra_s3_bucket_arns` | `list(string)` | `["arn:aws:s3:::noaa-goes16", "arn:aws:s3:::noaa-goes18", "arn:aws:s3:::noaa-hrrr-bdp-pds"]` | Additional S3 bucket ARNs readable by `ecs_task_role` in `prod`. |
| `cloudflare_zone_id` | `string` | `""` | Optional Cloudflare Zone ID for `airfire.org` NS delegation of `mcp_zone_name`. |
| `mcp_zone_name` | `string` | `"mcp.airfire.org"` | Secondary-apex Route 53 hosted zone for AirFire MCP servers. |
| `mcp_subdomain` | `string` | `"cmap"` | Subdomain under `mcp_zone_name` (`cmap.mcp.airfire.org`). |
| `mcp_image_tag` | `string` | `"latest"` | Container image tag for `cmap-mcp` ECR repository. |
| `mcp_cpu` | `number` | `256` | Fargate CPU units for `cmap-mcp` task. |
| `mcp_memory` | `number` | `512` | Fargate memory (MiB) for `cmap-mcp` task. |
| `mcp_desired_count` | `number` | `1` | Desired running `cmap-mcp` ECS tasks. |

| Output | Description |
| :--- | :--- |
| `alb_dns_name` | ALB DNS name (empty when `enable_web_stack = false`). |
| `ecs_cluster_name` | ECS cluster name. |
| `ingest_ecr_url` | ECR repository URL for the ingest image. |
| `ingest_s3_bucket` | S3 staging bucket name for ingestion datasets (`prod` only). |
| `ingest_task_definition_arn` | ARN of the ingest ECS task definition. |
| `rds_endpoint` | RDS SQL Server endpoint (`prod` only). |
| `sns_alerts_topic_arn` | SNS alerts topic ARN (`prod` only). |
| `mcp_url` | HTTPS endpoint URL for `cmap-mcp` (empty when `enable_mcp_server = false`). |
| `mcp_ecr_url` | ECR repository URL for `cmap-mcp`. |
| `mcp_secrets_arn` | Secrets Manager ARN for `cmap-mcp` credentials. |
| `mcp_name_servers` | Route 53 NS records for delegating `mcp_zone_name` from Cloudflare. |
| `mcp_service_name` | ECS service name for `cmap-mcp`. |

### Environment Root Modules (`dev` and `prod`)

- **`deploy/environments/dev/`**:
  - **Inputs**: `aws_region` (`"us-west-2"`), `cloudflare_api_token` (`""`, sensitive), `jwt_secret` (sensitive), `mssql_sa_password` (sensitive), `skip_aws_checks` (`false`). *(Shares `prod`'s `cmap-vpc` via `terraform_remote_state.prod`; no `aws_vpc_cidr` input.)*
  - **Outputs**: `dev_alb_dns_name`, `dev_ingest_ecr_url`.
- **`deploy/environments/prod/`**:
  - **Inputs**: `aws_region` (`"us-west-2"`), `aws_vpc_cidr` (`"10.0.0.0/16"`), `aws_db_username` (`"dbadmin"`), `aws_db_password` (sensitive), `uw_allowed_cidrs` (`[]`), `alert_email` (`""`), `ingest_image_tag` (`"latest"`), `enable_mcp_server` (`true`), `cloudflare_api_token` (`""`, sensitive), `cloudflare_zone_id`, `mcp_zone_name` (`"mcp.airfire.org"`), `mcp_subdomain` (`"cmap"`), `mcp_allowed_cidrs` (`["0.0.0.0/0"]`), `mcp_image_tag` (`"latest"`), `skip_aws_checks` (`false`).
  - **Outputs**: `ecs_cluster_name`, `ingest_task_definition_arn`, `vpc_id`, `private_subnets`, `public_subnets`, `ecs_sg_id`, `prod_ingest_ecr_url`, `ingest_s3_bucket`, `rds_endpoint`, `sns_alerts_topic_arn`, `mcp_url`, `mcp_ecr_url`, `mcp_secrets_arn`, `mcp_name_servers`.

---

## 3. GitHub Actions Workflows Reference

All five workflows run on UW AWS CodeBuild GitHub runners (`codebuild-pnwairfire-uw-gh-runner-${{ github.run_id }}-${{ github.run_attempt }}`) and authenticate to AWS via OIDC (`aws-actions/configure-aws-credentials@v4` with `audience: sts.amazonaws.com` and `aws-region: us-west-2`), requiring `permissions: id-token: write` and `contents: read`.

### Workflow Summary

| Workflow | File | Triggers | Purpose |
| :--- | :--- | :--- | :--- |
| **Terraform CI** | `.github/workflows/terraform-ci.yml` | `pull_request` to `main` touching `deploy/**` | Runs `terraform fmt -check`, module unit tests (`networking`, `compute`), and `terraform plan -no-color` for `[dev, prod]`. |
| **Terraform CD** | `.github/workflows/terraform-cd.yml` | `push` of `v*` tags touching `deploy/**`; `workflow_dispatch` | Applies `prod` on `v*` tag push, or applies selected `environment` (`dev` or `prod`) on manual `workflow_dispatch`. |
| **Terraform Destroy** | `.github/workflows/terraform-destroy.yml` | `schedule` (`cron: "0 7 * * *"`, nightly `dev` auto-destroy at 07:00 UTC); `workflow_dispatch` | Destroys `dev` nightly (skipping if state is empty) or manually destroys selected `environment` (`dev` or `prod`). |
| **Ingest Image & DB Task Runner** | `.github/workflows/ingest-build-and-run.yml` | `push` to `main` touching `DBIngest/**` or `DB/**`; `workflow_dispatch` | Runs `ruff`, `ty`, and `pytest tests/test_polygons.py` via `uv`, builds/pushes `DBIngest/Dockerfile` to ECR tagged with `github.sha`, and optionally runs an ECS `FARGATE_SPOT` task. |
| **MCP Server CI/CD** | `.github/workflows/mcp-ci-cd.yml` | `pull_request` / `push` to `main` or `v*` tags touching `cmap-mcp/**`; `workflow_dispatch` | Runs Node 22 `npm ci`, `npm run typecheck`, `npm test`; builds/pushes immutable `cmap-mcp:<sha>` to ECR on non-PR runs; rolls `cmap-mcp-service` in `prod` and smoke-checks `https://<MCP_HOST>/health` on `v*` tags or `workflow_dispatch` (`deploy_prod: true`). |

### `workflow_dispatch` Inputs

#### `.github/workflows/terraform-cd.yml`

| Input | Type | Required | Default | Options |
| :--- | :--- | :--- | :--- | :--- |
| `environment` | `choice` | Yes | `dev` | `dev`, `prod` |

#### `.github/workflows/terraform-destroy.yml`

| Input | Type | Required | Default | Options |
| :--- | :--- | :--- | :--- | :--- |
| `environment` | `choice` | Yes | `dev` | `dev`, `prod` |

#### `.github/workflows/ingest-build-and-run.yml`

| Input | Type | Required | Default | Options |
| :--- | :--- | :--- | :--- | :--- |
| `environment` | `choice` | Yes | `prod` | `prod`, `dev` |
| `action` | `choice` | Yes | `build-only` | `build-only`, `init-db`, `ingest-airnow-2025`, `ingest-airnow-all`, `ingest-fire-perimeters`, `ingest-hms-smoke` |

Action commands executed in ECS `RunTask` (when `action != build-only`):
- `init-db`: `uv run --no-dev python init_db.py`
- `ingest-airnow-2025`: `uv run --no-dev python ingest_airnow.py --years 2025`
- `ingest-airnow-all`: `uv run --no-dev python ingest_airnow.py`
- `ingest-fire-perimeters`: `uv run --no-dev python ingest_fire_perimeters.py`
- `ingest-hms-smoke`: `uv run --no-dev python ingest_hms_smoke.py`

#### `.github/workflows/mcp-ci-cd.yml`

| Input | Type | Required | Default | Options |
| :--- | :--- | :--- | :--- | :--- |
| `deploy_prod` | `boolean` | Yes | `true` | `true`, `false` |

### GitHub Secrets and Repository Variables

| Name | Kind | Used By | Purpose |
| :--- | :--- | :--- | :--- |
| `AWS_ROLE_ARN` | Secret | All 5 workflows | IAM role ARN (`cmap-github-actions-deploy-role`) assumed via OIDC. |
| `DEV_MSSQL_SA_PASSWORD` | Secret | `terraform-ci`, `terraform-cd`, `terraform-destroy` | Maps to `TF_VAR_mssql_sa_password`. |
| `JWT_SECRET` | Secret | `terraform-ci`, `terraform-cd`, `terraform-destroy` | Maps to `TF_VAR_jwt_secret`. |
| `PROD_DB_PASSWORD` | Secret | `terraform-ci`, `terraform-cd`, `terraform-destroy` | Maps to `TF_VAR_aws_db_password`. |
| `UW_READER_PASSWORD` | Secret | `ingest-build-and-run` | Injected as container override env var during `RunTask`. |
| `CLOUDFLARE_API_TOKEN` | Secret | `terraform-ci`, `terraform-cd`, `terraform-destroy` | Maps to `TF_VAR_cloudflare_api_token` for Cloudflare NS delegation of `mcp.airfire.org`. |
| `UW_ALLOWED_CIDRS` | Variable | `terraform-ci`, `terraform-cd` | Maps to `TF_VAR_uw_allowed_cidrs` (defaults to `[]`). |
| `ALERT_EMAIL` | Variable | `terraform-ci`, `terraform-cd` | Maps to `TF_VAR_alert_email` (defaults to `""`). |
| `CLOUDFLARE_ZONE_ID` | Variable | `terraform-ci`, `terraform-cd` | Maps to `TF_VAR_cloudflare_zone_id`. |
| `MCP_ZONE_NAME` | Variable | `terraform-ci`, `terraform-cd`, `mcp-ci-cd` | Maps to `TF_VAR_mcp_zone_name` (defaults to `mcp.airfire.org`). |
| `MCP_SUBDOMAIN` | Variable | `terraform-ci`, `terraform-cd`, `mcp-ci-cd` | Maps to `TF_VAR_mcp_subdomain` (defaults to `cmap`). |
| `MCP_ALLOWED_CIDRS` | Variable | `terraform-ci`, `terraform-cd` | Maps to `TF_VAR_mcp_allowed_cidrs` (defaults to `["0.0.0.0/0"]`). |
| `MCP_IMAGE_TAG` | Variable | `terraform-cd` | Maps to `TF_VAR_mcp_image_tag` (defaults to `latest`). |
