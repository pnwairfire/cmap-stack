# Implementation Plan - Test Transactions and Ingest AirNow 2025 Data

This plan outlines the steps to test database transactions with the active CMAP MSSQL Docker server, seed the necessary metadata lookup tables to satisfy foreign key constraints, and inject the AirNow 2025 air quality dataset into the database.

## User Review Required

> [!NOTE]
> The database container `cmap_mssql` is running, but standard metadata lookup tables (e.g., `tblMakes`, `tblSensors`, `tblTemporal_Resolutions`, `tblSpatial_Resolutions`, `tblStudy_Domains`, `tblProcess_Stages`, `tblRegions`) are currently empty.
> Directly running the ingestion script would fail due to **Foreign Key Constraints** on `tblVariables`. We will programmatically seed these lookup tables first to ensure ingestion succeeds.

## Proposed Changes

### Database Ingest

#### [NEW] [test_transactions.py](file:///c:/Users/robbl/repos/cmap/DBIngest/test_transactions.py)
Create a transaction verification script that:
1. Connects to the database using the verified `FreeTDS` driver.
2. Disables autocommit (`conn.autocommit = False`) to start an explicit transaction.
3. Inserts a temporary test record into `tblMakes`, verifies its presence, performs a `rollback()`, and verifies the record is gone.
4. Inserts the test record, performs a `commit()`, verifies the record persists, and cleans it up.
5. Reports transaction test status (Success/Failure).

#### [NEW] [seed_metadata.py](file:///c:/Users/robbl/repos/cmap/DBIngest/seed_metadata.py)
Create a database seeding script to populate the empty lookup tables with standard values used by CMAP:
- **`tblSpatial_Resolutions`**: ID `1` -> `Irregular`
- **`tblTemporal_Resolutions`**: ID `1` -> `Hourly`
- **`tblMakes`**: ID `1` -> `Observation`
- **`tblSensors`**: ID `2` -> `In-Situ`
- **`tblProcess_Stages`**: ID `2` -> `Reprocessed`
- **`tblStudy_Domains`**: ID `3` -> `Atmosphere`
- **`tblRegions`**: ID `1` -> `North America`, ID `2` -> `Global`

This ensures that the foreign key constraints in `tblVariables` are fully satisfied during ingestion.

#### [MODIFY] [insert_airnow_2025.py](file:///c:/Users/robbl/repos/cmap/DBIngest/insert_airnow_2025.py)
We will review and execute [insert_airnow_2025.py](file:///c:/Users/robbl/repos/cmap/DBIngest/insert_airnow_2025.py) using the local WSL virtual environment:
1. Load metadata from [airnow_meta_2025.csv](file:///c:/Users/robbl/repos/cmap/DB/data/airnow_meta_2025.csv).
2. Unpivot (melt) the wide-format hourly observations in [airnow_data_2025.csv](file:///c:/Users/robbl/repos/cmap/DB/data/airnow_data_2025.csv) into long-format observations `(time, lat, lon, depth=0.0, deviceDeploymentID, pm25)`.
3. Ingest the observations into `tblAirNow_2025` using `fast_executemany` chunked bulk inserts.
4. Calculate descriptive summary statistics and insert them into `tblDataset_Stats`.
5. Populate catalog metadata tables (`tblDatasets`, `tblVariables`, `tblKeywords`, `tblDataset_Regions`, `tblDataset_References`) with the `Visualize = 1` flag active.

## Verification Plan

### Automated Tests
1. **Transaction Validation**: Run the transaction test script in WSL:
   ```bash
   wsl /mnt/c/Users/robbl/repos/cmap/DBIngest/.venv/bin/python /mnt/c/Users/robbl/repos/cmap/DBIngest/test_transactions.py
   ```
2. **Metadata Seeding**: Seed the database lookup tables:
   ```bash
   wsl /mnt/c/Users/robbl/repos/cmap/DBIngest/.venv/bin/python /mnt/c/Users/robbl/repos/cmap/DBIngest/seed_metadata.py
   ```
3. **Data Ingestion**: Run the ingestion script:
   ```bash
   wsl /mnt/c/Users/robbl/repos/cmap/DBIngest/.venv/bin/python /mnt/c/Users/robbl/repos/cmap/DBIngest/insert_airnow_2025.py
   ```

### Manual Verification
1. Verify the data exists in `tblAirNow_2025` and catalog metadata tables by running database queries via python or sqlcmd.
2. Confirm the number of ingested rows matches expectations.
