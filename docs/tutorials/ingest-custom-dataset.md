# Ingesting a Custom Dataset

This guide is for scientists and analysts who want to load their own environmental dataset into a local CMAP stack. You do not need to be a database administrator; with a running local stack and an AI coding assistant, you can generate an ingestion script, load your files, and plot your measurements on the CMAP web portal.

If you have not started the local stack yet, finish the [Local Quickstart](local-quickstart.md) first.

## What CMAP Expects

CMAP stores point and gridded observations inside a Microsoft SQL Server database named `Opedia`. Every observation table uses the same four coordinate columns:

- `time` — timestamp of the measurement
- `lat` and `lon` — decimal latitude and longitude
- `depth` — depth in meters (positive downward). For surface or atmospheric measurements, set `depth` to `0.0` on every row so the web portal automatically hides the depth slider.

Here is how a simple surface dataset looks once loaded:

| time | lat | lon | depth | deviceDeploymentID | pm25 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `2025-01-01 00:00:00` | `45.52` | `-122.67` | `0.0` | `Portland_West` | `12.5` |
| `2025-01-01 01:00:00` | `45.52` | `-122.67` | `0.0` | `Portland_West` | `14.1` |

Alongside your observation table, your script must register metadata in four catalog tables so the website can discover, zoom to, and plot your data:

- `tblDatasets` — dataset table name, title, description, and source
- `tblVariables` — variable column name, units, spatial/temporal bounds, and `Visualize = 1`
- `tblDataset_Stats` — JSON bounds and percentiles (`min`, `max`, `mean`, `std`, `count`, `25%`, `50%`, `75%`) used by the map to set zoom bounds and color scales
- `tblKeywords` and `tblDataset_Regions` — search terms and regional tags

For full schema details, see [Data Model & AirNow](../explanation/data-model-and-airnow.md).

### Working with Polygon Data

Outlines such as fire perimeters or smoke plumes follow a slightly different pattern: they store simplified GeoJSON in a `geometry_geojson` column alongside centroid coordinates (`time`, `lat`, `lon`, `depth = 0.0`) and bounding-box columns (`min_lat`, `max_lat`, `min_lon`, `max_lon`), and register with `Visualize = 0` so legacy scalar plotters do not try to scatter-plot GeoJSON strings. See [Polygon Overlay Tables](../explanation/data-model-and-airnow.md#polygon-overlay-tables) and `DBIngest/polygon_utils.py` for the working template.

## Generate an Ingestion Script with an AI Assistant

The most technical step is writing a Python script that reshapes your files, handles duplicates on `(time, lat, lon, depth)`, inserts rows in batches, and registers catalog metadata.

Paste the template below into your AI assistant with your dataset details filled in:

```text
Act as a Python and SQL Server engineer. I have a custom environmental dataset in CSV format to ingest into my local CMAP SQL Server database ('Opedia').

Dataset details:
- File name(s): [e.g., sensor_metadata.csv and sensor_readings.csv]
- Table name to create in dbo: [e.g., tblMyTemperatureSensor_2026]
- Dataset long name: [e.g., Coastline Temperature Readings 2026]
- Variables and units: [e.g., temp (C), humidity (%)]
- Source / distributor: [e.g., Local Weather Watchers]
- Search keywords: [e.g., temperature, humidity, coastal]
- Description: [e.g., Hourly temperature and humidity readings from coastal sensors.]

Write a standalone Python script modeled after `DBIngest/ingest_airnow.py` that reads connection settings from environment variables (`DB_SERVER=localhost`, `DB_PORT=1433`, `DB_USER=sa`, `DB_PASSWORD`, `DB_TLS_VERIFY=false`) and:
1. Connects with `pyodbc` using ODBC Driver 18 (falling back to Driver 17), with `Encrypt=yes` and `TrustServerCertificate=yes` when `DB_TLS_VERIFY=false`.
2. Creates the `dbo` observation table if absent with a unique non-clustered index on `(time, lat, lon, depth)`.
3. Parses timestamps and coordinates, defaulting `depth` to `0.0` if absent.
4. Aggregates or deduplicates rows sharing the exact same `(time, lat, lon, depth)` so the unique index does not fail.
5. Bulk-inserts with `cursor.fast_executemany = True` in chunks of 10,000–50,000 rows.
6. Computes `JSON_stats` (min, max, count, mean, std, 25%, 50%, 75%) and upserts `tblDatasets`, `tblVariables` (`Visualize = 1`), `tblDataset_Stats`, `tblKeywords`, and `tblDataset_Regions`.
7. Commits cleanly per batch and rolls back on errors.
```

## Run Your Script

1. Make sure the local stack is running (`docker compose up -d`).
2. Sync Python dependencies inside `DBIngest`:

```bash
uv sync --project DBIngest
```

3. Save your script (for example, `DBIngest/ingest_my_dataset.py`) and run it:

```bash
DB_SERVER=localhost \
DB_PORT=1433 \
DB_USER=sa \
DB_PASSWORD='YourStrong!Passw0rd' \
DB_TLS_VERIFY=false \
uv run --project DBIngest python DBIngest/ingest_my_dataset.py
```

4. Open `http://localhost:3000`, search for one of your keywords, select your dataset, and click **Visualize**.

## Common Errors

- **Unique index violation / duplicate key error:** Two rows share the same `(time, lat, lon, depth)`. Have your script group by `(time, lat, lon, depth)` and average duplicate numeric values (or drop duplicates) before inserting.
- **Dataset appears in search, but Visualize is disabled:** Check that `tblVariables.Visualize = 1` and that `tblDataset_Stats.JSON_stats` contains `time`, `lat`, `lon`, `depth`, and your variable's percentile keys.
- **`pyodbc` driver or TLS certificate error:** Install Microsoft ODBC Driver 18 for SQL Server for your OS and make sure `DB_TLS_VERIFY=false` is set when connecting to local Docker SQL Server.
