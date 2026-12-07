# CMAP Data Model and AirNow Integration

This document explains how the CMAP (Collaborative Marine Atlas Project) SQL Server database (`Opedia`) organizes observation, catalog, and analytics tables, and how wide-format AirNow / AirMonitor surface air quality data is transformed to fit that model.

---

## 1. CMAP Three-Tier Database Structure

CMAP structures every dataset in SQL Server around three coordinated layers:

1. **Observation Tables** (for example, `tblSeaFlow`, `tblArgoCore_REP`, `tblAirNow`, `tblAirNow_2025`, or `tblHMS_Fire_Points`):
   - Store the actual measurements in a **long (tidy) relational layout**.
   - Every observation row pairs four mandatory coordinate dimensions—`time` (`datetime`), `lat` (`float`), `lon` (`float`), and `depth` (`float`)—with one or more measured variable columns (such as `pm25`) and optional site/device identifiers.
   - Indexed uniquely on `(time, lat, lon, depth)` for fast spatial and temporal slicing:
     ```sql
     [time] datetime NOT NULL,
     [lat] float NOT NULL,
     [lon] float NOT NULL,
     [depth] float NOT NULL,
     [variable_name] float NULL
     -- optional site/device tags
     ```

2. **Metadata Catalog Tables** (`tblDatasets`, `tblVariables`, and lookup tables):
   - **`tblDatasets`**: Core registry of datasets (dataset name, long name, source, distributor, description, climatology status).
   - **`tblVariables`**: Variable catalog mapping SQL column short names (`Short_Name`) to descriptions, units, spatial/temporal coverage bounds (`Lat_Coverage_Begin`/`End`, `Temporal_Coverage_Begin`/`End`), the `Visualize` flag, and foreign keys referencing normalized lookup tables:
     - `Temporal_Res_ID` (`tblTemporal_Resolutions`, e.g., Hourly, Monthly)
     - `Spatial_Res_ID` (`tblSpatial_Resolutions`, e.g., Regular, Irregular)
     - `Sensor_ID` (`tblSensors`, e.g., In-Situ, Satellite)
     - `Make_ID` (`tblMakes`, e.g., Observation, Model)
     - `Process_ID` (`tblProcess_Levels`)
     - `Study_Domain_ID` (`tblStudy_Domains`, e.g., Atmosphere, Oceanography)

3. **Analytics and Discovery Tables** (`tblDataset_Stats`, `tblKeywords`, `tblDataset_Regions`):
   - **`tblDataset_Stats`**: Stores a precomputed `JSON_stats` payload containing temporal/spatial bounds and distribution quantiles (`count`, `mean`, `std`, `min`, `25%`, `50%`, `75%`, `max`) for every dataset and variable.
   - **`tblKeywords`**: Maps `var_ID` records to searchable keywords (for example, `"PM2.5"`, `"air quality"`, `"pollution"`, `"EPA"`).
   - **`tblDataset_Regions` / `tblRegions`**: Associates datasets with geographic regions so regional catalog filters return matching datasets.

---

## 2. Schema Comparison: CMAP vs. AirMonitor (AirNow)

AirNow sample files (`airnow_data_2025.csv` and `airnow_meta_2025.csv`) follow the USFS AirFire `AirMonitor` format, which differs structurally from CMAP's relational schema:

| Dimension / Aspect | CMAP Expected Variable Schema | AirMonitor (AirNow) Sample Data |
| :--- | :--- | :--- |
| **Data Format Layout** | **Long Format (Tidy Data)**: Each row represents a single observation at one point in space and time. | **Wide Format** (`airnow_data_2025.csv`): Rows are timestamps (`datetime`); columns are station deployment IDs (`deviceDeploymentID`, e.g., `9r01qz2_840MMCA82024`) containing `PM2.5` values. |
| **Coordinate Dimensions** | Mandates four dimensions in the observation table: `time` (`datetime`), `lat` (`float`), `lon` (`float`), `depth` (`float`). | `datetime` lives in the data file; spatial coordinates (`latitude`, `longitude`, `elevation`) live in a separate metadata file (`airnow_meta_2025.csv`). |
| **Depth / Elevation** | `depth` (`float`) in meters (positive downwards). | `elevation` (`float`) in meters above sea level (positive upwards). |
| **Variable Metadata Cataloging** | Normalized registration across `tblDatasets`, `tblVariables`, `tblKeywords`, `tblDataset_Stats`, and ID lookup tables. | Flat-file station attributes (`countyName`, `timezone`, `AQSID`, `AQSMethodCode`, `FEM`, `Temporary`, `Active`) with arbitrary CSV headers. |

Both formats associate measurements with timestamps and geospatial coordinates, which allows deterministic alignment during ingestion.

---

## 3. Ingestion Transformations for Alignment

The `DBIngest` pipeline (for example, `DBIngest/ingest_airnow.py` and `DBIngest/insert_airnow_2025.py`) bridges the two formats in five stages:

