# CMAP Data Model and AirNow Integration

CMAP organizes every dataset in SQL Server (`Opedia`) across three layers: observation tables, catalog metadata tables, and precomputed analytics tables. AirFire adds a fourth pattern—polygon overlay tables—for wildfire perimeters and smoke plumes.

## Three-Tier Observation Schema

1. **Observation tables** (e.g., `tblAirNow`, `tblHMS_Fire_Points`) store measurements in tidy long format—one row per measurement at a point in space and time—with four required coordinates and a unique index on `(time, lat, lon, depth)`:

```sql
[time] datetime NOT NULL,
[lat] float NOT NULL,
[lon] float NOT NULL,
[depth] float NOT NULL,
[deviceDeploymentID] nvarchar(100) NOT NULL, -- optional station tag
[pm25] float NULL
```

2. **Metadata catalog tables** (`tblDatasets`, `tblVariables`, and lookup tables) register each table so the API, portal, and MCP server can discover it. `tblVariables` maps each column (`Short_Name`) to units, coverage bounds, the `Visualize` flag, and lookup IDs (`tblTemporal_Resolutions`, `tblSpatial_Resolutions`, `tblSensors`, `tblMakes`, `tblProcess_Levels`, `tblStudy_Domains`).
3. **Analytics and discovery tables** (`tblDataset_Stats`, `tblKeywords`, `tblDataset_Regions`) hold precomputed `JSON_stats` bounds/quantiles, search keywords, and geographic region mappings so the web UI validates queries without scanning millions of rows.

## Transforming AirNow (`AirMonitor`) to CMAP

AirNow files from USFS AirFire (`airnow_data_<YEAR>.csv` and `airnow_meta_<YEAR>.csv`) arrive in wide format—rows are timestamps, columns are station IDs (`deviceDeploymentID`), and coordinates live in a separate metadata file with elevation (positive upward) instead of depth.

`DBIngest/ingest_airnow.py` aligns them to CMAP in five steps:
1. Creates `dbo.tblAirNow` and its unique index `IX_tblAirNow_time_lat_lon_depth` if missing.
2. Melts the wide matrix into `(time, deviceDeploymentID, pm25)` rows and drops `NaN` values.
3. Joins `lat` and `lon` from `airnow_meta_<YEAR>`, sets `depth = 0.0` on every row, and deduplicates co-located stations sharing the same `(time, lat, lon, depth)` so the unique index holds. *(Across 2022–2025, deduplication reduces `2,025` raw metadata station IDs to `2,020` distinct stations in `dbo.tblAirNow`.)*
4. Bulk-inserts with `pyodbc` `fast_executemany` in batches.
5. Computes `JSON_stats` and upserts `tblDatasets`, `tblVariables`, `tblDataset_Stats`, `tblKeywords`, and `tblDataset_Regions`.

## Conditions Required for Web Portal Plotting

For `cmap-node-api` and `cmap-react` to find and plot a scalar dataset, four things must be in place:

- **`tblVariables.Visualize = 1`:** The catalog API filters plottable variables on `Visualize = 1`.
- **Complete `tblDataset_Stats.JSON_stats`:** Must include `time.min/max` (ISO-8601), `lat.min/max/count`, `lon.min/max`, `depth.min/max`, and a sub-object per variable with `min`, `max`, `mean`, `std`, `count`, `25%`, `50%`, and `75%`.
- **Constant `depth = 0.0` for surface datasets:** Recording `depth.min = 0.0` and `depth.max = 0.0` tells `cmap-react` the dataset is surface-only, automatically hiding the ocean depth slider.
- **Keywords and regions:** Populate `tblKeywords` and `tblDataset_Regions` so text search and region filters return the dataset.

## Polygon Overlay Tables

Wildfire perimeters (`dbo.tblFire_Perimeters`, from NIFC WFIGS) and smoke plumes (`dbo.tblHMS_Smoke_Plumes`, from NOAA NESDIS HMS) are vector polygons rather than scalar points. To support them without breaking upstream UW CMAP point/grid clients:

- **Schema (`DBIngest/polygon_utils.py`):** Both tables keep Opedia's `(time, lat, lon, depth = 0.0)` columns using the polygon centroid, then add simplified, precision-repaired GeoJSON (`geometry_geojson nvarchar(max)`), bounding-box columns (`min_lat`, `max_lat`, `min_lon`, `max_lon`), `vertex_count`, idempotent unique keys (`perimeter_id`, `plume_id` with `IGNORE_DUP_KEY = ON`), and composite spatial-temporal indexes for viewport queries.
- **`Visualize = 0` in the catalog:** Both tables register in `tblDatasets`, `tblVariables`, `tblDataset_Stats`, and `tblKeywords` so `EXEC dbo.uspCatalog` finds them, but intentionally set `Visualize = 0` so unmodified UW scalar plotters never try to plot GeoJSON strings.
- **Dedicated API and dual UI rendering:** `cmap-node-api` serves filtered GeoJSON `FeatureCollection` responses from `GET /api/data/polygons/fire-perimeters` (`mode=latest|all`, `minAcres`, `limit`) and `GET /api/data/polygons/hms-smoke` (`day` or `mode=all`, `densities=Light,Medium,Heavy`, `limit`). `cmap-react` renders both on the 3D ArcGIS Globe (with layer toggles, density filters, and popups) and as synced overlays on 2D Plotly SparseMap charts.

## Related Docs

- [Ingesting a Custom Dataset](../tutorials/ingest-custom-dataset.md)
- [Run Ingest Tasks](../how-to/run-ingest-tasks.md)
- [CRESST Section 2.2 & 2.3 Materials](../cresst/cresst-section-2-3-materials.md)
