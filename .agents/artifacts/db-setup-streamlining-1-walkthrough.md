# Walkthrough - Automate Dataset Servers Mapping

We have updated the DB repository setup SQL scripts to automatically create the `tblDataset_Servers` table and seed its mapping rows, rendering `create_dataset_servers.py` obsolete.

## Changes Made

### 1. Database Setup Script Changes

- **[NEW] [tblDataset_Servers.sql](file:///mnt/c/Users/robbl/repos/cmap/DB/mssql/build/tables/core/tblDataset_Servers.sql)**:
  Created the database table structure script:
  ```sql
  USE [Opedia]
  GO

  SET ANSI_NULLS ON
  GO

  SET QUOTED_IDENTIFIER ON
  GO

  CREATE TABLE [dbo].[tblDataset_Servers](
  	[Dataset_ID] [int] NOT NULL,
  	[Server_Alias] [nvarchar](50) NOT NULL
  ) ON [PRIMARY]
  GO

  CREATE NONCLUSTERED INDEX [IX_tblDataset_Servers_Dataset_ID] ON [dbo].[tblDataset_Servers]
  (
  	[Dataset_ID] ASC
  ) ON [PRIMARY]
  GO
  ```

- **[MODIFY] [tblDatasets.sql](file:///mnt/c/Users/robbl/repos/cmap/DB/mssql/build/tables/core/tblDatasets.sql)**:
  Appended a foreign key constraint and an `AFTER INSERT` trigger:
  ```sql
  -- Add foreign key constraint to tblDataset_Servers referencing tblDatasets
  ALTER TABLE [dbo].[tblDataset_Servers] WITH CHECK ADD CONSTRAINT [FK_tblDataset_Servers_tblDatasets] FOREIGN KEY([Dataset_ID])
  REFERENCES [dbo].[tblDatasets] ([ID])
  ON DELETE CASCADE
  ON UPDATE CASCADE
  GO

  -- Trigger to automatically seed tblDataset_Servers mapping to 'rainier' on insert
  CREATE TRIGGER [dbo].[trg_tblDatasets_Insert_Server]
  ON [dbo].[tblDatasets]
  AFTER INSERT
  AS
  BEGIN
      SET NOCOUNT ON;
      INSERT INTO [dbo].[tblDataset_Servers] (Dataset_ID, Server_Alias)
      SELECT ID, 'rainier'
      FROM inserted;
  END
  GO
  ```

- **[DELETE] [create_dataset_servers.py](file:///mnt/c/Users/robbl/repos/cmap/scratch/create_dataset_servers.py)**:
  Deleted the obsolete python script.

---

## Verification & Testing

1. **Recreated and Initialized the Database**:
   Ran `docker compose down -v && docker compose up -d --build db` to rebuild the database image and ensure all setup scripts executed in order.
   Verification from the logs:
   ```text
   Database initialization completed.
   ```

2. **Seeded Metadata and Ingested Data**:
   Ran the metadata seeding and airnow ingestion scripts:
   ```bash
   DBIngest/.venv/bin/python DBIngest/seed_metadata.py
   DBIngest/.venv/bin/python DBIngest/insert_airnow_2025.py
   ```
   Both ran and completed successfully.

3. **Verified Automatic Trigger-Based Seeding**:
   Queried the database table `tblDataset_Servers`:
   ```bash
   docker exec cmap_mssql /opt/mssql-tools/bin/sqlcmd -S localhost -U sa -P StrongPassw0rd -d Opedia -Q "SELECT * FROM tblDataset_Servers"
   ```
   Output:
   ```text
   Dataset_ID  Server_Alias
   ----------- --------------------------------------------------
             1 rainier

   (1 rows affected)
   ```
   This confirms that the `AFTER INSERT` trigger successfully seeded the `'rainier'` server mapping for the newly created dataset (ID `1`), ensuring `tblDataset_Servers` works seamlessly without requiring the manual python script anymore.
