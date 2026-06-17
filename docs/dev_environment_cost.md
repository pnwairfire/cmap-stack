# CMAP Development Environment Cost Estimation

This document provides a detailed breakdown of the costs associated with running the CMAP development (`cmap dev`) environment, comparing the local Docker-based setup against the AWS-deployed development stack.

---

## 🚀 Cost Overview

Depending on your choice of execution, the development environment cost ranges from **completely free** (local execution) to **~$0.11 per hour** (AWS deployment).

| Deployment Mode | Platform | Orchestration | Hourly Cost | Monthly Cost (24/7 Run) | Recommended Use |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Local Sandbox** | Local Host | `docker-compose` / `deploy/local` | **$0.00** | **$0.00** | Active code development and initial pipeline verification. |
| **AWS Dev Stack** | AWS Cloud (`us-west-2`) | ECS Fargate & Terraform | **~$0.11** | **~$81.00** | Final testing, staging preview, and verifying AWS infrastructure integrations. |

---

## 💻 1. Local Development (`$0.00 / hour`)

Running the local development setup incurs no AWS infrastructure charges:
* **Orchestrator**: Managed via the root [docker-compose.yml](../docker-compose.yml) or standard Docker Terraform under [deploy/local/](../deploy/local/).
* **Services Included**: Local MSSQL database container (`mcr.microsoft.com/mssql/server`), backend API (`cmap-node-api`), and React frontend dashboard (`cmap-react`).
* **Prerequisites**: Docker, Docker Compose, and local CPU/memory resources on your host machine.

---

## ☁️ 2. AWS Development Environment (`~$0.11 / hour`)

When deploying the development stack to AWS (configured under [deploy/environments/dev/main.tf](../deploy/environments/dev/main.tf) in the `us-west-2` Oregon region), resources are provisioned on AWS ECS (Fargate). 

The following is an itemized breakdown of estimated hourly and monthly costs:

### 📊 Itemized Cost Breakdown

| AWS Service / Component | Configuration | Rate Basis (US-West-2) | Estimated Cost / Hour | Estimated Cost / Month (730h) |
| :--- | :--- | :--- | :--- | :--- |
| **Fargate Compute: DB Task** | 0.5 vCPU, 2.0 GB Memory | $0.04048/vCPU-hr, $0.004445/GB-hr | $0.02913 | $21.26 |
| **Fargate Compute: API Task** | 0.25 vCPU, 0.5 GB Memory | $0.04048/vCPU-hr, $0.004445/GB-hr | $0.01234 | $9.01 |
| **Fargate Compute: Frontend Task** | 0.25 vCPU, 0.5 GB Memory | $0.04048/vCPU-hr, $0.004445/GB-hr | $0.01234 | $9.01 |
| **Application Load Balancer (ALB)** | 1 ALB (`cmap-dev-alb`) | $0.0225/hr base rate (assumes minimal LCU) | $0.02250 | $16.43 |
| **EFS Persistent Storage** | 20 GB Standard Storage | $0.30 / GB-month | $0.00822 | $6.00 |
| **Public IPv4 Addresses** | 5 IPs (2 for ALB, 3 for Fargate tasks) | $0.005 / IP-hour | $0.02500 | $18.25 |
| **Route 53 & Cloud Map** | 1 Private Hosted Zone, 1 Registered Service | $0.50/mo hosted zone, $0.10/mo service | $0.00082 | $0.60 |
| **CloudWatch Logs & ECR Storage** | Ingestion & basic registry storage | Negligible for dev (typically <$0.001/hr) | $0.00065 | $0.48 |
| **Total Estimated Cost** | | | **~$0.111 / hour** | **~$81.04 / month** |

---

## 🔍 Cost Component Breakdown & Architecture Choices

### 1. ECS Fargate Compute Sizing
Under the compute module configuration in [deploy/modules/compute/main.tf](../deploy/modules/compute/main.tf), the task definitions are scaled down for development to keep CPU/memory allocations at minimal functional tiers:
* **MSSQL Database Task**: 0.5 vCPU and 2.0 GB RAM. (Standard Microsoft SQL Server requires at least 2 GB RAM to start up reliably).
* **Node API Task**: 0.25 vCPU and 0.5 GB RAM.
* **React Frontend Task**: 0.25 vCPU and 0.5 GB RAM.
* **Billing Mode**: On-demand pricing is calculated based on resources declared in the task definitions, regardless of actual workload CPU/RAM utilization.

### 2. Networking and Public IPv4 Addresses
AWS charges a flat rate of **$0.005 per hour per public IPv4 address** in use. In our dev stack, the environment networking utilizes a cost-optimized structure:
* **No NAT Gateways**: In [deploy/environments/dev/main.tf](../deploy/environments/dev/main.tf), `create_private_subnets = false` and `create_vpc_endpoints = false`. This saves **~$0.09/hour** by avoiding the hourly charge of 2 NAT Gateways (one per availability zone) plus data processing costs.
* **Public IP Allocation**: Because there are no NAT Gateways, the Fargate tasks must run in public subnets and receive public IPv4 addresses (`assign_public_ip = true` in [deploy/modules/compute/main.tf](../deploy/modules/compute/main.tf)) in order to fetch container images from ECR and execute outbound internet requests. 
* **IP Count**: This results in **5 public IPs** (2 allocated to the ALB for high-availability across two Availability Zones, and 3 allocated to the `db`, `api`, and `frontend` tasks), totaling **$0.025/hour**. This design choice is still significantly cheaper than provisioning NAT Gateways.

### 3. Elastic File System (EFS) Storage
The MSSQL database task utilizes an EFS volume (`mssql_store`) to ensure database states and data ingestion persist when the database task restarts.
* EFS is billed on standard storage capacity ($0.30 per GB-month). 
* For a typical development sandbox storing 20 GB of DB records, system files, and transaction logs, this averages a negligible **$0.008/hour** ($6.00/month).

---

## 💸 Cost Management Best Practices

To prevent unnecessary charges, adopt the following practices:

### 1. Spin Down Dev Stack When Not In Use
The cloud development environment is designed to be ephemeral. Running it 24/7 costs ~$81.00/month, but if it is only run during working hours (e.g., 40 hours a week), the cost drops to **~$4.40/month**.
* **Deploy**: Upload and apply the stack when testing is required.
* **Tear Down**: Trigger the manual **Terraform Destroy** workflow at [../.github/workflows/terraform-destroy.yml](../.github/workflows/terraform-destroy.yml) via GitHub Actions when you finish testing.

### 2. Clean Up ECR Image Tags
ECR stores Docker images generated during CI/CD runs. 
* Implement Lifecycle Policies in ECR to automatically purge untagged images or keep only the last 3-5 images per repository. This keeps ECR storage costs under a few cents per month.
