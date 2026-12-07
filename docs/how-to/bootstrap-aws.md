# How to Bootstrap AWS Infrastructure

This guide walks through the one-time AWS account setup required before deploying `cmap-stack` environments (`dev` and `prod`) via Terraform and GitHub Actions.

The bootstrap configuration in [deploy/bootstrap/](../../deploy/bootstrap/) provisions:

- **S3 State Bucket** (`aws_s3_bucket.state`) for encrypted, versioned Terraform remote state.
- **DynamoDB Lock Table** (`aws_dynamodb_table.locks`) for distributed state locking.
- **GitHub OIDC Identity Provider** (`aws_iam_openid_connect_provider.github`) for passwordless CI/CD authentication.
- **GitHub Actions IAM Role and Policy** (`aws_iam_role.github_actions`, `aws_iam_policy.github_actions_deploy`) with scoped permissions for Terraform state, locks, and CMAP workload infrastructure.

---

## Prerequisites

1. **AWS CLI v2** configured with administrative credentials for the target AWS account (`us-west-2` by default).
2. **Terraform >= 1.15** installed locally.
3. **Docker** installed locally (required only if you manually bootstrap ECR images).
4. **GitHub repository admin access** to configure Actions secrets and variables.

---

## Step 1: Review Bootstrap Variables

Inspect [deploy/bootstrap/variables.tf](../../deploy/bootstrap/variables.tf) and verify the defaults match your AWS region, state naming, and GitHub repository:

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `aws_region` | `us-west-2` | AWS region for bootstrap resources. |
| `state_bucket_name` | `cmap-terraform-state` | Globally unique S3 bucket name for Terraform state. |
| `lock_table_name` | `cmap-terraform-locks` | DynamoDB table name for state locking (`LockID` hash key, `PAY_PER_REQUEST`). |
| `github_repository` | `pnwairfire/cmap-stack` | Legacy `owner/repo` pattern for OIDC subject matching. |
| `github_org` | `pnwairfire` | GitHub organization name for immutable OIDC subject matching. |
| `github_org_id` | `11236785` | Immutable GitHub organization ID. |
| `github_repo` | `cmap-stack` | GitHub repository name for immutable OIDC subject matching. |
| `github_repo_id` | `1263170154` | Immutable GitHub repository ID. |

> [!NOTE]
> S3 bucket names are globally unique across all AWS accounts. If `cmap-terraform-state` is unavailable in your account, override `state_bucket_name` and update the `backend "s3"` blocks in [deploy/environments/dev/terraform.tf](../../deploy/environments/dev/terraform.tf) and [deploy/environments/prod/terraform.tf](../../deploy/environments/prod/terraform.tf) to match.

---

## Step 2: Provision Global Bootstrap Resources

Run Terraform in [deploy/bootstrap/](../../deploy/bootstrap/) to create the S3 bucket, DynamoDB table, OIDC provider, and IAM deployment role:

```bash
cd deploy/bootstrap
terraform init
terraform plan -out=bootstrap.tfplan
terraform apply bootstrap.tfplan
```

Capture the IAM role ARN from the Terraform output:

```bash
terraform output -raw github_actions_role_arn
```

This returns an ARN such as `arn:aws:iam::<ACCOUNT_ID>:role/cmap-github-actions-deploy-role`.

### What Gets Created

- **S3 Bucket (`aws_s3_bucket.state`)**: `force_destroy = false`, versioning enabled, `AES256` server-side encryption, and all public access blocked.
- **DynamoDB Table (`aws_dynamodb_table.locks`)**: `PAY_PER_REQUEST` billing mode with `LockID` string hash key.
- **OIDC Provider (`aws_iam_openid_connect_provider.github`)**: Trusts `https://token.actions.githubusercontent.com` for audience `sts.amazonaws.com` (thumbprint `6973562cc4b40dc9fae56b0e44fc9020635d558d`).
- **IAM Role (`cmap-github-actions-deploy-role`)**: Allows `sts:AssumeRoleWithWebIdentity` only when `aud` is `sts.amazonaws.com` and `sub` matches either `repo:<github_org>@<github_org_id>/<github_repo>@<github_repo_id>:*` or `repo:<github_repository>:*`.
- **IAM Policy (`cmap-github-actions-deploy-policy`)**: Grants scoped access to:
  - `TerraformStateAccess`: `s3:GetObject`, `s3:PutObject`, `s3:DeleteObject`, `s3:ListBucket` on the state bucket.
  - `TerraformLockAccess`: `dynamodb:DescribeTable`, `dynamodb:GetItem`, `dynamodb:PutItem`, `dynamodb:DeleteItem` on the lock table.
  - `WorkloadInfrastructure`: `ec2:*`, `ecs:*`, `ecr:*`, `rds:*`, `secretsmanager:*`, `kms:*`, `logs:*`, `cloudwatch:*`, `sns:*`, `elasticloadbalancing:*`, `elasticfilesystem:*`, `servicediscovery:*`, `budgets:*`, `route53:*`, `acm:*`.
  - `S3IngestStagingBuckets`: `s3:*` on `arn:aws:s3:::cmap-*` and `arn:aws:s3:::cmap-*/*`.
  - `ScopedIAMRoleManagement`: IAM role/policy management restricted to `role/cmap-*`, `policy/cmap-*`, and `role/aws-service-role/*`.

---

## Step 3: Configure GitHub Actions Secrets and Variables

In your GitHub repository, open **Settings** -> **Secrets and variables** -> **Actions**.

### Required Repository Secrets

