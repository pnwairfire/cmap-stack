# Deploy to AWS (and Local Terraform)

This guide covers bootstrapping an AWS account for `cmap-stack`, deploying and tearing down `local`, `dev`, and `prod`, and handling day-two operations like RDS restores and secret rotation.

For full variable tables, workflow inputs, AWS resource inventories, and monthly costs, see the [Infrastructure Reference](../reference/infrastructure.md).

## Prerequisites

- AWS CLI v2 with admin credentials for initial bootstrap (`us-west-2` default)
- Terraform `>= 1.15` (`.terraform-version` pins `1.15.6`)
- Docker (for `deploy/local/` or pushing initial ECR images)
- GitHub repo admin access (to set Actions secrets and variables)

## 1. One-Time AWS Account Bootstrap

Run `deploy/bootstrap/` once per AWS account to create the S3 remote state bucket (`cmap-terraform-state`, with versioning, `AES256` + S3 Bucket Keys, TLS-only policy, and native `.tflock` state locking), the GitHub OIDC provider, and the `cmap-github-actions-deploy-role` IAM role.

Check `deploy/bootstrap/variables.tf` first. Because S3 bucket names are globally unique, override `state_bucket_name` if `cmap-terraform-state` is already taken and update the `backend "s3"` blocks in `deploy/environments/{dev,prod}/terraform.tf` to match.

```bash
cd deploy/bootstrap
terraform init
terraform plan -out=bootstrap.tfplan
terraform apply bootstrap.tfplan
terraform output -raw github_actions_role_arn
```

