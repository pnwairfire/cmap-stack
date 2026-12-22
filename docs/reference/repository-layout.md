# Repository Layout Reference

`cmap-stack` is an orchestrator repository that combines four sibling repositories (cloned as gitignored subdirectories at the root) with the in-repo `cmap-mcp/` server into a unified local Docker Compose stack and AWS Terraform deployment.

---

## Directory Tree

```text
cmap-stack/
├── .env.example                 # Root Docker Compose credential template
├── .gitignore                   # Ignores sibling repos, .env, *.tfvars, *.tfstate
├── docker-compose.yml           # Local multi-container stack (db, api, frontend, optional --profile mcp cmap-mcp)
├── README.md                    # Project overview and quickstart summary
├── .github/
│   └── workflows/
│       ├── ingest-build-and-run.yml   # Lint/typecheck/pytest, build/push DBIngest, ECS RunTask
│       ├── mcp-ci-cd.yml              # Typecheck/test cmap-mcp, build/push ECR, roll prod ECS service
│       ├── terraform-cd.yml           # Apply to prod (v* tags) or dev/prod (workflow_dispatch)
│       ├── terraform-ci.yml           # PR fmt check, module tests, and plan (dev/prod)
│       └── terraform-destroy.yml      # Nightly dev auto-destroy (07:00 UTC) and manual teardown
├── cmap-mcp/                    # [tracked in cmap-stack] TypeScript/Node 22 read-only MCP server (8 tools)
├── deploy/
│   ├── .terraform-version       # Pinned Terraform CLI version (1.15.6)
│   ├── README.md                # Terraform deployment overview
│   ├── bootstrap/               # One-time hardened S3 state bucket (native lockfile), OIDC role
│   ├── environments/
│   │   ├── dev/                 # AWS dev environment (full web stack + containerized DB in shared prod VPC)
│   │   └── prod/                # AWS prod environment (RDS Web + ingest runner + S3 staging + cmap-mcp)
│   ├── local/                   # Local Docker provider Terraform configuration
│   └── modules/
│       ├── compute/             # ECS, ECR, RDS Web + S3 staging (prod), mcp.tf, EFS (dev), KMS, CloudWatch, ALB
│       └── networking/          # VPC, subnets, IGW, route tables, SGs (incl. optional MCP rules), optional endpoints
├── docs/                        # Diátaxis documentation hub
│   ├── README.md
│   ├── tutorials/
│   ├── how-to/
│   ├── reference/
│   ├── explanation/
│   ├── figures/
│   └── superpowers/             # Design specs and implementation plans
├── DB/                          # [gitignored] Sibling repo: pnwairfire/DB
├── DBIngest/                    # [gitignored] Sibling repo: pnwairfire/DBIngest
├── cmap-node-api/               # [gitignored] Sibling repo: pnwairfire/cmap-node-api
└── cmap-react/                  # [gitignored] Sibling repo: pnwairfire/cmap-react
```

---

## Sub-Repositories and In-Repo Services

| Subdirectory | Upstream / Tracking | Technology | Primary Role |
| :--- | :--- | :--- | :--- |
| `cmap-mcp/` | Tracked in `pnwairfire/cmap-stack` | TypeScript, Node.js 22, Express 5, Zod | Read-only MCP server exposing 8 catalog, query, analytics, and health tools over `stdio` and Streamable HTTP. |
| `DB/` | `pnwairfire/DB` *(gitignored)* | Microsoft SQL Server (`Dockerfile`, SQL scripts, CSVs) | Observation tables, catalog metadata (`tblDatasets`, `tblVariables`), analytics (`tblDataset_Stats`, `tblKeywords`), and AirNow test data (`DB/data/`). |
| `DBIngest/` | `pnwairfire/DBIngest` *(gitignored)* | Python 3.11+ (`uv`, `pyodbc`, `pandas`, `shapely`, `pyshp`, `boto3`) | Database initialization (`init_db.py`) and ingestion (`ingest_airnow.py`, `ingest_hms_fire.py`, `ingest_fire_perimeters.py`, `ingest_hms_smoke.py`) locally or via ECS Fargate Spot (`DBIngest/Dockerfile`). |
| `cmap-node-api/` | `pnwairfire/cmap-node-api` *(gitignored)* | Node.js, Express | JWT authentication, catalog endpoints, spatial/temporal queries, GeoJSON polygon endpoints (`/api/data/polygons/fire-perimeters`, `/api/data/polygons/hms-smoke`), and data exports. |
| `cmap-react/` | `pnwairfire/cmap-react` *(gitignored)* | React, Redux, Redux-Saga, Material-UI, ArcGIS, Plotly | Interactive web portal for catalog browsing, 3D Globe & 2D SparseMap visualization, fire perimeter / HMS smoke polygon overlays, and downloads. |

---

## Local Container Services and Ports

Both `docker-compose.yml` and `deploy/local/` run the same three core local services (`db`, `api`, `frontend`). `docker-compose.yml` additionally defines an optional `cmap-mcp` service under `--profile mcp`, while `deploy/local/` defines a `cmap_ingest` image/container and `seed_dev_user` provisioner on the `cmap_network` bridge network.

| Service | Container Name | Build Context | Host Port | Container Port | Persistence / Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **db** | `cmap_mssql` | `./DB/mssql/Dockerfile` | `1433` | `1433` | Mounts named volume `mssql_data` at `/var/opt/mssql`. |
| **api** | `cmap_node_api` | `./cmap-node-api/Dockerfile` | `8080` | `8080` | Connects to `db:1433`; depends on `db`. |
| **frontend** | `cmap_react_app` | `./cmap-react/Dockerfile` | `3000` | `80` | Calls `http://localhost:8080`; depends on `api`. |
| **cmap-mcp** *(Compose `--profile mcp`)* | `cmap_mcp` | `./cmap-mcp/Dockerfile` | `${CMAP_MCP_PORT:-3001}` | `3001` | Read-only MCP server over Streamable HTTP (`/mcp`, `/health`); connects to `db:1433`. |
| **ingest** *(Terraform `deploy/local` only)* | `cmap_ingest` | `./DBIngest/Dockerfile` (context `.`) | — | — | `restart = "no"`; connects to `db:1433` on `cmap_network`. |

