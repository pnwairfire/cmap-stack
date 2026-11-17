# How to Run Database Initialization and AirNow Ingest Tasks

This guide explains how to run `DBIngest` tasks—schema initialization (`init_db.py`) and AirNow PM2.5 ingestion (`ingest_airnow.py`)—both locally with `uv` and remotely on AWS ECS Fargate Spot via GitHub Actions.

---

## Running Locally with `uv`

### Prerequisites

- **Python 3.11+** and **`uv`** installed.
- **Microsoft ODBC Driver 18 for SQL Server** (or Driver 17) installed on your workstation.
- A running SQL Server instance (for example, via `docker compose up -d` or `deploy/local/`).
- The sibling `DB/` and `DBIngest/` repositories cloned inside `cmap-stack/`.

### 1. Sync Python Dependencies

```bash
cd DBIngest
uv sync --group dev
```

### 2. Initialize the Database Schema (`init_db.py`)

`DBIngest/init_db.py` runs `DB/mssql/db_init.sql`, executes two passes over `DB/mssql/build/tables/{core,api,model,observation,satellite}`, runs `udf/` and `usp/` scripts, and optionally provisions the least-privilege `uw_cmap_reader` login (`db_datareader` + `EXECUTE` on `dbo`).

Required and optional environment variables:

| Variable | Required | Default | Notes |
| :--- | :--- | :--- | :--- |
| `DB_SERVER` | Yes | — | Hostname or IP (e.g., `localhost`). |
| `DB_PORT` | No | `1433` | Appended to `DB_SERVER` if no `,` is present. |
| `DB_USER` | Yes | — | Admin user (e.g., `sa` locally, `dbadmin` on RDS). |
| `DB_PASSWORD` | Yes | — | Password for `DB_USER`. |
| `DB_TLS_VERIFY` | No | `true` | Set to `false` for local Docker SQL Server with a self-signed certificate. |
| `UW_READER_PASSWORD` | No | `""` | If set, creates or updates the `uw_cmap_reader` login and `Opedia` user. |

Run from the `cmap-stack` root directory against a local Docker SQL Server container (so `init_db.py` can locate `DB/mssql/db_init.sql` and `DB/mssql/build/`):

```bash
DB_SERVER=localhost \
DB_PORT=1433 \
DB_USER=sa \
DB_PASSWORD="<MSSQL_SA_PASSWORD>" \
DB_TLS_VERIFY=false \
uv run --project DBIngest python DBIngest/init_db.py
```

### 3. Ingest AirNow PM2.5 Data (`ingest_airnow.py`)

`DBIngest/ingest_airnow.py` discovers `airnow_data_<YEAR>.{parquet,csv}` and `airnow_meta_<YEAR>.{parquet,csv}` files in `data/` and `DB/data/` (preferring `.parquet`), deletes any existing rows for each target calendar year for idempotency, bulk-inserts observations into `dbo.tblAirNow`, and updates `tblDatasets`, `tblVariables`, `tblDataset_Stats`, and `tblKeywords`.

Supported CLI flags:

| Flag | Default | Description |
| :--- | :--- | :--- |
| `--years` | All discovered years | Space-separated list of years to ingest (e.g., `--years 2025`). |
| `--table-name` | `tblAirNow` | Target SQL Server observation table name. |
| `--truncate` | `false` | Truncate the target table before loading. |
| `--max-db-mb` | `8500.0` | Safety guard stopping before SQL Server Express's 10,240 MB cap. |

Run for the 2025 dataset locally:

```bash
cd DBIngest
DB_SERVER=localhost \
DB_PORT=1433 \
DB_USER=sa \
DB_PASSWORD="<MSSQL_SA_PASSWORD>" \
DB_TLS_VERIFY=false \
uv run python ingest_airnow.py --years 2025
```

Omit `--years` to ingest all available years discovered in `data/` and `DB/data/`.

### 4. Run Local Lint and Type Checks

Match the CI checks defined in `.github/workflows/ingest-build-and-run.yml`:

```bash
cd DBIngest
uv run ruff check init_db.py ingest_airnow.py
uv run ruff format --check init_db.py ingest_airnow.py
uv run ty check init_db.py ingest_airnow.py
```

---

## Running on AWS ECS Fargate Spot (`ingest-build-and-run.yml`)

Remote builds and one-off ECS tasks are managed by [`.github/workflows/ingest-build-and-run.yml`](../../.github/workflows/ingest-build-and-run.yml).

### Automatic Image Builds

Pushing to `main` with changes under `DBIngest/**` or `DB/**` automatically runs:

1. `lint-and-typecheck`: Runs `ruff check`, `ruff format --check`, and `ty check` on `init_db.py` and `ingest_airnow.py`.
2. `build-push`: Builds `DBIngest/Dockerfile` (which bundles `DBIngest/`, `DB/mssql/db_init.sql`, `DB/mssql/build/`, `DB/data/`, and `data/` plus the AWS RDS CA bundle and Microsoft ODBC Driver 18) and pushes it to ECR tagged with `${{ github.sha }}`.

### Manual Task Execution (`workflow_dispatch`)

To run a database task in `prod` or `dev`:

1. Open **Actions** -> **Ingest Image & DB Task Runner** in GitHub.
2. Click **Run workflow**.
3. Select **Target environment** (`prod` or `dev`).
4. Select **Task to execute** (`action`):
   - `build-only`: Lint, typecheck, build, and push the ingest image to ECR without launching an ECS task.
   - `init-db`: Launches an ECS task running `uv run --no-dev python init_db.py`, injecting `UW_READER_PASSWORD` from GitHub Secrets.
   - `ingest-airnow-2025`: Launches an ECS task running `uv run --no-dev python ingest_airnow.py --years 2025`.
   - `ingest-airnow-all`: Launches an ECS task running `uv run --no-dev python ingest_airnow.py`.

### ECS Runtime Configuration Used by the Workflow

| Setting | `prod` | `dev` |
| :--- | :--- | :--- |
| ECR Repository | `cmap-ingest` | `cmap-ingest-dev` |
| ECS Cluster | `cmap-ecs-cluster` | `cmap-dev-ecs-cluster` |
| Task Definition | `cmap-ingest` | `cmap-ingest-dev` |
| Security Group | `cmap-ecs-tasks-sg` | `cmap-dev-ecs-sg` |
| Capacity Provider | `FARGATE_SPOT` | `FARGATE_SPOT` |
| Subnets / Public IP | `cmap-public-subnet-*`, `ENABLED` | `cmap-dev-pub-*`, `ENABLED` |

### Monitoring Running Tasks

Check task status and CloudWatch logs from the AWS CLI:

```bash
# List recently started or stopped ingest tasks in prod
aws ecs list-tasks --cluster cmap-ecs-cluster --family cmap-ingest

# Describe a specific task
aws ecs describe-tasks --cluster cmap-ecs-cluster --tasks <TASK_ARN>
```