Save the role ARN and configure the GitHub Actions secrets (`AWS_ROLE_ARN`, `DEV_MSSQL_SA_PASSWORD`, `JWT_SECRET`, `PROD_DB_PASSWORD`, `UW_READER_PASSWORD`, optional `CLOUDFLARE_API_TOKEN`) and repository variables listed in [Infrastructure Reference — Secrets and Variables](../reference/infrastructure.md#github-secrets-and-variables).

### Bootstrap ECR Repositories on a Fresh Environment

ECS task definitions expect container images in ECR, while ECR repositories are created by `module.compute`. On a brand-new environment, create the ECR repos first with a targeted apply, then push initial images:

```bash
# Production (DB + ingest + MCP; web stack disabled)
cd deploy/environments/prod
terraform init
terraform apply \
  -target=module.compute.aws_ecr_repository.ingest \
  -target=module.compute.aws_ecr_repository.mcp
```

For `dev`, run the same targeted apply in `deploy/environments/dev` for `api`, `frontend`, and `ingest` (or follow `deploy/bootstrap/ecr_target_setup.sh`). Then authenticate Docker to ECR and push initial images (or trigger `ingest-build-and-run.yml` with `build-only` and `mcp-ci-cd.yml`):

```bash
AWS_ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
AWS_REGION="us-west-2"

aws ecr get-login-password --region "$AWS_REGION" | \
  docker login --username AWS --password-stdin "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com"

docker build -f DBIngest/Dockerfile -t "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/cmap-ingest:latest" .
docker push "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/cmap-ingest:latest"

docker build -t "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/cmap-mcp:latest" ./cmap-mcp
docker push "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/cmap-mcp:latest"
```

## 2. Validate Locally Before Opening a PR

Pull requests touching `deploy/**` trigger `.github/workflows/terraform-ci.yml` (`fmt`, module tests, and `plan` for both `dev` and `prod`). You can run the formatting and module unit tests locally with no AWS credentials:

```bash
terraform -chdir=deploy/environments/dev fmt -check -recursive ../../modules
terraform -chdir=deploy/environments/dev fmt -check
terraform -chdir=deploy/environments/prod fmt -check

terraform -chdir=deploy/modules/networking init -backend=false && terraform -chdir=deploy/modules/networking test
terraform -chdir=deploy/modules/compute init -backend=false && terraform -chdir=deploy/modules/compute test
```

## 3. Deploy `dev` and `prod`

### Via GitHub Actions (Recommended)

- **Deploy `dev` (or manual `prod`):** Open **Actions → Terraform CD → Run workflow** and select `dev` or `prod`. `dev` shares `prod`'s `cmap-vpc` and serves the full web portal at `https://cmap.dev.airfire.org`.
- **Promote to `prod`:** Push a version tag matching `v*`:

```bash
git tag v1.0.0
git push origin v1.0.0
```

If the `prod` GitHub Environment requires approval, approve the pending job in the Actions UI before `terraform apply` runs.

- **Roll `cmap-mcp` updates:** Pushing a `v*` tag touching `cmap-mcp/**` (or running **MCP Server CI/CD** manually with `deploy_prod: true`) builds the container, pushes an immutable SHA tag to ECR, rolls `cmap-mcp-service`, and smoke-checks `https://cmap.mcp.airfire.org/health`.

### Manually from the CLI

```bash
# Dev
cd deploy/environments/dev
terraform init
TF_VAR_mssql_sa_password="<DEV_MSSQL_SA_PASSWORD>" \
TF_VAR_jwt_secret="<JWT_SECRET>" \
terraform apply

# Prod
cd deploy/environments/prod
terraform init
TF_VAR_aws_db_password="<PROD_DB_PASSWORD>" \
TF_VAR_uw_allowed_cidrs='["<CIDR_BLOCK>"]' \
TF_VAR_alert_email="<ALERT_EMAIL>" \
terraform apply
```

## 4. Destroy an Environment

To tear down `dev` or `prod` cleanly, run **Actions → Terraform Destroy → Run workflow** and pick the environment. The workflow skips safely if Terraform state is empty.

`terraform-destroy.yml` also supports a scheduled 5-day TTL auto-destroy for `dev` (checks S3 state `LastModified` at `07:00 UTC` daily and tears down `dev` once it is at least 5 days old). That `schedule:` block is currently commented out in `.github/workflows/terraform-destroy.yml` while `dev` stays live for CRESST review; uncomment lines 6–7 to re-enable automatic teardown.

## 5. Local Terraform Mirror (`deploy/local/`)

If you prefer managing local Docker containers with Terraform instead of Docker Compose:

```bash
cd deploy/local
cp terraform.tfvars.example terraform.tfvars
# Set mssql_sa_password and jwt_secret in terraform.tfvars
terraform init && terraform apply
# Tear down:
terraform destroy
```

This runs `cmap_mssql` (`1433`), `cmap_node_api` (`8080`), `cmap_react_app` (`3000`), and `cmap_ingest` on `cmap_network`, and seeds a local dev user automatically.

## 6. Operations and Recovery

### Restoring Production RDS from Backup

Production RDS (`cmap-db-instance`) keeps 30 days of automated backups, has `deletion_protection = true`, and takes a final snapshot on destroy.

1. Choose a point-in-time recovery timestamp or automated snapshot in the AWS RDS console (or via `aws rds restore-db-instance-to-point-in-time`), restoring to a new instance ID (e.g., `cmap-db-instance-restored`) in `cmap-db-subnet-group` with `cmap-db-sg`, parameter group `cmap-prod-mssql-web-15`, and KMS key `alias/cmap-prod-rds`.
2. Verify `Opedia` row counts and `EXEC dbo.uspCatalog` against the restored instance before cutting over.
3. Either rename the instances and import/reconcile in Terraform, or update the target endpoint and force a new deployment of `cmap-mcp-service`.

### Rotating Credentials

- **`dbadmin` (`cmap-prod-db-password`):** Update `PROD_DB_PASSWORD` in GitHub Secrets and re-run `Terraform CD` for `prod` so RDS and Secrets Manager stay in sync.
- **`uw_cmap_reader` & `MCP_API_KEY` (`cmap-mcp/prod/credentials`):** Update `UW_READER_PASSWORD` in GitHub Secrets and run `ingest-build-and-run.yml` with `action: init-db` to update the SQL login, update the JSON payload in Secrets Manager (`MSSQL_PASSWORD` and/or `MCP_API_KEY`), and force a fresh ECS rollout:

```bash
aws ecs update-service --cluster cmap-ecs-cluster --service cmap-mcp-service --force-new-deployment
```
