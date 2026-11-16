# CMAP AWS Infrastructure: Dev vs. Prod Resource Comparison

This document provides a detailed list and comparison of the AWS resources provisioned for the **Development (Dev)** and **Production (Prod)** environments of the Collaborative Marine Atlas Project (CMAP). 

Whether deployed via **Standard Terraform** (in [deploy/environments](../deploy/environments)) or **Terraform Stacks** (using [deployments.tfdeploy.hcl](../deploy/deployments.tfdeploy.hcl)), both deployment models map to the same underlying infrastructure modules:
1. **Networking Module**: [deploy/modules/networking](../deploy/modules/networking)
2. **Compute Module**: [deploy/modules/compute](../deploy/modules/compute)

---

## High-Level Comparison Table

| Architecture Component | Development (Dev) | Production (Prod) | Rationale / Contrast |
| :--- | :--- | :--- | :--- |
| **VPC CIDR** | `10.0.0.0/16` | `10.0.0.0/16` | Identical VPC IP spacing. |
| **Subnet Layout** | 2 Public Subnets | 2 Public & 2 Private Subnets | Dev saves cost by omitting NAT Gateways. Prod isolates workloads in private subnets. |
| **NAT Gateways** | None | None (uses VPC Endpoints) | Minimizes AWS hourly charges for both, using private endpoints in Prod. |
| **VPC Endpoints** | None | 4 Endpoints (ECR API, ECR DKR, S3 Gateway, Logs) | Allows Prod Fargate tasks in private subnets to pull images and stream logs securely. |
| **Fargate Task Placement** | Public Subnets (Public IPs) | Private Subnets (No Public IPs) | Dev tasks are directly internet-accessible; Prod tasks are isolated. |
| **Database Solution** | Containerized MSSQL on ECS Fargate | Managed AWS RDS SQL Server Instance | Dev runs a free Docker container on Fargate. Prod runs a fully managed RDS instance for high reliability. |
| **Database Persistence** | AWS EFS File System & Mount Targets | AWS RDS Managed EBS Volumes | Dev uses EFS to persist container database state. Prod relies on RDS automated storage management. |
| **Service Discovery** | Private DNS Namespace (`db.cmap.local`) | None (uses direct RDS endpoint) | Resolves the transient database container IP in Dev. |
| **Secret Management** | Plaintext environment variables | AWS Secrets Manager (Encrypted Secrets) | Prod secures credentials at rest; Dev uses standard env injection. |
| **Load Balancing** | Public Application Load Balancer | Public Application Load Balancer | Both route HTTP (80) traffic to Frontend and `/api/*` to API. |
| **Log Retention** | 3 Days (`/ecs/cmap-dev`) | 7 Days (`/ecs/cmap`) | Minimizes CloudWatch storage costs in Dev. |

---

## 1. VPC & Networking Infrastructure

The networking layout differs significantly to balance cost against security.

### Development (Dev) Setup
* **Subnets**: Provisions only **two public subnets** (`cmap-dev-pub-1` and `cmap-dev-pub-2`) across two availability zones.
* **Routing**: A single public route table associates both subnets with the Internet Gateway (`cmap-dev-igw`).
* **VPC Endpoints**: None. Because Fargate tasks run in public subnets with public IPs assigned, they communicate directly with AWS service APIs (ECR, CloudWatch) over the public internet.

### Production (Prod) Setup
* **Subnets**: Provisions **four subnets**—two public (`cmap-public-subnet-1` and `2`) and two private (`cmap-private-subnet-1` and `2`).
* **Routing**: Creates separate public and private route tables. The private subnets have no path to an Internet Gateway.
* **VPC Endpoints**: provisions four private VPC Endpoints inside the private subnets:
  * `com.amazonaws.us-west-2.ecr.api` (Interface)
  * `com.amazonaws.us-west-2.ecr.dkr` (Interface)
  * `com.amazonaws.us-west-2.s3` (Gateway)
  * `com.amazonaws.us-west-2.logs` (Interface)
  > [!IMPORTANT]
  > These endpoints allow ECS Fargate tasks running in private subnets to pull Docker images from ECR and push logs to CloudWatch without requiring a NAT Gateway, which saves significant hourly NAT gateway charges while keeping the environment secure.

---

## 2. Database Tier

The database engine, hosting model, and persistence mechanism are completely distinct.

