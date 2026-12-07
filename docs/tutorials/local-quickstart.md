# Local Quickstart Tutorial

This tutorial walks you through setting up and running the full **Simons Collaborative Marine Atlas Project (CMAP)** stack on your local machine using Docker Compose, loading the 2025 AirNow PM2.5 test dataset, and verifying both the backend API and the React web portal.

By the end of this tutorial, you will have:

- A running local Microsoft SQL Server (`Opedia`) database, Node.js API, and React frontend.
- The 2025 AirNow PM2.5 dataset ingested into SQL Server with catalog metadata and summary statistics.
- Verified responses from `http://localhost:8080` and interactive plots in `http://localhost:3000`.

---

## 1. Prerequisites

Before you begin, install the following tools on your workstation:

| Tool | Purpose | Notes |
| :--- | :--- | :--- |
| **Git** | Clone `cmap-stack` and sibling repositories | Any recent version. |
| **Docker & Docker Compose** | Run SQL Server, `cmap-node-api`, and `cmap-react` | Docker Desktop or Docker Engine with Compose v2 (`docker compose`). |
| **Python 3.11+ and `uv`** | Run `DBIngest` ingestion scripts | `DBIngest/pyproject.toml` targets Python `>=3.11`. Python 3.8+ works if installing `pandas`, `numpy`, and `pyodbc` manually. |
| **Microsoft ODBC Driver 17 or 18** | Connect Python (`pyodbc`) to SQL Server | Required on your host OS for running `DBIngest` scripts locally. |
| **Node.js** *(optional)* | Run `cmap-node-api` or `cmap-react` outside Docker | Only needed if you plan to run the API or frontend directly on your host instead of in containers. |

---

## 2. Clone the Repositories

`cmap-stack` is an orchestrator repository. Its four sibling repositories are cloned into the root of `cmap-stack` as gitignored subdirectories:

```bash
git clone git@github.com:pnwairfire/cmap-stack.git
cd cmap-stack

git clone git@github.com:pnwairfire/DB.git DB
git clone git@github.com:simonscmap/DBIngest.git DBIngest
git clone git@github.com:pnwairfire/cmap-node-api.git cmap-node-api
git clone git@github.com:pnwairfire/cmap-react.git cmap-react
```

Your directory structure should now look like this:

```text
cmap-stack/
├── DB/
├── DBIngest/
├── cmap-node-api/
├── cmap-react/
├── deploy/
├── docs/
├── .env.example
└── docker-compose.yml
```

---

## 3. Configure Environment Files and Credentials

### Root Stack Environment (`.env`)

Copy `.env.example` to `.env` in the `cmap-stack` root:

```bash
cp .env.example .env
```

Edit `.env` and set strong values for `MSSQL_SA_PASSWORD` and `JWT_SECRET`:

```dotenv
# Database configuration
MSSQL_SA_PASSWORD=YourStrong!Passw0rd

# JWT configuration
JWT_SECRET=replace-with-a-random-secret-string
```

> **Password complexity:** SQL Server enforces password complexity (at least 8 characters, including uppercase letters, lowercase letters, digits, and symbols). If `MSSQL_SA_PASSWORD` does not meet these requirements, the database container will fail to start.

### Backend API Environment (`cmap-node-api/.env`)

Copy the API environment template:

```bash
cp cmap-node-api/.env.example cmap-node-api/.env
```

When running via `docker-compose.yml`, Compose automatically injects `DB_SERVER=db`, `DB_PORT=1433`, `DB_READ_ONLY_USER=sa`, `DB_WRITE_USER=sa`, `MARIANA_SERVER=db`, `ROSSBY_SERVER=db`, `MSSQL_SA_PASSWORD`, and `JWT_SECRET` into the `api` container. If you also plan to run `cmap-node-api` directly on your host outside Docker, update `DB_SERVER=localhost`, `DB_PORT=1433`, `DB_READ_ONLY_PASSWORD`, `DB_WRITE_PASSWORD`, and `JWT_SECRET` inside `cmap-node-api/.env`.

### Frontend Portal Environment (`cmap-react/.env`)

Copy the React environment template:

```bash
cp cmap-react/.env.example cmap-react/.env
```

The default values in `cmap-react/.env.example` (`SKIP_PREFLIGHT_CHECK=true`, `NODE_ENV=development`, `REACT_APP_ENABLE_SENTRY=false`) work out of the box for local development.

### Ingestion Credentials (`DBIngest/login/credentials.py`)

Copy the credentials template in `DBIngest/login/`:

```bash
cp DBIngest/login/credentials.py.example DBIngest/login/credentials.py
```

Edit `DBIngest/login/credentials.py` so `psw_rainier` and `psw_beast` match the `MSSQL_SA_PASSWORD` you set in `.env`:

