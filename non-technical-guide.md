# CMAP Data Ingestion: A Guide for Non-Technical Creators & AI Assistants

Welcome! This guide is designed for individuals who want to host, organize, and visualize their own datasets using the **Simons Collaborative Marine Atlas Project (CMAP)** framework. You do not need to be a software engineer or a database administrator to follow along. With this document and the help of a modern AI assistant (like ChatGPT, Claude, or Gemini), you can set up your own CMAP database and insert your own custom data files.

---

## 1. What is CMAP and Why Use It? (The Motivation)

When scientists and analysts collect environmental data—such as ocean temperatures, atmospheric pollution, or marine biology counts—they face a common problem: **data is messy, inconsistent, and scattered**. 

CMAP solves this by establishing a unified "atlas" template. Instead of having fifty different formats for fifty different projects, CMAP structures everything into a standardized database. This provides several major advantages:

1. **Standardized Coordinates (Where and When)**: Every single measurement is mapped to four simple dimensions:
   * **Time**: When was the measurement taken?
   * **Lat & Lon**: Where on Earth (latitude and longitude) was it taken?
   * **Depth**: How deep in the water or high in the atmosphere was it?
2. **Instant Searchability**: You can search for datasets by keywords (e.g., "PM2.5", "temperature", "plankton") because CMAP maintains a search index catalog.
3. **Interactive Visualization**: Because all datasets share the same coordinate system, the CMAP map and chart application can instantly plot and compare different datasets together on a web-based dashboard.

By setting up your own CMAP server, you gain a private version of this interactive atlas for your own files.

---

## 2. The Overall Workflow

Building your database and visualizing your data involves four primary phases:

```mermaid
graph TD
    A[1. Launch CMAP Server] -->|Docker Compose| B[Database, API, & Frontend Web App]
    C[2. Prepare Raw Data CSVs] -->|Coords & Values| D[3. Run Python Ingestion Script]
    B -->|Provides SQL Server connection| D
    D -->|Inserts data + registers metadata| B
    D -->|Compute JSON Statistics| B
    E[4. Open Web App Dashboard] -->|Search & Plot| F[Interactive Maps and Charts]
```

1. **Launch the Server Stack**: We use a tool called **Docker** to start the database, backend program, and website frontend on your computer with a single command.
2. **Prepare Your Data**: Organize your custom dataset into tabular files (usually CSV format).
3. **Write/Run the Ingestion Script (with AI assistance)**: A Python script reads your files, cleans the coordinates, calculates statistical summaries, and inserts everything into the database.
4. **Browse and Visualize**: Open your browser, search for your dataset, and plot it interactively.

---

## 3. Understanding the CMAP Database Structure

CMAP stores your data in two main categories of tables inside a database system called Microsoft SQL Server (MSSQL):

### A. Observation Tables (The Raw Measurements)
This is where your actual data points live. Each row represents a single measurement point in space and time. For example, if you are uploading air quality data:

| time | lat | lon | depth | deviceDeploymentID | pm25 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 2025-01-01 00:00:00 | 45.52 | -122.67 | 0.0 | Portland_West | 12.5 |
| 2025-01-01 01:00:00 | 45.52 | -122.67 | 0.0 | Portland_West | 14.1 |

* *Note: For surface-level or atmospheric data that doesn't have a depth, we set `depth` to a constant `0.0`.*

### B. Catalog Tables (The Metadata)
To display your data on the website, CMAP needs to "know" about your dataset. It reads from several registry tables:
* **`tblDatasets`**: Registers your dataset’s name, description, who distributed it, and where it came from.
* **`tblVariables`**: Registers each measurement variable (e.g., `pm25`), its full name ("Ambient PM2.5 Concentration"), units of measure (e.g., "UG/M3"), and sets a flag `Visualize = 1` telling the frontend app to show it in the plotting tool.
* **`tblDataset_Stats`**: Stores calculated boundaries (minimum and maximum latitude, longitude, and dates) and statistical distributions (average, standard deviation, and percentiles) inside a special JSON format. **CMAP's map interface relies on this to know where to zoom and what colors to use.**
* **`tblKeywords`**: Connects search keywords to your variables so you can find them in the search box.

---

## 4. How to Use AI to Ingest Your Own Data

The most technical part of this process is writing a Python script to import your custom CSV file into the database. Fortunately, **this is where your AI assistant excels**. 

To have an AI write your custom ingestion script, copy the template prompt below, fill in the details of your dataset, and send it to your AI.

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

Please write a Python ingestion script that connects to my local database (using port 1433, database 'Opedia', user 'sa', password 'StrongPassw0rd'). The script must perform the following actions:

