# Single-VPC Consolidation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tear down the standalone `dev` VPC (`cmap-dev-vpc`) and rewire `deploy/environments/dev/` to run inside `prod`'s `cmap-vpc` with zero changes to `prod` infrastructure.

**Architecture:** `deploy/environments/prod/` remains the owner of `cmap-vpc` and its subnets, exposing `vpc_id` as a Terraform output alongside `public_subnets`. `deploy/environments/dev/` drops its `networking` module, reads `vpc_id` and `public_subnets` from `prod`'s S3 remote state, and provisions `dev`-scoped security groups (`cmap-dev-alb-sg`, `cmap-dev-ecs-sg`) plus `module "compute"` inside `cmap-vpc`.

**Tech Stack:** Terraform `>= 1.15`, AWS Provider `~> 5.0`, S3 remote state (`cmap-terraform-state`).

**Spec:** `docs/superpowers/specs/2026-11-19-single-vpc-consolidation-design.md`

## Global Constraints

- `prod` RDS (`cmap-db-instance`, `deletion_protection = true`) and `cmap-vpc` must not be replaced or modified.
- `dev` must remain independently destroyable via `terraform destroy` without affecting `prod` resources.
- All Terraform commands touching AWS state or APIs (`init`, `plan`, `apply`, `destroy`) must run outside the sandbox (`BypassSandbox: true`).
- All git commits must be signed (`commit.gpgsign=true`).

## Review Focus

- `prod` `terraform plan` shows **0** resource additions, changes, or destructions (only the new `vpc_id` output).
- `dev` `terraform plan` creates **0** `aws_vpc`, `aws_subnet`, `aws_internet_gateway`, or `aws_route_table` resources.
- `dev` `terraform destroy` completes cleanly before `dev/main.tf` is modified, leaving `cmap-dev-vpc` removed from AWS.
- `dev` security group names (`cmap-dev-alb-sg`, `cmap-dev-ecs-sg`) and Cloud Map namespace (`cmap.local`) do not collide with any `prod` resources in `cmap-vpc`.
- `terraform fmt -check` passes across `deploy/environments/dev` and `deploy/environments/prod`.

---

### Task 1: Tear down the existing `dev` AWS stack (`cmap-dev-vpc`)

**Files:**
- State only: `deploy/environments/dev/` (`s3://cmap-terraform-state/environments/dev/terraform.tfstate`)

**Interfaces:**
- Consumes: existing `deploy/environments/dev/` configuration and AWS credentials
- Produces: empty `environments/dev/terraform.tfstate` and freed AWS VPC slot

- [ ] **Step 1: Initialize Terraform in `deploy/environments/dev`**

Run (with `BypassSandbox: true`):
```bash
terraform -chdir=deploy/environments/dev init
```
Expected: `Terraform has been successfully initialized!`

- [ ] **Step 2: Destroy the existing `dev` stack**

Run (with `BypassSandbox: true`, supplying placeholder values for required sensitive variables if not set in env):
```bash
TF_VAR_mssql_sa_password=placeholder TF_VAR_jwt_secret=placeholder terraform -chdir=deploy/environments/dev destroy -auto-approve
```
Expected: `Destroy complete!` (or 0 resources to destroy if already torn down).

- [ ] **Step 3: Verify `dev` state is empty**

Run (with `BypassSandbox: true`):
```bash
terraform -chdir=deploy/environments/dev state list
```
Expected: empty output, exit code 0.

---

### Task 2: Export `vpc_id` from `deploy/environments/prod`

**Files:**
- Modify: `deploy/environments/prod/outputs.tf`

**Interfaces:**
- Produces: `prod` remote state output `vpc_id` (`string`) alongside existing `public_subnets` (`list(string)`)

- [ ] **Step 1: Add `vpc_id` output to `deploy/environments/prod/outputs.tf`**

Add at the top or end of `deploy/environments/prod/outputs.tf`:
```hcl
output "vpc_id" {
  description = "The ID of the shared CMAP VPC (cmap-vpc)"
  value       = module.networking.vpc_id
}
```

- [ ] **Step 2: Format and validate `deploy/environments/prod`**

Run:
```bash
terraform -chdir=deploy/environments/prod fmt -check
terraform -chdir=deploy/environments/prod validate
```
Expected: `Success! The configuration is valid.`

- [ ] **Step 3: Plan `prod` to verify zero infrastructure changes**

Run (with `BypassSandbox: true`):
```bash
terraform -chdir=deploy/environments/prod init
terraform -chdir=deploy/environments/prod plan -no-color
```
Expected: `No changes. Your infrastructure matches the configuration.` (plus `Changes to Outputs: + vpc_id = ...`).

