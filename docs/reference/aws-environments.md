# AWS Environments Reference

This document details the AWS infrastructure provisioned for the **Development (`dev`)** and **Production (`prod`)** environments. Both environments are defined with standard Terraform in `deploy/environments/dev/` and `deploy/environments/prod/`, sharing two reusable modules:

- **Networking module**: `deploy/modules/networking/`
- **Compute module**: `deploy/modules/compute/`

---

## High-Level Comparison (`dev` vs. `prod`)

| Architecture Component | Development (`dev`) | Production (`prod`) | Configuration Driver |
| :--- | :--- | :--- | :--- |
| **Deployment Scope** | Full stack (DB + API + Frontend + Ingest) | **DB + Ingest + MCP Server** (RDS + Ingest task runner + S3 staging + HTTPS `cmap-mcp`) | `enable_web_stack = false`, `enable_alb = false`, `enable_mcp_server = true` in `prod`. |
| **AWS Region** | `us-west-2` | `us-west-2` | `var.aws_region` |
| **VPC** | Shared `cmap-vpc` (`10.0.0.0/16`, owned by `prod`) | `cmap-vpc` (`10.0.0.0/16`) | `dev` reads `prod` remote state (`terraform_remote_state.prod`). |
| **Subnets** | Shares `prod` public subnets (`cmap-public-subnet-1`, `2`) | 2 public (`cmap-public-subnet-1`, `2`) + 2 private (`cmap-private-subnet-1`, `2`) | `create_private_subnets = true` in `prod`; `dev` uses `prod` `public_subnets`. |
| **NAT Gateways** | None | None | Omitted to avoid hourly NAT Gateway charges. |
| **VPC Endpoints** | None | None (optional in module) | `create_vpc_endpoints = false` in both `dev` and `prod`. |
| **Application Load Balancer** | Public ALB (`cmap-dev-alb`, HTTP `80`) | `cmap-mcp-alb` (HTTPS `443` + HTTP `80->443` redirect, deletion protection enabled) | `enable_web_stack = false` (no web ALB); `enable_mcp_server = true` in `prod`. |
| **Database Engine** | Containerized MSSQL (`mcr.microsoft.com/mssql/server:2017-latest`) on Fargate | Amazon RDS for SQL Server Web (`sqlserver-web`, `15.00.4073.23.v1`, `db.t3.medium`) | `var.environment` |
| **Database Persistence** | EFS (`cmap-dev-mssql-efs`, encrypted) mounted at `/var/opt/mssql` | RDS `gp3` EBS (20 GB allocated, auto-scaling to 100 GB) | `var.environment` |
| **Service Discovery** | Cloud Map private namespace (`cmap.local`, `db.cmap.local`) | None (direct RDS endpoint) | `var.environment` |
| **ECS Capacity Provider** | Cluster default `FARGATE_SPOT` (note: `db`, `api`, `frontend` services explicitly set `launch_type = "FARGATE"`) | Cluster default `FARGATE`; `cmap-mcp-service` and `ingest-build-and-run.yml` `RunTask` use `FARGATE_SPOT` | `aws_ecs_cluster_capacity_providers.cmap`, `aws_ecs_service.mcp` |
| **Secrets Management** | Plaintext container env vars | AWS Secrets Manager (`cmap-prod-db-password` with RDS KMS; `cmap-mcp/prod/credentials` with MCP KMS) | `var.environment`, `enable_mcp_server` |
| **Encryption & TLS** | EFS encrypted at rest + transit encryption | KMS CMKs (`alias/cmap-prod-rds`, `alias/cmap-mcp-secrets`), RDS `rds.force_ssl = 1`, ACM TLS on `cmap-mcp-alb` | `rds_storage_encrypted = true`, `enable_mcp_server = true` |
| **CloudWatch Log Retention** | 7 days (`/ecs/cmap-dev`) | 30 days (`/ecs/cmap`, `/ecs/cmap-mcp`) | `aws_cloudwatch_log_group.{ecs,mcp}` |
| **Monitoring & Alerts** | Container Insights **disabled** | Container Insights **disabled**; RDS Enhanced Monitoring (60s), Performance Insights, 3 CloudWatch alarms, SNS topic, optional `$150/mo` AWS Budget | `var.environment` |

---

## 1. VPC and Networking (`deploy/modules/networking/`)

### Development (`dev`)

- **VPC & Subnets**: Shares `prod`'s `cmap-vpc` (`10.0.0.0/16`) and its two public subnets (`cmap-public-subnet-1` / `10.0.1.0/24` and `cmap-public-subnet-2` / `10.0.2.0/24`) via `data.terraform_remote_state.prod` and `data.aws_subnet.prod_public` in `deploy/environments/dev/main.tf` (no separate `dev` VPC is provisioned).
- **Security Groups**:
  - `cmap-dev-alb-sg`: Inbound TCP `80` from `0.0.0.0/0`; all outbound allowed.
  - `cmap-dev-ecs-sg`: Inbound TCP `80` and `8080` from `cmap-dev-alb-sg`, plus all self-referencing task-to-task traffic (including MSSQL port `1433`).

