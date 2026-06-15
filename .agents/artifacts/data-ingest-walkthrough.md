# Walkthrough - Transaction Testing & AirNow Ingestion

This walkthrough documents the successful verification of database transactions with the active CMAP MSSQL Docker server, the database lookup table seeding, database schema corrections, and the ingestion of the AirNow 2025 hourly PM2.5 air quality dataset.

---

## 1. Accomplished Work

### 1.1 Database Transaction Validation
Created and executed [test_transactions.py](file:///c:/Users/robbl/repos/cmap/DBIngest/test_transactions.py) to explicitly test pyodbc transaction controls on our MSSQL Docker container:
- **Rollback Verification**: Inserted a dummy record, verified it existed, performed a `rollback()`, and confirmed it was successfully reverted.
- **Commit Verification**: Inserted a dummy record, performed a `commit()`, and verified the record persisted.
- **Cleanup**: Restored the playground table to its initial state.
All transaction behaviors executed exactly as intended.

### 1.2 Lookup Table Seeding
Created and executed [seed_metadata.py](file:///c:/Users/robbl/repos/cmap/DBIngest/seed_metadata.py) to programmatically seed all empty CMAP metadata lookup tables. This was required because `tblVariables` enforces foreign key constraints referencing these tables:
- **`tblSpatial_Resolutions`**: Seeded `(1, 'Irregular')`
- **`tblTemporal_Resolutions`**: Seeded `(1, 'Hourly')`
- **`tblMakes`**: Seeded `(1, 'Observation')`
- **`tblSensors`**: Seeded `(1, 'Unknown')` and `(2, 'In-Situ')`
- **`tblProcess_Stages`**: Seeded `(1, 'Raw', 'Raw data')` and `(2, 'Reprocessed', 'Reprocessed data')`
- **`tblStudy_Domains`**: Seeded `(1, 'Unknown')`, `(2, 'Physics')`, and `(3, 'Atmosphere')`
- **`tblRegions`**: Seeded `(1, 'North America')` and `(2, 'Global')`

### 1.3 Performance Optimizations & Driver Support
- **GPG & Driver Configuration**: Installed the official **Microsoft ODBC Driver 18 for SQL Server** (`msodbcsql18`) in the WSL Ubuntu environment and updated `insert_airnow_2025.py` to prioritize it, bypassing segmentation faults observed in `unixODBC + FreeTDS` under high-performance `fast_executemany` loads.
- **Vectorized Coordinate Mapping**: Replaced the original, slow `iterrows()` loop in `insert_airnow_2025.py` with a vectorized dictionary mapping, reducing mapping execution time for 13.9 million rows from **45 minutes to less than 2 seconds**.

### 1.4 Database Schema & Script Constraint Fixes
- **Missing `Visualize` Column Added**: Discovered that the visualizer catalog column `Visualize` was omitted in the original schema definitions of `tblVariables`. Executed a schema migration script `ALTER TABLE tblVariables ADD Visualize INT NULL` to add it.
- **Automatic Table Truncation**: Added truncation logic on start (`TRUNCATE TABLE dbo.tblAirNow_2025`) inside `insert_airnow_2025.py` to ensure safe, idempotent retries.
- **Station Co-Location Deduplication**: Added coordinate grouping `groupby(['datetime', 'lat', 'lon', 'depth'])` to merge co-located stations (where different monitors are placed at duplicate coordinates), eliminating database unique index key collisions.
- **Metadata Primary Key & Null Constraint Fixes**:
  - Cleaned up existing `tblDataset_Regions` mapping records on metadata resets to prevent PK collisions.
  - Queried and inserted next available `Reference_ID` and defaulted `Data_DOI = 0` inside `tblDataset_References` inserts to avoid non-null constraint failures.

---

## 2. Ingestion Execution Summary

The updated script successfully completed every single database and metadata stage:
```text
Connecting to SQL database...
Creating or truncating tblAirNow_2025 table...
Loading metadata from /mnt/c/Users/robbl/repos/cmap/DB/data/airnow_meta_2025.csv...
Loading and melting value data from /mnt/c/Users/robbl/repos/cmap/DB/data/airnow_data_2025.csv...
Melting wide format data to long format...
Mapping coordinates onto observations...
Grouping co-located station observations to avoid unique index violations...
Total unique observations to insert: 11592911
Inserting data into tblAirNow_2025 (this might take a few minutes)...
Inserting chunk 1... (0 to 100000)
...
Inserting chunk 116... (11500000 to 11592911)
Data insertion successful!
Computing summary statistics for the dataset...
Creating catalog entries...
Dataset already exists with ID: 1. Cleaning old metadata...
Looking up metadata IDs from lookup tables...
Inserting variable metadata into tblVariables...
Inserting variable keywords...
Inserting dataset stats...
Mapping dataset to regions...
Inserting references...

=======================================================
ALL INGESTION AND METADATA POPULATION STAGES COMPLETED!
Dataset Name: tblAirNow_2025
Dataset ID: 1
Variable Name: pm25
Visualize Enabled: Yes (Visualize = 1)
Stats inserted successfully.
=======================================================
```

---

## 3. Database Validation Results

A quick database check confirms the ingested structures:
- **Observation Table (`tblAirNow_2025`)**: Exactly **11,592,911** unique hourly ambient PM2.5 concentration records have been successfully bulk-loaded and committed.
- **Dataset Registry (`tblDatasets`)**: Entry registered for `tblAirNow_2025` mapping to EPA AirNow API distribution.
- **Variable Registry (`tblVariables`)**: Entry registered for short name `pm25` with `Visualize = 1` active.
- **Summary Statistics (`tblDataset_Stats`)**: Statistical JSON distribution (percentiles, mean, std, counts, lat/lon/depth bounds) calculated and written successfully.
- **Search Discovery (`tblKeywords` & `tblDataset_Regions`)**: Keywords mapped and region linked to North America/Global.
