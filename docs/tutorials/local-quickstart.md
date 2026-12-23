# Local Quickstart

This tutorial gets a full local CMAP stack running on your workstation with Docker Compose, loads the 2025 AirNow PM2.5 dataset, and verifies the API, web portal, and optional MCP server.

## Prerequisites

You will need:
- **Git** and **Docker** (Docker Desktop or Docker Engine with Compose v2, `docker compose`)
- **Python 3.11+** and **[uv](https://docs.astral.sh/uv/)** for running ingestion scripts
- **Microsoft ODBC Driver 18** (or 17) for SQL Server installed on your host OS so `pyodbc` can connect to SQL Server
- **Node.js 22+** only if you plan to run `cmap-node-api`, `cmap-react`, or `cmap-mcp` outside Docker

## 1. Clone the Repositories

`cmap-stack` expects its four sibling repositories cloned directly inside its root directory (they are gitignored by `cmap-stack`):

```bash
git clone git@github.com:pnwairfire/cmap-stack.git
cd cmap-stack

git clone git@github.com:pnwairfire/DB.git DB
git clone git@github.com:pnwairfire/DBIngest.git DBIngest
git clone git@github.com:pnwairfire/cmap-node-api.git cmap-node-api
git clone git@github.com:pnwairfire/cmap-react.git cmap-react
```

## 2. Configure Environment Files

Copy the root `.env.example` and set a strong SQL Server password and JWT secret:

```bash
cp .env.example .env
```

```dotenv
MSSQL_SA_PASSWORD=YourStrong!Passw0rd
JWT_SECRET=replace-with-a-random-secret-string
```

SQL Server enforces password complexity (at least 8 characters with uppercase, lowercase, a digit, and a symbol). If the password is too weak, the database container will exit immediately.

Copy the API and frontend templates too (Compose injects the container database variables automatically, so the defaults work out of the box):

```bash
cp cmap-node-api/.env.example cmap-node-api/.env
cp cmap-react/.env.example cmap-react/.env
```

## 3. Start the Stack

Build and start the database (`1433`), API (`8080`), and web portal (`3000`):

```bash
docker compose up -d --build
```

To also start the read-only MCP server on port `3001`, add `--profile mcp`:

```bash
docker compose --profile mcp up -d --build
```

On first boot, `cmap_mssql` runs `DB/mssql/setup.sh` and `DB/mssql/db_init.sql` to create the `Opedia` database and core tables. Watch the logs until SQL Server reports that it is ready for connections, then press `Ctrl+C`:

```bash
docker logs -f cmap_mssql
```

## 4. Load the 2025 AirNow Test Dataset

The `DB/data/` directory includes 2025 AirNow PM2.5 files (`airnow_data_2025.*` and `airnow_meta_2025.*`). Run `ingest_airnow.py` from the repo root using `uv`. Set `DB_TLS_VERIFY=false` so ODBC Driver 18 accepts the local container's self-signed certificate:

```bash
DB_SERVER=localhost \
DB_PORT=1433 \
DB_USER=sa \
DB_PASSWORD='YourStrong!Passw0rd' \
DB_TLS_VERIFY=false \
uv run --project DBIngest python DBIngest/ingest_airnow.py --years 2025
```

This bulk-loads 2025 hourly PM2.5 observations into `dbo.tblAirNow`, computes `JSON_stats`, and registers the dataset in `tblDatasets`, `tblVariables`, `tblDataset_Stats`, `tblKeywords`, and `tblDataset_Regions`.

### Optional: Load Wildfire Perimeters and Smoke Plumes

To test the 3D Globe and 2D SparseMap polygon overlays, load a short date window from the public NIFC WFIGS and NOAA HMS archives (see [Run Ingest Tasks](../how-to/run-ingest-tasks.md) for all flags):

```bash
DB_SERVER=localhost DB_PORT=1433 DB_USER=sa DB_PASSWORD='YourStrong!Passw0rd' DB_TLS_VERIFY=false \
uv run --project DBIngest python DBIngest/ingest_fire_perimeters.py --start-date 2025-08-05 --end-date 2025-08-12

DB_SERVER=localhost DB_PORT=1433 DB_USER=sa DB_PASSWORD='YourStrong!Passw0rd' DB_TLS_VERIFY=false \
uv run --project DBIngest python DBIngest/ingest_hms_smoke.py --start-date 2025-08-05 --end-date 2025-08-12
```

## 5. Verify Everything Works

Check the backend API:

```bash
curl -i http://localhost:8080
```

If you started the MCP profile, check its health endpoint:

```bash
curl http://localhost:3001/health
```

Open `http://localhost:3000` in your browser, search the catalog for `pm25` or `AirNow`, select the dataset, and click **Visualize** to plot observations on the map.

## Next Steps

- Load your own CSV data with [Ingesting a Custom Dataset](ingest-custom-dataset.md).
- Connect Claude, Cursor, or Antigravity using [Use the MCP Server](../how-to/use-mcp-server.md).
- See [Deploy to AWS](../how-to/deploy-to-aws.md) when you are ready to run in the cloud.
