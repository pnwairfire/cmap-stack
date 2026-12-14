# How to Deploy, Update, and Destroy Environments

This guide covers deploying, updating, and destroying `cmap-stack` across all three environments:

- **`local`**: Local Docker containers managed by Terraform (`deploy/local/`).
- **`dev`**: AWS development environment (`deploy/environments/dev/`).
- **`prod`**: AWS production RDS + ingest environment (`deploy/environments/prod/`).

For AWS initial setup (state bucket, OIDC role, and ECR bootstrap), complete [Bootstrap AWS Infrastructure](bootstrap-aws.md) first.

---

## Local Environment (`deploy/local/`)

The local Terraform configuration builds and runs four containers (`cmap_mssql`, `cmap_ingest`, `cmap_node_api`, `cmap_react_app`) on a shared `cmap_network` Docker bridge network with persistent storage in the `mssql_data` volume.

### 1. Configure Variables

```bash
cd deploy/local
cp terraform.tfvars.example terraform.tfvars
```

Edit `terraform.tfvars` and set both sensitive variables defined in [deploy/local/variables.tf](../../deploy/local/variables.tf):

```hcl
mssql_sa_password = "YourStrong!Password123"
jwt_secret        = "your-local-jwt-secret"
```

### 2. Deploy or Update

```bash
terraform init
terraform plan
terraform apply
```

Applying `deploy/local/` exposes:

- SQL Server (`cmap_mssql`) on `localhost:1433`
- Node API (`cmap_node_api`) on `http://localhost:8080`
- React Frontend (`cmap_react_app`) on `http://localhost:3000`
- `null_resource.seed_dev_user`, which waits for `tblUsers` in `Opedia` and runs `cmap-node-api/create_dev_user.js`.

### 3. Destroy Local Environment

```bash
cd deploy/local
terraform destroy
```

---

## Pull Request Validation (`terraform-ci.yml`)

Any pull request targeting `main` that modifies files under `deploy/**` triggers [`.github/workflows/terraform-ci.yml`](../../.github/workflows/terraform-ci.yml).

The workflow runs a matrix across `dev` and `prod` and executes:

1. `terraform init`
2. `terraform fmt -check -recursive ../../modules` and `terraform fmt -check`
3. Module unit tests (`terraform -chdir=deploy/modules/networking test` and `terraform -chdir=deploy/modules/compute test`)
4. `terraform plan -no-color` (with `TF_VAR_skip_aws_checks=false`)

### Run CI Checks Locally Before Opening a PR

You can run the formatting and module unit tests locally without AWS credentials:

```bash
terraform -chdir=deploy/environments/dev fmt -check -recursive ../../modules
terraform -chdir=deploy/environments/dev fmt -check
terraform -chdir=deploy/environments/prod fmt -check

terraform -chdir=deploy/modules/networking init -backend=false
terraform -chdir=deploy/modules/networking test

terraform -chdir=deploy/modules/compute init -backend=false
terraform -chdir=deploy/modules/compute test
```

To run a local dry-run plan without hitting AWS validation endpoints, set `TF_VAR_skip_aws_checks=true`:

```bash
cd deploy/environments/dev
TF_VAR_skip_aws_checks=true \
TF_VAR_mssql_sa_password="dummy-password" \
TF_VAR_jwt_secret="dummy-secret" \
terraform plan -refresh=false
```

---

## Deploying `dev` and `prod` via GitHub Actions (`terraform-cd.yml`)

Automated deployments are handled by [`.github/workflows/terraform-cd.yml`](../../.github/workflows/terraform-cd.yml):

| Trigger | Target Environment | GitHub Environment |
| :--- | :--- | :--- |
| Push of git tag `v*` (paths: `deploy/**`) | `prod` | `prod` |
| Manual `workflow_dispatch` | Selected `environment` (`dev` or `prod`, default `dev`) | `dev` or `prod` |

### Deploy to `dev`

Trigger **Terraform CD** manually from the GitHub Actions tab (`workflow_dispatch`) and select `environment: dev`.

### Deploy to `prod`

Create and push a version tag matching `v*`:

```bash
git tag v1.0.0
git push origin v1.0.0
```

> [!IMPORTANT]
> If the `prod` GitHub Environment has required reviewers configured, approve the deployment in the GitHub Actions run UI before `terraform apply -auto-approve` executes.

---

## Deploying `dev` or `prod` Manually from CLI

If you need to apply changes directly from a workstation with valid AWS credentials:

### Dev CLI Apply

```bash
cd deploy/environments/dev
terraform init
TF_VAR_mssql_sa_password="<DEV_MSSQL_SA_PASSWORD>" \
TF_VAR_jwt_secret="<JWT_SECRET>" \
terraform apply
```

### Prod CLI Apply

```bash
cd deploy/environments/prod
terraform init
TF_VAR_aws_db_password="<PROD_DB_PASSWORD>" \
TF_VAR_uw_allowed_cidrs='["<CIDR_BLOCK>"]' \
TF_VAR_alert_email="<ALERT_EMAIL>" \
terraform apply
```

Optional `prod` variables in [deploy/environments/prod/variables.tf](../../deploy/environments/prod/variables.tf) include `aws_db_username` (default `dbadmin`) and `ingest_image_tag` (default `latest`).

---

## Destroying `dev` or `prod` (`terraform-destroy.yml`)

To tear down an AWS environment via GitHub Actions, use [`.github/workflows/terraform-destroy.yml`](../../.github/workflows/terraform-destroy.yml):

1. Open **Actions** -> **Terraform Destroy** in GitHub.
2. Click **Run workflow**.
3. Select `environment`: `dev` or `prod`.
4. Confirm execution.

The workflow authenticates via OIDC, runs `terraform init` in `deploy/environments/<environment>`, checks `terraform state list` (skipping cleanly if no resources exist), and executes `terraform destroy -auto-approve`.

> [!NOTE]
> `terraform-destroy.yml` runs on a daily cron schedule (`0 7 * * *`, `07:00 UTC` / `23:00 PST`) targeting `dev` and auto-destroys the stack once `environments/dev/terraform.tfstate` is at least 5 days old (based on S3 `LastModified`).

To destroy from the CLI instead, run `terraform destroy` from `deploy/environments/dev` or `deploy/environments/prod` with the same `TF_VAR_*` environment variables used during `apply`.
