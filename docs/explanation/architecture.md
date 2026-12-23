# System Architecture and CI/CD

`cmap-stack` coordinates four independent sibling repositories (`DB`, `DBIngest`, `cmap-node-api`, `cmap-react`) alongside an in-repo read-only MCP server (`cmap-mcp/`). Keeping the upstream CMAP forks separate lets each component track upstream `simonscmap` changes on its own schedule while `cmap-stack` owns Docker Compose wiring, Terraform infrastructure, CI/CD workflows, and documentation.

## Separation of Concerns

CMAP splits batch ingestion from interactive serving:

1. **Batch ingestion (`DBIngest`)** runs out of band—locally via `uv` or on AWS as on-demand ECS `FARGATE_SPOT` tasks. It transforms wide CSVs and federal GeoJSON/shapefiles into CMAP's schema, builds summary statistics (`JSON_stats`), and updates catalog tables.
2. **SQL Server (`Opedia`)** stores observation tables, polygon overlay tables, and precomputed catalog/analytics tables so the API can validate plot bounds without scanning tens of millions of rows.
3. **API and MCP serving (`cmap-node-api`, `cmap-mcp`)** handle interactive queries. The REST API serves the web portal (including `/api/data/polygons/*`); the MCP server exposes eight read-only tools for AI clients.
4. **Web portal (`cmap-react`)** renders 3D ArcGIS Globe and 2D Plotly SparseMap visualizations and adapts controls—such as hiding depth sliders for surface datasets—from catalog metadata.

## Local and AWS Topologies

### Local Development (`docker-compose.yml`)

All serving containers run on a single Docker bridge network (`cmap_network`). `DBIngest` runs from the host Python environment against `localhost:1433`, and `--profile mcp` adds `cmap_mcp` on port `3001`.

```mermaid
flowchart LR
    Browser[Web Browser] -->|:3000| UI[cmap-react]
    UI -->|:8080| API[cmap-node-api]
    AI[AI / MCP Client] -->|:3001/mcp| MCP[cmap-mcp]
    Ingest[DBIngest via uv] -->|:1433| DB[(SQL Server Opedia)]
    API -->|db:1433| DB
    MCP -->|db:1433| DB
```

### AWS Development (`deploy/environments/dev/`)

`dev` runs the full web stack (`db`, `api`, `frontend`) behind an HTTPS ALB at `https://cmap.dev.airfire.org`. Instead of provisioning a second VPC, `dev` reads `prod`'s remote state (`terraform_remote_state.prod`) and launches into `prod`'s public subnets. SQL Server runs in a Fargate container backed by encrypted EFS (`cmap-dev-mssql-efs`) and registers as `db.cmap.local` via AWS Cloud Map.

```mermaid
flowchart LR
    User[Browser] -->|HTTPS cmap.dev.airfire.org| ALB[cmap-dev-alb]

    subgraph SharedVPC["Shared prod VPC (cmap-vpc, public subnets)"]
        ALB -->|/*| FE[cmap-frontend-service]
        ALB -->|/api/*| API[cmap-api-service]
        API -->|db.cmap.local:1433| DB[cmap-db-service]
        Ingest[cmap-ingest-dev Spot] -->|db.cmap.local:1433| DB
        DB --- EFS[(Encrypted EFS)]
    end
```

### AWS Production (`deploy/environments/prod/`)

Production intentionally sets `enable_web_stack = false` so AirFire runs as a backend Fire and Smoke Data Node linked to UW's main CMAP portal, plus a hosted read-only MCP endpoint at `https://cmap.mcp.airfire.org/mcp`.

```mermaid
flowchart LR
    subgraph ProdVPC["AWS prod VPC (cmap-vpc, us-west-2)"]
        S3[(S3 Staging)] --> Ingest[cmap-ingest Spot]
        Feeds[NOAA HMS & NIFC HTTPS] --> Ingest
        Ingest -->|TLS :1433 dbadmin| RDS[(RDS SQL Server Web)]
        RDS --> CW[CloudWatch + SNS + $150 Budget]
        MCP_ALB[cmap-mcp-alb :443] --> MCP_SVC[cmap-mcp-service Spot]
        MCP_SVC -->|TLS :1433 uw_cmap_reader| RDS
    end

    UW[UW cmap-node-api] -->|TLS :1433 IP allowlist| RDS
    AI[AI / MCP Clients] -->|HTTPS cmap.mcp.airfire.org| MCP_ALB
```

