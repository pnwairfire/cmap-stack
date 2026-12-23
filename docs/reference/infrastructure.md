# Infrastructure, Costs, and CI/CD Reference

Single source of truth for `cmap-stack` AWS resources (`us-west-2`), cost estimates, Terraform inputs/outputs (`>= 1.15`, pinned `1.15.6` locally / `1.15.0` in Actions), and GitHub Actions workflows.

For step-by-step bootstrap, deployment, and recovery procedures, see [Deploy to AWS](../how-to/deploy-to-aws.md).

## Environment Summary (`dev` vs. `prod`)

| Component | Development (`deploy/environments/dev/`) | Production (`deploy/environments/prod/`) |
| :--- | :--- | :--- |
| Scope | Full web stack (`db`, `api`, `frontend`, `ingest`) | Data node + MCP (`RDS`, `ingest`, S3 staging, `cmap-mcp`; `enable_web_stack = false`) |
| VPC & Subnets | Shares `prod`'s `cmap-vpc` (`10.0.0.0/16`) public subnets via remote state | `cmap-vpc` (`10.0.0.0/16`): 2 public (`10.0.1.0/24`, `10.0.2.0/24`) + 2 private (`10.0.11.0/24`, `10.0.12.0/24`) |
| NAT / VPC Endpoints | None | None (`create_vpc_endpoints = false`; optional in networking module) |
| Load Balancer & URL | `cmap-dev-alb` (HTTP `80` + HTTPS `443`, `https://cmap.dev.airfire.org`) | `cmap-mcp-alb` (HTTPS `443` TLS 1.3/1.2 + `80->443` redirect, deletion protection, `https://cmap.mcp.airfire.org`) |
| Database | Containerized MSSQL (`mcr.microsoft.com/mssql/server:2017-latest`, `1024` CPU / `4096` MB, `MSSQL_MEMORY_LIMIT_MB=3072`) on Fargate + encrypted EFS (`cmap-dev-mssql-efs`) | Amazon RDS SQL Server Web (`sqlserver-web` `15.00.4073.23.v1`, `db.t3.medium`), `20–100 GB` `gp3`, KMS `alias/cmap-prod-rds`, `rds.force_ssl = 1`, 30-day backups, deletion protection |
| Service Discovery | Cloud Map `cmap.local` (`db.cmap.local`) | Direct RDS endpoint (`publicly_accessible = true`, SG restricted to `cmap-ecs-tasks-sg` + `uw_allowed_cidrs`) |
| Secrets | Container env vars (`mssql_sa_password`, `jwt_secret`) | Secrets Manager: `cmap-prod-db-password` (RDS KMS) and `cmap-mcp/prod/credentials` (`alias/cmap-mcp-secrets`) |
| Compute & Capacity | `cmap-dev-ecs-cluster`; `db`/`api`/`frontend` on `FARGATE`, `cmap-ingest-dev` on `FARGATE_SPOT` | `cmap-ecs-cluster`; `cmap-mcp-service` (`256` CPU / `512` MB) and `cmap-ingest` (`512` CPU / `2048` MB) on `FARGATE_SPOT` |
| S3 Staging | None | `cmap-prod-ingest-*` (`AES256`, versioned, public access blocked, 30d noncurrent expiry); task role also reads public NOAA Open Data buckets |
| Logs & Alerts | `/ecs/cmap-dev` (7d retention); Container Insights disabled | `/ecs/cmap`, `/ecs/cmap-mcp` (30d retention); Container Insights disabled; RDS Enhanced Monitoring (60s), Performance Insights, 3 CloudWatch alarms, SNS `cmap-prod-db-alerts`, `$150/mo` AWS Budget |

### ECR Repositories

| Repository | Env | Tag Mutability | Encryption | `force_delete` | Lifecycle Policy |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `cmap-api-dev`, `cmap-frontend-dev` | `dev` | `MUTABLE` | `AES256` | `true` | None |
| `cmap-ingest-dev` | `dev` | `MUTABLE` | `AES256` | `true` | Expire untagged > 7d; keep last 10 |
| `cmap-ingest` | `prod` | `IMMUTABLE` | `AES256` | `false` | Expire untagged > 7d; keep last 10 |
| `cmap-mcp` | `prod` | `IMMUTABLE` | `KMS` | `false` | Keep last 10 images |