- [ ] **Step 4: Apply `prod` to publish `vpc_id` to remote state**

Run (with `BypassSandbox: true`):
```bash
terraform -chdir=deploy/environments/prod apply -auto-approve
```
Expected: `Apply complete! Resources: 0 added, 0 changed, 0 destroyed.` and `vpc_id` printed in Outputs.

- [ ] **Step 5: Commit `prod` output change**

```bash
git add deploy/environments/prod/outputs.tf
git commit -m "infra(prod): export vpc_id output for shared single-VPC dev usage"
```

---

### Task 3: Rewire `deploy/environments/dev` to use `cmap-vpc`

**Files:**
- Modify: `deploy/environments/dev/main.tf`
- Modify: `deploy/environments/dev/variables.tf`

**Interfaces:**
- Consumes: `data.terraform_remote_state.prod.outputs.vpc_id` and `data.terraform_remote_state.prod.outputs.public_subnets` from Task 2
- Produces: `dev` security groups (`cmap-dev-alb-sg`, `cmap-dev-ecs-sg`) and `module "compute"` wired into `cmap-vpc`

- [ ] **Step 1: Update `deploy/environments/dev/main.tf`**

Replace `module "networking"` with:
- `data "terraform_remote_state" "prod"` (`backend = "s3"`, `bucket = "cmap-terraform-state"`, `key = "environments/prod/terraform.tfstate"`, `region = "us-west-2"`).
- `aws_security_group` `"alb"` (`name = "cmap-dev-alb-sg"`, `vpc_id = data.terraform_remote_state.prod.outputs.vpc_id`, ingress TCP `80` from `0.0.0.0/0`, egress `-1` to `0.0.0.0/0`).
- `aws_security_group` `"ecs"` (`name = "cmap-dev-ecs-sg"`, `vpc_id = data.terraform_remote_state.prod.outputs.vpc_id`, ingress TCP `80` and `8080` from `aws_security_group.alb.id`, self-referencing `-1` ingress, egress `-1` to `0.0.0.0/0`).
- Update `module "compute"` inputs:
  - `vpc_id = data.terraform_remote_state.prod.outputs.vpc_id`
  - `public_subnets = data.terraform_remote_state.prod.outputs.public_subnets`
  - `private_subnets = []`
  - `alb_sg_id = aws_security_group.alb.id`
  - `ecs_sg_id = aws_security_group.ecs.id`

- [ ] **Step 2: Remove unused `aws_vpc_cidr` variable from `deploy/environments/dev/variables.tf`**

Delete the `variable "aws_vpc_cidr"` block from `deploy/environments/dev/variables.tf`.

- [ ] **Step 3: Format and validate `deploy/environments/dev`**

Run:
```bash
terraform -chdir=deploy/environments/dev fmt -check
terraform -chdir=deploy/environments/dev validate
```
Expected: `Success! The configuration is valid.`

- [ ] **Step 4: Run `terraform plan` on `dev` (dry-run verification, do not apply)**

Run (with `BypassSandbox: true`):
```bash
TF_VAR_mssql_sa_password=placeholder TF_VAR_jwt_secret=placeholder terraform -chdir=deploy/environments/dev plan -no-color
```
Expected: Plan succeeds; **0** `aws_vpc`, `aws_subnet`, `aws_internet_gateway`, or `aws_route_table` resources in the plan; `aws_security_group.alb`, `aws_security_group.ecs`, and `module.compute` resources reference `cmap-vpc`.

- [ ] **Step 5: Commit `dev` single-VPC refactor**

```bash
git add deploy/environments/dev/main.tf deploy/environments/dev/variables.tf
git commit -m "infra(dev): rewire dev compute stack to share prod cmap-vpc"
```

---

### Task 4: Update AWS environment documentation

**Files:**
- Modify: `docs/reference/aws-environments.md`

- [ ] **Step 1: Update `docs/reference/aws-environments.md`**

Update the comparison table and `Section 1. VPC and Networking` to reflect that `dev` no longer provisions `cmap-dev-vpc` and instead shares `prod`'s `cmap-vpc` and `public_subnets` via `terraform_remote_state`, while retaining its own security groups (`cmap-dev-alb-sg`, `cmap-dev-ecs-sg`) and compute stack.

- [ ] **Step 2: Commit documentation update**

```bash
git add docs/reference/aws-environments.md
git commit -m "docs: document single-VPC consolidation for dev and prod"
```
