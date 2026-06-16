# CMAP (Simons Collaborative Marine Atlas Project)

Welcome to the Simons Collaborative Marine Atlas Project (CMAP). This workspace contains the complete stack for the CMAP data catalog, ingestion pipeline, backend api, and frontend visualization interface.

---

## 1. The 3 Main Components of CMAP

CMAP is structured into three main component areas:

### 1.1 Database & Ingestion (`DB` / `DBIngest`)
* **Database (MSSQL)**: A Microsoft SQL Server instance that hosts the core CMAP data, structured around:
  * **Observation Tables**: High-volume, structured measurement tables storing discrete data points with coordinate dimensions (`time`, `lat`, `lon`, `depth`) alongside measured variables (e.g. `pm25`, oceanographic values).
  * **Metadata Catalogs**: System registers like `tblDatasets` (registry of datasets) and `tblVariables` (variable definitions, descriptions, units, visualization flags).
  * **Analytics/Helper Tables**: System metadata like `tblDataset_Stats` (pre-computed temporal/spatial bounds and distribution percentiles stored as `JSON_stats`) and `tblKeywords` (enabling global catalog search).
* **Ingestion Pipelines (`DBIngest`)**: A collection of Python-based scripting tools used to parse, clean, unpivot, melt, map coordinates, and ingest raw datasets. It computes required metadata statistics and seeds reference lookup tables.

### 1.2 Backend API (`cmap-node-api`)
* **Technology**: Node.js & Express.
* **Purpose**: Serves as the middle tier connecting the frontend interface to the database. It handles user authentication, serves metadata catalogs, runs query engines for dataset exports, executes data validation checks, and calculates coordinates or stats for the UI maps and charts.

### 1.3 Frontend Visualization Application (`cmap-react`)
* **Technology**: React.js, Redux, Redux-Saga, and Material-UI v4.
* **Purpose**: The user-facing portal (simonscmap.com) that enables users to browse the data catalog, search by keywords, filter by region/sensor, configure visualization settings, and plot multi-dimensional oceanographic and atmospheric data on interactive maps and charts.

---

## 2. Repository & Project Structure

The CMAP codebase is organized as a single top-level **stack orchestrator repository** that contains the configuration to run and link all parts of the application. The three core services and one accessory repository reside as subdirectories directly under this root level:

```
cmap/ (Stack Orchestrator Root)
├── docker-compose.yml         # Container orchestrator
├── .env.example               # Template for root orchestrator environment variables
├── DB/                        # Service 1: Database configuration and schemas
│   └── mssql/                 # MSSQL database setup & Docker files (Dockerfile, scripts)
├── cmap-node-api/             # Service 2: Backend API service & Dockerfile
├── cmap-react/                # Service 3: Frontend user interface & Dockerfile
└── DBIngest/                  # Accessory: Python-based data ingestion pipelines
```

