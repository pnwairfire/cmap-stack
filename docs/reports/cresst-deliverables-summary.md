# CRESST Deliverables Quick Summary

**To:** Andy Chiodi, Sim Larkin  
**From:** Robb Lankston  
**Date:** 2026-12-07  
**Full Formal Report:** [CRESST Deliverables Compliance and Verification Report (ISO/IEC/IEEE 29148:2018)](cresst-deliverables-report.md)

---

Andy and Sim — here is a quick, plain-English rundown of where our CMAP Fire and Smoke Data Node deliverables stand and what we verified across the database, documentation, AWS/local infrastructure, wildfire/smoke polygon overlays, and the `cmap-mcp` server.

**Bottom line:** All **33 active requirements** across the four core pillars and `cmap-mcp` passed verification (**19 Verified Pass**, **14 Pass with Caveats / Local Boundary** where live AWS `prod` was intentionally not touched during this audit, and **3 intentionally Deferred** follow-up items — **zero failures**).

---

## What Was Delivered (At a Glance)

### 1. Database (`Opedia` SQL Server)
- **Schema & Catalog Parity:** Verified the full `Opedia` SQL Server schema (`396` table scripts, `11` UDFs, `48` USPs) and `EXEC dbo.uspCatalog` compatibility for UW CMAP linking (`uw_cmap_reader` read-only login + enforced TLS `rds.force_ssl = 1` in `prod`).
- **AirNow & HMS Holdings:** Local verification loaded the full 2025 EPA AirNow dataset (`11,592,911` rows across `1,582` stations in `dbo.tblAirNow`, `depth = 0.0`, `Visualize = 1`) alongside live wildfire polygons (`2,056.0 MB` local DB). The documented `prod` RDS SQL Server Web baseline holds `2022–2025` AirNow (`42,086,015` rows across `2,020` stations) plus `28,188,616` `dbo.tblHMS_Fire_Points` detections (`11,912 MB` total DB).
- **Polygon Tables:** Added `dbo.tblFire_Perimeters` and `dbo.tblHMS_Smoke_Plumes` with pre-simplified GeoJSON, bounding-box columns, idempotent `IGNORE_DUP_KEY = ON` unique keys, and composite spatial-temporal indexes.

### 2. Documentation (`docs/`)
- **Diátaxis Structure:** Organized `16` active documentation files (`2,102` lines) into Tutorials, How-To Guides, Reference, and Explanation under [`docs/README.md`](../README.md), plus updated CRESST Section 2.2/2.3 materials ([`cresst-section-2-3-materials.md`](../explanation/cresst-section-2-3-materials.md)) and AirNow coverage figure ([`fig3_airnow_coverage.png`](../figures/fig3_airnow_coverage.png)).
- **Clean Hygiene:** Automated checks verified `83` internal links (`0` broken links, anchors, or images), `8/8` valid Mermaid diagrams, `0` local machine paths, and passing `cmap-react` `npm run check-docs`.

### 3. Infrastructure (`deploy/` and `.github/workflows/`)
- **Offline Terraform Validation:** `terraform fmt` (`0` diffs), `terraform validate` (`6/6` roots and modules), and native `.tftest.hcl` module unit tests (`6/6` passing across `networking` and `compute`) all passed without mutating live AWS state.
- **Cost-Conscious AWS Design:** `dev` shares `prod`'s `cmap-vpc` (single-VPC consolidation, zero NAT Gateways) with nightly `07:00 UTC` auto-destroy. `prod` runs DB-only (`enable_web_stack = false`) on RDS SQL Server Web (`db.t3.medium`, `20–100 GB` `gp3`, KMS encryption, 30-day backups, deletion protection), on-demand ECS ingest + encrypted S3 staging, 3 RDS CloudWatch alarms, disabled ECS Container Insights, and a `$150/mo` AWS Budget alert.
- **Keyless CI/CD:** All 5 GitHub Actions workflows run on UW AWS CodeBuild runners using GitHub OIDC (zero static AWS keys).

