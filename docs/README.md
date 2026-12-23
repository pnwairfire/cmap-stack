# CMAP Stack Documentation

New to CMAP or looking to share a research dataset? Read [Start Here](START_HERE.md) first.

## Tutorials

- [Local Quickstart](tutorials/local-quickstart.md) — Stand up the local Docker Compose stack, load 2025 AirNow data, and verify the API, web portal, and optional MCP server.
- [Ingesting a Custom Dataset](tutorials/ingest-custom-dataset.md) — Plain-language guide (with an AI prompt template) for formatting and loading your own dataset.

## How-To Guides

- [Use the MCP Server](how-to/use-mcp-server.md) — Run `cmap-mcp` locally or in AWS and connect Claude, Cursor, or Antigravity.
- [Run Ingest Tasks](how-to/run-ingest-tasks.md) — Run `init_db.py`, AirNow, NOAA HMS fire/smoke, and NIFC perimeter loaders locally or on AWS ECS Fargate Spot.
- [Deploy to AWS](how-to/deploy-to-aws.md) — Bootstrap an AWS account, deploy or destroy `local`, `dev`, and `prod`, and handle backup restores and secret rotation.

## Explanation

- [System Architecture & CI/CD](explanation/architecture.md) — Multi-repo layout, local vs. AWS `dev`/`prod` topologies, security/cost trade-offs, and GitHub OIDC promotion flow.
- [Data Model & AirNow](explanation/data-model-and-airnow.md) — Opedia observation, catalog, analytics, and polygon overlay tables (`Visualize = 1` vs. `Visualize = 0`).

## Reference

- [Infrastructure, Costs & CI/CD](reference/infrastructure.md) — `dev` vs. `prod` AWS inventory, cost breakdown, Terraform variables/outputs, GitHub Actions workflows, and secrets.
- [Repository Layout & Config](reference/repository-layout.md) — Directory tree, sibling repositories, container ports, and `.env` / runtime environment variables.
- [cmap-mcp Package README](../cmap-mcp/README.md) — Build/test commands and environment variables for the MCP server.

## Project Reporting (CRESST)

Point-in-time materials for the UW College of the Environment CRESST Type 3 report live in `docs/cresst/`:

- [CRESST Section 2.2 & 2.3 Materials](cresst/cresst-section-2-3-materials.md) — Report tables, architecture diagrams, UW integration reference, and AirNow coverage figure.
- [CRESST Spinup Brief](cresst/cresst-spinup-brief.md) — High-level deliverable overview for project leads.
- [CRESST Deliverables Summary](cresst/cresst-deliverables-summary.md) and [Full Verification Report](cresst/cresst-deliverables-report.md) — Verification results and browser test screenshots.