### Production (`prod`)

- **VPC**: `cmap-vpc` (`10.0.0.0/16`, DNS hostnames and DNS support enabled).
- **Subnets**:
  - Public: `cmap-public-subnet-1` (`10.0.1.0/24`), `cmap-public-subnet-2` (`10.0.2.0/24`).
  - Private: `cmap-private-subnet-1` (`10.0.11.0/24`), `cmap-private-subnet-2` (`10.0.12.0/24`).
- **Routing**: Internet Gateway (`cmap-igw`) with `cmap-public-rt` for public subnets and `cmap-private-rt` (no IGW route) for private subnets.
- **ALB and Endpoints**: `enable_alb = false` (no web-stack ALB) and `create_vpc_endpoints = false`, while `enable_mcp_server = true` (default) creates `cmap-alb-sg` for the HTTPS MCP ALB (`cmap-mcp-alb`).
  - *Note*: The networking module supports `create_vpc_endpoints = true` to provision five private endpoints (`ecr.api`, `ecr.dkr`, `s3` Gateway, `logs`, `secretsmanager`), which is currently disabled in `prod` because on-demand `cmap-ingest` tasks and `cmap-mcp-service` run in `public_subnets` with `assignPublicIp = ENABLED`.
- **Security Groups**:
  - `cmap-alb-sg` *(when `enable_mcp_server = true`)*: Inbound TCP `80` (HTTP-to-HTTPS redirect) and TCP `443` from `var.mcp_allowed_cidrs`; all outbound allowed.
  - `cmap-ecs-tasks-sg`: Self-referencing task-to-task ingress, inbound TCP `3001` from `cmap-alb-sg` (for `cmap-mcp` Streamable HTTP), and all outbound allowed; no web-stack port `80`/`8080` rules because `enable_alb = false`.

---

## 2. Database Tier (`deploy/modules/compute/`)

### Development (`dev`): Containerized MSSQL + EFS

- **ECS Service & Task**: `cmap-db-service` running `cmap-db-dev` (`mcr.microsoft.com/mssql/server:2017-latest`, `512` CPU / `2048` MB RAM) in `public_subnets` with `assign_public_ip = true`.
- **Persistence**: Encrypted EFS file system (`cmap-dev-mssql-efs`) with mount targets in both public subnets, protected by `cmap-dev-efs-sg` (inbound TCP `2049` from `cmap-dev-ecs-sg`).
- **IAM**: `cmap-dev-ecs-task-role` attaches `cmap-dev-ecs-efs-policy` (`elasticfilesystem:ClientMount`, `ClientWrite`, `ClientRootAccess`).
- **Service Discovery**: Cloud Map private DNS namespace `cmap.local` registering `db.cmap.local` (`A` record, TTL `10`).

### Production (`prod`): Managed RDS for SQL Server Web

- **RDS Instance**: `cmap-db-instance` (`sqlserver-web` `15.00.4073.23.v1`, `db.t3.medium`).
- **Storage**: `20` GB `gp3` allocated, auto-scaling up to `100` GB, encrypted with KMS CMK `alias/cmap-prod-rds`.
- **Subnets & Access**: Placed in `cmap-db-subnet-group` (`public_subnets`) with `publicly_accessible = true` so external UW CMAP API services, `cmap-mcp-service`, and `FARGATE_SPOT` ingest tasks can connect over TLS.
- **Security Group (`cmap-db-sg`)**: Inbound TCP `1433` allowed only from `cmap-ecs-tasks-sg` and `var.uw_allowed_cidrs`.
- **TLS Enforcement**: Parameter group `cmap-prod-mssql-web-15` (`sqlserver-web-15.0`) sets `rds.force_ssl = 1`.
- **Protection & Backups**: `deletion_protection = true`, `skip_final_snapshot = false` (`cmap-db-instance-final-snapshot`), and `backup_retention_period = 30` days.
- **Telemetry**: Performance Insights enabled (KMS-encrypted) and Enhanced Monitoring every `60` seconds via `cmap-prod-rds-monitoring-role`.

---

## 3. Security, KMS, and Secrets Management