```mermaid
graph TD
    subgraph Prod ["Production Environment"]
        ProdRDS[AWS RDS SQL Server Instance]
        ProdAPI[ECS Service: cmap-api-service] -->|Connects to RDS endpoint| ProdRDS
    end

    subgraph Dev ["Development Environment"]
        DevECS[ECS Service: cmap-db-service] -->|Mounts| DevEFS[AWS EFS: cmap-dev-mssql-efs]
        DevAPI[ECS Service: cmap-api-service] -->|Connects to db.cmap.local| DevECS
    end
```

### Development (Dev) Setup
To avoid the high baseline cost of running a 24/7 RDS database instance, Dev implements a self-hosted containerized database:
* **Resource**: Runs Microsoft SQL Server (`mcr.microsoft.com/mssql/server:2017-latest`) as an ECS Fargate task (`aws_ecs_service.db`).
* **Persistence**: Uses an **AWS EFS File System** (`cmap-dev-mssql-efs`) with mount targets in the public subnets. The task mounts this EFS volume at `/var/opt/mssql` so that database files persist even if the task is restarted or redeployed.
* **Access**: Uses **AWS Cloud Map Service Discovery** to register a private namespace (`cmap.local`). The API service connects to the database using the hostname `db.cmap.local`.
* **Security**: NFS access to EFS is locked down via `aws_security_group.efs`, allowing inbound connections on port `2049` only from the ECS tasks security group.

### Production (Prod) Setup
Prod employs an enterprise-grade managed database for performance, automatic backups, and scaling:
* **Resource**: Provisions an **AWS RDS SQL Server Express** instance (`aws_db_instance.mssql`) using instance class `db.t3.medium`.
* **Storage**: Configured with 20GB of `gp2` storage, auto-scaling up to 100GB.
* **Placement**: Deployed on a dedicated DB subnet group (`aws_db_subnet_group.cmap`) inside the private subnets.
* **Access**: Connects via the RDS instance address endpoint.
* **Security**: No public IP is assigned (`publicly_accessible = false`). The DB security group (`cmap-db-sg`) allows inbound connections on port `1433` only from the ECS tasks security group.

---

## 3. Security & Secrets Management

Secret storage and network perimeter security match typical enterprise patterns in Prod, but are simplified in Dev.

### Development (Dev) Setup
* **Secrets Handling**: Credentials (`mssql_sa_password` and `jwt_secret`) are supplied to the ECS task definitions as **plaintext environment variables**.
* **Task Access**: ECS tasks are spawned in public subnets with public IPs assigned (`assign_public_ip = true`), though ingress is restricted to ports `80` and `8080` from the ALB security group.

### Production (Prod) Setup
* **Secrets Handling**: Database administrator passwords and JWT secrets are stored in **AWS Secrets Manager** (`aws_secretsmanager_secret`).
* **IAM Integration**: The ECS Execution Role is assigned a dedicated Secrets Manager policy (`aws_iam_policy.ecs_secrets_policy`) allowing it to retrieve these specific secrets.
* **Task Injection**: Inside the Fargate container definitions, secrets are injected dynamically from their Secrets Manager ARNs using the `secrets` attribute. The application containers never see these credentials in their static task definitions.
* **Task Access**: ECS tasks are spawned in private subnets with no public IPs assigned (`assign_public_ip = false`). Ingress is strictly mediated by the Application Load Balancer.

---

## 4. Compute & Container Orchestration

Both environments utilize ECS Fargate and an Application Load Balancer, but with differences in network routing and resource tagging.

### Shared Infrastructure Patterns
* **Application Load Balancer (`aws_lb.cmap`)**: Both deploy an internet-facing ALB in public subnets with target groups routing HTTP port `80` to the Frontend container (`port 80`) and paths matching `/api/*` to the API container (`port 8080`).
* **Task Specs**: Both Frontend and API container definitions allocate identical performance profiles (0.25 vCPU and 512MB Memory) to minimize resource waste.
* **Log Streaming**: Both use the `awslogs` driver to push logs to CloudWatch.

### Key Contrasts in Compute

| Feature / Resource | Development (Dev) | Production (Prod) |
| :--- | :--- | :--- |
| **Cluster Name** | `cmap-dev-ecs-cluster` | `cmap-ecs-cluster` |
| **ECR Registries** | `cmap-api-dev` & `cmap-frontend-dev` | `cmap-api` & `cmap-frontend` |
| **Log Group Retention** | 3 days | 7 days |
| **API Task Definition** | Env variables injected in plaintext. | Secrets fetched via Secrets Manager ARNs. |
| **Service Placement** | `public_subnets` (Public IPs = `true`) | `private_subnets` (Public IPs = `false`) |
| **Task Roles** | Standard ECS Execution/Task Roles. | ECS Task Role with attached EFS client mount/write permissions. |
| **Execution Roles** | Standard ECS Task Execution Role. | ECS Task Execution Role with Secrets Manager decrypt permissions. |

