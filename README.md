# CMAP Stack (`pnwairfire/cmap-stack`)

Top-level orchestrator for the PNW AirFire **Simons CMAP** Fire and Smoke Data Node. It wires four sibling repositories (cloned as gitignored subdirectories at the root) together with an in-repo read-only MCP server (`cmap-mcp/`) for local Docker Compose runs and AWS Terraform deployments.

> **New to CMAP or sharing a research dataset?** Read [Start Here](docs/START_HERE.md) for a plain-language introduction, the five steps to build a data node, and links to each guide.

## Components

| Component | Repository / Path | Stack | Role |
| :--- | :--- | :--- | :--- |
| Stack Orchestrator | `pnwairfire/cmap-stack` (this repo) | Docker Compose, Terraform, GitHub Actions | Local orchestration, AWS IaC (`deploy/`), CI/CD, and documentation (`docs/`). |
| MCP Server | [cmap-mcp/](cmap-mcp/README.md) | TypeScript, Node.js 22, Express 5, Zod | Read-only MCP server exposing 8 CMAP tools over `stdio` and Streamable HTTP. |
| Database | [pnwairfire/DB](https://github.com/pnwairfire/DB) (`DB/`) | Microsoft SQL Server (MSSQL) | Observation tables, polygon overlay tables, catalog metadata, and AirNow test CSVs. |
| Ingestion | [pnwairfire/DBIngest](https://github.com/pnwairfire/DBIngest) (`DBIngest/`) | Python (`uv`, `pyodbc`, `pandas`, `shapely`) | Initializes `Opedia` and loads AirNow PM2.5, NOAA HMS fires/smoke, and NIFC perimeters. |
| Backend API | [pnwairfire/cmap-node-api](https://github.com/pnwairfire/cmap-node-api) (`cmap-node-api/`) | Node.js, Express | JWT auth, catalog search, spatial/temporal queries, GeoJSON polygon endpoints, exports. |
| Web Portal | [pnwairfire/cmap-react](https://github.com/pnwairfire/cmap-react) (`cmap-react/`) | React, Redux, Material-UI, ArcGIS, Plotly | Catalog search, 3D Globe & 2D SparseMap visualization, and fire/smoke overlays. |

## Quickstart (Local Docker Compose)

1. Clone this repo and the four sibling repositories (`DB`, `DBIngest`, `cmap-node-api`, `cmap-react`) into the root directory.
2. Copy `.env.example` to `.env` and set `MSSQL_SA_PASSWORD` and `JWT_SECRET`. Also copy `.env.example` inside `cmap-node-api/` and `cmap-react/`.
3. Start the stack (add `--profile mcp` to include the MCP server on port `3001`):

```bash
docker compose up -d --build
# With the optional MCP server:
docker compose --profile mcp up -d --build
```

4. Load the 2025 AirNow test dataset with `DBIngest/ingest_airnow.py` (see [Local Quickstart](docs/tutorials/local-quickstart.md)), then open:
   - Web portal: `http://localhost:3000`
   - Backend API: `http://localhost:8080`
   - SQL Server: `localhost:1433`
   - MCP server (with `--profile mcp`): `http://localhost:3001/mcp`

## Documentation

See the full index in [docs/README.md](docs/README.md), or jump straight to what you need:

- **Start here:** [Sharing Your Research Data Through CMAP](docs/START_HERE.md)
- **Tutorials:** [Local Quickstart](docs/tutorials/local-quickstart.md) · [Ingesting a Custom Dataset](docs/tutorials/ingest-custom-dataset.md)
- **How-to guides:** [Use the MCP Server](docs/how-to/use-mcp-server.md) · [Run Ingest Tasks](docs/how-to/run-ingest-tasks.md) · [Deploy to AWS](docs/how-to/deploy-to-aws.md)
- **Explanation:** [System Architecture & CI/CD](docs/explanation/architecture.md) · [Data Model & AirNow](docs/explanation/data-model-and-airnow.md)
- **Reference:** [Infrastructure, Costs & CI/CD](docs/reference/infrastructure.md) · [Repository Layout & Config](docs/reference/repository-layout.md)
- **CRESST reporting artifacts:** [docs/cresst/](docs/cresst/cresst-section-2-3-materials.md)
