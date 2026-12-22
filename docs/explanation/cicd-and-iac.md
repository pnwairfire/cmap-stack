# CI/CD and Infrastructure as Code (IaC) Design

This document explains why `cmap-stack` manages infrastructure using **standard Terraform** and **GitHub Actions with OpenID Connect (OIDC)**, and how changes are validated and promoted from local sandboxes to `dev` and `prod`.

---

## 1. Why Infrastructure as Code and CI/CD

Manual cloud provisioning ("click-ops") introduces configuration drift between local, `dev`, and `prod` environments, lacks an audit trail, and makes recovery slow when a change breaks an environment. `cmap-stack` addresses this with two practices:

- **Infrastructure as Code (IaC)**: VPCs, subnets, security groups, ECS clusters, ECR repositories, RDS SQL Server instances, KMS keys, and CloudWatch alarms are defined declaratively in HCL under `deploy/`. Every change is versioned, peer-reviewed in pull requests, and reproducible.
- **Automated CI/CD**: GitHub Actions workflows automatically format-check, unit-test, plan, and apply infrastructure and ingestion container updates so deployments are consistent and repeatable.

---

## 2. Standard Terraform Across Local and Cloud

`cmap-stack` uses **standard Terraform** (`>= 1.15`; `.terraform-version` pins `1.15.6` and GitHub Actions runs `1.15.0`) rather than external SaaS orchestrators, keeping all state and execution within AWS and GitHub:

1. **One-Time Account Bootstrap (`deploy/bootstrap/`)**: Provisions the hardened remote state S3 bucket (`cmap-terraform-state`, with `AES256` + S3 Bucket Keys, TLS-only bucket policy, multipart upload cleanup, and native S3 lockfiles via `use_lockfile = true`), GitHub OIDC identity provider, and `cmap-github-actions-deploy-role` IAM role.
2. **Local Container Sandbox (`deploy/local/`)**: Uses the Terraform Docker provider with local state to mirror the MSSQL, `cmap-node-api`, `cmap-react`, and `cmap_ingest` stack on a developer workstation.
3. **Reusable AWS Modules (`deploy/modules/`)**:
   - `networking/`: VPC, public/private subnets, Internet Gateway, route tables, security groups (including optional MCP HTTPS/3001 rules), and optional VPC endpoints.
   - `compute/`: ECS cluster (Container Insights disabled), ECR repositories, task definitions, EFS (`dev`), RDS for SQL Server Web + S3 ingest staging + KMS + Secrets Manager + CloudWatch/SNS (`prod`), `mcp.tf` (`cmap-mcp` HTTPS ALB + Route 53/Cloudflare/ACM + Fargate Spot service), and optional web-stack ALB (`enable_web_stack`).
4. **Environment Root Modules (`deploy/environments/dev/` and `deploy/environments/prod/`)**: Compose the shared modules with isolated S3 state keys (`environments/dev/terraform.tfstate` and `environments/prod/terraform.tfstate`), with `dev` sharing `prod`'s `cmap-vpc` via `terraform_remote_state.prod`.

---

## 3. Keyless AWS Authentication via GitHub Actions OIDC

All five GitHub Actions workflows run on UW AWS CodeBuild GitHub runners (`codebuild-pnwairfire-uw-gh-runner-${{ github.run_id }}-${{ github.run_attempt }}`) and authenticate to AWS using **OpenID Connect (OIDC)** (`aws-actions/configure-aws-credentials@v4` with `permissions: id-token: write` and `audience: sts.amazonaws.com`) instead of storing static `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` secrets.

- GitHub mints a short-lived JWT per workflow job.
- AWS IAM validates the token against the OIDC trust policy on `cmap-github-actions-deploy-role`, which is scoped to `pnwairfire/cmap-stack` (`github_org_id` and `github_repo_id` in `deploy/bootstrap/`).
- The runner receives temporary STS credentials that expire automatically when the job finishes.

---

## 4. The `dev` and `prod` Promotion Model

Infrastructure and ingestion changes flow through a branch-and-tag promotion model:

```mermaid
flowchart LR
    PR["Pull Request to main<br/>(paths: deploy/**)"] -->|"terraform-ci.yml"| CI["fmt -check + module tests<br/>+ plan (dev & prod)"]
    CI -->|"workflow_dispatch (dev/prod)"| CD_DEV["terraform-cd.yml<br/>Apply dev or prod"]
    CI -->|"Push tag v* (deploy/**)"| CD_PROD["terraform-cd.yml<br/>Apply to prod"]
    Ingest["Push to main (DBIngest/**, DB/**)<br/>or workflow_dispatch"] -->|"ingest-build-and-run.yml"| ECR["ruff + ty + pytest + Docker push<br/>+ optional ECS FARGATE_SPOT RunTask"]
    MCP["PR / Push / v* tag<br/>(paths: cmap-mcp/**)"] -->|"mcp-ci-cd.yml"| MCP_DEPLOY["typecheck + tests + ECR push<br/>+ prod ECS rollout & /health check"]
```

1. **Pull Request Validation (`.github/workflows/terraform-ci.yml`)**:
   - Triggered on pull requests to `main` modifying `deploy/**`.
   - Runs `terraform fmt -check`, native `.tftest.hcl` unit tests (`terraform test` in `deploy/modules/networking` and `deploy/modules/compute`), and `terraform plan -no-color` against both `dev` and `prod`.
2. **Manual `dev` Deployment & Tag-Gated `prod` Promotion (`.github/workflows/terraform-cd.yml`)**:
   - Manual `workflow_dispatch` selects `environment` (`dev` or `prod`) and runs `terraform apply -auto-approve`.
   - Pushing a version tag matching `v*` (touching `deploy/**`) targets the `prod` GitHub Environment and runs `terraform apply -auto-approve` in `deploy/environments/prod/`.
3. **Ingestion Image and Task Runner (`.github/workflows/ingest-build-and-run.yml`)**:
   - Triggered on pushes to `main` touching `DBIngest/**` or `DB/**`, or manually via `workflow_dispatch`.
   - Runs `ruff`, `ty`, and `pytest tests/test_polygons.py` via `uv`, builds `DBIngest/Dockerfile`, pushes the image to ECR (`cmap-ingest` or `cmap-ingest-dev`) tagged with `github.sha`, and optionally launches an on-demand ECS `FARGATE_SPOT` `RunTask` (`init-db`, `ingest-airnow-2025`, `ingest-airnow-all`, `ingest-fire-perimeters`, or `ingest-hms-smoke`).
4. **MCP Server CI/CD (`.github/workflows/mcp-ci-cd.yml`)**:
   - Triggered on PRs, pushes to `main` or `v*` tags touching `cmap-mcp/**`, and `workflow_dispatch`.
   - Runs Node 22 `npm ci`, `npm run typecheck`, and `npm test`, pushes immutable `cmap-mcp:<sha>` images to ECR on non-PR runs, and rolls `cmap-mcp-service` in `prod` (followed by an HTTPS `/health` smoke check) on `v*` tags or `workflow_dispatch` (`deploy_prod: true`).
5. **Controlled & Nightly Teardown (`.github/workflows/terraform-destroy.yml`)**:
   - Runs automatically every night at `07:00 UTC` (`cron: "0 7 * * *"`) to tear down `dev` if left running (skipping cleanly if state is empty), and supports manual `workflow_dispatch` teardown for `dev` or `prod`.

---

## Related Documentation

- [Terraform and CI/CD Reference](../reference/terraform-and-cicd.md) — CLI commands, module variables/outputs, workflow triggers, secrets, and variables.
- [Bootstrap AWS Infrastructure How-To](../how-to/bootstrap-aws.md) — One-time S3 state (encryption, native locking) and OIDC role setup.
- [Deploy Environments How-To](../how-to/deploy-environments.md) — Step-by-step deployment and teardown procedures.
- [Deployment Directory README](../../deploy/README.md) — Structural overview of `deploy/`.