1. Connect to the database using `pyodbc` and set up the driver options.
2. Create the table in the database if it doesn't exist, using appropriate SQL datatypes, plus a unique non-clustered index on (time, lat, lon, depth) to prevent duplicates.
3. Clean and parse the coordinates from the CSV. Ensure there is a 'time', 'lat', 'lon', and 'depth' column. (If depth is not present, default it to 0.0).
4. Group observations sharing the exact same time/lat/lon/depth coordinates, taking the average of their measurements to prevent duplicate key database crashes.
5. Bulk insert the measurements into the table using high-performance `cursor.fast_executemany = True` in chunks of 50,000 to 100,000 rows.
6. Calculate spatial, temporal, and variable statistics (min, max, count, mean, std, 25%, 50%, 75% percentiles) and format them as a structured JSON object.
7. Insert or update the metadata records in `tblDatasets`, `tblVariables` (making sure to set Visualize = 1), `tblDataset_Stats` (with the JSON statistics), `tblKeywords`, and map to a default region.
8. Use clean transaction controls (commits and rollbacks) so that if any error happens, it doesn't leave the database in a broken state.

Please model this after CMAP's standard Python pyodbc ingestion scripts, keeping the code simple, fully commented, and robust.
```

---

## 5. Step-by-Step Execution Guide

Once you have your Python script ready from the AI, follow these steps to execute it:

### Step 1: Start the CMAP Server Stack
Make sure you have Docker installed and running on your computer. Open your terminal in the root directory where the `docker-compose.yml` file is located, and type:
```bash
docker-compose up -d
```
*This starts the Microsoft SQL Server database, the Node API, and the React frontend in the background.*

### Step 2: Set Up Your Python Environment
Before running scripts, make sure you have the required Python packages installed on your computer:
```bash
pip install pandas numpy pyodbc
```
*(On Linux/macOS, ensure you have the official Microsoft ODBC driver installed on your computer so Python can communicate with SQL Server).*

### Step 3: Seed Reference Lookup Keys
Before inserting your data, run the baseline seeding script once. This populates CMAP's internal dictionary tables (like temporal resolution, spatial resolution, and sensors) so that your variables' foreign keys can resolve correctly:
```bash
cd DBIngest
python seed_metadata.py
```

### Step 4: Run Your Custom Ingestion Script
Save the Python script generated by the AI in the `DBIngest` directory (e.g. `insert_my_custom_data.py`). Put your CSV files in the folder indicated by your script, and execute it:
```bash
python insert_my_custom_data.py
```
Wait for the script to finish. It will display progress indicators as it processes and uploads the chunks of data.

---

## 6. Verifying Your Ingested Data

To verify that your data was successfully uploaded and registered:

1. **Check the Web Dashboard**: Open your web browser and go to `http://localhost:3000`.
2. **Search the Catalog**: Use the search box and type in one of the keywords you registered. Your dataset should appear in the search results!
3. **Open the Plotter**: Select your dataset, select your variable (e.g., `temp`), and click the **Visualize** button. You should see your coordinates plotted on the map, and be able to generate charts from the time series data.

---

## Common Troubleshooter Q&A (AI Prompt Guide)

Here are the most common things that can go wrong, and what to ask your AI assistant to fix it:

* **Error: "Unique Index Violation" or duplicate keys.**
  * *What it means*: Your raw CSV has multiple measurements at the exact same location and time, which the database index does not allow.
  * *AI Prompt*: *"My ingestion script failed with a duplicate key database error. Please update the Python script to group by time, lat, lon, and depth, and aggregate the measurements (e.g., by average) before inserting them."*
* **Error: "Visualize button is greyed out" or dataset doesn't show in visualizer.**
  * *What it means*: The `Visualize` flag is not set to `1` in `tblVariables`, or the `JSON_stats` string in `tblDataset_Stats` is missing mandatory keys.
  * *AI Prompt*: *"My dataset is in the search catalog, but I cannot plot it on the map. Please check the metadata insertion query in my Python script. Ensure that the column `Visualize` in `tblVariables` is set to `1`, and that `JSON_stats` contains the exact keys `time.min`, `time.max`, `lat.min`, `lat.max`, `lon.min`, `lon.max`, and sub-objects for all my variables with percentiles."*
* **Error: "Driver not found" or `pyodbc.Error` on connection.**
  * *What it means*: Python cannot find the Microsoft ODBC Driver on your system.
  * *AI Prompt*: *"I am trying to run my Python ingestion script on [specify: Windows, WSL, or macOS] and I get an error saying no ODBC driver was found. How can I install it on my machine, and how should I configure the driver string in Python?"*
