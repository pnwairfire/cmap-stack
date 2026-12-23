# CMAP Stack (`pnwairfire/cmap-stack`)

The Simons Collaborative Marine Atlas Project (CMAP) is an open-source data catalog, ingestion pipeline, and interactive visualization platform for multi-dimensional oceanographic and atmospheric datasets. `cmap-stack` is the top-level orchestrator repository maintained by PNW AirFire to run the full CMAP stack locally with Docker Compose and deploy its cloud infrastructure to AWS with Terraform and GitHub Actions.

> **New to CMAP or sharing a research dataset?** Start with [Start Here: Sharing Your Research Data Through CMAP](docs/START_HERE.md) for a plain-language introduction, the five steps to build a data node, and links to each guide.

---

## Architecture Overview

`cmap-stack` links four sibling repositories (cloned as gitignored subdirectories at the repository root) and hosts the read-only `cmap-mcp/` server directly into a unified local and cloud platform:

| Component | Repository / Path | Technology | Role |
| :--- | :--- | :--- | :--- |
| **Stack Orchestrator** | `pnwairfire/cmap-stack` (this repo) | Docker Compose, Terraform, GitHub Actions | Local container orchestration, AWS IaC (`deploy/`), CI/CD workflows, and documentation (`docs/`). |
| **MCP Server** | `pnwairfire/cmap-stack` (`cmap-mcp/`) | TypeScript, Node.js 22, Express 5, Zod | Read-only Model Context Protocol server exposing 8 CMAP catalog, query, analytics, and health tools over `stdio` and Streamable HTTP. |
| **Database** | [pnwairfire/DB](https://github.com/pnwairfire/DB) (`DB/`) | Microsoft SQL Server (MSSQL) | Observation tables (`time`, `lat`, `lon`, `depth`), polygon overlay tables, metadata catalogs (`tblDatasets`, `tblVariables`), analytics (`tblDataset_Stats`, `tblKeywords`), and test CSVs (`DB/data/`). |
| **Ingestion Pipelines** | [pnwairfire/DBIngest](https://github.com/pnwairfire/DBIngest) (`DBIngest/`) | Python (`uv`, `pyodbc`, `pandas`, `shapely`, `pyshp`) | Initializes `Opedia` (`init_db.py`) and ingests AirNow PM2.5, NOAA HMS active fires, NIFC WFIGS fire perimeters, and NOAA HMS smoke plumes. |
| **Backend API** | [pnwairfire/cmap-node-api](https://github.com/pnwairfire/cmap-node-api) (`cmap-node-api/`) | Node.js, Express | Authentication (JWT), metadata catalog endpoints, spatial/temporal query engine, GeoJSON polygon overlay endpoints (`/api/data/polygons/*`), and data exports. |
| **Frontend Portal** | [pnwairfire/cmap-react](https://github.com/pnwairfire/cmap-react) (`cmap-react/`) | React, Redux, Redux-Saga, Material-UI, ArcGIS, Plotly | Interactive web portal for searching catalogs, configuring visualizations, plotting 3D Globe / 2D SparseMap charts, and overlaying fire perimeters and HMS smoke plumes. |

### Data and Control Flow (Local and AWS)

```mermaid
flowchart LR
    subgraph Sources["External Data Sources"]
        AN["US EPA AirNow, NOAA HMS & NIFC WFIGS"]
    end

    subgraph Ingest["Ingestion (DBIngest)"]
        PY["Python Pipeline (local uv or ECS Fargate Spot)"]
    end

    subgraph LocalOrDev["Local Docker Compose / AWS dev"]
        MSSQL["MSSQL Container (port 1433)"]
        API["cmap-node-api (port 8080)"]
        UI["cmap-react (port 3000 / 80)"]
        MCP_LOCAL["cmap-mcp (optional --profile mcp, port 3001)"]
    end

    subgraph ProdAWS["AWS prod (enable_web_stack = false, enable_mcp_server = true)"]
        RDS["Amazon RDS SQL Server Web (Public Subnets + SG Restricted)"]
        MCP_PROD["cmap-mcp ECS Fargate Spot (HTTPS ALB)"]
    end

    AN --> PY
    PY -->|"pyodbc / ODBC 18"| MSSQL
    PY -->|"pyodbc / ODBC 18"| RDS
    MSSQL --> API
    MSSQL --> MCP_LOCAL
    RDS --> MCP_PROD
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
3. Start the database, API, and frontend containers (add `--profile mcp` to also run the optional `cmap-mcp` server on port `3001`):
   ```bash
   docker compose up -d --build
   # Or include the optional MCP server:
   # docker compose --profile mcp up -d --build
   ```
4. Seed and ingest the 2025 AirNow test dataset (and optional NIFC fire perimeters / NOAA HMS smoke plumes) from your host Python environment (see [Local Quickstart Tutorial](docs/tutorials/local-quickstart.md) for full details), then open:
   - **Frontend Portal**: `http://localhost:3000`
   - **Backend API**: `http://localhost:8080`
   - **MSSQL Database**: `localhost:1433`
   - **MCP Server** *(when `--profile mcp` is enabled)*: `http://localhost:3001`

### Option 2: AWS Infrastructure (Terraform)

Infrastructure is managed with standard Terraform (`>= 1.15`) in [deploy/](deploy/README.md) and automated via GitHub Actions OIDC:

- **One-time bootstrap**: Provision the hardened S3 state bucket (with native S3 lockfiles via `use_lockfile = true`) and GitHub Actions OIDC role via `deploy/bootstrap/`.
- **Local Terraform**: Mirror the container stack using Terraform's Docker provider in `deploy/local/`.
- **AWS `dev` and `prod`**: Managed in `deploy/environments/dev/` (full web stack + containerized MSSQL sharing `prod`'s `cmap-vpc`) and `deploy/environments/prod/` (Amazon RDS for SQL Server Web + ECS Fargate Spot ingest runner + S3 staging bucket + `cmap-mcp` HTTPS service; `enable_web_stack = false`, `enable_mcp_server = true`).

See the [Deployment Guide](deploy/README.md) for environment details and CLI commands.

---

## Documentation

All repository documentation is organized under [docs/](docs/README.md) using the **Diátaxis** framework:

- **Start Here**:
  - [Start Here: Sharing Your Research Data Through CMAP](docs/START_HERE.md) — Plain-language introduction: what a data node is, whether your data fits, the five steps to build one, who you need, and lessons learned.

- **Tutorials** (learning-oriented):
  - [Local Quickstart](docs/tutorials/local-quickstart.md) — Set up and run the full CMAP stack locally.
  - [Ingesting a Custom Dataset](docs/tutorials/ingest-custom-dataset.md) — Step-by-step guide for scientists and non-technical contributors.
- **How-To Guides** (task-oriented):
  - [Bootstrap AWS Infrastructure](docs/how-to/bootstrap-aws.md) — One-time S3 state (encryption, native locking) and OIDC setup.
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
  - [CRESST Section 2.3 Materials](docs/explanation/cresst-section-2-3-materials.md) — Fire and Smoke Data Node architecture, `cmap-mcp` diagram, and production AirNow/HMS holdings.
