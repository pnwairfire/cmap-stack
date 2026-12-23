# Run Database Initialization and Ingest Tasks

All database initialization and ingestion scripts live in `DBIngest/`. You can run them locally against Docker SQL Server with `uv`, or remotely on AWS ECS Fargate Spot via GitHub Actions.

## Local Execution (`uv`)

Requires Python 3.11+, `uv`, Microsoft ODBC Driver 18 (or 17) for SQL Server, and a running SQL Server container (`docker compose up -d` or `deploy/local/`).

Sync dependencies once:

```bash
uv sync --project DBIngest --group dev
```

All modern loaders (`init_db.py`, `ingest_airnow.py`, `ingest_hms_fire.py`, `ingest_fire_perimeters.py`, `ingest_hms_smoke.py`) read connection settings from environment variables:

| Variable | Required | Default | Notes |
| :--- | :--- | :--- | :--- |
| `DB_SERVER` | Yes | `localhost` | Hostname or IP (`localhost` locally, RDS endpoint in `prod`). |
| `DB_PORT` | No | `1433` | Appended automatically unless `DB_SERVER` already includes `,port`. |
| `DB_USER` | Yes | `sa` | Admin login (`sa` locally, `dbadmin` on RDS). |
| `DB_PASSWORD` | Yes | — | Password for `DB_USER` (falls back to `MSSQL_SA_PASSWORD`). |
| `DB_TLS_VERIFY` | No | `true` | Set `false` for local Docker SQL Server's self-signed certificate. |
| `UW_READER_PASSWORD` | No | `""` | Used by `init_db.py` to create or update the read-only `uw_cmap_reader` login. |

### 1. Initialize the `Opedia` Schema

Run from the `cmap-stack` root so `init_db.py` finds `DB/mssql/db_init.sql` and `DB/mssql/build/`:

```bash
DB_SERVER=localhost DB_PORT=1433 DB_USER=sa DB_PASSWORD='<MSSQL_SA_PASSWORD>' DB_TLS_VERIFY=false \
uv run --project DBIngest python DBIngest/init_db.py
```

This creates the `Opedia` database, runs table/UDF/USP scripts, and provisions `uw_cmap_reader` (`db_datareader` + `EXECUTE` on `dbo`) when `UW_READER_PASSWORD` is set.

### 2. AirNow PM2.5 (`ingest_airnow.py`)

Discovers `airnow_data_<YEAR>.{parquet,csv}` and `airnow_meta_<YEAR>.{parquet,csv}` in `data/` and `DB/data/` (preferring `.parquet`), deletes existing rows per target year for idempotency, deduplicates on `(time, lat, lon, depth)`, loads `dbo.tblAirNow`, and updates catalog metadata.

```bash
DB_SERVER=localhost DB_PORT=1433 DB_USER=sa DB_PASSWORD='<MSSQL_SA_PASSWORD>' DB_TLS_VERIFY=false \
uv run --project DBIngest python DBIngest/ingest_airnow.py --years 2025
```

Common flags:
- `--years 2022 2023 2024 2025` — omit to ingest every discovered year.
- `--table-name tblAirNow` — target table name.
- `--truncate` — truncate the table before loading.
- `--max-db-mb 85000.0` — safety stop before exhausting storage (lower to `8500.0` on SQL Server Express).
- `--s3-bucket` / `--s3-prefix` — stream files from S3 (`INGEST_S3_BUCKET` / `INGEST_S3_PREFIX` in `prod` ECS).

### 3. NOAA HMS Active Fire Detections (`ingest_hms_fire.py`)

Streams daily NOAA NESDIS HMS fire point text files over HTTPS into `dbo.tblHMS_Fire_Points`:

```bash
DB_SERVER=localhost DB_PORT=1433 DB_USER=sa DB_PASSWORD='<MSSQL_SA_PASSWORD>' DB_TLS_VERIFY=false \
uv run --project DBIngest python DBIngest/ingest_hms_fire.py --years 2025
```

Supports `--years` (defaults to `2022 2023 2024 2025`), `--table-name` (`tblHMS_Fire_Points`), `--truncate`, and `--max-db-mb` (`85000.0`).

### 4. Fire Perimeters and Smoke Plumes (`ingest_fire_perimeters.py`, `ingest_hms_smoke.py`)

Both loaders fetch directly from public federal APIs (NIFC WFIGS ArcGIS REST and NOAA NESDIS HMS shapefiles), simplify and repair polygon geometries, and register `dbo.tblFire_Perimeters` and `dbo.tblHMS_Smoke_Plumes` with `Visualize = 0` so upstream UW point plotters ignore them safely:

```bash
# NIFC WFIGS fire perimeters (also accepts --start-date/--end-date or --file local.geojson.gz)
DB_SERVER=localhost DB_PORT=1433 DB_USER=sa DB_PASSWORD='<MSSQL_SA_PASSWORD>' DB_TLS_VERIFY=false \
uv run --project DBIngest python DBIngest/ingest_fire_perimeters.py --years 2024 2025

# NOAA HMS smoke plumes
DB_SERVER=localhost DB_PORT=1433 DB_USER=sa DB_PASSWORD='<MSSQL_SA_PASSWORD>' DB_TLS_VERIFY=false \
uv run --project DBIngest python DBIngest/ingest_hms_smoke.py --start-date 2025-08-05 --end-date 2025-08-12
```

### 5. Local Lint, Typecheck, and Tests

Matches the CI checks in `.github/workflows/ingest-build-and-run.yml`:

```bash
cd DBIngest
uv run ruff check init_db.py ingest_airnow.py polygon_utils.py ingest_fire_perimeters.py ingest_hms_smoke.py tests/test_polygons.py
uv run ruff format --check init_db.py ingest_airnow.py polygon_utils.py ingest_fire_perimeters.py ingest_hms_smoke.py tests/test_polygons.py
uv run ty check init_db.py ingest_airnow.py polygon_utils.py ingest_fire_perimeters.py ingest_hms_smoke.py tests/test_polygons.py
uv run pytest tests/test_polygons.py
```

## Running on AWS ECS Fargate Spot

Pushing changes under `DBIngest/**` or `DB/**` to `main` runs `.github/workflows/ingest-build-and-run.yml`, which lints, tests, builds `DBIngest/Dockerfile`, and pushes the image to ECR (`cmap-ingest` or `cmap-ingest-dev`) tagged with the commit SHA.

To launch an on-demand ECS `FARGATE_SPOT` task from GitHub:

1. Open **Actions → Ingest Image & DB Task Runner → Run workflow**.
2. Choose `environment` (`prod` or `dev`) and `action`:
   - `build-only` — build and push to ECR without running a task
   - `init-db` — runs `init_db.py` (injecting `UW_READER_PASSWORD`)
   - `ingest-airnow-2025` / `ingest-airnow-all` — runs `ingest_airnow.py`
   - `ingest-fire-perimeters` — runs `ingest_fire_perimeters.py`
   - `ingest-hms-smoke` — runs `ingest_hms_smoke.py`

*(Note: `ingest_hms_fire.py` is currently run manually or via an explicit ECS command override; it is not yet a workflow dropdown option.)*

Check task status from the AWS CLI:

```bash
aws ecs list-tasks --cluster cmap-ecs-cluster --family cmap-ingest
aws ecs describe-tasks --cluster cmap-ecs-cluster --tasks <TASK_ARN>
```

ECS logs stream to CloudWatch log groups `/ecs/cmap` (`prod`) and `/ecs/cmap-dev` (`dev`).