## Key Architecture Trade-Offs

- **SQL Server Web over Express in `prod`:** SQL Server Express caps each database at 10 GB. Multi-year AirNow PM2.5 (`42.1M` rows) plus NOAA HMS active fires (`28.2M` rows) already reach `~11.9 GB`, so `prod` uses RDS `sqlserver-web` (`db.t3.medium`, `20–100 GB` autoscaling `gp3`) with KMS encryption, 30-day backups, and deletion protection.
- **Public subnets + strict security groups instead of NAT Gateways / PrivateLink:** Two NAT Gateways or five Interface VPC Endpoints would add `$58–$65+/mo` in fixed charges to a `$150/mo` budget. Placing `prod` RDS and on-demand `FARGATE_SPOT` tasks in public subnets eliminates NAT and endpoint fees while keeping the trust boundary tight: `cmap-db-sg` restricts TCP `1433` strictly to `cmap-ecs-tasks-sg` and `var.uw_allowed_cidrs`, `rds.force_ssl = 1` rejects unencrypted connections, and `uw_cmap_reader` has read-only `db_datareader` + `EXECUTE` privileges.
- **Single-VPC consolidation:** Sharing `prod`'s `cmap-vpc` with `dev` avoids maintaining duplicate networking stacks and simplifies cleanup when `dev` is torn down.
- **Disabled Container Insights and optional 5-day `dev` TTL:** ECS Container Insights is turned off on both clusters to avoid per-metric CloudWatch fees, and `dev` is designed to be spun up on demand and destroyed when idle.

## CI/CD and Promotion Flow

All five workflows under `.github/workflows/` run on UW AWS CodeBuild GitHub runners and authenticate via **GitHub Actions OIDC** (`aws-actions/configure-aws-credentials@v6` assuming `cmap-github-actions-deploy-role` — no static AWS keys). Remote Terraform state lives in S3 (`cmap-terraform-state`) with native `.tflock` locking (`use_lockfile = true`).

```mermaid
flowchart LR
    PR[PR to main: deploy/**] -->|terraform-ci.yml| Plan[fmt + module tests + plan]
    Plan -->|workflow_dispatch| ApplyDev[terraform-cd.yml: dev or prod]
    Plan -->|v* tag| ApplyProd[terraform-cd.yml: prod]
    Ingest[main push / dispatch: DBIngest/**] -->|ingest-build-and-run.yml| RunIngest[ruff + ty + pytest + ECR + ECS RunTask]
    MCP[PR / push / v* tag: cmap-mcp/**] -->|mcp-ci-cd.yml| RollMCP[typecheck + test + ECR + prod rollout]
```

- **Terraform CI (`terraform-ci.yml`):** On PRs touching `deploy/**`, runs `terraform fmt -check`, native `.tftest.hcl` unit tests for `networking` and `compute`, and `terraform plan` for `dev` and `prod`.
- **Terraform CD (`terraform-cd.yml`):** Applies `dev` or `prod` via manual `workflow_dispatch`, and promotes `deploy/**` changes to `prod` on `v*` git tags.
- **Terraform Destroy (`terraform-destroy.yml`):** Tears down `dev` or `prod` manually, and contains a 5-day TTL scheduled check for `dev` (currently paused while `dev` stays up for CRESST review).
- **Ingest Runner (`ingest-build-and-run.yml`):** Runs `ruff`, `ty`, and `pytest`, builds and pushes `DBIngest/Dockerfile` to ECR, and optionally launches an ECS `FARGATE_SPOT` task.
- **MCP Server CI/CD (`mcp-ci-cd.yml`):** Typechecks and tests `cmap-mcp`, pushes immutable `cmap-mcp:<sha>` images to ECR, and rolls `cmap-mcp-service` + verifies `/health` on `v*` tags or manual dispatch.

See [Infrastructure Reference](../reference/infrastructure.md) for all module variables, workflow inputs, and cost estimates.
