# Ingesting a Custom Dataset

This tutorial is written for scientists, analysts, and non-technical contributors who want to host, organize, and visualize their own environmental datasets using the **Simons Collaborative Marine Atlas Project (CMAP)** framework. You do not need to be a software engineer or database administrator to follow along. With this guide and a modern AI assistant (such as ChatGPT, Claude, or Gemini), you can prepare your data, generate a Python ingestion script, and explore your measurements on the CMAP web dashboard.

---

## 1. Why Use CMAP?

When scientists and analysts collect environmental data—such as ocean temperatures, atmospheric pollution, or marine biology counts—they often run into the same problem: **data is messy, inconsistent, and scattered across incompatible file formats**.

CMAP solves this by establishing a unified "atlas" template inside a structured database:

1. **Standardized Coordinates (Where and When)**: Every measurement is mapped to four dimensions:
   - **Time**: When the measurement was taken (`time`).
   - **Latitude & Longitude**: Where on Earth it was taken (`lat`, `lon`).
   - **Depth**: How deep in the water or high in the atmosphere it was taken (`depth`).
2. **Instant Searchability**: CMAP maintains a search index catalog so you can find datasets by keywords (such as `PM2.5`, `temperature`, or `plankton`).
3. **Interactive Visualization**: Because every dataset shares the same four-dimensional coordinate system, the CMAP web portal can immediately plot and compare different datasets together on maps and charts.

By running a local CMAP stack, you get a private version of this interactive atlas for your own files.

---

## 2. The Overall Workflow

Getting your custom dataset onto the CMAP map involves four phases:

```mermaid
graph TD
    A["1. Launch CMAP Server"] -->|"Docker Compose"| B["Database, API, and Frontend Web App"]
    C["2. Prepare Raw Data CSVs"] -->|"Coords and Values"| D["3. Run Python Ingestion Script"]
    B -->|"Provides SQL Server connection"| D
    D -->|"Inserts data and registers metadata"| B
    D -->|"Computes JSON Statistics"| B
    E["4. Open Web App Dashboard"] -->|"Search and Plot"| F["Interactive Maps and Charts"]
```

1. **Launch the Server Stack**: Start the database, backend API, and frontend web app on your computer using Docker Compose.
2. **Prepare Your Data**: Organize your measurements into tabular CSV files with time, latitude, longitude, and depth columns.
3. **Generate and Run the Ingestion Script**: Use an AI assistant to write a Python script that cleans your coordinates, calculates summary statistics, and loads your data into SQL Server.
4. **Browse and Visualize**: Open `http://localhost:3000` in your browser, search for your dataset, and plot it interactively.

---

## 3. Understanding the CMAP Database Structure

CMAP stores your data in two categories of tables inside **Microsoft SQL Server (MSSQL)** in a database named `Opedia`:

### A. Observation Tables (Your Raw Measurements)

This is where your data points live. Each row represents a single measurement at a point in space and time. For example, for air quality data:

| time | lat | lon | depth | deviceDeploymentID | pm25 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `2025-01-01 00:00:00` | `45.52` | `-122.67` | `0.0` | `Portland_West` | `12.5` |
| `2025-01-01 01:00:00` | `45.52` | `-122.67` | `0.0` | `Portland_West` | `14.1` |

> **Surface and atmospheric data:** For datasets that do not vary by depth (such as surface weather stations or air quality monitors), set `depth` to a constant `0.0`.

### B. Catalog Tables (Metadata and Statistics)

To display your dataset on the website, CMAP reads from several registry tables:

- **`tblDatasets`**: Registers your dataset's short table name, long name, description, and distributor/source.
- **`tblVariables`**: Registers each measurement variable (for example, `pm25`), its human-readable name (`Ambient PM2.5 Concentration`), its units (`UG/M3`), and sets `Visualize = 1` so the frontend displays it in the plotting tool.
- **`tblDataset_Stats`**: Stores spatial and temporal boundaries (minimum and maximum latitude, longitude, and dates) and variable distributions (count, mean, standard deviation, and percentiles) in a structured JSON format. **The map interface relies on this table to know where to zoom and how to scale colors.**
- **`tblKeywords`**: Connects search keywords to your variables so you can find them in the catalog search bar.

For a deeper look at how these tables relate, see [Data Model and AirNow](../explanation/data-model-and-airnow.md).

---

## 4. Use an AI Assistant to Write Your Ingestion Script

The most technical part of the process is writing a Python script to load your CSV files into SQL Server. Fortunately, an AI assistant can write this script for you when given the exact schema and requirements.

Copy the prompt template below, replace the bracketed placeholders with your dataset details, and send it to your AI assistant.

### Copy-Paste AI Prompt Template