* **Stack Orchestrator (Root)** ([pnwairfire/cmap-stack](https://github.com/pnwairfire/cmap-stack)): Manages overall configuration, local development dependencies, and orchestrates the dockerized environment.
* **`DB` (Service)** ([pnwairfire/DB](https://github.com/pnwairfire/DB)): Contains files for setting up the MSSQL database container, with its Dockerfile and initialization scripts located under `DB/mssql/`.
* **`cmap-node-api` (Service)** ([pnwairfire/cmap-node-api](https://github.com/pnwairfire/cmap-node-api)): Houses the Node.js backend and its Dockerfile.
* **`cmap-react` (Service)** ([pnwairfire/cmap-react](https://github.com/pnwairfire/cmap-react)): Houses the React frontend dashboard and its Dockerfile.
* **`DBIngest` (Accessory)** ([simonscmap/DBIngest](https://github.com/simonscmap/DBIngest)): Holds Python scripts used to ingest and catalog data from external sources into the database.

---

## 3. Tools & Requirements for Running Locally

To run the entire stack locally for development, ensure you have the following prerequisites installed on your system:

### General Prerequisites
* **Docker & Docker Compose**: Used to run the complete local environment (SQL Server database, Node API, and React frontend) in containers.
* **Node.js**: Version `12.18.1` is recommended for running `cmap-react` or `cmap-node-api` outside of Docker.

### Ingestion Pipeline Prerequisites (Python)
* **Python 3.8+** with a virtual environment configured.
* **Microsoft ODBC Driver for SQL Server**:
  * For Windows/WSL: **Microsoft ODBC Driver 18 for SQL Server** (`msodbcsql18` or `msodbcsql17`).
  * Python packages: `pyodbc`, `pandas`, `numpy` (detailed in Python requirements).

---

## 4. Environment Configuration & Developer Credentials

### 4.1 Root Environment Configuration (`.env`)
Before spinning up the Docker containers, copy the root-level [.env.example](./.env.example) template to `.env` and set your credentials:
```bash
cp .env.example .env
```
Open the `.env` file and set the required variables:
* `MSSQL_SA_PASSWORD`: A strong password for the MSSQL database (e.g., `your_strong_password_here`).
* `JWT_SECRET`: A secure key used for signing JWT authentication tokens (e.g., `your_jwt_secret_here`).

### 4.2 Docker Compose Environment
A top-level [docker-compose.yml](./docker-compose.yml) is provided at the root of the project to orchestrate all services. The services will automatically consume the environment variables defined in the root `.env` file. 

You can spin up the whole stack with:
```bash
docker-compose up --build
```

### 4.3 Backend API Environment Variables (`cmap-node-api/.env`)
Create a [cmap-node-api/.env](./cmap-node-api/.env) file using [cmap-node-api/.env.example](./cmap-node-api/.env.example) as a guide. Set the values to match your local setup:

```ini
# Backend Server Configuration
NODE_ENV=development
PORT=8080

# Database Connections (Local MSSQL Container)
DB_SERVER=localhost
DB_PORT=1433
DB_READ_ONLY_USER=sa
DB_READ_ONLY_PASSWORD=your_strong_password_here
DB_WRITE_USER=sa
DB_WRITE_PASSWORD=your_strong_password_here

# Secondary DB Server Fallbacks (mapped to local instance in dev)
MARIANA_SERVER=localhost
ROSSBY_SERVER=localhost

# Token Keys
JWT_SECRET=your_jwt_secret_here

# Feature Flags & Logging
LOG_LEVEL=info
DEBUG_USAGE=false
DEBUG_USAGE_THROTTLE_MS=1000
CLUSTER_CHUNK_MAX_ROWS=50000
```

### 4.4 Ingestion Pipeline Credentials (`DBIngest/login/credentials.py`)
Python scripts connect to the database using credentials defined in [credentials.py](./DBIngest/login/credentials.py). Copy the [.credentials.py.example](./DBIngest/login/credentials.py.example) template:
```bash
cp DBIngest/login/credentials.py.example DBIngest/login/credentials.py
```
And replace the password fields with the database password you configured:

```python
# Credentials for Rainier database server
usr_rainier = 'sa'
psw_rainier = 'your_strong_password_here'
ip_rainier = 'localhost'
port_rainier = '1433'

# Credentials for Beast database server
usr_beast = 'sa'
psw_beast = 'your_strong_password_here'
ip_beast = 'localhost'
port_beast = '1433'
```

### 4.5 Frontend React Configuration (`cmap-react/.env`)
The React application reads configuration from [cmap-react/.env](./cmap-react/.env):

```ini
NODE_ENV=development
REACT_APP_API_URL=http://localhost:8080
```

---

## 5. Local Development Quickstart

1. **Spin up the Docker container network**:
   ```bash
   docker-compose up -d
   ```
2. **Seed & Ingest Data** (Run locally in your host's Python environment):
   * **Execution Environment**: These scripts must be executed in a Python environment on your **local host terminal** (not inside the Docker containers). 
   * **Connection**: The scripts will connect to the database running inside the Docker container via `localhost:1433` using the credentials configured in [credentials.py](./DBIngest/login/credentials.py).
   * **Test Data Info**:
     * **Local Location**: The test dataset CSVs are located at [DB/data/airnow_meta_2025.csv](./DB/data/airnow_meta_2025.csv) (station metadata) and [DB/data/airnow_data_2025.csv](./DB/data/airnow_data_2025.csv) (hourly PM2.5 measurements).
     * **Original Source**: Sourced from the **US EPA AirNow API** ([AirNow Program](https://www.airnow.gov/)). It represents hourly real-time PM2.5 observations across the US, Canada, and Mexico for 2025.
   * **Steps to run**:
     ```bash
     cd DBIngest
     python seed_metadata.py           # Seeds essential database lookup keys
     python insert_airnow_2025.py     # Ingests and catalogs the AirNow test dataset
     ```
3. **API Access**: The API will be available at `http://localhost:8080`.
4. **UI Access**: The React dashboard will be accessible at `http://localhost:3000`.
