# CMAP Stack (`pnwairfire/cmap-stack`)

The Simons Collaborative Marine Atlas Project (CMAP) is an open-source data catalog, ingestion pipeline, and interactive visualization platform for multi-dimensional oceanographic and atmospheric datasets. `cmap-stack` is the top-level orchestrator repository maintained by PNW AirFire to run the full CMAP stack locally with Docker Compose and deploy its cloud infrastructure to AWS with Terraform and GitHub Actions.

---

## Architecture Overview

`cmap-stack` links four sibling repositories (cloned as gitignored subdirectories at the repository root) into a unified local and cloud platform:

| Component | Repository | Technology | Role |
| :--- | :--- | :--- | :--- |
| **Stack Orchestrator** | `pnwairfire/cmap-stack` (this repo) | Docker Compose, Terraform, GitHub Actions | Local container orchestration, AWS IaC (`deploy/`), CI/CD workflows, and documentation (`docs/`). |
| **Database** | [pnwairfire/DB](https://github.com/pnwairfire/DB) (`DB/`) | Microsoft SQL Server (MSSQL) | Observation tables (`time`, `lat`, `lon`, `depth`), metadata catalogs (`tblDatasets`, `tblVariables`), analytics (`tblDataset_Stats`, `tblKeywords`), and test CSVs (`DB/data/`). |
| **Ingestion Pipelines** | [simonscmap/DBIngest](https://github.com/simonscmap/DBIngest) (`DBIngest/`) | Python (`uv`, `pyodbc`, `pandas`) | Parses, cleans, maps coordinates, computes statistics, and loads raw datasets into MSSQL. |
| **Backend API** | [pnwairfire/cmap-node-api](https://github.com/pnwairfire/cmap-node-api) (`cmap-node-api/`) | Node.js, Express | Authentication (JWT), metadata catalog endpoints, spatial/temporal query engine, and data exports. |
| **Frontend Portal** | [pnwairfire/cmap-react](https://github.com/pnwairfire/cmap-react) (`cmap-react/`) | React, Redux, Redux-Saga, Material-UI | Interactive web portal for searching catalogs, configuring visualizations, and plotting maps and charts. |

### Data and Control Flow (Local and AWS)

```mermaid
flowchart LR
    subgraph Sources["External Data Sources"]
        AN["US EPA AirNow / Raw CSVs"]
    end

    subgraph Ingest["Ingestion (DBIngest)"]
        PY["Python Pipeline (local uv or ECS Fargate Spot)"]
    end

    subgraph LocalOrDev["Local Docker Compose / AWS dev"]
        MSSQL["MSSQL Container (port 1433)"]
        API["cmap-node-api (port 8080)"]
        UI["cmap-react (port 3000 / 80)"]
    end

    subgraph ProdAWS["AWS prod (DB-Only: enable_web_stack = false)"]
        RDS["Amazon RDS for SQL Server (Public Subnets + SG Restricted)"]
    end

    AN --> PY
    PY -->|"pyodbc / ODBC 18"| MSSQL
    PY -->|"pyodbc / ODBC 18"| RDS
    MSSQL --> API
    API --> UI
```

---

## Quickstart Summary

### Option 1: Local Development (Docker Compose)

1. Clone `cmap-stack` and the four sibling repositories (`DB/`, `DBIngest/`, `cmap-node-api/`, `cmap-react/`) into the same root directory.
2. Copy the environment templates and set `MSSQL_SA_PASSWORD` and `JWT_SECRET`:
   ```bash
   cp .env.example .env
   ```
   Also configure `cmap-node-api/.env`, `cmap-react/.env`, and `DBIngest/login/credentials.py`.
3. Start the database, API, and frontend containers:
   ```bash
   docker compose up -d --build
   ```
4. Seed and ingest the 2025 AirNow test dataset from your host Python environment (see [Local Quickstart Tutorial](docs/tutorials/local-quickstart.md) for full details), then open:
   - **Frontend Portal**: `http://localhost:3000`
   - **Backend API**: `http://localhost:8080`
   - **MSSQL Database**: `localhost:1433`

### Option 2: AWS Infrastructure (Terraform)

Infrastructure is managed with standard Terraform (`>= 1.15`) in [deploy/](deploy/README.md) and automated via GitHub Actions OIDC:

- **One-time bootstrap**: Provision the S3 state bucket, DynamoDB lock table, and GitHub Actions OIDC role via `deploy/bootstrap/`.
- **Local Terraform**: Mirror the container stack using Terraform's Docker provider in `deploy/local/`.
- **AWS `dev` and `prod`**: Managed in `deploy/environments/dev/` (full stack on ECS Fargate Spot) and `deploy/environments/prod/` (DB-only with RDS for SQL Server + ECS ingest task runner, `enable_web_stack = false`).

See the [Deployment Guide](deploy/README.md) for environment details and CLI commands.

---

## Documentation

All repository documentation is organized under [docs/](docs/README.md) using the **Diátaxis** framework:

- **Tutorials** (learning-oriented):
  - [Local Quickstart](docs/tutorials/local-quickstart.md) — Set up and run the full CMAP stack locally.
  - [Ingesting a Custom Dataset](docs/tutorials/ingest-custom-dataset.md) — Step-by-step guide for scientists and non-technical contributors.
- **How-To Guides** (task-oriented):
  - [Bootstrap AWS Infrastructure](docs/how-to/bootstrap-aws.md) — One-time S3 state, DynamoDB locks, and OIDC setup.
  - [Deploy Environments](docs/how-to/deploy-environments.md) — Deploy, update, and destroy `local`, `dev`, and `prod`.
  - [Run Ingest Tasks](docs/how-to/run-ingest-tasks.md) — Run `DBIngest` locally with `uv` or on AWS ECS Fargate Spot.
- **Reference** (information-oriented):
  - [Repository Layout](docs/reference/repository-layout.md) — Directory tree, sibling repos, ports, and environment variables.
  - [AWS Environments](docs/reference/aws-environments.md) — Resource inventory for `dev` and `prod`.
  - [Environment Costs](docs/reference/environment-costs.md) — Cost breakdown across local, `dev`, and `prod`.
  - [Terraform and CI/CD](docs/reference/terraform-and-cicd.md) — Terraform commands, module inputs/outputs, and GitHub Actions workflows.
- **Explanation** (understanding-oriented):
  - [System Architecture](docs/explanation/architecture.md) — Multi-repo orchestrator design and local vs. AWS topologies.
  - [Data Model and AirNow](docs/explanation/data-model-and-airnow.md) — Observation, catalog, and analytics tables.
  - [CI/CD and IaC Design](docs/explanation/cicd-and-iac.md) — GitHub Actions OIDC and environment promotion model.