1. **Table and Index Initialization**: Ensures the target observation table (`tblAirNow` / `tblAirNow_2025`) exists with a unique non-clustered index on `(time, lat, lon, depth)`.
2. **Unpivoting (Melt)**: Melts the wide `airnow_data_2025.csv` matrix so every `(datetime, deviceDeploymentID)` cell becomes a discrete row `(time, lat, lon, depth, deviceDeploymentID, pm25)`, filtering out missing (`NaN`) measurements.
3. **Geospatial Join and Constant Depth**: Joins `deviceDeploymentID` against `airnow_meta_2025.csv` to attach `lat` and `lon`, and sets `depth = 0.0` for all surface atmospheric observations.
4. **Batched Loading**: Inserts rows using `pyodbc` `fast_executemany` in chunks of 100,000 rows for high-throughput loading into local or RDS SQL Server.
5. **Catalog, Stats, and Lookup Registration**: Dynamically resolves foreign key IDs in `tblSensors`, `tblMakes`, `tblTemporal_Resolutions`, `tblSpatial_Resolutions`, and `tblStudy_Domains` (mapping string classifications such as `FEM` and `Temporary` monitors to `In-Situ` and `Atmosphere`), computes `JSON_stats`, and inserts records into `tblDatasets`, `tblVariables`, `tblDataset_Stats`, `tblKeywords`, and `tblDataset_Regions`.

---

## 4. Critical Requirements for API and UI Visualization

For `cmap-node-api` and `cmap-react` to discover, validate, and plot an ingested dataset, four database conditions must be satisfied:

### `tblVariables.Visualize` Must Equal `1`

The API catalog controller (`cmap-node-api/controllers/catalog/index.js`) filters plottable variables using `WHERE Visualize = 1`. If `Visualize` is `0` or `NULL`, the `pm25` variable is hidden from the visualization control panel.

### Complete `JSON_stats` in `tblDataset_Stats`

Before enabling the **Visualize** button, the frontend validation layer (`handleValidation.js`) and API stats endpoint (`getDatasetStats.js`) inspect `tblDataset_Stats.JSON_stats`. The JSON payload must contain:

- `time.min` and `time.max` (ISO-8601 timestamp strings)
- `lat.min`, `lat.max`, and `lat.count`
- `lon.min` and `lon.max`
- `depth.min` and `depth.max`
- A variable sub-object (for example, `"pm25"`) containing `"25%"`, `"50%"`, `"75%"`, `"count"`, `"mean"`, `"std"`, `"min"`, and `"max"`

### Constant Depth (`depth = 0.0`) for Surface Datasets

Because CMAP originated as an oceanographic platform, its UI includes a depth range selector by default. Setting `depth = 0.0` on every observation row and recording `depth.min = 0.0` and `depth.max = 0.0` in `JSON_stats` signals to `cmap-react` that the dataset is **surface-only**, causing the frontend to hide the depth slider automatically.

### Search Keywords and Regional Mapping

- **`tblKeywords`**: Must link `var_ID` to terms such as `"PM2.5"`, `"air quality"`, `"pollution"`, and `"EPA"` so catalog text searches return the dataset.
- **`tblDataset_Regions`**: Must link the dataset to an entry in `tblRegions` (such as `Global` or `North America`) so regional filters include it.

---

## 5. Polygon Overlay Tables (`tblFire_Perimeters` & `tblHMS_Smoke_Plumes`)

Wildfire perimeters (NIFC WFIGS) and smoke plumes (NOAA NESDIS HMS) are vector polygons rather than scalar point observations. To support them alongside AirNow PM2.5 without breaking existing UW CMAP point/grid clients:

- **Opedia-Compatible Schema (`DBIngest/polygon_utils.py`)**: Both `dbo.tblFire_Perimeters` and `dbo.tblHMS_Smoke_Plumes` preserve Opedia's core coordinate columns (`time`, `lat`, `lon`, `depth DEFAULT 0.0` using the polygon centroid) alongside simplified, coordinate-rounded GeoJSON (`geometry_geojson nvarchar(max)`), explicit bounding-box columns (`min_lat`, `max_lat`, `min_lon`, `max_lon`), `vertex_count`, `IGNORE_DUP_KEY = ON` unique keys (`perimeter_id`, `plume_id`) for idempotent batch loads, and composite `(time, [density,] min_lat, max_lat, min_lon, max_lon)` indexes for viewport overlap queries.
- **Catalog Registration with `Visualize = 0`**: Both datasets are registered in `tblDatasets`, `tblVariables`, `tblDataset_Stats`, and `tblKeywords` so they are discoverable in `EXEC dbo.uspCatalog`, but set **`tblVariables.Visualize = 0`** deliberately. This prevents legacy point/grid plotting code in upstream UW CMAP from attempting scalar scatter/heatmap queries against GeoJSON strings.
- **Dedicated GeoJSON API & Dual-Renderer UI**: `cmap-node-api` serves parameterized bounding-box and time-windowed GeoJSON `FeatureCollection` responses from `GET /api/data/polygons/fire-perimeters` (supporting `mode=latest|all`, `minAcres`, `limit`) and `GET /api/data/polygons/hms-smoke` (supporting `day` or `mode=all`, `densities=Light,Medium,Heavy`, `limit`). `cmap-react` renders both layers synchronously on the 3D ArcGIS Globe (with interactive popups and smoke density filters) and on the 2D Plotly SparseMap.

---

## Related Documentation

- [Ingesting a Custom Dataset Tutorial](../tutorials/ingest-custom-dataset.md) — Step-by-step guide for preparing and ingesting new datasets.
- [Run Ingest Tasks How-To](../how-to/run-ingest-tasks.md) — Running `init_db.py` and `ingest_airnow.py` locally or on AWS ECS.
- [CRESST Section 2.3 Materials](cresst-section-2-3-materials.md) — Production AirNow data holdings (`42,086,015` observations across `2,020` stations).
