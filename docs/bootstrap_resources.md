# CMAP AWS Infrastructure: Bootstrapping & First-Time Deployment Guide

This document describes the one-time global setup resources provisioned by the bootstrap configuration in [deploy/bootstrap](../deploy/bootstrap) and details the end-to-end, chronological steps to deploy and initialize the CMAP stack on AWS for the first time.

The bootstrap process establishes the baseline security, identity federation, and state management resources needed before any multi-environment Terraform or Terraform Stacks deployments can run.

All bootstrap resources are defined in:
* **Main Configuration**: [deploy/bootstrap/main.tf](../deploy/bootstrap/main.tf)
* **Variables**: [deploy/bootstrap/variables.tf](../deploy/bootstrap/variables.tf)
* **Outputs**: [deploy/bootstrap/outputs.tf](../deploy/bootstrap/outputs.tf)

---

## Summary of Bootstrap Resources

| Resource Type | Resource Name | Purpose | Critical Configuration |
| :--- | :--- | :--- | :--- |
| **S3 Bucket** | `aws_s3_bucket.state` | Stores Terraform remote state files securely. | Encryption enabled, versioning enabled, public access blocked. |
| **DynamoDB Table** | `aws_dynamodb_table.locks` | Manages distributed locks for state files. | Pay-per-request billing, `LockID` primary key. |
| **OIDC Identity Provider** | `aws_iam_openid_connect_provider.github` | Establishes identity federation trust with GitHub Actions. | Uses GitHub’s secure OIDC token URL & client ID. |
| **IAM Role** | `aws_iam_role.github_actions` | Assumed by GitHub Actions to perform deployment actions. | Restrained to specific GitHub repository and audience. |
| **IAM Policy Attachment** | `aws_iam_role_policy_attachment.github_actions_admin` | Attaches policies to the deployment role. | Currently uses `AdministratorAccess` (can be scoped down). |

---

## Step-by-Step Chronological Setup Flow

Deploying the CMAP stack to AWS for the first time requires coordination. The ECS tasks depend on Docker images in ECR, but the ECR repositories themselves are created during environment deployment. To resolve this "chicken-and-egg" cycle, follow this step-by-step chronological roadmap.

```mermaid
graph TD
    A["1. Local Pre-requisites & AWS Auth"] --> B["2. Provision Global Bootstrap (S3, DynamoDB, OIDC)"]
    B --> C["3. Configure GitHub Secrets"]
    C --> D["4. Bootstrap ECR Repositories (Targeted Apply)"]
    D --> E["5. Build & Push Initial Docker Images"]
    E --> F["6. Deploy Full Stack (Dev/Prod)"]
    F --> G["7. Initialize Database Schema (Prod only)"]
    G --> H["8. Run Data Ingestion & Seeding"]
```

### Step 1: Local Pre-requisites & AWS Authentication
1. Configure your local terminal with administrative AWS credentials (e.g., via `aws configure` or AWS IAM Identity Center/SSO).
2. Clone the repository to your local workspace and navigate to the project root.

---

### Step 2: Provision Global Bootstrap Resources
The global bootstrap resources establish remote state storage and federated trust (OIDC) between AWS and GitHub Actions.
1. Review and configure the bootstrap input variables in [deploy/bootstrap/variables.tf](../deploy/bootstrap/variables.tf). Specifically ensure that `github_repository`, `github_org`, `github_org_id`, `github_repo`, and `github_repo_id` match your organization and repository identifiers (e.g., `pnwairfire@11236785/cmap-stack@1263170154` and `pnwairfire/cmap-stack`) and that `state_bucket_name` is globally unique.
2. Navigate to the bootstrap configuration directory:
   ```bash
   cd deploy/bootstrap
   ```
3. Initialize and apply the bootstrap plan:
   ```bash
   terraform init
   terraform plan -out=bootstrap.tfplan
   terraform apply bootstrap.tfplan
   ```
4. Copy the output value of `github_actions_role_arn` (e.g., `arn:aws:iam::545607068190:role/cmap-github-actions-deploy-role`).

---

### Step 3: Configure GitHub Repository Secrets
To enable automated deployments via GitHub Actions, navigate to your repository on GitHub and go to **Settings** -> **Secrets and variables** -> **Actions**. Create the following repository secrets:

| Secret Name | Value Description | Example / Recommended |
| :--- | :--- | :--- |
| `AWS_ROLE_ARN` | The role ARN copied from Step 2. | `arn:aws:iam::545607068190:role/cmap-github-actions-deploy-role` |
| `DEV_MSSQL_SA_PASSWORD` | A strong password for the Dev MSSQL database container. | *Custom secure password* |
| `JWT_SECRET` | Secret key used for signing JWT authentication tokens. | *Custom secure key* |
| `PROD_DB_PASSWORD` | Administrator password for the Production RDS SQL Server instance. | *Custom secure password (must meet MSSQL complexity guidelines)* |

---

