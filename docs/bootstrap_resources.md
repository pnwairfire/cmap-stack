# CMAP AWS Infrastructure: Bootstrap Resource Description

This document describes the one-time global setup resources provisioned by the bootstrap configuration in the [deploy/bootstrap](../deploy/bootstrap) directory. 

The bootstrap process establishes the baseline security, identity federation, and state management resources needed before any multi-environment Terraform or Terraform Stacks deployments can run.

All bootstrap resources are defined in:
* **Main Configuration**: [deploy/bootstrap/main.tf](../deploy/bootstrap/main.tf)
* **Variables**: [deploy/bootstrap/variables.tf](../deploy/bootstrap/variables.tf)
* **Outputs**: [deploy/bootstrap/outputs.tf](../deploy/bootstrap/outputs.tf)

---

## 📊 Summary of Bootstrap Resources

| Resource Type | Resource Name | Purpose | Critical Configuration |
| :--- | :--- | :--- | :--- |
| **S3 Bucket** | `aws_s3_bucket.state` | Stores Terraform remote state files securely. | Encryption enabled, versioning enabled, public access blocked. |
| **DynamoDB Table** | `aws_dynamodb_table.locks` | Manages distributed locks for state files. | Pay-per-request billing, `LockID` primary key. |
| **OIDC Identity Provider** | `aws_iam_openid_connect_provider.github` | Establishes identity federation trust with GitHub Actions. | Uses GitHub’s secure OIDC token URL & client ID. |
| **IAM Role** | `aws_iam_role.github_actions` | Assumed by GitHub Actions to perform deployment actions. | Restrained to specific GitHub repository and audience. |
| **IAM Policy Attachment** | `aws_iam_role_policy_attachment.github_actions_admin` | Attaches policies to the deployment role. | Currently uses `AdministratorAccess` (can be scoped down). |

---

## ⏱️ Chronological Bootstrap Setup Flow

Setting up the global bootstrap infrastructure follows a specific chronological sequence of tasks:

```mermaid
graph TD
    A["1. Local Pre-requisites & AWS Auth"] --> B["2. Configure Variables in variables.tf"]
    B --> C["3. Initialize Terraform in deploy/bootstrap"]
    C --> D["4. Generate and Review Plan"]
    D --> E["5. Apply Plan to Create AWS Resources"]
    E --> F["6. Retrieve Output Role ARN"]
    F --> G["7. Configure GitHub Repository Secrets"]
```

1. **Local Pre-requisites & Local AWS Auth**:
   * The administrator configures their local terminal with administrative AWS credentials (e.g., via `aws configure` or AWS IAM Identity Center/SSO).
   * Clone the repository to the local workspace.
2. **Variable Configuration**:
   * Review and configure the bootstrap input variables in [deploy/bootstrap/variables.tf](../deploy/bootstrap/variables.tf). Specifically ensure that `github_repository` matches the organization/name format (e.g. `pnwairfire/cmap-stack`) and that the S3 `state_bucket_name` is globally unique.
3. **Initialize Terraform**:
   * Navigate to the bootstrap configuration directory: `cd deploy/bootstrap`
   * Run `terraform init` to download the required HashiCorp AWS provider plugin.
4. **Generate Execution Plan**:
   * Run `terraform plan -out=bootstrap.tfplan` to perform a dry-run.
   * Review the plan details to verify that 5 resources will be created (S3 bucket, DynamoDB table, OIDC provider, IAM deployment role, and the admin policy attachment).
5. **Apply Provisioning**:
   * Run `terraform apply bootstrap.tfplan` to provision the resources in AWS.
   * Terraform builds the S3 bucket, DynamoDB state lock table, the OIDC identity provider trust connection, and the IAM deployment role.
6. **Retrieve Role ARN Output**:
   * Once successfully applied, Terraform displays outputs. Copy the value of the output `github_actions_role_arn` (e.g., `arn:aws:iam::123456789012:role/cmap-github-actions-deploy-role`).
7. **Configure GitHub Repository Secrets**:
   * The administrator navigates to the GitHub repository settings page: `Settings` -> `Secrets and variables` -> `Actions`.
   * Create a new repository secret (e.g., named `AWS_ROLE_ARN`) and paste the copied Role ARN as the value. GitHub Actions workflows will now be able to assume this role using OIDC tokens to deploy subsequent environments.

---

## 🗄️ 1. Remote State Management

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

## 🔑 2. Secure CI/CD Authentication (OIDC)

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
  * **Repository Constraint**: The request subject (`sub`) must match `repo:pnwairfire/cmap-stack:*`. This ensures that only runners executing workflows inside the authorized CMAP GitHub repository can assume the role.
* **Privileges (`aws_iam_role_policy_attachment.github_actions_admin`)**:
  * By default, it attaches `AdministratorAccess` to facilitate full platform provisioning (VPC, Fargate, ALB, EFS, RDS, IAM).
  * > [!TIP]
    > In production/high-security environments, it is recommended to scope this policy down to minimum permissions covering only the resources created by the `networking` and `compute` modules.

