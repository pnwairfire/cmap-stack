# Environment Costs Reference

This document compares the infrastructure cost drivers across **Local Docker**, **AWS `dev`**, and **AWS `prod`** (`us-west-2`).

---

## Summary Comparison

| Environment | Platform | Orchestration | Primary Cost Drivers | Estimated Baseline (24/7) |
| :--- | :--- | :--- | :--- | :--- |
| **Local** | Local workstation | `docker-compose.yml` or `deploy/local/` | Host CPU, RAM, and disk only | **$0.00 / month** |
| **AWS `dev`** | AWS (`us-west-2`) | Terraform (`deploy/environments/dev/`) + ECS Fargate | 3 ECS tasks (`db`, `api`, `frontend`), ALB, 5 public IPv4s, EFS | **~$81.04 / month** (~$0.111 / hour) on-demand; lower with `FARGATE_SPOT` or scheduled teardown (~$4.40 / month at 40 hrs/month) |
| **AWS `prod`** | AWS (`us-west-2`) | Terraform (`deploy/environments/prod/`) + RDS + ECS | RDS `db.t3.medium` (`sqlserver-ex`), `gp3` storage, KMS CMK, Secrets Manager, on-demand `FARGATE_SPOT` ingest | **~$75 / month budget threshold** (`cmap-prod-monthly-budget` alerts at 80% forecasted) |

---

## 1. Local Environment (`$0.00 / month`)

Running CMAP locally via `docker-compose.yml` or `deploy/local/` incurs no AWS charges:

- **Compute & Database**: `cmap_mssql`, `cmap_node_api`, and `cmap_react_app` run in local Docker containers (`MSSQL_MEMORY_LIMIT_MB=2048`).
- **Ingestion**: `DBIngest` runs via `uv` on the host or in the `cmap_ingest` container.

---

## 2. AWS `dev` Cost Breakdown (`deploy/environments/dev/`)

`dev` provisions the full web stack (`enable_web_stack = true`) in public subnets (`create_private_subnets = false`, `create_vpc_endpoints = false`).

### Itemized Reference (On-Demand Baseline, `us-west-2`, 730 Hours/Month)

*Note: `aws_ecs_cluster_capacity_providers.cmap` sets the default capacity provider to `FARGATE_SPOT` in `dev`, which reduces actual Fargate compute charges below the on-demand baseline shown below.*

| AWS Component | Configuration | Rate Basis (`us-west-2`) | Est. Cost / Hour | Est. Cost / Month (730h) |
| :--- | :--- | :--- | :--- | :--- |
| **Fargate: `db` task** | `512` CPU (0.5 vCPU), `2048` MB | $0.04048/vCPU-hr, $0.004445/GB-hr | $0.02913 | $21.26 |
| **Fargate: `api` task** | `256` CPU (0.25 vCPU), `512` MB | $0.04048/vCPU-hr, $0.004445/GB-hr | $0.01234 | $9.01 |
| **Fargate: `frontend` task** | `256` CPU (0.25 vCPU), `512` MB | $0.04048/vCPU-hr, $0.004445/GB-hr | $0.01234 | $9.01 |
| **Application Load Balancer** | `cmap-dev-alb` | $0.0225/hr base rate (minimal LCU) | $0.02250 | $16.43 |
| **Public IPv4 Addresses** | 5 IPs (2 ALB + 3 Fargate tasks) | $0.005 / IP-hour | $0.02500 | $18.25 |
| **EFS Storage** | `cmap-dev-mssql-efs` (~20 GB est.) | $0.30 / GB-month | $0.00822 | $6.00 |
| **Cloud Map** | `cmap.local` namespace + `db` service | $0.50/mo hosted zone + $0.10/mo service | $0.00082 | $0.60 |
| **CloudWatch Logs & ECR** | `/ecs/cmap-dev` (7-day retention) + 3 ECR repos | Negligible dev volume | $0.00065 | $0.48 |
| **Total On-Demand Baseline** | | | **~$0.111 / hour** | **~$81.04 / month** |

### `dev` Architecture Cost Choices

- **No NAT Gateways**: `create_private_subnets = false` avoids two NAT Gateways (~$0.09/hr plus data processing). Tasks run in public subnets with `assign_public_ip = true` ($0.025/hr for 5 IPs), which is significantly cheaper than NAT Gateways.
- **Containerized MSSQL on EFS**: Avoids running a 24/7 RDS SQL Server instance in `dev` while preserving `/var/opt/mssql` across task restarts.
- **Ephemeral Lifecycle**: Trigger `.github/workflows/terraform-destroy.yml` with `environment: dev` when `dev` is idle to stop all hourly charges.

---

## 3. AWS `prod` Cost Drivers (`deploy/environments/prod/`)

`prod` is configured as a **DB-only** environment (`enable_web_stack = false`, `enable_alb = false`). It eliminates ALB, API, frontend, EFS, and NAT Gateway charges.

| Cost Driver | Configuration in `deploy/environments/prod/` | Notes |
| :--- | :--- | :--- |
| **Amazon RDS for SQL Server** | `db.t3.medium`, `sqlserver-ex` (`15.00.4073.23.v1`), Single-AZ | Primary fixed monthly cost; Express license is included. |
| **RDS Storage & Backups** | `20` GB `gp3` (auto-scales up to `100` GB), `30`-day backups | Snapshot storage beyond allocated DB size incurs standard RDS backup rates. |
| **RDS Telemetry** | Enhanced Monitoring (`60s` interval) + Performance Insights | Performance Insights free tier covers 7 days of retention. |
| **KMS & Secrets Manager** | 1 CMK (`alias/cmap-prod-rds`) + 1 secret (`cmap-prod-db-password`) | ~$1.00/mo for CMK + ~$0.40/mo for secret + API call charges. |
| **ECS Ingest (`RunTask`)** | `cmap-ingest` (`512` CPU / `2048` MB), `FARGATE_SPOT` | Billed per second only during `ingest-build-and-run.yml` runs. |
| **CloudWatch & ECR** | `/ecs/cmap` (30-day retention), 3 RDS alarms, `cmap-ingest` ECR | Lifecycle policy expires untagged images > 7 days and keeps last 10 tagged images. |
| **AWS Budget Guardrail** | `cmap-prod-monthly-budget` (`$75` USD / month) | Sends forecasted 80% alert email when `var.alert_email` is configured. |
