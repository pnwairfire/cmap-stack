# Repository Layout and Configuration Reference

`cmap-stack` combines four gitignored sibling repositories at the repo root with the in-repo `cmap-mcp/` server, Docker Compose wiring, Terraform infrastructure, and documentation.

## Directory Tree

```text
cmap-stack/
├── .env.example                   # Root Docker Compose credential template
├── docker-compose.yml             # Local stack (db, api, frontend, optional --profile mcp)
├── README.md                      # Project overview and quickstart
├── .github/workflows/
│   ├── ingest-build-and-run.yml   # DBIngest lint/test, ECR build, ECS Fargate Spot RunTask
│   ├── mcp-ci-cd.yml              # cmap-mcp typecheck/test, ECR push, prod rollout
│   ├── terraform-cd.yml           # Apply dev/prod (manual) or prod (v* tag)
│   ├── terraform-ci.yml           # PR fmt, module tests, plan (dev/prod)
│   └── terraform-destroy.yml      # Manual teardown + optional 5-day dev TTL schedule
├── cmap-mcp/                      # [tracked] Read-only TypeScript/Node 22 MCP server
├── deploy/
│   ├── bootstrap/                 # One-time S3 state bucket (native lockfile) + GitHub OIDC
│   ├── environments/{dev,prod}/   # AWS environment root modules
│   ├── local/                     # Local Docker provider Terraform mirror
│   └── modules/{compute,networking}/
├── docs/
│   ├── START_HERE.md              # Plain-language onboarding for research groups
│   ├── README.md                  # Documentation index
│   ├── tutorials/                 # local-quickstart.md, ingest-custom-dataset.md
│   ├── how-to/                    # use-mcp-server.md, run-ingest-tasks.md, deploy-to-aws.md
│   ├── explanation/               # architecture.md, data-model-and-airnow.md
│   ├── reference/                 # infrastructure.md, repository-layout.md
│   ├── figures/                   # Report figures and screenshots
│   └── cresst/                    # Point-in-time CRESST reporting artifacts
├── DB/                            # [gitignored] pnwairfire/DB
├── DBIngest/                      # [gitignored] pnwairfire/DBIngest
├── cmap-node-api/                 # [gitignored] pnwairfire/cmap-node-api
└── cmap-react/                    # [gitignored] pnwairfire/cmap-react
```

## Local Services and Ports

| Service | Container | Build Context | Host Port | Container Port | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `db` | `cmap_mssql` | `./DB/mssql/Dockerfile` | `1433` | `1433` | Persists `/var/opt/mssql` in named volume `mssql_data`. |
| `api` | `cmap_node_api` | `./cmap-node-api/Dockerfile` | `8080` | `8080` | Connects to `db:1433`. |
| `frontend` | `cmap_react_app` | `./cmap-react/Dockerfile` | `3000` | `80` | Calls `http://localhost:8080`. |
| `cmap-mcp` (`--profile mcp`) | `cmap_mcp` | `./cmap-mcp/Dockerfile` | `${CMAP_MCP_PORT:-3001}` | `3001` | Streamable HTTP (`/mcp`, `/health`); connects to `db:1433`. |
| `ingest` (`deploy/local` only) | `cmap_ingest` | `./DBIngest/Dockerfile` | — | — | One-off container (`restart = "no"`) on `cmap_network`. |

## Environment Variables

### Root `.env` (Template: `.env.example`)

- `MSSQL_SA_PASSWORD` (required) — SQL Server `sa` password (8+ chars with upper, lower, digit, symbol).
- `JWT_SECRET` (required) — Signing secret for API JWT tokens.
- `CMAP_MCP_PORT`, `CMAP_MCP_MSSQL_USER`, `CMAP_MCP_MSSQL_PASSWORD`, `MCP_API_KEY` (optional) — Overrides for the `--profile mcp` Compose service.

### Variables Injected by `docker-compose.yml`

| Service | Variables & Defaults |
| :--- | :--- |
| `db` | `ACCEPT_EULA=Y`, `MSSQL_SA_PASSWORD`, `MSSQL_MEMORY_LIMIT_MB=2048` |
| `api` | `NODE_ENV=development`, `PORT=8080`, `DB_SERVER=db`, `DB_PORT=1433`, `DB_READ_ONLY_USER=sa`, `DB_WRITE_USER=sa`, `DB_READ_ONLY_PASSWORD`, `DB_WRITE_PASSWORD`, `MARIANA_SERVER=db`, `ROSSBY_SERVER=db`, `JWT_SECRET` |
| `frontend` | `NODE_ENV=development`, `REACT_APP_API_URL=http://localhost:8080` |
| `cmap-mcp` | `NODE_ENV=production`, `MCP_TRANSPORT=http`, `PORT=3001`, `MSSQL_HOST=db`, `MSSQL_PORT=1433`, `MSSQL_DATABASE=Opedia`, `MSSQL_USER` (default `sa`), `MSSQL_PASSWORD`, `MSSQL_ENCRYPT=true`, `MSSQL_TRUST_SERVER_CERT=true`, `MSSQL_CA_CERT_PATH`, `MCP_API_KEY` |

### `DBIngest` ECS Runtime Variables

| Variable | AWS `dev` | AWS `prod` | Purpose |
| :--- | :--- | :--- | :--- |
| `DB_SERVER` | `db.cmap.local` | RDS endpoint | Target SQL Server hostname. |
| `DB_PORT` | `1433` | `1433` | Target SQL Server port. |
| `DB_USER` | `sa` | `dbadmin` | Database login. |
| `DB_PASSWORD` | Plaintext env var | Secrets Manager (`cmap-prod-db-password`) | Database password. |
| `INGEST_S3_BUCKET` | *(unset)* | `cmap-prod-ingest-*` | S3 staging bucket for AirNow datasets. |
| `UW_READER_PASSWORD` | GitHub Actions `RunTask` override | GitHub Actions `RunTask` override | Password for `uw_cmap_reader` created by `init_db.py`. |

For `deploy/local/terraform.tfvars` (copied from `terraform.tfvars.example`), set `mssql_sa_password` and `jwt_secret`. For `cmap-mcp/.env` standalone runs, see [cmap-mcp/README.md](../../cmap-mcp/README.md).