| Secret Name | Used By | Description |
| :--- | :--- | :--- |
| `AWS_ROLE_ARN` | All workflows | The `github_actions_role_arn` output from Step 2. |
| `DEV_MSSQL_SA_PASSWORD` | `terraform-ci.yml`, `terraform-cd.yml`, `terraform-destroy.yml` | SA password for the `dev` containerized SQL Server instance. |
| `JWT_SECRET` | `terraform-ci.yml`, `terraform-cd.yml`, `terraform-destroy.yml` | JWT signing secret for the `dev` Node API service. |
| `PROD_DB_PASSWORD` | `terraform-ci.yml`, `terraform-cd.yml`, `terraform-destroy.yml` | `dbadmin` password for the `prod` RDS SQL Server instance. |
| `UW_READER_PASSWORD` | `ingest-build-and-run.yml` | Password for the least-privilege `uw_cmap_reader` SQL Server login provisioned by `init_db.py`. |
| `CLOUDFLARE_API_TOKEN` *(optional)* | `terraform-ci.yml`, `terraform-cd.yml`, `terraform-destroy.yml` | Cloudflare API token for automating NS delegation of `mcp.airfire.org` when `enable_mcp_server = true`. |

### Optional Repository Variables

| Variable Name | Default | Description |
| :--- | :--- | :--- |
| `UW_ALLOWED_CIDRS` | `[]` | JSON list of CIDR blocks allowed to connect to `prod` RDS SQL Server on port `1433` (e.g., `["128.208.0.0/16"]`). |
| `ALERT_EMAIL` | `""` | Email address subscribed to CloudWatch/SNS RDS alerts and `$150/mo` AWS Budget notifications in `prod`. |
| `CLOUDFLARE_ZONE_ID` | `8f49047801d72d4d5b369023c217cb7b` | Cloudflare Zone ID for `airfire.org` NS delegation of `mcp.airfire.org`. |
| `MCP_ZONE_NAME` | `mcp.airfire.org` | Secondary-apex Route 53 hosted zone for AirFire MCP servers. |
| `MCP_SUBDOMAIN` | `cmap` | Subdomain under `MCP_ZONE_NAME` (`cmap.mcp.airfire.org`). |
| `MCP_ALLOWED_CIDRS` | `["0.0.0.0/0"]` | CIDR blocks allowed to reach the `cmap-mcp` HTTPS ALB on ports `80`/`443`. |
| `MCP_IMAGE_TAG` | `latest` | Container image tag for `cmap-mcp` ECR repository. |

---

## Step 4: Bootstrap ECR Repositories and Initial Images

ECS task definitions reference container images in Amazon ECR, while the ECR repositories themselves are created by `module.compute`. To resolve this dependency on a fresh environment, run a targeted Terraform apply for the ECR repositories before deploying the full environment.

### Automated Script (`deploy/bootstrap/ecr_target_setup.sh`)

[deploy/bootstrap/ecr_target_setup.sh](../../deploy/bootstrap/ecr_target_setup.sh) demonstrates the targeted apply and initial Docker push flow for the web stack (`cmap-api` and `cmap-frontend`):

1. Authenticates Docker to ECR using `aws sts get-caller-identity` and `aws ecr get-login-password --region us-west-2`.
2. Runs `terraform init` and targeted `terraform apply` for `module.compute.aws_ecr_repository.api` and `module.compute.aws_ecr_repository.frontend`.
3. Builds and pushes `cmap-api:latest` from `./cmap-node-api` and `cmap-frontend:latest` from `./cmap-react`.

### Dev Environment (`enable_web_stack = true`)

In `dev`, `module.compute` creates `cmap-api-dev`, `cmap-frontend-dev`, and `cmap-ingest-dev`. Run from `deploy/environments/dev`:

```bash
cd deploy/environments/dev
terraform init
terraform apply \
  -target=module.compute.aws_ecr_repository.api \
  -target=module.compute.aws_ecr_repository.frontend \
  -target=module.compute.aws_ecr_repository.ingest
```

Then authenticate Docker and push initial images from the `cmap-stack` repository root:

```bash
AWS_ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
AWS_REGION="us-west-2"

aws ecr get-login-password --region "$AWS_REGION" | \
  docker login --username AWS --password-stdin "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com"

docker build -t "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/cmap-api-dev:latest" ./cmap-node-api
docker push "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/cmap-api-dev:latest"

docker build -t "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/cmap-frontend-dev:latest" ./cmap-react
docker push "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/cmap-frontend-dev:latest"

docker build -f DBIngest/Dockerfile -t "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/cmap-ingest-dev:latest" .
docker push "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/cmap-ingest-dev:latest"
```

### Prod Environment (`enable_web_stack = false`, `enable_mcp_server = true`)

In `prod` ([deploy/environments/prod/main.tf](../../deploy/environments/prod/main.tf)), `enable_web_stack = false` and `enable_mcp_server = true` by default, so `cmap-ingest` (for ECS ingest tasks) and `cmap-mcp` (for the HTTPS MCP server) are the required ECR repositories:

```bash
cd deploy/environments/prod
terraform init
terraform apply \
  -target=module.compute.aws_ecr_repository.ingest \
  -target=module.compute.aws_ecr_repository.mcp
```

After the repositories exist, push the initial images via `.github/workflows/ingest-build-and-run.yml` (`build-only`) and `.github/workflows/mcp-ci-cd.yml`, or manually from the repository root:

```bash
docker build -f DBIngest/Dockerfile -t "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/cmap-ingest:latest" .
docker push "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/cmap-ingest:latest"

docker build -t "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/cmap-mcp:latest" ./cmap-mcp
docker push "${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com/cmap-mcp:latest"
```

---

## Next Steps

- [Deploy Environments](deploy-environments.md) to deploy and manage `local`, `dev`, and `prod`.
- [Run Ingest Tasks](run-ingest-tasks.md) to initialize the `Opedia` schema and ingest AirNow data.