### Step 4: Bootstrap ECR Repositories (Targeted Apply)
Because the ECS task definitions and services depend on Docker images existing in ECR, running a full deployment first will fail (the ECS tasks will continuously crash and loop trying to pull a non-existent image). 
You must run a **targeted apply** to create the ECR repositories first:

#### Option A: Bootstrap Development (Dev) ECR
Run these commands from your local machine:
```bash
cd deploy/environments/dev
terraform init
terraform apply \
  -target=module.compute.aws_ecr_repository.api \
  -target=module.compute.aws_ecr_repository.frontend
```

#### Option B: Bootstrap Production (Prod) ECR
Run these commands from your local machine:
```bash
cd deploy/environments/prod
terraform init
terraform apply \
  -target=module.compute.aws_ecr_repository.api \
  -target=module.compute.aws_ecr_repository.frontend
```

---

### Step 5: Build and Push Initial Docker Images
Once the ECR repositories exist, build the local Docker images and push them to ECR so that subsequent ECS task deployments succeed.

1. **Authenticate Docker to ECR**:
   ```bash
   aws ecr get-login-password --region us-west-2 | docker login --username AWS --password-stdin 545607068190.dkr.ecr.us-west-2.amazonaws.com
   ```

2. **For Development (Dev) Environment**:
   ```bash
   # Build & Push Backend API
   docker build -t 545607068190.dkr.ecr.us-west-2.amazonaws.com/cmap-api-dev:latest ./cmap-node-api
   docker push 545607068190.dkr.ecr.us-west-2.amazonaws.com/cmap-api-dev:latest

   # Build & Push Frontend UI
   docker build -t 545607068190.dkr.ecr.us-west-2.amazonaws.com/cmap-frontend-dev:latest ./cmap-react
   docker push 545607068190.dkr.ecr.us-west-2.amazonaws.com/cmap-frontend-dev:latest
   ```

3. **For Production (Prod) Environment**:
   ```bash
   # Build & Push Backend API
   docker build -t 545607068190.dkr.ecr.us-west-2.amazonaws.com/cmap-api:latest ./cmap-node-api
   docker push 545607068190.dkr.ecr.us-west-2.amazonaws.com/cmap-api:latest

   # Build & Push Frontend UI
   docker build -t 545607068190.dkr.ecr.us-west-2.amazonaws.com/cmap-frontend:latest ./cmap-react
   docker push 545607068190.dkr.ecr.us-west-2.amazonaws.com/cmap-frontend:latest
   ```

---

### Step 6: Deploy the Full Infrastructure Stack
Now that the Docker images are in ECR, you can deploy the full environment (ALB, ECS clusters, ECS services, EFS/RDS, and DNS).

* **Via GitHub Actions (Recommended)**:
  * Pushing changes to the `main` branch automatically triggers the CD pipeline to deploy to **Dev**.
  * Creating and pushing a git release tag (`v*`) automatically triggers the CD pipeline to deploy to **Prod**.
* **Via Local CLI (Alternative)**:
  * Navigate to `deploy/environments/dev` (or `prod`) and run `terraform apply` directly.
* **Via Terraform Stacks (If using Stacks CLI)**:
  * Run `terraform stacks init`, `terraform stacks validate`, and `terraform stacks configuration upload` in the `deploy/` directory.

---

### Step 7: Initialize Database Schema & Objects
The database schema must be initialized before the application can function.
* **Development (Dev)**: Uses a containerized database (`cmap-db-service`) that automatically runs the initialization scripts on startup. No manual action is needed.
* **Production (Prod)**: Uses a managed **AWS RDS SQL Server instance** in private subnets with public access disabled. Ingress is restricted to ECS tasks. You must initialize it using one of the following options:

#### Option A: Temporary EC2 Bastion Host (Recommended)
1. Provision a temporary EC2 instance (e.g., `t3.micro` running Linux) inside one of the VPC's **public subnets**.
2. Assign the EC2 instance a security group that is allowed ingress on port `1433` inside the RDS security group (`cmap-db-sg`), or temporarily add the EC2's public IP to the RDS security group rules.
3. SSH into the bastion host, clone the CMAP repository, and install the Microsoft SQL Server command-line tools (`sqlcmd`).
4. Run the SQL schema initialization scripts against your RDS endpoint:
   ```bash
   # 1. Initialize databases
   sqlcmd -S <RDS_INSTANCE_ENDPOINT> -U dbadmin -P "<PROD_DB_PASSWORD>" -i DB/mssql/db_init.sql
   
   # 2. Run core, api, model, observation, and satellite table schemas
   # (Refer to the order defined in DB/mssql/setup.sh)
   ```
5. Terminate the EC2 bastion instance once completed.

