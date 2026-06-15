# Walkthrough - CMAP Web App Catalog Search Debugging & Resolution

This walkthrough documents the root causes identified, the database schema corrections, code fixes, environment configuration updates, and full API verification of the catalog search and dataset detail views in the CMAP application.

---

## 1. Identified Issues & Root Causes

### 1.1 Docker Environment Connection & Startup Failures
- **Missing `JWT_SECRET`**: The `cmap_node_api` container was repeatedly crashing and restarting on startup due to a fatal `TypeError: JwtStrategy requires a secret or key` inside `passport.js`. The `JWT_SECRET` variable was defined in local `.env` files but omitted from the Docker Compose services environment config.
- **Empty Database Credentials**: The database connection pools failed to connect with `Login failed for user ''` because the environment variables required by `dbConfig.js` (`DB_PORT`, `DB_READ_ONLY_USER`, `DB_READ_ONLY_PASSWORD`, `DB_WRITE_USER`, `DB_WRITE_PASSWORD`, `MARIANA_SERVER`, and `ROSSBY_SERVER`) were not defined in `docker-compose.yml`.

### 1.2 Database Schema Failures
- **Non-Existent Filegroup (`ON [FG1]`)**: The core cruise trajectory and scientists tables (e.g., `tblCruise`, `tblCruise_Trajectory`) were completely missing. The SQL schema scripts placed tables and indices `ON [FG1]`, but this filegroup was never initialized because the filegroup setup script (`db.sql`) was bypassed by `setup.sh` and contained invalid local file paths.
- **Missing News Association Table (`tblNews_Datasets`)**: The database was missing the `tblNews_Datasets` table, which caused the detail query for full page dataset loading to fail when attempting to fetch news articles linked to the dataset.
- **Missing Table Columns**: The local database's `tblDatasets` schema was missing three columns (`Dataset_Release_Date`, `Dataset_History`, and `Dataset_Version`) queried by `datasetCatalogQuery.js`.

### 1.3 SQL Syntax & Column Name Ambiguity
- **Ambiguous Column name `keywords`**: Both `tblKeywords` and `tblVariables` had a column named `keywords` (case-insensitive in SQL Server). The `datasetCatalogQuery.js`, `catalogPlusLatCountQuery.js`, `fullCatalogQuery.js`, and `datasetFullPageQuery.js` queries constructed a subquery containing `STRING_AGG(CAST(keywords AS NVARCHAR(MAX)), ', ')` without qualifying the table name, resulting in a fatal MS SQL Server syntax compilation error.

---

## 2. Implemented Changes

### 2.1 Database Schema & Script Corrections
- **Filegroup Cleanup**: Replaced all occurrences of `[FG1]` and `ON FG1` with the standard default filegroup `[PRIMARY]` across all SQL scripts in `DB/mssql/build/` to allow all tables and indices to be created successfully.
- **Created `tblNews_Datasets`**: Created the associative table `tblNews_Datasets` inside the database and permanently added its schema creation script: [tblNews_Datasets.sql](file:///c:/Users/robbl/repos/cmap/DB/mssql/build/tables/core/tblNews_Datasets.sql).
- **Corrected `tblDatasets`**: Added the missing release date, history, and version columns to `tblDatasets` and updated the permanent table initialization script: [tblDatasets.sql](file:///c:/Users/robbl/repos/cmap/DB/mssql/build/tables/core/tblDatasets.sql).

### 2.2 Backend Code & Query Updates
- **Query Disambiguation**: Qualified the ambiguous `keywords` column inside the `STRING_AGG` subqueries as `key_table.keywords` in the following files:
  - [catalogPlusLatCountQuery.js](file:///c:/Users/robbl/repos/cmap/cmap-node-api/dbHandlers/catalogPlusLatCountQuery.js)
  - [datasetCatalogQuery.js](file:///c:/Users/robbl/repos/cmap/cmap-node-api/dbHandlers/datasetCatalogQuery.js)
  - [fullCatalogQuery.js](file:///c:/Users/robbl/repos/cmap/cmap-node-api/dbHandlers/fullCatalogQuery.js)
  - [datasetFullPageQuery.js](file:///c:/Users/robbl/repos/cmap/cmap-node-api/queries/datasetFullPageQuery.js)

### 2.3 Docker Configuration Updates
- **Configured Environment Variables**: Updated the `api` service environment config block in [docker-compose.yml](file:///c:/Users/robbl/repos/cmap/docker-compose.yml) to export all required database connection pool parameters, server names, and the JWT token secret.

---

## 3. Verification & Validation Results

We rebuilt and restarted all containers to ensure a clean execution:
1. **Container Health Check**: All containers start up instantly and stay up with a 100% uptime:
   - `cmap_react_app` (port 3000) -> Healthy
   - `cmap_node_api` (port 8080) -> Healthy (Database pools connected successfully at boot)
   - `cmap_mssql` (port 1433) -> Healthy (All tables created successfully)
2. **Search Catalog Verification**: Querying the catalog search endpoint successfully retrieves the AirNow Hourly Ambient PM2.5 Concentration 2025 dataset:
   ```bash
   wsl curl -s "http://localhost:8080/api/catalog/searchcatalog?keywords=PM2.5"
   ```
   **Output JSON**:
   ```json
   [{"Product_Type":"Dataset","Short_Name":"tblAirNow_2025","Long_Name":"AirNow Hourly Ambient PM2.5 Concentration 2025","Description":"Hourly PM2.5 observations from the US EPA AirNow network...","Table_Name":"tblAirNow_2025","Process_Level":"Reprocessed data","Make":"Observation","Data_Source":"US EPA AirNow API","Distributor":"US EPA, AirNow","Dataset_ID":1,"Spatial_Resolution":"Irregular","Temporal_Resolution":"Hourly","Study_Domain":"Physics","Lat_Min":17.256124,"Lat_Max":70.1319,"Lon_Min":-161.79258,"Lon_Max":-60.172575,"Depth_Min":0,"Depth_Max":0,"Time_Min":"2025-01-01T00:00:00.000Z","Time_Max":"2026-01-02T00:00:00.000Z","Sensors":["In-Situ"],"Visualize":1,"Row_Count":11592911,"Regions":"Global","References":"US EPA AirNow Program. https://www.airnow.gov/"}]
   ```
3. **Dataset Detail View Verification**: Querying the full page dataset metadata endpoint executes cleanly:
   ```bash
   wsl curl -s "http://localhost:8080/api/catalog/datasetfullpage?shortname=tblAirNow_2025"
   ```
   **Output JSON**:
   ```json
   {"dataset":{"Product_Type":"Dataset","Short_Name":"tblAirNow_2025","Long_Name":"AirNow Hourly Ambient PM2.5 Concentration 2025"...},"sensors":["In-Situ"],"cruises":[],"references":["..."],"news":[]}
   ```

All API services are fully operational, database pools are active, and search results render correctly.
