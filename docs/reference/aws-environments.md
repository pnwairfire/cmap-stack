# AWS Environments Reference

This document details the AWS infrastructure provisioned for the **Development (`dev`)** and **Production (`prod`)** environments. Both environments are defined with standard Terraform in `deploy/environments/dev/` and `deploy/environments/prod/`, sharing two reusable modules:

- **Networking module**: `deploy/modules/networking/`
- **Compute module**: `deploy/modules/compute/`

---

## High-Level Comparison (`dev` vs. `prod`)

| Architecture Component | Development (`dev`) | Production (`prod`) | Configuration Driver |
| :--- | :--- | :--- | :--- |
| **Deployment Scope** | Full stack (DB + API + Frontend + Ingest) | **DB-only** (RDS + Ingest task runner) | `enable_web_stack = false`, `enable_alb = false` in `prod`. |
| **AWS Region** | `us-west-2` | `us-west-2` | `var.aws_region` |
| **VPC** | Shared `cmap-vpc` (`10.0.0.0/16`, owned by `prod`) | `cmap-vpc` (`10.0.0.0/16`) | `dev` reads `prod` remote state (`terraform_remote_state.prod`). |
| **Subnets** | Shares `prod` public subnets (`cmap-public-subnet-1`, `2`) | 2 public (`cmap-public-subnet-1`, `2`) + 2 private (`cmap-private-subnet-1`, `2`) | `create_private_subnets = true` in `prod`; `dev` uses `prod` `public_subnets`. |
| **NAT Gateways** | None | None | Omitted to avoid hourly NAT Gateway charges. |
| **VPC Endpoints** | None | None (optional in module) | `create_vpc_endpoints = false` in both `dev` and `prod`. |
| **Application Load Balancer** | Public ALB (`cmap-dev-alb`) | None | `enable_web_stack` / `enable_alb` (`false` in `prod`). |
| **Database Engine** | Containerized MSSQL (`mcr.microsoft.com/mssql/server:2017-latest`) on Fargate | Amazon RDS for SQL Server Express (`sqlserver-ex`, `15.00.4073.23.v1`, `db.t3.medium`) | `var.environment` |
| **Database Persistence** | EFS (`cmap-dev-mssql-efs`, encrypted) mounted at `/var/opt/mssql` | RDS `gp3` EBS (20 GB allocated, auto-scaling to 100 GB) | `var.environment` |
| **Service Discovery** | Cloud Map private namespace (`cmap.local`, `db.cmap.local`) | None (direct RDS endpoint) | `var.environment` |
| **ECS Default Capacity Provider** | `FARGATE_SPOT` | `FARGATE` (`ingest-build-and-run.yml` overrides `RunTask` to `FARGATE_SPOT`) | `aws_ecs_cluster_capacity_providers.cmap` |
| **Secrets Management** | Plaintext container env vars | AWS Secrets Manager (`cmap-prod-db-password`, KMS-encrypted) | `var.environment` |
| **Encryption & TLS** | EFS encrypted at rest + transit encryption | KMS CMK (`alias/cmap-prod-rds`) + RDS `rds.force_ssl = 1` | `rds_storage_encrypted = true` |
| **CloudWatch Log Retention** | 7 days (`/ecs/cmap-dev`) | 30 days (`/ecs/cmap`) | `aws_cloudwatch_log_group.ecs` |
| **Monitoring & Alerts** | Container Insights enabled | Container Insights, RDS Enhanced Monitoring (60s), Performance Insights, 3 CloudWatch alarms, SNS topic, optional AWS Budget | `var.environment` |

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
- **ALB and Endpoints**: `enable_alb = false` (no `cmap-alb-sg` created) and `create_vpc_endpoints = false`.
  - *Note*: The networking module supports `create_vpc_endpoints = true` to provision five private endpoints (`ecr.api`, `ecr.dkr`, `s3` Gateway, `logs`, `secretsmanager`), which is currently disabled in `prod` because on-demand `cmap-ingest` tasks run in `public_subnets` with `assignPublicIp = ENABLED`.
- **Security Groups**:
  - `cmap-ecs-tasks-sg`: Self-referencing task-to-task ingress and all outbound allowed; no ALB ingress rules because `enable_alb = false`.

---

## 2. Database Tier (`deploy/modules/compute/`)

### Development (`dev`): Containerized MSSQL + EFS

- **ECS Service & Task**: `cmap-db-service` running `cmap-db-dev` (`mcr.microsoft.com/mssql/server:2017-latest`, `512` CPU / `2048` MB RAM) in `public_subnets` with `assign_public_ip = true`.
- **Persistence**: Encrypted EFS file system (`cmap-dev-mssql-efs`) with mount targets in both public subnets, protected by `cmap-dev-efs-sg` (inbound TCP `2049` from `cmap-dev-ecs-sg`).
- **IAM**: `cmap-dev-ecs-task-role` attaches `cmap-dev-ecs-efs-policy` (`elasticfilesystem:ClientMount`, `ClientWrite`, `ClientRootAccess`).
- **Service Discovery**: Cloud Map private DNS namespace `cmap.local` registering `db.cmap.local` (`A` record, TTL `10`).

