# Data Schema and Design Comparison: CMAP Database vs. AirMonitor Sample Data

This document presents a detailed comparative analysis of the data schema, layout, and metadata requirements of the **CMAP (Collaborative Marine Atlas Project) Database** versus the **AirMonitor (AirNow) Sample Data**.

---

## 1. High-Level Schema Comparison

| Dimension/Aspect | CMAP Expected Variable Schema | AirMonitor (AirNow) Sample Data |
| :--- | :--- | :--- |
| **Data Format Layout** | **Long Format (Tidy Data)**: Each row represents a single observation at a specific point in space and time. | **Wide Format**: Datetime rows, with stations represented as columns. Column headers are device deployment IDs containing `PM2.5` values. |
| **Coordinate Dimensions** | Mandates four dimensions: `time` (datetime), `lat` (float), `lon` (float), and `depth` (float). | Contains `datetime` in the data file; spatial coordinates (`latitude`, `longitude`, `elevation`) are separated into a metadata file. |
| **Depth/Elevation Representation** | `depth` (float) is typically measured in meters (positive downwards). | Contains `elevation` (float) measured in meters relative to sea level (positive upwards). |
| **Variable Metadata Cataloging** | Requires registration in catalog tables (`tblDatasets`, `tblVariables`, `tblKeywords`, `tblDataset_Stats`, etc.). | Stores station attributes in a CSV (`airnow_meta_2025.csv`) with arbitrary column headers. |

---

## 2. Structural and Layout Details

### Data Value Tables
* **CMAP Observation Structure:**
  CMAP database tables (e.g., `tblSeaFlow` or `tblArgoCore_REP`) are optimized for ingestion, queries, and plotting using a relational, vertical layout:
  ```sql
  [time] datetime NOT NULL,
  [lat] float NOT NULL,
  [lon] float NOT NULL,
  [depth] float NOT NULL,
  [variable_name] float NULL,
  -- optional site/device tags
  ```
  This is indexed uniquely on `(time, lat, lon, depth)`.

* **AirMonitor Sample Structure:**
  The raw measurement data (`airnow_data_2025.csv`) is wide-formatted:
  * Rows represent distinct timestamps (`datetime`).
  * Columns represent station deployment IDs (e.g., `9r01qz2_840MMCA82024`, `d1e45e4d3b331ba3_840530579999`).
  * Values are `PM2.5` measurements.
  
  **Similarities:**
  * Both formats associate values with temporal dimensions (`time`/`datetime`).
  * Both support geospatial coordinate attributes.
  
  **Differences:**
  * CMAP requires a vertical unpivoted representation (long format). The AirMonitor data must be **melted/unpivoted** so each cell in the wide matrix becomes a row in the database.
  * Spatial coordinates in AirMonitor are separate, requiring a join or mapping based on the `deviceDeploymentID` column keys.

---

## 3. Metadata Registration System

### CMAP Database Expectations (`tblVariables` & `tblDatasets`)
CMAP structures metadata to support search, filtering, and plotting in `cmap-react`:
1. **`tblVariables` Registration:**
   * Short names must map directly to SQL table column names (`Short_Name`).
   * Foreign keys link variables to resolutions and sensor classifications:
     * `Temporal_Res_ID` (e.g., Hourly, Monthly, etc.)
     * `Spatial_Res_ID` (e.g., Regular, Irregular, etc.)
     * `Sensor_ID` (e.g., In-Situ, Satellite, etc.)
     * `Make_ID` (e.g., Observation, Model, etc.)
     * `Study_Domain_ID` (e.g., Atmosphere, Oceanography, etc.)
   * Spatial and temporal boundaries must be specified (`Lat_Coverage_Begin`/`End`, `Temporal_Coverage_Begin`/`End`).
   * The `Visualize` flag **must be set to `1`** to make it queryable for UI plotting.

2. **`tblDataset_Stats` Validation:**
   * CMAP expects a JSON string (`JSON_stats`) containing computed minimum, maximum, mean, standard deviation, and quartile boundaries (`25%`, `50%`, `75%`) for coordinates and values to validate visualization limits.

### AirMonitor Metadata (`airnow_meta_2025.csv`)
* **Similarities:**
  * Defines station positions (`latitude`, `longitude`), pollutant names (`units`), and deployment details.
  * Tracks temporal vs. permanent deployments.
  
* **Differences:**
  * It has extensive flat-file attributes (`countyName`, `timezone`, `AQSID`, `AQSMethodCode`, etc.) that do not map directly to `tblVariables`' columns.
  * CMAP consolidates metadata into normalized ID lookup tables (`tblSensors`, `tblMakes`), whereas AirMonitor uses string descriptions (`FEM`, `Temporary`, `Active`).

---

## 4. Ingestion Transformations Applied for Alignment

To align the AirMonitor sample data with CMAP expectations, the following transformations are performed by the ingest pipelines:
1. **Pivoting to Long Format:**
   Unpivots (melts) the wide CSV matrix into a vertical list.
2. **Geospatial Mapping:**
   Maps the column header (`deviceDeploymentID`) to `lat` and `lon` coordinate values from the metadata file.
3. **Handling Depth:**
   CMAP requires a `depth` coordinate dimension. Since AirMonitor measures atmospheric variables, `depth` is set to a constant `0.0` for all observations. The `JSON_stats` spatial bounds reflect this constant depth so that the frontend ignores depth selectors.
4. **Lookup Table Mapping:**
   String classifications (e.g., `FEM` instruments, `Temporary` monitors) are mapped to standard CMAP foreign key IDs in the database (e.g., `Sensor_ID` = `In-Situ`, `Study_Domain_ID` = `Atmosphere`).
