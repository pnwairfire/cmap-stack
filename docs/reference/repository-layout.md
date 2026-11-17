# Repository Layout Reference

`cmap-stack` is an orchestrator repository that combines four sibling repositories into a unified local Docker Compose stack and AWS Terraform deployment. Each sibling repository is cloned into a gitignored subdirectory at the `cmap-stack` root.

---

## Directory Tree

```text
cmap-stack/
├── .env.example                 # Root Docker Compose credential template
├── .gitignore                   # Ignores sibling repos, .env, *.tfvars, *.tfstate
├── docker-compose.yml           # Local multi-container stack (db, api, frontend)
├── README.md                    # Project overview and quickstart summary
├── .github/
│   └── workflows/
│       ├── ingest-build-and-run.yml   # Lint/typecheck, build/push DBIngest, ECS RunTask
│       ├── terraform-cd.yml           # Automated apply to dev (main) and prod (v* tags)
│       ├── terraform-ci.yml           # PR fmt check, module tests, and plan (dev/prod)
│       └── terraform-destroy.yml      # Manual teardown of dev or prod
├── deploy/
│   ├── .terraform-version       # Pinned Terraform CLI version (1.15.6)
│   ├── README.md                # Terraform deployment overview
│   ├── bootstrap/               # One-time S3 state bucket, DynamoDB lock table, OIDC role
│   ├── environments/
│   │   ├── dev/                 # AWS dev environment (full web stack + containerized DB)
│   │   └── prod/                # AWS prod environment (DB-only RDS + ingest runner)
│   ├── local/                   # Local Docker provider Terraform configuration
│   └── modules/
│       ├── compute/             # ECS, ECR, RDS (prod), EFS (dev), KMS, CloudWatch, ALB
│       └── networking/          # VPC, subnets, IGW, route tables, SGs, optional endpoints
├── docs/                        # Diataxis documentation hub
│   ├── README.md
│   ├── tutorials/
│   ├── how-to/
│   ├── reference/
│   └── explanation/
├── DB/                          # [gitignored] Sibling repo: pnwairfire/DB
├── DBIngest/                    # [gitignored] Sibling repo: simonscmap/DBIngest
├── cmap-node-api/               # [gitignored] Sibling repo: pnwairfire/cmap-node-api
└── cmap-react/                  # [gitignored] Sibling repo: pnwairfire/cmap-react
```

---

## Sibling Sub-Repositories

| Subdirectory | Upstream Repository | Technology | Primary Role |
| :--- | :--- | :--- | :--- |
| `DB/` | `pnwairfire/DB` | Microsoft SQL Server (`Dockerfile`, SQL scripts, CSVs) | Observation tables, catalog metadata (`tblDatasets`, `tblVariables`), analytics (`tblDataset_Stats`, `tblKeywords`), and AirNow test data (`DB/data/`). |
| `DBIngest/` | `simonscmap/DBIngest` | Python 3.11+ (`uv`, `pyodbc`, `pandas`) | Database initialization (`init_db.py`) and dataset ingestion (`ingest_airnow.py`) locally or via ECS Fargate Spot (`DBIngest/Dockerfile`). |
| `cmap-node-api/` | `pnwairfire/cmap-node-api` | Node.js, Express | JWT authentication, catalog endpoints, spatial/temporal queries, and data export API. |
| `cmap-react/` | `pnwairfire/cmap-react` | React, Redux, Redux-Saga, Material-UI | Interactive web portal for catalog browsing, map/chart visualization, and downloads. |

---

## Local Container Services and Ports

Both `docker-compose.yml` and `deploy/local/` run the same core local services. `deploy/local/` additionally defines a `cmap_ingest` image/container on the `cmap_network` bridge network.

| Service | Container Name | Build Context | Host Port | Container Port | Persistence / Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **db** | `cmap_mssql` | `./DB/mssql/Dockerfile` | `1433` | `1433` | Mounts named volume `mssql_data` at `/var/opt/mssql`. |
| **api** | `cmap_node_api` | `./cmap-node-api/Dockerfile` | `8080` | `8080` | Connects to `db:1433`; depends on `db`. |
| **frontend** | `cmap_react_app` | `./cmap-react/Dockerfile` | `3000` | `80` | Calls `http://localhost:8080`; depends on `api`. |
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
| `UW_READER_PASSWORD` | GitHub Actions `RunTask` override | GitHub Actions `RunTask` override | Password for the `uw_cmap_reader` SQL login created by `init_db.py`. |