### Production (`prod`): Managed RDS for SQL Server

- **RDS Instance**: `cmap-db-instance` (`sqlserver-ex` `15.00.4073.23.v1`, `db.t3.medium`).
- **Storage**: `20` GB `gp3` allocated, auto-scaling up to `100` GB, encrypted with KMS CMK `alias/cmap-prod-rds`.
- **Subnets & Access**: Placed in `cmap-db-subnet-group` (`public_subnets`) with `publicly_accessible = true` so external UW CMAP API services and `FARGATE_SPOT` ingest tasks can connect over TLS.
- **Security Group (`cmap-db-sg`)**: Inbound TCP `1433` allowed only from `cmap-ecs-tasks-sg` and `var.uw_allowed_cidrs`.
- **TLS Enforcement**: Parameter group `cmap-prod-mssql-ex-15` (`sqlserver-ex-15.0`) sets `rds.force_ssl = 1`.
- **Protection & Backups**: `deletion_protection = true`, `skip_final_snapshot = false` (`cmap-db-instance-final-snapshot`), and `backup_retention_period = 30` days.
- **Telemetry**: Performance Insights enabled (KMS-encrypted) and Enhanced Monitoring every `60` seconds via `cmap-prod-rds-monitoring-role`.

---

## 3. Security, KMS, and Secrets Management

| Mechanism | Development (`dev`) | Production (`prod`) |
| :--- | :--- | :--- |
| **KMS Customer Managed Key** | None | `aws_kms_key.rds` (`alias/cmap-prod-rds`), automatic key rotation enabled, 30-day deletion window. |
| **Database Password** | Passed as plaintext env var `MSSQL_SA_PASSWORD` / `DB_PASSWORD` | Stored in Secrets Manager (`cmap-prod-db-password`, 30-day recovery window, encrypted with `alias/cmap-prod-rds`). |
| **JWT Secret** | Passed as plaintext env var `JWT_SECRET` | Not created (`aws_secretsmanager_secret.jwt_secret` is gated on `enable_web_stack = true`). |
| **IAM Secrets Policy** | None | `cmap-prod-ecs-secrets-policy` grants `cmap-ecs-execution-role` `secretsmanager:GetSecretValue` and `kms:Decrypt`. |

---

## 4. Compute, ECR, Load Balancing, and Monitoring

### ECS Clusters and Task Definitions

| Resource | Development (`dev`) | Production (`prod`) |
| :--- | :--- | :--- |
| **ECS Cluster** | `cmap-dev-ecs-cluster` (Container Insights enabled) | `cmap-ecs-cluster` (Container Insights enabled) |
| **Web Services** | `cmap-api-service` (`256` CPU / `512` MB, circuit breaker + rollback) and `cmap-frontend-service` (`256` CPU / `512` MB, circuit breaker + rollback) | Disabled (`enable_web_stack = false`) |
| **Ingest Task Definition** | `cmap-ingest-dev` (`512` CPU / `2048` MB, stream prefix `ingest`) | `cmap-ingest` (`512` CPU / `2048` MB, stream prefix `ingest`, `DB_PASSWORD` from Secrets Manager) |
| **Application Load Balancer** | `cmap-dev-alb` (HTTP `80` default -> `cmap-dev-frontend-tg:80`; `/api/*` priority `10` -> `cmap-dev-api-tg:8080`, health check `/health`) | Disabled (`enable_web_stack = false`) |

### ECR Repositories

| Repository | Environment | Tag Mutability | `force_delete` | Lifecycle Policy |
| :--- | :--- | :--- | :--- | :--- |
| `cmap-api-dev` | `dev` | `MUTABLE` | `true` | None |
| `cmap-frontend-dev` | `dev` | `MUTABLE` | `true` | None |
| `cmap-ingest-dev` | `dev` | `MUTABLE` | `true` | Expire untagged > 7 days; keep last 10 tagged images |
| `cmap-ingest` | `prod` | `IMMUTABLE` | `false` | Expire untagged > 7 days; keep last 10 tagged images |

### Production CloudWatch Alarms, SNS, and Budget

| Resource | Name | Threshold / Condition | Action |
| :--- | :--- | :--- | :--- |
| **Low Free Storage Alarm** | `cmap-prod-rds-free-storage-low` | `FreeStorageSpace < 3221225472` (3 GB) for 2 periods of 300s | Notify `cmap-prod-db-alerts` |
| **High CPU Alarm** | `cmap-prod-rds-cpu-high` | `CPUUtilization > 80%` for 3 periods of 300s | Notify `cmap-prod-db-alerts` |
| **High Connections Alarm** | `cmap-prod-rds-connections-high` | `DatabaseConnections > 100` for 2 periods of 300s | Notify `cmap-prod-db-alerts` |
| **SNS Topic** | `cmap-prod-db-alerts` | Encrypted with `alias/aws/sns` | Email subscription when `var.alert_email` is set |
| **AWS Budget** | `cmap-prod-monthly-budget` | `$75` USD monthly cost limit; alerts at `80%` forecasted | Email notification when `var.alert_email` is set |
