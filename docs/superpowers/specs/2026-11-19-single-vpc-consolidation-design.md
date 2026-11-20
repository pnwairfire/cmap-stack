# Single-VPC Consolidation Design (`dev` inside `prod` VPC)

**Date:** 2026-11-19
**Status:** Proposed

## Intent & Why
Collapse CMAP's AWS networking from two dedicated VPCs (`cmap-dev-vpc` and `cmap-vpc`) down to a single VPC (`cmap-vpc`). AWS VPC quota is constrained, so environments can no longer own separate VPCs.

## Goals, Non-Goals & Anti-Goals
- **Goals:**
  - Tear down the existing `dev` environment (`cmap-dev-vpc` and its resources) now to free the VPC slot.
  - Redefine `deploy/environments/dev/` so that when `dev` is deployed, its compute stack (ECS, EFS, ALB, Cloud Map) runs inside `prod`'s `cmap-vpc` and `public_subnets`.
  - Keep `prod` RDS (`cmap-db-instance`, `deletion_protection = true`) and `cmap-vpc` completely untouched.
- **Non-Goals:**
  - Moving `cmap-vpc` into a separate shared `network` Terraform state (unnecessary state-migration churn on live `prod`).
  - Sharing the `prod` RDS instance, `prod` ECS cluster, or `prod` ALBs with `dev`.
- **Anti-Goals:**
  - Any change that forces replacement or modification of `cmap-vpc`, `prod` subnets, or `cmap-db-instance`.

## Constraints
- `prod` owns `cmap-vpc` (`10.0.0.0/16`) with `public_1` (`10.0.1.0/24`), `public_2` (`10.0.2.0/24`), `private_1` (`10.0.11.0/24`), and `private_2` (`10.0.12.0/24`).
- `dev` must remain safe to `terraform destroy` on demand without affecting `prod` resources.
- CI/CD (`terraform-cd.yml`) deploys `dev` on pushes to `main` and `prod` on `v*` tags.

## Approaches Considered
1. **Keep `environments/dev` as a separate state, referencing `cmap-vpc` (Chosen):**
   Destroy `dev`, remove `module "networking"` from `deploy/environments/dev/main.tf`, and reference `cmap-vpc` + `public_subnets` from `prod` (via `terraform_remote_state`), while `dev` creates only its own security groups (`cmap-dev-alb-sg`, `cmap-dev-ecs-sg`) in `cmap-vpc`.
   - *Trade-offs:* Preserves state and CI/CD isolation, zero `prod` state surgery, and `dev` remains independently destroyable. Requires a `vpc_id` output in `prod` and a `terraform_remote_state` data source in `dev`.
2. **Fold `dev` into `environments/prod` behind `enable_dev_stack = false`:**
   Single state with no cross-state lookup, but increases blast radius around `prod` RDS and complicates `main` vs `v*` CI/CD triggers.
3. **Extract `cmap-vpc` into a standalone `network` state:**
   Cleanest long-term boundary, but requires `terraform state mv` / re-importing live `prod` networking resources.

## Design Summary (Calls Made)
- **Teardown:** Run `terraform destroy` on `deploy/environments/dev` first to remove `cmap-dev-vpc` and all existing `dev` resources.
- **Prod output:** Add `vpc_id` output to `deploy/environments/prod/outputs.tf` (output-only change, zero infrastructure diff).
- **Dev networking lookup:** In `deploy/environments/dev/main.tf`, remove `module "networking"` and add `data "terraform_remote_state" "prod"` reading `s3://cmap-terraform-state/environments/prod/terraform.tfstate` for `vpc_id` and `public_subnets`.
- **Dev security groups:** Define `cmap-dev-alb-sg` and `cmap-dev-ecs-sg` directly in `deploy/environments/dev/main.tf` scoped to `cmap-vpc` (rather than adding `create_vpc` conditionals to `modules/networking`, keeping `prod`'s networking module untouched).
- **Docs:** Update `docs/reference/aws-environments.md` to reflect the single-VPC layout.