---

## Environment Variables and Configuration Files

### Root `.env` (Template: `.env.example`)

Used by `docker-compose.yml` at the repository root.

| Variable | Required | Description |
| :--- | :--- | :--- |
| `MSSQL_SA_PASSWORD` | Yes | SQL Server `sa` password (minimum 8 characters with uppercase, lowercase, digit, and symbol). |
| `JWT_SECRET` | Yes | Signing secret for API JSON Web Tokens. |

### `docker-compose.yml` Injected Variables

| Service | Variable | Default / Source | Purpose |
| :--- | :--- | :--- | :--- |
| `db` | `ACCEPT_EULA` | `Y` | Accepts the Microsoft SQL Server EULA. |
| `db` | `MSSQL_SA_PASSWORD` | `${MSSQL_SA_PASSWORD}` | Sets the SQL Server `sa` password. |
| `db` | `MSSQL_MEMORY_LIMIT_MB` | `2048` | Caps SQL Server memory at 2048 MB. |
| `api` | `NODE_ENV` | `development` | Sets Express runtime mode. |
| `api` | `PORT` | `8080` | Internal HTTP listen port. |
| `api` | `DB_SERVER` | `db` | Docker Compose service hostname for MSSQL. |
| `api` | `DB_PORT` | `1433` | MSSQL TCP port. |
| `api` | `DB_READ_ONLY_USER` / `DB_WRITE_USER` | `sa` | SQL Server login used by the API. |
| `api` | `DB_READ_ONLY_PASSWORD` / `DB_WRITE_PASSWORD` | `${MSSQL_SA_PASSWORD}` | SQL Server password used by the API. |
| `api` | `MARIANA_SERVER` / `ROSSBY_SERVER` | `db` | Legacy CMAP server aliases routed to `db`. |
| `api` | `JWT_SECRET` | `${JWT_SECRET}` | JWT signing secret. |
| `frontend` | `NODE_ENV` | `development` | Sets React build/runtime mode. |
| `frontend` | `REACT_APP_API_URL` | `http://localhost:8080` | API base URL used by the browser client. |
| `cmap-mcp` | `MCP_TRANSPORT` / `PORT` | `http` / `3001` | Runs `cmap-mcp` in Streamable HTTP mode on port `3001`. |
| `cmap-mcp` | `MSSQL_HOST` / `MSSQL_PORT` / `MSSQL_DATABASE` | `db` / `1433` / `Opedia` | Target SQL Server connection inside the Docker network. |
| `cmap-mcp` | `MSSQL_USER` / `MSSQL_PASSWORD` | `${CMAP_MCP_MSSQL_USER:-sa}` / `${CMAP_MCP_MSSQL_PASSWORD:-${MSSQL_SA_PASSWORD}}` | SQL Server login used by `cmap-mcp` (`uw_cmap_reader` in `prod`). |
| `cmap-mcp` | `MSSQL_ENCRYPT` / `MSSQL_TRUST_SERVER_CERT` / `MSSQL_CA_CERT_PATH` | `true` / `true` / `""` | TLS verification settings (`false` trust + RDS CA bundle in `prod`). |
| `cmap-mcp` | `MCP_API_KEY` | `${MCP_API_KEY:-}` | Optional Bearer token required on HTTP `/mcp` requests when set. |

### `deploy/local/terraform.tfvars` (Template: `deploy/local/terraform.tfvars.example`)

Used when provisioning the local stack with Terraform instead of Docker Compose.

| Variable | Type | Sensitive | Description |
| :--- | :--- | :--- | :--- |
| `mssql_sa_password` | `string` | Yes | SQL Server `sa` password passed to `cmap_mssql`, `cmap_node_api`, and `cmap_ingest`. |
| `jwt_secret` | `string` | Yes | JWT secret passed to `cmap_node_api`. |

### `DBIngest` Variables (Host and ECS `RunTask`)

- **Host execution**: Configured in `DBIngest/login/credentials.py` (copied from `DBIngest/login/credentials.py.example`), defining `usr_rainier`, `psw_rainier`, `ip_rainier`, `port_rainier` and `usr_beast`, `psw_beast`, `ip_beast`, `port_beast`.
- **Container execution (`deploy/modules/compute/main.tf` and `.github/workflows/ingest-build-and-run.yml`)**:

| Variable | Source in AWS `dev` | Source in AWS `prod` | Purpose |
| :--- | :--- | :--- | :--- |
| `DB_SERVER` | `db.cmap.local` | RDS endpoint address | Target SQL Server hostname. |
| `DB_PORT` | `1433` | `1433` | Target SQL Server port. |
| `DB_USER` | `sa` | `var.aws_db_username` (`dbadmin`) | Database login. |
| `DB_PASSWORD` | Plaintext env (`var.mssql_sa_password`) | Secrets Manager (`cmap-prod-db-password`) | Database password. |
| `INGEST_S3_BUCKET` | *(unset)* | `aws_s3_bucket.ingest_staging` (`cmap-prod-ingest-*`) | S3 staging bucket for streaming AirNow/HMS datasets in `prod`. |
| `UW_READER_PASSWORD` | GitHub Actions `RunTask` override | GitHub Actions `RunTask` override | Password for the `uw_cmap_reader` SQL login created by `init_db.py`. |