### Production Alarms and Budget

- `cmap-prod-rds-free-storage-low`: `FreeStorageSpace < 3 GB` (2 × 300s) → SNS `cmap-prod-db-alerts`
- `cmap-prod-rds-cpu-high`: `CPUUtilization > 80%` (3 × 300s) → SNS `cmap-prod-db-alerts`
- `cmap-prod-rds-connections-high`: `DatabaseConnections > 100` (2 × 300s) → SNS `cmap-prod-db-alerts`
- `cmap-prod-monthly-budget`: `$150/mo` limit, emails `var.alert_email` at 80% forecasted spend

## Estimated Costs

- **Local (`docker-compose.yml` or `deploy/local/`):** `$0.00/mo`.
- **AWS `dev` (on-demand baseline, `us-west-2`):** `~$0.111/hr` (`~$81/mo` if left running 24/7; `~$4.40/mo` at 40 hrs/mo).
  - Fargate tasks: `db` `$21.26/mo`, `api` `$9.01/mo`, `frontend` `$9.01/mo` (services currently set `launch_type = "FARGATE"` on-demand)
  - ALB `$16.43/mo`, 5 public IPv4s `$18.25/mo`, EFS (~20 GB) `$6.00/mo`, Cloud Map + logs `~$1.08/mo`
- **AWS `prod` (monthly baseline under `$150/mo` budget):**
  - RDS SQL Server Web `db.t3.medium` (Single-AZ, license-included): `~$121.18/mo` (`$0.166/hr`)
  - RDS `gp3` storage (20–100 GB): `~$2.30–$11.50/mo` (`$0.115/GB-mo`)
  - KMS (2 CMKs) + Secrets Manager (2 secrets) + Route 53 (`mcp.airfire.org`): `~$3.30/mo`
  - `cmap-mcp` (`cmap-mcp-alb` + `FARGATE_SPOT` 256/512 + public IPv4) and on-demand `FARGATE_SPOT` ingest + S3 staging: variable, pennies per ingest run; ALB + Spot MCP adds `~$20–$25/mo` when `enable_mcp_server = true`

## Terraform Inputs and Outputs

### `deploy/bootstrap/`

- **Inputs:** `aws_region` (`"us-west-2"`), `state_bucket_name` (`"cmap-terraform-state"`), `github_repository` (`"pnwairfire/cmap-stack"`), `github_org` (`"pnwairfire"`), `github_org_id` (`"11236785"`), `github_repo` (`"cmap-stack"`), `github_repo_id` (`"1263170154"`).
- **Output:** `github_actions_role_arn`.

### `deploy/modules/networking/`

| Input | Type | Default | Notes |
| :--- | :--- | :--- | :--- |
| `aws_region`, `aws_vpc_cidr`, `environment` | `string` | *(required)* | Core VPC settings (`dev` or `prod`). |
| `create_private_subnets` | `bool` | `false` | Create private subnets and route table (`true` in `prod`). |
| `create_vpc_endpoints` | `bool` | `false` | Optional `ecr.api`, `ecr.dkr`, `s3`, `logs`, `secretsmanager` endpoints. |
| `enable_alb` | `bool` | `true` | Create ALB SG and ECS ingress rules for web stack. |
| `enable_mcp_server` | `bool` | `false` | Open ALB `80`/`443` and ECS `3001` rules for `cmap-mcp`. |
| `mcp_allowed_cidrs` | `list(string)` | `["0.0.0.0/0"]` | Allowed CIDRs for MCP ALB. |

Outputs: `vpc_id`, `public_subnets`, `private_subnets`, `alb_sg_id`, `ecs_sg_id`.

### `deploy/modules/compute/`

