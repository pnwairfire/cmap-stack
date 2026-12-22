# System Architecture

This document explains why `cmap-stack` is structured as a multi-repo orchestrator, how responsibilities are separated across its four sibling components, and how the local Docker topology maps to the AWS `dev` and `prod` environments.

---

## 1. The Multi-Repo Orchestrator Pattern

`cmap-stack` acts as an **orchestrator repository** that links four independent sibling repositories—cloned as gitignored subdirectories at the repository root—and directly hosts the read-only `cmap-mcp/` server into a unified local and cloud platform:

| Component | Directory | Upstream / Tracking | Responsibility |
| :--- | :--- | :--- | :--- |
| **MCP Server** | `cmap-mcp/` | Tracked in `pnwairfire/cmap-stack` | TypeScript/Node 22 read-only Model Context Protocol server exposing 8 CMAP catalog, query, analytics, and health tools over `stdio` and Streamable HTTP. |
| **Database** | `DB/` | `pnwairfire/DB` *(gitignored)* | Microsoft SQL Server schema, observation tables, polygon overlay tables, metadata catalogs, analytics tables, and sample AirNow CSVs. |
| **Ingestion** | `DBIngest/` | `pnwairfire/DBIngest` *(gitignored)* | Python (`uv`, `pyodbc`, `pandas`, `shapely`, `pyshp`, `boto3`) batch pipelines that transform AirNow, HMS fire/smoke, and WFIGS perimeter datasets and load them into MSSQL. |
| **Backend API** | `cmap-node-api/` | `pnwairfire/cmap-node-api` *(gitignored)* | Node.js/Express REST API for JWT authentication, catalog search, spatial/temporal queries, GeoJSON polygon overlay endpoints (`/api/data/polygons/*`), and data exports. |
| **Frontend Portal** | `cmap-react/` | `pnwairfire/cmap-react` *(gitignored)* | React/Redux/Material-UI web portal for dataset discovery, interactive 3D ArcGIS Globe & 2D Plotly SparseMap plotting, and polygon overlays. |

### Why Separate Repositories?

- **Independent Lifecycles**: The SQL Server schema (`DB/`), Python ingestion tooling (`DBIngest/`), Node.js API (`cmap-node-api/`), and React frontend (`cmap-react/`) evolve on different schedules and have distinct language toolchains (`mssql`, `uv`/Python, Node.js).
- **Upstream Alignment**: `pnwairfire/DBIngest` forks and tracks upstream `simonscmap/DBIngest` conventions, while `cmap-stack` encapsulates AirFire-specific container wiring (`docker-compose.yml`), Terraform infrastructure (`deploy/`), and GitHub Actions automation (`.github/workflows/`).
- **Single Entry Point for Operations**: Operators and developers only need one repository (`cmap-stack`) to stand up the full local stack or deploy AWS infrastructure.

---

## 2. Separation of Concerns: Data, Ingestion, API, and UI

CMAP separates **batch data ingestion** from **interactive query serving**:

1. **Out-of-Band Ingestion (`DBIngest`)**: Raw atmospheric and oceanographic files (such as wide-format AirNow hourly CSVs) are never parsed by the web API on the fly. `DBIngest` runs as a standalone batch process—either locally via `uv` or on AWS as an on-demand ECS `FARGATE_SPOT` task—to unpivot measurements, populate metadata catalogs, and precompute summary statistics (`JSON_stats`).
2. **Relational Storage (`DB`)**: SQL Server (`Opedia` database) stores both high-volume observation rows and precomputed catalog/analytics tables so the API can validate plot bounds without scanning millions of observation rows first.
3. **Stateless API Tier (`cmap-node-api`)**: Queries catalog tables (`tblDatasets`, `tblVariables`, `tblDataset_Stats`) to power search and validation, then executes targeted spatial/temporal queries against observation tables.
4. **Browser Client (`cmap-react`)**: Consumes the API over HTTP/HTTPS, renders map and time-series visualizations, and adapts UI controls (such as hiding depth sliders for surface datasets) based on metadata returned by the API.

---

## 3. Local vs. AWS Topologies

CMAP runs across three operational topologies—**Local**, **AWS `dev`**, and **AWS `prod`**—using the same core components configured for different scales and consumers.

### Local Topology (`docker-compose.yml` and `deploy/local/`)

In local development, all serving containers run on a single Docker bridge network (`cmap_network`) on the developer's workstation. `DBIngest` connects from the host Python environment (or as a one-off `cmap_ingest` container in `deploy/local/`) to `localhost:1433` (or `db:1433` inside the Docker network). Enabling Compose `--profile mcp` also launches `cmap_mcp` on port `3001` against `db:1433`.

```mermaid
flowchart LR
    subgraph Host["Developer Workstation"]
        PY["DBIngest (uv run python)"]
        Browser["Web Browser"]
        AI["MCP / AI Client"]
    end

    subgraph DockerNet["Docker Bridge Network (cmap_network)"]
        UI["cmap_react_app (:3000 -> :80)"]
        API["cmap_node_api (:8080)"]
        MCP["cmap_mcp (:3001, --profile mcp)"]
        DB[("cmap_mssql (:1433)<br/>Volume: mssql_data")]
    end

    Browser -->|"http://localhost:3000"| UI
    UI -->|"http://localhost:8080"| API
    AI -->|"http://localhost:3001/mcp"| MCP
    API -->|"db:1433"| DB
    MCP -->|"db:1433"| DB
    PY -->|"localhost:1433"| DB
```

### AWS `dev` Topology (`deploy/environments/dev/`)