#### Option B: Temporary Public Access
1. In `deploy/modules/compute/main.tf` (or your Terraform variables), temporarily set `publicly_accessible = true` on the `aws_db_instance.mssql` resource.
2. Modify the database security group (`cmap-db-sg`) to temporarily allow inbound traffic on port `1433` from your local workstation's public IP address.
3. Run `terraform apply` locally to apply these changes.
4. Run the SQL initialization scripts locally against the RDS instance endpoint:
   ```bash
   sqlcmd -S <RDS_INSTANCE_ENDPOINT> -U dbadmin -P "<PROD_DB_PASSWORD>" -i DB/mssql/db_init.sql
   # (Run table schema and UDF/USP scripts as outlined in DB/mssql/setup.sh)
   ```
5. Revert `publicly_accessible = false` and remove your IP from the security group rules, then run `terraform apply` to lock down the database again.

---

### Step 8: Run Data Ingestion and Seeding
Once the schema and lookup tables are initialized in SQL Server:
1. Ensure your network connection has access to the database (either via the Bastion Host or during the temporary public access window).
2. Configure the Python environment and database credentials in [DBIngest/login/credentials.py](../DBIngest/login/credentials.py) to point to the RDS instance endpoint instead of `localhost`.
3. Run the ingestion scripts to seed the metadata catalogs and ingest the datasets:
   ```bash
   cd DBIngest
   python insert_airnow_2025.py
   ```

---

## Deep Dive: Remote State Management

To safely support collaborative team development and CI/CD pipelines, state must be stored in a shared, locked remote location instead of developers' local workstations.

### AWS S3 State Bucket (`aws_s3_bucket.state`)
* **Function**: Serves as the global system of record for the Terraform state configuration.
* **Security & Safeguards**:
  * **Versioning (`aws_s3_bucket_versioning.state`)**: Explicitly set to `Enabled`. This saves a history of state changes, allowing recovery and rollback in the event of accidental state deletion or corruption.
  * **Encryption (`aws_s3_bucket_server_side_encryption_configuration.state`)**: Configured to use standard server-side AES256 encryption (`AES256`) to protect state data at rest.
  * **Public Access Block (`aws_s3_bucket_public_access_block.state`)**: Completely blocks all public ACLs, bucket policies, and internet exposure to prevent data leakage of infrastructure details.

### AWS DynamoDB Table (`aws_dynamodb_table.locks`)
* **Function**: Handles state locking during concurrent Terraform runs.
* **Mechanism**: Whenever a plan or apply runs, Terraform writes a lock record containing the run metadata to the DynamoDB table under the primary partition key `LockID`. This prevents multiple developers or CI jobs from executing `terraform apply` at the same time, avoiding race conditions and corruption.
* **Cost Efficiency**: Configured with `PAY_PER_REQUEST` billing mode (on-demand capacity), meaning charges only accrue during deployment executions.

---

## Deep Dive: Secure CI/CD Authentication (OIDC)

CMAP employs modern token-based OpenID Connect (OIDC) authentication instead of storing long-lived AWS IAM User Access Keys in GitHub secrets.

```mermaid
sequenceDiagram
    participant GitHub as GitHub Actions Runner
    participant STS as AWS STS (AssumeRoleWithWebIdentity)
    participant AWS as CMAP AWS Account
    
    GitHub->>STS: Present GitHub OIDC JWT Token
    Note over STS: Validate Repository Issuer & Audience
    STS-->>GitHub: Issue Temporary AWS Session Credentials
    GitHub->>AWS: Run Terraform Stacks Deployments
```

### IAM OpenID Connect Provider (`aws_iam_openid_connect_provider.github`)
* **Function**: Connects AWS IAM to GitHub’s identity server.
* **Parameters**:
  * **URL**: `https://token.actions.githubusercontent.com`
  * **Audience (Client ID)**: `sts.amazonaws.com`
  * **Thumbprint**: `6973562cc4b40dc9fae56b0e44fc9020635d558d` (GitHub Actions' TLS certificate thumbprint).

### IAM Deployment Role (`aws_iam_role.github_actions`)
* **Function**: The execution role that GitHub Actions assumes during CI/CD workflows to manage cloud resources.
* **Trust Relationship Policy**: Configured using `sts:AssumeRoleWithWebIdentity` to allow credentials exchange only under strict conditions:
  * **Audience Check**: The token request must be targeted at `sts.amazonaws.com`.
  * **Repository Constraint**: The request subject (`sub`) must match either the immutable numeric ID pattern `repo:pnwairfire@11236785/cmap-stack@1263170154:*` or the legacy path pattern `repo:pnwairfire/cmap-stack:*`. This ensures that only runners executing workflows inside the authorized CMAP GitHub repository can assume the role, both before and after `use_immutable_subject` is enabled.
* **Privileges (`aws_iam_role_policy_attachment.github_actions_admin`)**:
  * By default, it attaches `AdministratorAccess` to facilitate full platform provisioning (VPC, Fargate, ALB, EFS, RDS, IAM).
  * > [!TIP]
    > In production/high-security environments, it is recommended to scope this policy down to minimum permissions covering only the resources created by the `networking` and `compute` modules.
