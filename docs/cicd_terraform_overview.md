# 🚀 CI/CD & Infrastructure as Code (IaC) with Terraform: A 15-Minute Overview

This document serves as an outline and speaker guide for presenting CI/CD and Infrastructure as Code (IaC) concepts to the development team.

---

## Slide 1: The "Why" behind CI/CD & Infrastructure as Code (2-3 Mins)

* **The Problem (The "Old Way"):** 
  * *"It works on my machine!"* — configuration drift between local dev environments, dev cloud, and production.
  * **Manual Deployments:** "Click-ops" in the cloud console, which is slow, hard to reproduce, undocumented, and difficult to audit.
  * **No rollback strategy:** Hard to recover quickly if a manual change breaks the environment.
* **The Solution (The "New Way"):**
  * **IaC (Infrastructure as Code):** Defining servers, databases, security groups, and networks in configuration files that can be versioned, reviewed, and audited in git.
  * **CI/CD (Continuous Integration/Continuous Delivery):** Automating validation, linting, testing, and deployment to guarantee that every commit is verified and can be deployed with a single push.
* **Relevant Context:**
  * Refer to the [Non-Technical Guide](./non-technical-guide.md) for how these concepts relate to the CMAP stack's data flow.

---

## Slide 2: Terraform in CMAP: From Local to Cloud (4-5 Mins)

* **What is Terraform?** 
  * An open-source tool that reads HCL (HashiCorp Configuration Language) files and aligns real-world infrastructure to match those definitions.
* **Our Two-Tier Deployment Model:**
  1. **Local Sandbox:** Standard Terraform using the Docker provider to run the MSSQL database, Node API, and React frontend locally on your computer.
     * Code location: [deploy/local](../deploy/local)
  2. **AWS Environments (Dev & Prod):** Managed via **Terraform Stacks** and HCP Terraform.
     * Configuration: [deployments.tfdeploy.hcl](../deploy/deployments.tfdeploy.hcl)
     * Orchestrates deployment sequences and coordinates state securely in the cloud.
* **Reference Guide:**
  * Review commands and setups in the [Terraform Cheat Sheet](./terraform_cheat_sheet.md).

---

## Slide 3: Visualizing Infrastructure with Rover (3-4 Mins)

* **Why Visualizing Matters:** 
  * Text plans (`terraform plan`) can be hundreds of lines of text. Graphical representations help the team see dependencies instantly (e.g., how the Node API connects to the Database and the networks).
* **Live Demo (Rover):**
  * Generate a local plan, output it to JSON, and render the interactive graph in a browser using **Rover**.
  * **Demo Commands:**
    ```bash
    # 1. Generate plan file
    terraform plan -out=plan.binary

    # 2. Convert the binary plan to JSON
    terraform show -json plan.binary > plan.json

    # 3. Serve the visualization via Rover
    rover -planPath plan.json
    ```

---

## Slide 4: CI/CD Workflows: How Code Reaches Production (3-4 Mins)

* **Continuous Integration (CI):** 
  * Activated automatically on pull requests. Lints code, validates stacks syntax, and runs tests.
  * Workflow file: [.github/workflows/terraform-ci.yml](../.github/workflows/terraform-ci.yml)
* **Continuous Delivery (CD):**
  * Activated when code is merged to `main`. Automatically bundles changes, uploads them to HCP Terraform, and provisions AWS.
  * Workflow file: [.github/workflows/terraform-cd.yml](../.github/workflows/terraform-cd.yml)

---

## Slide 5: Interactive Q&A & Resources (2 Mins)

* **Where to start learning:**
  * Look at the [deploy/README.md](../deploy/README.md) for structural overview of our Terraform components.
  * Try out the local setup steps in the [Terraform Cheat Sheet](./terraform_cheat_sheet.md).