The `dev` environment mirrors the local full-stack layout in `us-west-2` by sharing `prod`'s `cmap-vpc` (`10.0.0.0/16`) and public subnets via `terraform_remote_state.prod` (single-VPC consolidation). A public Application Load Balancer (`cmap-dev-alb`) routes `/api/*` requests to `cmap-api-service` (`8080`) and all other traffic to `cmap-frontend-service` (`80`). Containerized SQL Server (`cmap-db-service`) persists `/var/opt/mssql` on an encrypted EFS file system (`cmap-dev-mssql-efs`) and registers `db.cmap.local` via AWS Cloud Map private DNS.

```mermaid
flowchart LR
    User["Developer / Tester"] --> ALB["Public ALB (cmap-dev-alb :80)"]

    subgraph VPC_Dev["Shared cmap-vpc (10.0.0.0/16 - Public Subnets)"]
        ALB -->|"/*"| FE["ECS Fargate<br/>cmap-frontend-service (:80)"]
        ALB -->|"/api/*"| API["ECS Fargate<br/>cmap-api-service (:8080)"]
        API -->|"db.cmap.local:1433"| DB["ECS Fargate<br/>cmap-db-service (:1433)"]
        Ingest["On-Demand ECS Fargate Spot<br/>cmap-ingest-dev"] -->|"db.cmap.local:1433"| DB
        DB --- EFS[("Encrypted EFS<br/>cmap-dev-mssql-efs")]
    end
```

### AWS `prod` Topology (`deploy/environments/prod/` — Fire & Smoke Data Node + MCP Server)

Production intentionally sets `enable_web_stack = false` and `enable_alb = false`, while enabling `enable_mcp_server = true` by default. Rather than hosting a duplicate public CMAP web portal, the AirFire AWS `prod` account operates as a **dedicated Fire and Smoke Data Node** integrated with the University of Washington (UW) CMAP platform and AI/LLM MCP clients:

- **Managed Database**: Amazon RDS for SQL Server Web (`cmap-db-instance`, `sqlserver-web` `15.00.4073.23.v1`, `db.t3.medium`, `20–100` GB `gp3` autoscale) replaces the containerized MSSQL task, lifting the 10 GB Express per-database limit while providing automated 30-day backups, deletion protection, KMS encryption (`alias/cmap-prod-rds`), enforced TLS (`rds.force_ssl = 1`), and CloudWatch/SNS alerting.
- **On-Demand Ingestion & S3 Staging**: `cmap-ingest` tasks run on ECS `FARGATE_SPOT` in `public_subnets` with `assignPublicIp = ENABLED`, streaming staged datasets from `cmap-prod-ingest-*` (S3) and public federal archives without fixed hourly NAT Gateway charges.
- **Read-Only MCP Server (`cmap.mcp.airfire.org`)**: When `enable_mcp_server = true`, `cmap-mcp-service` runs on ECS `FARGATE_SPOT` behind HTTPS `cmap-mcp-alb` (`ELBSecurityPolicy-TLS13-1-2-2021-06`, Route 53 `mcp.airfire.org` + Cloudflare NS delegation + ACM TLS), reading RDS via `uw_cmap_reader` over verified TLS.
- **External Consumption**: The UW CMAP `cmap-node-api` connects directly to the RDS endpoint over TLS (`:1433`) using the read-only `uw_cmap_reader` login, restricted at the network layer by `uw_allowed_cidrs` in `cmap-db-sg`.

```mermaid
flowchart LR
    subgraph ProdVPC["AWS prod VPC (cmap-vpc 10.0.0.0/16, us-west-2)"]
        S3[("S3 Staging<br/>cmap-prod-ingest-*")]
        Ingest["On-Demand ECS Fargate Spot<br/>cmap-ingest"]
        MCP_ALB["HTTPS ALB<br/>cmap-mcp-alb (:443)"]
        MCP_SVC["ECS Fargate Spot<br/>cmap-mcp-service (:3001)"]
        RDS[("Amazon RDS SQL Server Web<br/>cmap-db-instance (:1433)<br/>KMS + rds.force_ssl=1")]
        SM["Secrets Manager<br/>cmap-prod-db-password & cmap-mcp/prod/credentials"]
        CW["CloudWatch Alarms + SNS<br/>cmap-prod-db-alerts ($150 Budget)"]

        S3 --> Ingest
        SM -.->|"DB_PASSWORD"| Ingest
        SM -.->|"uw_cmap_reader + MCP_API_KEY"| MCP_SVC
        Ingest -->|"TLS :1433 (dbadmin)"| RDS
        MCP_ALB -->|"HTTP :3001"| MCP_SVC
        MCP_SVC -->|"TLS :1433 (uw_cmap_reader)"| RDS
        RDS --> CW
    end

    subgraph External["UW CMAP & External AI Clients"]
        UW_API["UW cmap-node-api<br/>(tblDataset_Servers)"]
        UW_UI["UW CMAP Web Portal<br/>(cmap-react)"]
        AI["AI / MCP Clients"]
        UW_API <--> UW_UI
    end

    UW_API -->|"TLS :1433 (uw_cmap_reader)<br/>uw_allowed_cidrs allowlist"| RDS
    AI -->|"HTTPS cmap.mcp.airfire.org/mcp"| MCP_ALB
```

---

## Related Documentation

- [Repository Layout Reference](../reference/repository-layout.md) — Exact directory tree, container ports, and environment variables.
- [AWS Environments Reference](../reference/aws-environments.md) — Detailed resource inventory for `dev` and `prod`.
- [Data Model and AirNow Explanation](data-model-and-airnow.md) — How observation, catalog, and analytics tables work together.
- [CRESST Section 2.3 Materials](cresst-section-2-3-materials.md) — Fire and Smoke Data Node holdings and UW integration summary.
