# AirFire CMAP & CRESST Spinup Brief

**For:** Andy Chiodi, Sim Larkin  
**From:** Robb Lankston  
**Date:** 2026-12-14  
**Related Docs:** [CRESST Quick Summary](cresst-deliverables-summary.md) · [CRESST Section 2.2/2.3 Materials](cresst-section-2-3-materials.md) · [Full ISO 29148 Compliance Report](cresst-deliverables-report.md)

---

## Purpose & Caveat on the CRESST Agreement

This is a short, high-level orientation on what we have built in `pnwairfire/cmap-stack` and how it maps to the CRESST deliverables.

> **Important note:** I do not currently have a copy of the signed CRESST agreement itself, so the mapping below reflects our understanding of the requirements based on the **CRESST Type 3 report materials (Sections 2.2 and 2.3)**, federated **UW CMAP data-node integration**, and **AirFire fire/smoke visualization** goals. Please let us know if anything in the formal agreement asks for something different or additional.

---

## What We Built (The Short Version)

We adapted the open-source **Simons CMAP** platform into an AirFire **Fire and Smoke Data Node** (`Opedia` on Microsoft SQL Server), added public wildfire perimeter and smoke plume map overlays, built a read-only **AI/MCP server** (`cmap-mcp`), and automated the AWS cloud setup so it stays secure and inexpensive.

1. **Production Fire & Smoke Data Node (AWS `prod`, DB + MCP Only)**
   - **What's stored:** `2022–2025` hourly **EPA AirNow PM2.5** (`42.09M` observations across `2,020` stations in North America) and `2022–2025` **NOAA NESDIS HMS** active fire detections (`28.19M` points with Fire Radiative Power in MW) — `70.27M` total rows (`11.9 GB` database).
   - **Why SQL Server Web:** We upgraded the production RDS database from SQL Server Express (which capped out at `10 GB`) to **SQL Server Web** so multi-year AirNow + HMS data fit comfortably with room to grow (`20–100 GB` autoscaling storage).
   - **How UW CMAP connects:** We intentionally turned **off** the public AirFire web portal in `prod` (`enable_web_stack = false`) so AirFire acts purely as a clean backend data node for UW CMAP. UW connects via a least-privilege, read-only login (`uw_cmap_reader`) over **enforced TLS** (`:1433`), gated by an IP allowlist.
   - **Cost guardrails:** Running DB-only + on-demand ingestion keeps `prod` around `~$125–$135/mo` (primarily RDS SQL Server Web), protected by a `$150/mo` AWS Budget alert and zero NAT Gateways.

2. **Wildfire Perimeter & Smoke Plume Overlays (Ready Locally & in `dev`; `prod` Backfill Pending)**
   - **Public, reproducible feeds:** Added ingestion for **NIFC WFIGS wildfire perimeters** and **NOAA NESDIS HMS smoke plumes** (`Light`, `Medium`, `Heavy`) pulled straight from public federal archives — no internal AirFire VPN, Prefect, or private credentials required.
   - **Safe for UW CMAP:** Both polygon tables register in the CMAP catalog with `Visualize = 0`. Existing UW CMAP interfaces can discover them in catalog search without accidentally trying to plot polygons as scalar point charts.
   - **Map visualization:** Our updated API and React UI render fire perimeters and smoke density layers on both the **3D ArcGIS Globe** (with layer toggles, smoke density filters, and click popups) and **2D Plotly maps** alongside AirNow PM2.5 observations.

3. **Read-Only AI / LLM Interface (`cmap-mcp`)**
   - Built an in-repo **Model Context Protocol (MCP)** server in TypeScript/Node 22 so AI assistants (Claude, Cursor, Antigravity, or custom research agents) can safely query AirNow and catalog metadata in natural language.
   - Exposes **8 read-only tools** (list datasets, variable metadata, list stations, spatiotemporal query, nearest stations, time-series aggregation, PM2.5 exceedance search, and node health check) behind strict table/column allowlists, pagination limits, and Bearer-token/TLS support (`cmap.mcp.airfire.org` in `prod` Terraform).