### 4. Fire Perimeter & HMS Smoke Polygon Overlays
- **Public, Reproducible Feeds:** `DBIngest/ingest_fire_perimeters.py` and `DBIngest/ingest_hms_smoke.py` pull directly from public federal archives — **NIFC WFIGS** (`351` fire perimeters, `2025-08-01..19`) and **NOAA NESDIS HMS** (`605` smoke plumes, `2025-08-05..12`) — with zero private credentials or internal PostGIS/Prefect dependencies, plus `--file` local GeoJSON support.
- **UW Backward Compatibility:** Both polygon tables register in CMAP catalog tables with `Visualize = 0`, so unmodified UW UIs list them in Catalog search without trying to plot polygon tables as scalar point charts.
- **API & Dual-Surface UI:** `cmap-node-api` serves parameterized GeoJSON (`GET /api/data/polygons/fire-perimeters` and `GET /api/data/polygons/hms-smoke`, capped at `2,000` features with truncation metadata). `cmap-react` renders both layers on the **3D ArcGIS Globe** (with toggles, 3-tier smoke density filters, feature badges, and click popups) and as synced Mapbox GeoJSON overlays on **2D Plotly `SparseMap`** charts.

### 5. `cmap-mcp` Server (Appendix A)
- **Read-Only AI/LLM Interface:** TypeScript/Node 22 MCP server ([`cmap-mcp/`](../../cmap-mcp/package.json)) supporting both `stdio` and hardened Streamable HTTP (`Express 5`, `helmet`, rate limiting, timing-safe Bearer auth) with all 8 read-only tools (`cmap_list_datasets`, `cmap_get_variable_metadata`, `cmap_list_stations`, `cmap_query_spatiotemporal`, `cmap_nearest_stations`, `cmap_aggregate_timeseries`, `cmap_find_exceedances`, `cmap_node_health`) guarded by SQL table/column allowlists and Zod validation (`66/66` unit tests passing, plus `prod` HTTPS ALB/Fargate Spot IaC in `deploy/modules/compute/mcp.tf`).

---

## Automated Testing and Browser Verification Highlights

We stood up the full local Docker Compose stack (`db`, `api`, `frontend`, and `--profile mcp` `cmap-mcp`), seeded overlapping Western US wildfire data (`2025-08-05` to `2025-08-12`, `lat 32..49`, `lon -125..-104`), and verified everything both programmatically and in headless Chromium (`1440x900`, WebGL enabled):

- **Repeatable E2E Suite ([`tests/e2e/verify_stack_e2e.py`](../../tests/e2e/verify_stack_e2e.py)):** **12/12 checks PASS** — verified `uspCatalog`, all 6 polygon indexes, `956/956` valid GeoJSON polygons, REST API spatial/temporal/minAcres/density/truncation filtering, Nginx `/api/` proxy (`~210 ms`), guest token issuance, live execution of all 8 `cmap-mcp` tools (e.g., `88,705` matched PM2.5 obs, `122` stations exceeding `35.5 ug/m3`, `632` Western US stations), and SQL-injection rejection.
- **Component Unit Tests:** `DBIngest` polygon tests **8/8** + `ruff` + `ty` PASS; `cmap-node-api` polygon tests **5/5** PASS; `cmap-react` polygon helper tests **6/6** PASS + clean production build; `cmap-mcp` **66/66** PASS.
- **Browser User Simulation (4/4 Journeys PASS, 0 CMAP app console errors, 0 CMAP API `4xx`/`5xx`):**
  1. **Catalog & Discovery** ([`01-catalog-discovery.png`](../figures/cresst-deliverables/01-catalog-discovery.png)): Listed all 3 datasets cleanly while hiding `Visualize = 0` polygon tables from the scalar Visualization Variable Selector.
  2. **3D Globe Combined Overlays** ([`02-globe-overlays-combined.png`](../figures/cresst-deliverables/02-globe-overlays-combined.png)): Rendered `49` NIFC fire perimeters and `49` NOAA HMS smoke plumes over Western US with matching badge counts.
  3. **Live Density Filtering & Popups** ([`03-globe-popup-and-filters.png`](../figures/cresst-deliverables/03-globe-popup-and-filters.png)): Unchecking `Light` smoke updated the map and badge cleanly (`49 -> 38` Medium/Heavy plumes), and clicking a plume opened the ArcGIS popup (`NOAA HMS Smoke Plume (Heavy)`, `GOES-WEST`, UTC start/end timestamps).
  4. **2D Plotly SparseMap Synced Overlays** ([`04-sparsemap-2d-overlays.png`](../figures/cresst-deliverables/04-sparsemap-2d-overlays.png)): Plotted `11,571` AirNow PM2.5 observations simultaneously with `6` synced Mapbox layers (satellite base, 3 smoke density layers, and fire perimeter fill/outline).

