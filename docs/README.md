# CMAP Stack Documentation

Welcome to the `cmap-stack` documentation hub. Documentation is organized using the **Diátaxis** framework so you can find the right material based on what you are trying to accomplish.

---

## How Documentation Is Organized

| Quadrant | Directory | Purpose | When to Use |
| :--- | :--- | :--- | :--- |
| **Tutorials** | `tutorials/` | Learning-oriented, guided lessons | You are new to CMAP and want a step-by-step walkthrough to get something working. |
| **How-To Guides** | `how-to/` | Goal-oriented operational recipes | You have a specific task to complete (bootstrapping AWS, deploying, running ingest). |
| **Reference** | `reference/` | Information-oriented specifications | You need exact directory layouts, environment variables, resource tables, or CLI/CI inputs. |
| **Explanation** | `explanation/` | Understanding-oriented background | You want to understand why CMAP is structured this way, its data model, or its IaC design. |

---

## Reading Paths by Role

### Developers

1. [Local Quickstart Tutorial](tutorials/local-quickstart.md) — Clone the sibling repositories, configure `.env` files, start Docker Compose, and verify the API and UI.
2. [Repository Layout Reference](reference/repository-layout.md) — Understand the multi-repo directory tree, container ports, and environment variables.
3. [System Architecture Explanation](explanation/architecture.md) — Learn how `DB`, `DBIngest`, `cmap-node-api`, and `cmap-react` interact.
4. [Data Model and AirNow Explanation](explanation/data-model-and-airnow.md) — Understand observation, catalog, and analytics tables.

### DevOps and Infrastructure Engineers

1. [Bootstrap AWS Infrastructure](how-to/bootstrap-aws.md) — Provision the S3 state bucket, DynamoDB lock table, GitHub OIDC role, and ECR setup.
2. [Deploy Environments](how-to/deploy-environments.md) — Manage `local`, `dev`, and `prod` via Terraform and GitHub Actions.
3. [Run Ingest Tasks](how-to/run-ingest-tasks.md) — Execute `init_db.py` and `ingest_airnow.py` locally with `uv` or on AWS ECS Fargate Spot.
4. [AWS Environments Reference](reference/aws-environments.md) and [Environment Costs Reference](reference/environment-costs.md) — Compare `dev` vs. `prod` resources and cost drivers.
5. [Terraform and CI/CD Reference](reference/terraform-and-cicd.md) and [CI/CD and IaC Explanation](explanation/cicd-and-iac.md) — Workflow triggers, secrets, variables, and promotion model.

### Non-Technical and Scientific Users

1. [Ingesting a Custom Dataset Tutorial](tutorials/ingest-custom-dataset.md) — Prepare and ingest your own scientific dataset into CMAP (including AI-assisted workflows).
2. [Data Model and AirNow Explanation](explanation/data-model-and-airnow.md) — Learn how CMAP organizes observations, dataset metadata, and variables.
3. [CRESST Section 2.3 Materials](explanation/cresst-section-2-3-materials.md) — Reference materials and AirNow coverage figures.
4. [CRESST Deliverables Compliance and Verification Report](reports/cresst-deliverables-report.md) — ISO/IEC/IEEE 29148:2018 deliverables compliance report covering Database, Documentation, Infrastructure, Polygon Implementations, and `cmap-mcp` (plus the [Quick Summary](reports/cresst-deliverables-summary.md)).

---

## Complete Documentation Index

### Tutorials (`tutorials/`)

- [Local Quickstart](tutorials/local-quickstart.md) — Zero to a running local CMAP stack with Docker Compose and AirNow test data.
- [Ingesting a Custom Dataset](tutorials/ingest-custom-dataset.md) — Guide for scientists and non-technical contributors preparing custom datasets.

### How-To Guides (`how-to/`)

- [Bootstrap AWS Infrastructure](how-to/bootstrap-aws.md) — One-time AWS account bootstrap for Terraform state, locks, OIDC, and ECR.
- [Deploy Environments](how-to/deploy-environments.md) — Deploying, updating, and destroying `local`, `dev`, and `prod`.
- [Run Ingest Tasks](how-to/run-ingest-tasks.md) — Running `DBIngest` tasks locally (`uv`) and remotely (AWS ECS Fargate Spot).

### Reference (`reference/`)

- [Repository Layout](reference/repository-layout.md) — Multi-repo structure, Docker Compose services/ports, and environment variables.
- [AWS Environments](reference/aws-environments.md) — Detailed resource comparison between `dev` and `prod` (`enable_web_stack = false` in `prod`).
- [Environment Costs](reference/environment-costs.md) — Cost drivers and estimates across local, `dev`, and `prod`.
- [Terraform and CI/CD](reference/terraform-and-cicd.md) — Terraform CLI commands, module inputs/outputs, and GitHub Actions workflow reference.

### Explanation (`explanation/`)

- [System Architecture](explanation/architecture.md) — Multi-repo orchestrator pattern and local vs. AWS topologies.
- [Data Model and AirNow](explanation/data-model-and-airnow.md) — Observation, catalog (`tblDatasets`, `tblVariables`), and analytics (`tblDataset_Stats`, `tblKeywords`) tables.
- [CI/CD and IaC Design](explanation/cicd-and-iac.md) — GitHub Actions OIDC authentication and `dev`/`prod` promotion model.
- [CRESST Section 2.3 Materials](explanation/cresst-section-2-3-materials.md) — CRESST reporting materials and AirNow coverage figure.

### Compliance and Verification Reports (`reports/`)

- [CRESST Deliverables Quick Summary](reports/cresst-deliverables-summary.md) — Concise, plain-English companion summary of accomplishments, test highlights, and defects fixed for Andy Chiodi and Sim Larkin.
- [CRESST Deliverables Compliance and Verification Report](reports/cresst-deliverables-report.md) — ISO/IEC/IEEE 29148:2018 requirements baseline, RVTM, automated E2E results, and browser user simulation evidence.