| Input | Type | Default | Notes |
| :--- | :--- | :--- | :--- |
| `aws_region`, `environment`, `vpc_id`, `ecs_sg_id` | `string` | *(required)* | Core compute context. |
| `public_subnets` / `private_subnets` | `list(string)` | *(required)* / `[]` | Target subnets. |
| `enable_web_stack` | `bool` | `true` | Deploy ALB + `api` + `frontend` (`false` in `prod`). |
| `enable_mcp_server` | `bool` | `false` | Deploy `cmap-mcp` ECR, Secrets/KMS, Route 53/ACM, ALB, ECS service (`true` in `prod`). |
| `alb_sg_id` | `string` | `""` | Required when `enable_web_stack` or `enable_mcp_server` is `true`. |
| `mssql_sa_password`, `jwt_secret` | `string` (sensitive) | `""` | Used by `dev` web stack. |
| `aws_db_username` / `aws_db_password` | `string` (sensitive) | `"dbadmin"` / `""` | `prod` RDS admin credentials. |
| `rds_storage_encrypted` | `bool` | `true` | KMS encryption for RDS, Performance Insights, and DB secret. |
| `uw_allowed_cidrs` | `list(string)` | `[]` | CIDRs allowed to reach `prod` RDS on `:1433`. |
| `alert_email` | `string` | `""` | Email for SNS RDS alarms and `$150/mo` budget alerts. |
| `ingest_image_tag` / `ingest_extra_s3_bucket_arns` | `string` / `list(string)` | `"latest"` / NOAA GOES+HRRR | Ingest task image and extra readable S3 buckets. |
| `web_zone_name` / `web_subdomain` | `string` | `"dev.airfire.org"` / `"cmap"` | HTTPS DNS for `dev` web UI (`cmap.dev.airfire.org`). |
| `cloudflare_zone_id`, `mcp_zone_name`, `mcp_subdomain`, `mcp_image_tag`, `mcp_cpu`, `mcp_memory`, `mcp_desired_count` | mixed | `""`, `"mcp.airfire.org"`, `"cmap"`, `"latest"`, `256`, `512`, `1` | `cmap-mcp` DNS delegation and ECS task sizing. |

Outputs: `alb_dns_name`, `web_url`, `ecs_cluster_name`, `ingest_ecr_url`, `ingest_s3_bucket`, `ingest_task_definition_arn`, `rds_endpoint`, `sns_alerts_topic_arn`, `mcp_url`, `mcp_ecr_url`, `mcp_secrets_arn`, `mcp_name_servers`, `mcp_service_name`.

### Environment Root Modules

- **`deploy/environments/dev/`**: Inputs `aws_region`, `cloudflare_api_token`, `jwt_secret`, `mssql_sa_password`, `skip_aws_checks`, `web_zone_name` (`"dev.airfire.org"`), `web_subdomain` (`"cmap"`). Outputs `dev_alb_dns_name`, `dev_web_url`, `dev_ingest_ecr_url`.
- **`deploy/environments/prod/`**: Inputs `aws_region`, `aws_vpc_cidr`, `aws_db_username`, `aws_db_password`, `uw_allowed_cidrs`, `alert_email`, `ingest_image_tag`, `enable_mcp_server`, `cloudflare_api_token`, `cloudflare_zone_id`, `mcp_zone_name`, `mcp_subdomain`, `mcp_allowed_cidrs`, `mcp_image_tag`, `skip_aws_checks`. Outputs `ecs_cluster_name`, `ingest_task_definition_arn`, `vpc_id`, `private_subnets`, `public_subnets`, `ecs_sg_id`, `prod_ingest_ecr_url`, `ingest_s3_bucket`, `rds_endpoint`, `sns_alerts_topic_arn`, `mcp_url`, `mcp_ecr_url`, `mcp_secrets_arn`, `mcp_name_servers`.

## GitHub Actions Workflows

All five workflows run on UW AWS CodeBuild GitHub runners (`codebuild-pnwairfire-uw-gh-runner-*`) using `actions/checkout@v7` and OIDC via `aws-actions/configure-aws-credentials@v6` (`permissions: id-token: write`).