```python
usr_rainier = 'sa'
psw_rainier = 'YourStrong!Passw0rd'
ip_rainier = 'localhost'
port_rainier = '1433'

usr_beast = 'sa'
psw_beast = 'YourStrong!Passw0rd'
ip_beast = 'localhost'
port_beast = '1433'
```

---

## 4. Start the Docker Compose Stack

Build and start the database, API, and frontend containers in the background:

```bash
docker compose up -d --build
```

This starts three core services defined in `docker-compose.yml`:

- `cmap_mssql` (`db`) on port `1433`
- `cmap_node_api` (`api`) on port `8080`
- `cmap_react_app` (`frontend`) on port `3000`

To also build and run the optional read-only MCP server (`cmap_mcp` on port `3001`), include the `mcp` Compose profile:

```bash
docker compose --profile mcp up -d --build
```

### Wait for Database Initialization

On the first boot, `cmap_mssql` runs `DB/mssql/setup.sh` and `DB/mssql/db_init.sql` to create the `Opedia` database, core tables, user-defined functions, and stored procedures. Watch the logs until initialization completes:

```bash
docker logs -f cmap_mssql
```

Once the setup script finishes and SQL Server reports that it is ready for client connections, press `Ctrl+C` to exit the log stream.

---

## 5. Ingest the 2025 AirNow Test Dataset

The `DB/data/` directory includes 2025 AirNow PM2.5 data (`airnow_data_2025.parquet` / `airnow_data_2025.csv` and `airnow_meta_2025.parquet` / `airnow_meta_2025.csv`).

Run the ingestion script from the `cmap-stack` root using `uv`. Because the local SQL Server container uses a self-signed TLS certificate, set `DB_TLS_VERIFY=false` when using ODBC Driver 18:

### Option A: Using `ingest_airnow.py` (Recommended)

```bash
DB_SERVER=localhost \
DB_PORT=1433 \
DB_USER=sa \
DB_PASSWORD='YourStrong!Passw0rd' \
DB_TLS_VERIFY=false \
uv run --project DBIngest python DBIngest/ingest_airnow.py --years 2025
```

### Option B: Using `insert_airnow_2025.py`

If you configured `DBIngest/login/credentials.py`, you can also run the standalone 2025 loader:

```bash
DB_TLS_VERIFY=false uv run --project DBIngest python DBIngest/insert_airnow_2025.py
```

Both commands bulk-load the 2025 observations, compute summary statistics, and register the dataset in `tblDatasets`, `tblVariables`, `tblDataset_Stats`, and `tblKeywords`. Option A (`ingest_airnow.py`) writes to `dbo.tblAirNow`, whereas Option B (`insert_airnow_2025.py`) writes to `dbo.tblAirNow_2025` (and downsamples to 6-hourly resolution when `DB_SERVER` contains `dev` or `local`).

### Optional: Ingest Polygon Overlays (Fire Perimeters & NOAA HMS Smoke Plumes)

To test the 3D Globe and 2D SparseMap polygon overlays alongside AirNow PM2.5, you can also run the public NIFC WFIGS fire perimeter and NOAA HMS smoke plume loaders (see [Run Ingest Tasks](../how-to/run-ingest-tasks.md) for all flags):

```bash
DB_SERVER=localhost DB_PORT=1433 DB_USER=sa DB_PASSWORD='YourStrong!Passw0rd' DB_TLS_VERIFY=false \
uv run --project DBIngest python DBIngest/ingest_fire_perimeters.py --start-date 2025-07-01 --end-date 2025-07-15

DB_SERVER=localhost DB_PORT=1433 DB_USER=sa DB_PASSWORD='YourStrong!Passw0rd' DB_TLS_VERIFY=false \
uv run --project DBIngest python DBIngest/ingest_hms_smoke.py --start-date 2025-07-01 --end-date 2025-07-15
```

---

## 6. Verify the Running Stack

### Verify the Backend API (`http://localhost:8080`)

Check that the API container is responding:

```bash
curl -i http://localhost:8080
```

You should receive an HTTP response from the Express server (and you can check `docker logs cmap_node_api` if you want to inspect startup logs).

### Verify the React Portal (`http://localhost:3000`)

1. Open `http://localhost:3000` in your browser.
2. Open the **Catalog** or search bar and search for `pm25` or `AirNow`.
3. Select the AirNow dataset and click **Visualize** to plot PM2.5 observations on the map and inspect time-series charts.

---

## Next Steps

- To load your own CSV datasets into your local stack, follow [Ingesting a Custom Dataset](ingest-custom-dataset.md).
- To learn how the four sibling repositories fit together, read [System Architecture](../explanation/architecture.md).
- To deploy CMAP to AWS, see [Bootstrap AWS Infrastructure](../how-to/bootstrap-aws.md) and [Deploy Environments](../how-to/deploy-environments.md).