![3D ArcGIS Globe rendering 49 NIFC fire perimeters and 49 NOAA HMS smoke plumes over the Western US](../figures/cresst-deliverables/02-globe-overlays-combined.png)

![2D Plotly SparseMap rendering 11,571 AirNow PM2.5 observations with synced Fire Perimeter and HMS Smoke Mapbox overlays](../figures/cresst-deliverables/04-sparsemap-2d-overlays.png)

---

## Real Issues Caught and Fixed During Testing

Running real data through end-to-end and browser simulation caught five real bugs and documentation drift that we fixed and re-verified immediately:

1. **Polygon self-intersections after rounding (`DBIngest`):** `18` of `353` live NIFC fire perimeters became invalid after 4-decimal rounding. Added `shapely.set_precision` + post-rounding `make_valid` repair and a regression test; re-ingestion yielded `0/956` invalid geometries.
2. **Missing region catalog rows (`DBIngest`):** AirNow and polygon loaders weren't populating `tblDataset_Regions`. Added idempotent upserts (`North America` / `Global`) so region filters find all datasets.
3. **CI lint/type diagnostics (`DBIngest`):** Fixed 5 `ruff` issues, formatting diffs, and 2 `ty` null-safety checks in `init_db.py` and `ingest_airnow.py`.
4. **Frontend infinite re-fetch loop on unset dates (`cmap-react`):** Toggling overlays ON before choosing a date range triggered continuous aborted requests because default `dt2` used live `new Date()` timestamps. Stabilized default `dt2` to a deterministic UTC day boundary, memoized bounds with `useMemo`, added a Jest regression test, and added `resolver_timeout 1s;` to `nginx.conf` (cutting local proxy latency from `~5s` to `~210 ms`).
5. **Guest visualization HTTP 500 on fresh databases (`cmap-node-api`):** Clicking "Continue As Guest" failed when guest token tables were absent. Added idempotent table initialization (`ensureGuestTokenTables`) and parameterized queries in `getGuestToken.js`.
6. **Documentation drift (`14` docs updated):** Synced older references (`sqlserver-ex`, `$75` budget, 4 workflows, Container Insights enabled) to match the actual `sqlserver-web`, `$150/mo` budget, disabled Container Insights, S3 staging, 5 CodeBuild OIDC workflows, polygon overlays, and `cmap-mcp` setup.

---

## Scope Boundaries, Deferrals and Next Steps

- **Local vs. AWS `prod` Boundary:** Live AWS `prod` resources (`cmap-db-instance`, `cmap.mcp.airfire.org`) were intentionally left untouched during this verification pass; AWS `prod` security, RDS Web, and MCP hosting were verified via offline Terraform validation/tests and the documented CRESST baseline.
- **Intentionally Deferred (Follow-Up Scope):** Scheduled ECS cron runs for daily polygon refreshes (manual `workflow_dispatch` triggers are already wired), advanced UI controls (opacity/min-acres sliders, incident search), and dedicated `cmap-mcp` polygon query tools.
- **Immediate Next Steps:**
  1. Push the signed local commits across `cmap-stack`, `DBIngest`, `cmap-node-api`, and `cmap-react` after review (plus commit the pre-existing upstream SQL syntax fixes in `DB/`).
  2. Confirm UW CMAP API egress CIDR(s) for `TF_VAR_uw_allowed_cidrs` in `prod`.
  3. Run the `ingest-fire-perimeters` and `ingest-hms-smoke` GitHub Actions workflow actions against `prod` RDS when ready to populate production polygon overlays.
  4. Knock out minor follow-up cleanups noted in Section 9.2 of the [full report](cresst-deliverables-report.md) (switching `dev` ECS services to `FARGATE_SPOT` capacity provider strategy, clamping partial year inputs `< 1753` in the date picker, and adding a standalone `cmap-mcp/README.md`).