---

## 5. CI/CD Operations & OIDC Authentication

CMAP utilizes three GitHub Actions workflows to automate and manage infrastructure:
* **Terraform CI**: [terraform-ci.yml](../.github/workflows/terraform-ci.yml)
* **Terraform CD**: [terraform-cd.yml](../.github/workflows/terraform-cd.yml)
* **Terraform Destroy**: [terraform-destroy.yml](../.github/workflows/terraform-destroy.yml)

These pipelines rely on OpenID Connect (OIDC) to securely assume the AWS deployment role without storing persistent long-lived AWS IAM access keys in GitHub.

### OIDC Configuration & Permissions
To request OIDC JSON Web Tokens (JWT) from GitHub's identity provider, the workflows must be configured with explicit permissions:
```yaml
permissions:
  id-token: write   # Required to request the JWT token from GitHub
  contents: read    # Required to checkout code from the repository
```
The workflow authenticates by passing the role-to-assume secret (e.g. `secrets.AWS_ROLE_ARN`) to the `aws-actions/configure-aws-credentials` action targeting the audience `sts.amazonaws.com`.

### Chronological Flow of CI/CD Operations

```mermaid
sequenceDiagram
    autonumber
    participant Developer as Developer / Git Trigger
    participant GitHub as GitHub Actions Runner
    participant OIDC as GitHub OIDC Provider
    participant STS as AWS STS (Security Token Service)
    participant TF as Terraform Binary (v1.15.0)
    participant AWS as CMAP AWS Resources

    Developer->>GitHub: Push to main / Open PR
    activate GitHub
    GitHub->>OIDC: Request signed JWT token (id-token: write)
    OIDC-->>GitHub: Return OIDC JWT token
    GitHub->>STS: AssumeRoleWithWebIdentity (JWT + Role ARN)
    activate STS
    Note over STS: Verify token signature,<br/>audience, and repo subject
    STS-->>GitHub: Issue temporary AWS credentials
    deactivate STS
    GitHub->>TF: Run Init & Plan/Apply using temp credentials
    activate TF
    TF->>AWS: Query/Apply modifications to resources
    AWS-->>TF: Confirmation
    deactivate TF
    deactivate GitHub
```

The chronological sequence of tasks performed during an execution is detailed below:

1. **Trigger Action**: A Git event occurs (e.g., Pull Request opened for CI, or a push to `main`/tag creation for CD) that modifies files in the `deploy/` directory.
2. **Runner Initialization**: GitHub allocates an Ubuntu virtual runner and launches the workflow. Since `id-token: write` is set, a secure environment variable containing GitHub's OIDC issuer configuration is loaded.
3. **Identity Token Generation**: The runner requests a cryptographically signed JWT token from the GitHub OIDC provider.
4. **Token Assembly**: GitHub signs a token containing claims that describe the execution:
   * **Audience (`aud`)**: `sts.amazonaws.com`
   * **Subject (`sub`)**: `repo:pnwairfire@11236785/cmap-stack@1263170154:ref:refs/heads/main` (immutable subject) or `repo:pnwairfire/cmap-stack:ref:refs/heads/main` (legacy subject)
   * **Issuer (`iss`)**: `https://token.actions.githubusercontent.com`
5. **Assume Role Challenge**: The runner contacts the AWS Security Token Service (STS) endpoint using `AssumeRoleWithWebIdentity`, presenting the OIDC JWT token and the AWS Role ARN stored in GitHub Secrets.
6. **Signature & Claim Validation**: AWS STS validates:
   * That the token was signed by GitHub’s trusted certificate.
   * That the repository matches either `repo:pnwairfire@11236785/cmap-stack@1263170154:*` or `repo:pnwairfire/cmap-stack:*` defined in the IAM role trust policy.
7. **Session Issuance**: AWS STS returns temporary AWS access credentials valid for up to 1 hour.
8. **Terraform Setup**: The runner installs Terraform v1.15.0 and initializes the workspace backend (`deploy/environments/<environment>`).
9. **Execution (Plan or Apply)**:
   * **For CI (PR)**: Runs `terraform fmt -check`, then `terraform plan` to validate the environment. It outputs the plan to a file and posts it directly as a comment on the Pull Request.
   * **For CD (Push/Tag)**: Dynamically selects the environment based on the branch (pushes to `main` apply to `dev`; tag creation `v*` applies to `prod`). It passes sensitive secrets (e.g. database and JWT passwords) from GitHub Secrets and runs `terraform apply -auto-approve` to update AWS resources.