4. **On-Demand `dev` Preview & Automated Cloud Hygiene**
   - **Full-stack `dev` sandbox:** When we want to demo or test the full web portal (`db` + `api` + `frontend`) in AWS, `deploy/environments/dev/` now supports HTTPS at **`https://cmap.dev.airfire.org`** and automatically tears itself down after a **5-day TTL** so forgotten test stacks don't burn budget.
   - **Keyless CI/CD & Documentation:** All 5 GitHub Actions workflows authenticate to AWS via **OIDC** (no static AWS keys), and all repository docs are organized into a clean [Diátaxis hub](../README.md) with architecture diagrams, cost tables, and CRESST figures.

---

## How This Maps to CRESST Requirements (As Understood)

| CRESST Area (As Understood) | What We Delivered | Current Status |
| :--- | :--- | :--- |
| **Federated Fire & Smoke Data Node** *(CRESST Sec. 2.3 Table 1 & Fig. 2)* | AWS RDS SQL Server Web (`Opedia`) with `2022–2025` AirNow PM2.5 (`42.1M` rows) + NOAA HMS active fires (`28.2M` rows), `uw_cmap_reader` read-only TLS access, and `uspCatalog` parity. | **Live in `prod`** *(awaiting UW IP CIDR to open firewall)* |
| **AI / MCP Data Access** *(CRESST Sec. 2.2 Fig. 1)* | `cmap-mcp` read-only server with 8 CMAP catalog/query/analytics/health tools, SQL allowlisting, `stdio` + HTTPS transport, and AWS Fargate/ALB IaC. | **Verified locally** (`66/66` unit + E2E tests); `prod` IaC ready |
| **Fire & Smoke Context Overlays** *(Wildfire & smoke alignment)* | Public NIFC fire perimeter + NOAA HMS smoke plume ingestion, GeoJSON API endpoints, and 3D Globe + 2D map overlays (`Visualize = 0` for UW safety). | **Verified locally & in headless Chromium** (`4/4` user journeys); ready to backfill `prod` |
| **Reproducible Pipeline & Cost-Safe Cloud Ops** | Terraform IaC (single shared VPC, `$150/mo` budget alert, CloudWatch alarms), keyless GitHub OIDC CI/CD, 5-day `dev` auto-destroy, and S3-staged ECS Fargate Spot ingestion. | **Active**; Terraform `fmt`/`validate`/`test` passing |
| **CRESST Reporting & Handover Docs** | Ready-to-use tables/figures (`cresst-section-2-3-materials.md`, `fig3_airnow_coverage.png`), Diátaxis docs, and formal verification report (`33/33` active checks passing locally). | **Complete** |

---

## Deliberately Deferred (For Later Phases)

To keep scope focused and avoid over-engineering before your feedback, three lower-priority items were intentionally left for follow-up:
1. **Automated daily schedule** for `prod` polygon refreshes (manual one-click GitHub Actions triggers are already in place).
2. **Extra UI filters** for polygon overlays (opacity slider, minimum-acres slider, and fire name search; the backend API already supports `minAcres`).
3. **Polygon tools inside `cmap-mcp`** (so AI agents can query fire perimeters and smoke plumes directly, in addition to AirNow stations/PM2.5).

---

## Quick Next Steps (What We Need From You)

1. **Sanity-check against the CRESST agreement:** Confirm whether the five areas above cover what is actually written in the CRESST agreement, or let us know if anything is missing or prioritized differently.
2. **From Andy (to connect UW CMAP to `prod`):** Share the outbound IP/CIDR(s) of the UW CMAP API server so we can add them to `uw_allowed_cidrs` in `prod` and hand over the `uw_cmap_reader` connection details.
3. **Green-light `prod` polygon backfill (optional now):** Confirm if you want us to run the manual GitHub Actions ingest to populate `tblFire_Perimeters` and `tblHMS_Smoke_Plumes` in `prod` RDS, and whether any of the three deferred items should move up in priority.