| Mechanism | Development (`dev`) | Production (`prod`) |
| :--- | :--- | :--- |
| **KMS Customer Managed Keys** | None | `aws_kms_key.rds` (`alias/cmap-prod-rds`, rotation enabled, 30d deletion window) and `aws_kms_key.mcp_secrets` (`alias/cmap-mcp-secrets`, rotation enabled, 7d deletion window, scoped via `kms:ViaService` for Secrets Manager). |
| **Database Password** | Passed as plaintext env var `MSSQL_SA_PASSWORD` / `DB_PASSWORD` | Stored in Secrets Manager (`cmap-prod-db-password`, 30-day recovery window, encrypted with `alias/cmap-prod-rds`). |
| **MCP Server Credentials** | None (`enable_mcp_server = false`) | Stored in Secrets Manager (`cmap-mcp/prod/credentials`, 7-day recovery window, encrypted with `alias/cmap-mcp-secrets`) holding JSON keys `MSSQL_PASSWORD` (`uw_cmap_reader`) and `MCP_API_KEY`. |
| **JWT Secret** | Passed as plaintext env var `JWT_SECRET` | Not created (`aws_secretsmanager_secret.jwt_secret` is gated on `enable_web_stack = true`). |
| **IAM Secrets & S3 Policies** | None | `cmap-prod-ecs-secrets-policy` + `cmap-mcp-prod-secrets-policy` on `cmap-ecs-execution-role`; `cmap-prod-ecs-task-s3-read` on `cmap-ecs-task-role` granting read access to `cmap-prod-ingest-*` staging bucket and AWS Open Data buckets (`noaa-goes16`, `noaa-goes18`, `noaa-hrrr-bdp-pds`). |

---

## 4. Compute, ECR, Load Balancing, and Monitoring

### ECS Clusters and Task Definitions

| Resource | Development (`dev`) | Production (`prod`) |
| :--- | :--- | :--- |
| **ECS Cluster** | `cmap-dev-ecs-cluster` (Container Insights **disabled**) | `cmap-ecs-cluster` (Container Insights **disabled**) |
| **Web Services** | `cmap-api-service` (`256` CPU / `512` MB, circuit breaker + rollback) and `cmap-frontend-service` (`256` CPU / `512` MB, circuit breaker + rollback) | Disabled (`enable_web_stack = false`) |
| **MCP Server (`mcp.tf`)** | Disabled (`enable_mcp_server = false`) | `cmap-mcp-service` (`256` CPU / `512` MB, `FARGATE_SPOT`, circuit breaker + rollback, `/ecs/cmap-mcp` 30d logs, strict RDS CA TLS verification) |
| **Ingest Task Definition** | `cmap-ingest-dev` (`512` CPU / `2048` MB, stream prefix `ingest`) | `cmap-ingest` (`512` CPU / `2048` MB, stream prefix `ingest`, `INGEST_S3_BUCKET` env var, `DB_PASSWORD` from Secrets Manager) |
| **S3 Ingest Staging** | None | `cmap-prod-ingest-*` (`AES256`, versioned, public access blocked, 30-day noncurrent version expiration) |
| **Application Load Balancer & DNS** | `cmap-dev-alb` (HTTP `80` default -> `cmap-dev-frontend-tg:80`; `/api/*` priority `10` -> `cmap-dev-api-tg:8080`, health check `/health`) | `cmap-mcp-alb` (HTTPS `443` `ELBSecurityPolicy-TLS13-1-2-2021-06` -> `cmap-mcp-tg:3001` health check `/health`; HTTP `80` -> `443` 301 redirect; `drop_invalid_header_fields = true`; deletion protection); Route 53 `mcp.airfire.org` (`cmap.mcp.airfire.org` A/AAAA alias) + Cloudflare NS delegation + ACM DNS-validated cert |

### ECR Repositories

| Repository | Environment | Tag Mutability | Encryption | `force_delete` | Lifecycle Policy |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `cmap-api-dev` | `dev` | `MUTABLE` | `AES256` | `true` | None |
| `cmap-frontend-dev` | `dev` | `MUTABLE` | `AES256` | `true` | None |
| `cmap-ingest-dev` | `dev` | `MUTABLE` | `AES256` | `true` | Expire untagged > 7 days; keep last 10 tagged images |
| `cmap-ingest` | `prod` | `IMMUTABLE` | `AES256` | `false` | Expire untagged > 7 days; keep last 10 tagged images |
| `cmap-mcp` | `prod` | `IMMUTABLE` | `KMS` | `false` | Keep last 10 images |

### Production CloudWatch Alarms, SNS, and Budget

| Resource | Name | Threshold / Condition | Action |
| :--- | :--- | :--- | :--- |
| **Low Free Storage Alarm** | `cmap-prod-rds-free-storage-low` | `FreeStorageSpace < 3221225472` (3 GB) for 2 periods of 300s | Notify `cmap-prod-db-alerts` |
| **High CPU Alarm** | `cmap-prod-rds-cpu-high` | `CPUUtilization > 80%` for 3 periods of 300s | Notify `cmap-prod-db-alerts` |
| **High Connections Alarm** | `cmap-prod-rds-connections-high` | `DatabaseConnections > 100` for 2 periods of 300s | Notify `cmap-prod-db-alerts` |
| **SNS Topic** | `cmap-prod-db-alerts` | Encrypted with `alias/aws/sns` | Email subscription when `var.alert_email` is set |
| **AWS Budget** | `cmap-prod-monthly-budget` | `$150` USD monthly cost limit; alerts at `80%` forecasted | Email notification when `var.alert_email` is set |
