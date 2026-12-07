# Environment Costs Reference

This document compares the infrastructure cost drivers across **Local Docker**, **AWS `dev`**, and **AWS `prod`** (`us-west-2`).

---

## Summary Comparison

| Environment | Platform | Orchestration | Primary Cost Drivers | Estimated Baseline (24/7) |
| :--- | :--- | :--- | :--- | :--- |
| **Local** | Local workstation | `docker-compose.yml` (plus optional `--profile mcp`) or `deploy/local/` | Host CPU, RAM, and disk only | **$0.00 / month** |
| **AWS `dev`** | AWS (`us-west-2`) | Terraform (`deploy/environments/dev/`) + ECS Fargate (shared `prod` VPC) | 3 ECS tasks (`db`, `api`, `frontend`), ALB, 5 public IPv4s, EFS | **~$81.04 / month** (~$0.111 / hour) on-demand; reduced via nightly auto-destroy (`07:00 UTC`) to ~$4.40 / month at 40 hrs/month |
| **AWS `prod`** | AWS (`us-west-2`) | Terraform (`deploy/environments/prod/`) + RDS Web + ECS + S3 + MCP | RDS `db.t3.medium` (`sqlserver-web`, `~$121.18/mo`), `gp3` storage, KMS CMKs, Secrets Manager, S3 staging, `cmap-mcp` (`cmap-mcp-alb` + `FARGATE_SPOT`), on-demand `FARGATE_SPOT` ingest | **$150 / month budget threshold** (`cmap-prod-monthly-budget` alerts at 80% forecasted) |

---

## 1. Local Environment (`$0.00 / month`)

Running CMAP locally via `docker-compose.yml` or `deploy/local/` incurs no AWS charges:

- **Compute & Database**: `cmap_mssql`, `cmap_node_api`, and `cmap_react_app` run in local Docker containers (`MSSQL_MEMORY_LIMIT_MB=2048`), with optional `cmap_mcp` (`docker compose --profile mcp`, port `3001`).
- **Ingestion**: `DBIngest` runs via `uv` on the host or in the `cmap_ingest` container.

---

## 2. AWS `dev` Cost Breakdown (`deploy/environments/dev/`)

`dev` provisions the full web stack (`enable_web_stack = true`) in `prod`'s shared `cmap-vpc` public subnets (`create_private_subnets = false`, `create_vpc_endpoints = false`, no separate `dev` VPC).

### Itemized Reference (On-Demand Baseline, `us-west-2`, 730 Hours/Month)

*Note: Although `aws_ecs_cluster_capacity_providers.cmap` sets the cluster default to `FARGATE_SPOT` in `dev`, `aws_ecs_service.{db,api,frontend}` explicitly specify `launch_type = "FARGATE"` (on-demand), matching the on-demand baseline rates below. Container Insights is explicitly disabled on both `dev` and `prod` clusters to avoid per-metric CloudWatch charges.*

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
- **Ephemeral Lifecycle & Nightly Auto-Destroy**: `.github/workflows/terraform-destroy.yml` runs automatically on a nightly cron schedule (`0 7 * * *`, `07:00 UTC` / `23:00 PST`) to destroy `dev` if left running (skipping cleanly when state is empty), and can also be triggered manually via `workflow_dispatch` with `environment: dev`.

---

## 3. AWS `prod` Cost Drivers (`deploy/environments/prod/`)

`prod` disables the public CMAP web stack (`enable_web_stack = false`, `enable_alb = false`) and operates as a managed SQL Server Web data node with on-demand ingestion, S3 staging, and the read-only `cmap-mcp` HTTPS service (`enable_mcp_server = true` by default). It eliminates web-stack ECS/ALB, EFS, and NAT Gateway charges.

| Cost Driver | Configuration in `deploy/environments/prod/` | Notes |
| :--- | :--- | :--- |
| **Amazon RDS for SQL Server Web** | `db.t3.medium`, `sqlserver-web` (`15.00.4073.23.v1`), Single-AZ | Primary fixed monthly cost (`~$121.18/mo` at `$0.1660/hr`, license-included; upgraded from `sqlserver-ex` at `~$64.24/mo` to lift the 10 GB per-database limit). |
| **RDS Storage & Backups** | `20` GB `gp3` (auto-scales up to `100` GB), `30`-day backups | `~$2.30–$11.50/mo` (`$0.115/GB-mo`); snapshot storage beyond allocated DB size incurs standard RDS backup rates. |
| **RDS Telemetry** | Enhanced Monitoring (`60s` interval) + Performance Insights | Performance Insights free tier covers 7 days of retention; ECS Container Insights is disabled. |
| **KMS & Secrets Manager** | 2 CMKs (`alias/cmap-prod-rds`, `alias/cmap-mcp-secrets`) + 2 secrets (`cmap-prod-db-password`, `cmap-mcp/prod/credentials`) | `~$1.00/mo` per CMK + `~$0.40/mo` per secret + minimal API call charges. |
| **S3 Ingest Staging** | `cmap-prod-ingest-*` (`AES256`, versioned, 30d noncurrent expiration) | Pennies/month for staged Parquet/CSV ingestion datasets (keeps Docker images small). |
| **MCP Server (`enable_mcp_server = true`)** | `cmap-mcp-alb` (HTTPS ALB), `cmap-mcp-service` (`256` CPU / `512` MB `FARGATE_SPOT`), Route 53 `mcp.airfire.org` (`$0.50/mo`), `cmap-mcp` KMS ECR, `/ecs/cmap-mcp` logs | Optional via `enable_mcp_server` variable (enabled by default in `prod`); ALB + public IPv4 + `FARGATE_SPOT` compute. |
| **ECS Ingest (`RunTask`)** | `cmap-ingest` (`512` CPU / `2048` MB), `FARGATE_SPOT` | Billed per second only during `ingest-build-and-run.yml` runs (~pennies per batch run). |
| **CloudWatch & ECR** | `/ecs/cmap` (30-day retention), 3 RDS alarms, `cmap-ingest` ECR | Lifecycle policies keep last 10 images and expire untagged ingest images > 7 days. |
| **AWS Budget Guardrail** | `cmap-prod-monthly-budget` (`$150` USD / month) | Sends forecasted 80% alert email when `var.alert_email` is configured. |
