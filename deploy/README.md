# CMAP Terraform Deployment Guide & Cheat Sheet

This guide contains the step-by-step commands and descriptions to initialize, validate, and deploy the CMAP stack across the target environments.

Following HashiCorp best practices, CMAP now uses **Terraform Stacks** for deploying cloud infrastructure on AWS, while retaining a local **Docker-based Terraform setup** for local development.

---

## 🚀 Deployment Models Overview

| Deployment Model | Directory | Engine | Target Platform | State Storage | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Local** | [deploy/local](file:///home/robbl/repos/cmap/deploy/local) | Standard Terraform | Local Docker Daemon | Local file (`terraform.tfstate`) | Local development sandbox. |
| **AWS Stacks** | [deploy/](file:///home/robbl/repos/cmap/deploy) | Terraform Stacks | AWS ECS / Fargate | HCP Terraform Native State | Multi-environment cloud deployment (**dev** and **prod**). |

---

## 🔑 Bootstrapping AWS Infrastructure (One-time Setup)

Before deploying AWS environments, you must bootstrap the resources required for global state backend and CI/CD operations (e.g., state S3 bucket, DynamoDB lock table, and GitHub Actions OIDC roles).

### Commands:
```bash
# 1. Navigate to the bootstrap directory
cd deploy/bootstrap

# 2. Initialize provider plugins
terraform init

# 3. Generate a plan to review resources
terraform plan -out=bootstrap.tfplan

# 4. Apply the plan to provision the resources
terraform apply bootstrap.tfplan
```

---

## 💻 1. Local Environment (Standard Terraform)

Deploys the database (MSSQL), backend API (cmap-node-api), and frontend UI (cmap-react) locally using Terraform's Docker provider.

### Configuration Setup:
1. Copy the example variables file:
   ```bash
   cp deploy/local/terraform.tfvars.example deploy/local/terraform.tfvars
   ```
2. Edit `deploy/local/terraform.tfvars` and specify values for `mssql_sa_password` and `jwt_secret`.

### Commands:
```bash
# 1. Navigate to the local environment folder
cd deploy/local

# 2. Initialize the Docker provider plugin
terraform init

# 3. View the resources to be created
terraform plan

# 4. Spin up the local containers and networking
terraform apply -auto-approve

# 5. Stop and clean up the environment
terraform destroy -auto-approve
```

---

## ☁️ 2 & 3. AWS Environments (Terraform Stacks)

The AWS **Development (Dev)** and **Production (Prod)** environments are configured as deployments under the unified **Terraform Stack** orchestrator in the `deploy/` directory.

Deployments are configured declaratively in [deployments.tfdeploy.hcl](file:///home/robbl/repos/cmap/deploy/deployments.tfdeploy.hcl).

### Variable Configuration:
Review input variables and update their values in [deployments.tfdeploy.hcl](file:///home/robbl/repos/cmap/deploy/deployments.tfdeploy.hcl) (e.g., database credentials, secrets, regions).

### Stacks Commands:

```bash
# 1. Navigate to the deployment root directory
cd deploy

# 2. Initialize the Stack
# Downloads providers, modules, and generates the .terraform.lock.hcl provider lock file.
terraform stacks init

# 3. Validate Stack syntax
# Performs local checks on syntax, component dependencies, and inputs.
terraform stacks validate

# 4. Deploy changes (Upload Configuration to HCP Terraform)
# Compiles your local configuration and uploads it as a new version to HCP Terraform.
# This automatically triggers planning and run executions for your deployments (Dev and Prod).
terraform stacks configuration upload

# 5. Monitor deployment runs
# Lists all active and past deployment runs in HCP Terraform.
terraform stacks deployment-run list

# 6. Approve deployment runs (if manual approval is required)
terraform stacks deployment-run approve-all-plans -deployment-run-id=<RUN_ID>
```

### 🗑️ Destroying a Stacks Deployment:
In Terraform Stacks, you cannot run `terraform destroy` directly. To tear down a deployment:
1. Open [deployments.tfdeploy.hcl](file:///home/robbl/repos/cmap/deploy/deployments.tfdeploy.hcl).
2. Set `destroy = true` inside the specific deployment block (e.g., `deployment "development"`).
3. Upload the configuration:
   ```bash
   terraform stacks configuration upload
   ```
4. HCP Terraform will generate a destroy plan. Monitor and approve this run using:
   ```bash
   terraform stacks deployment-run approve-all-plans -deployment-run-id=<DESTROY_RUN_ID>
   ```
5. Once the resources are destroyed, you can remove the deployment block from the configuration file.

---

## 💡 Quick Reference: Helper Commands

* **Format Stack Configuration**: Standardizes syntax formatting for `.tfcomponent.hcl` and `.tfdeploy.hcl` files.
  ```bash
  terraform stacks fmt
  ```
* **Regenerate Lock File**: Generates/updates the provider lock file for specified target platforms.
  ```bash
  terraform stacks providers-lock
  ```