| Workflow | Triggers | Manual Inputs (`workflow_dispatch`) | Purpose |
| :--- | :--- | :--- | :--- |
| `.github/workflows/terraform-ci.yml` | PR to `main` (`deploy/**`) | — | `terraform fmt -check`, module `.tftest.hcl` suites, `terraform plan` (`dev` & `prod`). |
| `.github/workflows/terraform-cd.yml` | `v*` tag (`deploy/**`); `workflow_dispatch` | `environment`: `dev` \| `prod` (default `dev`) | Applies `prod` on `v*` tag or applies selected environment manually. |
| `.github/workflows/terraform-destroy.yml` | `workflow_dispatch` *(daily `07:00 UTC` 5-day TTL `schedule` currently commented out)* | `environment`: `dev` \| `prod` (default `dev`) | Tears down selected environment (skips cleanly if state is empty). |
| `.github/workflows/ingest-build-and-run.yml` | Push to `main` (`DBIngest/**`, `DB/**`); `workflow_dispatch` | `environment`: `prod` \| `dev`; `action`: `build-only` \| `init-db` \| `ingest-airnow-2025` \| `ingest-airnow-all` \| `ingest-fire-perimeters` \| `ingest-hms-smoke` | Runs `ruff`, `ty`, `pytest`, pushes `DBIngest` image to ECR, and optionally launches ECS `FARGATE_SPOT` `RunTask`. |
| `.github/workflows/mcp-ci-cd.yml` | PR / push to `main` or `v*` tag (`cmap-mcp/**`); `workflow_dispatch` | `deploy_prod`: `true` \| `false` (default `true`) | Runs `typecheck` + `test`, pushes immutable `cmap-mcp:<sha>` to ECR, rolls `prod` ECS service, and checks `/health`. |

## GitHub Secrets and Variables

| Name | Kind | Used By | Purpose |
| :--- | :--- | :--- | :--- |
| `AWS_ROLE_ARN` | Secret | All 5 workflows | `cmap-github-actions-deploy-role` ARN for OIDC. |
| `DEV_MSSQL_SA_PASSWORD` | Secret | `terraform-{ci,cd,destroy}` | `TF_VAR_mssql_sa_password` for `dev`. |
| `JWT_SECRET` | Secret | `terraform-{ci,cd,destroy}` | `TF_VAR_jwt_secret` for `dev`. |
| `PROD_DB_PASSWORD` | Secret | `terraform-{ci,cd,destroy}` | `TF_VAR_aws_db_password` for `prod` RDS. |
| `UW_READER_PASSWORD` | Secret | `ingest-build-and-run` | Password for `uw_cmap_reader` login in `init_db.py`. |
| `CLOUDFLARE_API_TOKEN` | Secret | `terraform-{ci,cd,destroy}` | Optional Cloudflare NS delegation for `mcp.airfire.org` / `dev.airfire.org`. |
| `UW_ALLOWED_CIDRS` | Variable | `terraform-{ci,cd}` | JSON list of CIDRs allowed to reach `prod` RDS `:1433` (default `[]`). |
| `ALERT_EMAIL` | Variable | `terraform-{ci,cd}` | Email for SNS RDS alarms and `$150/mo` budget alerts. |
| `CLOUDFLARE_ZONE_ID` | Variable | `terraform-{ci,cd}` | Cloudflare Zone ID for `airfire.org`. |
| `MCP_ZONE_NAME` / `MCP_SUBDOMAIN` | Variable | `terraform-{ci,cd}`, `mcp-ci-cd` | Defaults `mcp.airfire.org` / `cmap` (`cmap.mcp.airfire.org`). |
| `MCP_ALLOWED_CIDRS` | Variable | `terraform-{ci,cd}` | Allowed CIDRs for `cmap-mcp-alb` (default `["0.0.0.0/0"]`). |
| `MCP_IMAGE_TAG` | Variable | `terraform-cd` | Container tag for `cmap-mcp` ECR image (default `latest`). |