---

## 🚀 First-Time Environment Deployment & ECR Bootstrapping

When deploying the **Development (Dev)** or **Production (Prod)** environments for the first time, you will encounter a deployment dependency loop (chicken-and-egg problem):
* The ECS task definitions and services depend on Docker images existing in ECR.
* The ECR repositories themselves are created during the deployment of the environment.
* If you run a full deployment first, the ECS services will fail to launch because the ECR repositories are empty, causing the deployment to hang or fail.

To resolve this, you must run a **targeted apply** to create the ECR repositories first, push the initial Docker images, and then proceed with the full deployment.

### 1. AWS ECR Bootstrapping (Account: 545607068190)

#### 🟢 Development (Dev) Environment ECR Setup
1. **Targeted Apply**:
   ```bash
   cd deploy/environments/dev
   terraform init
   terraform apply \
     -target=module.compute.aws_ecr_repository.api \
     -target=module.compute.aws_ecr_repository.frontend
   ```
2. **Authenticate Local Docker**:
   ```bash
   aws ecr get-login-password --region us-west-2 | docker login --username AWS --password-stdin 545607068190.dkr.ecr.us-west-2.amazonaws.com
   ```
3. **Build & Push Dev Images**:
   ```bash
   # Backend API
   docker build -t 545607068190.dkr.ecr.us-west-2.amazonaws.com/cmap-api-dev:latest ./cmap-node-api
   docker push 545607068190.dkr.ecr.us-west-2.amazonaws.com/cmap-api-dev:latest

   # Frontend UI
   docker build -t 545607068190.dkr.ecr.us-west-2.amazonaws.com/cmap-frontend-dev:latest ./cmap-react
   docker push 545607068190.dkr.ecr.us-west-2.amazonaws.com/cmap-frontend-dev:latest
   ```

#### 🔵 Production (Prod) Environment ECR Setup
1. **Targeted Apply**:
   ```bash
   cd deploy/environments/prod
   terraform init
   terraform apply \
     -target=module.compute.aws_ecr_repository.api \
     -target=module.compute.aws_ecr_repository.frontend
   ```
2. **Authenticate Local Docker**:
   ```bash
   aws ecr get-login-password --region us-west-2 | docker login --username AWS --password-stdin 545607068190.dkr.ecr.us-west-2.amazonaws.com
   ```
3. **Build & Push Prod Images**:
   ```bash
   # Backend API
   docker build -t 545607068190.dkr.ecr.us-west-2.amazonaws.com/cmap-api:latest ./cmap-node-api
   docker push 545607068190.dkr.ecr.us-west-2.amazonaws.com/cmap-api:latest

   # Frontend UI
   docker build -t 545607068190.dkr.ecr.us-west-2.amazonaws.com/cmap-frontend:latest ./cmap-react
   docker push 545607068190.dkr.ecr.us-west-2.amazonaws.com/cmap-frontend:latest
   ```

---

## 🗄️ Database Schema & Object Initialization

After running the full infrastructure deployment (where the ECS cluster, Services, ALB, and Database are created), you must initialize the database schema.

* **Development (Dev)**: Uses a containerized database (`cmap-db-service`) that automatically runs the initialization scripts on startup.
* **Production (Prod)**: Uses a managed **AWS RDS SQL Server instance** in private subnets with public access disabled. It only allows traffic on port `1433` from ECS tasks. You must initialize it using one of the following methods:

### Method A: Temporary EC2 Bastion Host (Recommended)
1. Provision a temporary EC2 instance in a public subnet of the CMAP VPC.
2. Allow traffic from the EC2 instance to the RDS instance on port `1433` (associate it with a security group permitted by the database security group `cmap-db-sg`).
3. SSH into the EC2 instance, clone the repository, and install `sqlcmd`.
4. Run the SQL initialization scripts located in `DB/mssql/build/` against the RDS instance endpoint:
   ```bash
   # Initialize Opedia database
   sqlcmd -S <RDS_INSTANCE_ENDPOINT> -U dbadmin -P "<PROD_DB_PASSWORD>" -i DB/mssql/db_init.sql
   
   # Execute table and object creation scripts (Refer to DB/mssql/setup.sh for order)
   ```
5. Terminate the EC2 instance once completed.

### Method B: Temporary Public Access
1. Temporarily set `publicly_accessible = true` on the `aws_db_instance.mssql` resource in Terraform.
2. Add a rule to the `cmap-db-sg` security group allowing port `1433` from your local workstation's IP.
3. Run the SQL initialization scripts locally.
4. Revert `publicly_accessible = false` and remove the IP rule, then apply Terraform to lock down the database.

---

## 🌾 Data Ingestion and Seeding
Run the Python ingestion pipelines from a network-connected environment (e.g. your bastion host or your local workstation if utilizing Method B above) to populate metadata and observational tables:
```bash
cd DBIngest
python insert_airnow_2025.py
```