```text
Act as an expert Python and SQL database engineer. I have a custom environmental dataset in CSV format that I want to ingest into my local Simons Collaborative Marine Atlas Project (CMAP) SQL Server database.

Here are the details of my dataset:
- File name(s): [e.g., sensor_metadata.csv and sensor_readings.csv]
- Dataset Table Name to create in DB: [e.g., tblMyTemperatureSensor_2026]
- Dataset Long Name: [e.g., Coastline Temperature Readings 2026]
- Variables to measure: [e.g., temp (units: C), humidity (units: %)]
- Source / Distributor: [e.g., Local Weather Watchers]
- Keywords for search: [e.g., temperature, humidity, local weather]
- Description: [e.g., Real-time temperature and humidity observations from the coastal network.]

Please write a Python ingestion script that connects to my local SQL Server database 'Opedia' using environment variables (DB_SERVER defaulting to 'localhost', DB_PORT defaulting to '1433', DB_USER defaulting to 'sa', DB_PASSWORD / MSSQL_SA_PASSWORD, and DB_TLS_VERIFY defaulting to 'false' so TrustServerCertificate=yes for local Docker development). The script must perform the following actions:

1. Connect to SQL Server using `pyodbc`, trying `{ODBC Driver 18 for SQL Server}` and falling back to `{ODBC Driver 17 for SQL Server}` with `Encrypt=yes` and `TrustServerCertificate=yes` when `DB_TLS_VERIFY=false`.
2. Create the observation table in `dbo` if it does not exist, using appropriate SQL datatypes, plus a unique non-clustered index on `(time, lat, lon, depth)` to prevent duplicate coordinate rows.
3. Clean and parse the coordinates from the CSV. Ensure there are `time`, `lat`, `lon`, and `depth` columns (if `depth` is not present, default it to `0.0`).
4. Group observations sharing the exact same `(time, lat, lon, depth)` coordinates and take the mean of numeric measurements so the unique index does not fail on duplicates.
5. Bulk insert the measurements using `cursor.fast_executemany = True` in chunks of 50,000 rows.
6. Calculate spatial, temporal, and variable statistics (min, max, count, mean, std, 25%, 50%, 75% percentiles) and serialize them as JSON for `tblDataset_Stats`.
7. Insert or update the metadata records in `tblDatasets`, `tblVariables` (setting `Visualize = 1`), `tblDataset_Stats` (with the JSON statistics), and `tblKeywords`.
8. Use explicit transaction controls (`commit` and `rollback`) so errors do not leave the database in a partial state.

Model this after `DBIngest/ingest_airnow.py` in CMAP, keeping the code clear, well-commented, and easy to run from the command line.
```

---

## 5. Step-by-Step Execution Guide

If you have not already set up the local CMAP stack, complete the [Local Quickstart Tutorial](local-quickstart.md) first so your `.env` files and Docker containers are ready.

### Step 1: Start the CMAP Server Stack

From the root of `cmap-stack` (where `docker-compose.yml` lives), start the database, API, and frontend containers:

```bash
docker compose up -d
```

### Step 2: Prepare Your Python Environment

If you use `uv` (recommended), `DBIngest` already defines the required dependencies (`pandas`, `numpy`, `pyarrow`, `pyodbc`) in `DBIngest/pyproject.toml`. You can sync the environment with:

```bash
uv sync --project DBIngest
```

If you are using a standard Python virtual environment instead of `uv`, install the packages with `pip`:

```bash
pip install pandas numpy pyarrow pyodbc
```

> **ODBC Driver Requirement:** On Linux and macOS, you must also have the **Microsoft ODBC Driver 18 (or 17) for SQL Server** installed on your system so `pyodbc` can connect to SQL Server.

### Step 3: Run Your Custom Ingestion Script

Save the Python script generated by your AI assistant in `DBIngest/` (for example, `DBIngest/insert_my_custom_data.py`), place your CSV files where the script expects them, and run it with your database password:

```bash
DB_PASSWORD='YourStrong!Passw0rd' \
DB_TLS_VERIFY=false \
uv run --project DBIngest python DBIngest/insert_my_custom_data.py
```

Wait for the script to finish. It will print progress as it processes chunks and registers metadata.

---

## 6. Verifying Your Ingested Data

1. **Open the Web Dashboard**: Navigate to `http://localhost:3000` in your browser.
2. **Search the Catalog**: Type one of your registered keywords (such as `temperature`) into the catalog search box. Your dataset should appear in the results.
3. **Visualize**: Select your dataset, choose a variable, and click **Visualize**. You should see your coordinates plotted on the map and be able to generate time-series charts.

---

## Common Troubleshooter Q&A (AI Prompt Guide)

If something goes wrong, paste the error message into your AI assistant using one of the prompts below:

- **Error: "Unique Index Violation" or duplicate key error**
  - *What it means*: Your raw CSV contains multiple rows with the exact same `time`, `lat`, `lon`, and `depth`, which the unique index rejects.
  - *AI Prompt*: *"My ingestion script failed with a unique index / duplicate key error. Update the Python script to group by `time`, `lat`, `lon`, and `depth` and aggregate the measurement columns (for example, using `.mean()`) before inserting."*
- **Error: "Visualize button is greyed out" or dataset does not appear in the plotter**
  - *What it means*: `Visualize` is not set to `1` in `tblVariables`, or `JSON_stats` in `tblDataset_Stats` is missing required keys.
  - *AI Prompt*: *"My dataset appears in the catalog search, but I cannot plot it on the map. Check the metadata queries in my Python script and ensure `Visualize` is set to `1` in `tblVariables` and `JSON_stats` in `tblDataset_Stats` includes `time.min`, `time.max`, `lat.min`, `lat.max`, `lon.min`, `lon.max`, and variable percentile sub-objects."*
- **Error: "Driver not found" or TLS certificate error from `pyodbc`**
  - *What it means*: `pyodbc` cannot find the Microsoft ODBC Driver, or ODBC Driver 18 rejected the local container's self-signed TLS certificate.
  - *AI Prompt*: *"I am running my Python ingestion script on [Windows / macOS / Linux / WSL] and `pyodbc` failed with a driver or SSL certificate error. How do I install Microsoft ODBC Driver 18 for SQL Server and set `Encrypt=yes;TrustServerCertificate=yes` in the connection string?"*
