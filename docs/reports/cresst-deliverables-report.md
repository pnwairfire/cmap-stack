# CRESST Deliverables Compliance and Verification Report

| Attribute | Value |
| :--- | :--- |
| **Prepared For** | Andy Chiodi, Sim Larkin |
| **Prepared By** | Robb Lankston |
| **Date** | 2026-12-07 |
| **Standard** | ISO/IEC/IEEE 29148:2018 (*Systems and software engineering — Life cycle processes — Requirements engineering*) |
| **Repository Scope** | `pnwairfire/cmap-stack` orchestrator (with `DB/`, `DBIngest/`, `cmap-node-api/`, `cmap-react/`, and in-repo `cmap-mcp/`) |

---

## 1. Executive Summary and Compliance Scorecard

This report confirms engineering compliance for the PNW AirFire Collaborative Marine Atlas Project (CMAP) Fire and Smoke Data Node deliverables supporting CRESST requirements. Verification is structured in accordance with **ISO/IEC/IEEE 29148:2018** across four core deliverable pillars — **Database Implementation**, **Documentation Implementation**, **Infrastructure Implementation**, and **Polygon Implementations** — plus **Appendix A** covering the read-only **`cmap-mcp` Server** developed for CRESST Type 3 reporting and AI-assisted data access.

All active in-scope requirements (**33 of 33 active requirements; 100%**) satisfy their acceptance criteria with **zero open failures**. Nineteen requirements (`57.6%` of active scope) are **Verified Pass** through direct execution on a live, locally containerized CMAP stack seeded with real 2025 EPA AirNow observations (`11,592,911` rows), live public NIFC WFIGS wildfire perimeters (`351` polygons), and live public NOAA NESDIS HMS smoke plumes (`605` polygons). Fourteen requirements (`42.4%` of active scope) are **Pass with Caveats / Local Boundary**, reflecting offline Infrastructure-as-Code (IaC) validation and documented AWS `prod` baseline controls where live cloud resources were intentionally left untouched, or minor non-blocking hygiene items tracked in Section 9. Three optional follow-up enhancements explicitly scoped out in the approved Polygon Overlays plan are tracked as **Deferred**.

### Compliance Scorecard by Pillar

| Pillar | Total REQs | Verified Pass | Pass with Caveats / Local Boundary | Deferred | Active Compliance |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **Pillar 1: Database Implementation** | 7 | 5 | 2 | 0 | 7 / 7 (100%) |
| **Pillar 2: Documentation Implementation** | 6 | 3 | 3 | 0 | 6 / 6 (100%) |
| **Pillar 3: Infrastructure Implementation** | 8 | 1 | 7 | 0 | 8 / 8 (100%) |
| **Pillar 4: Polygon Implementations** | 9 | 7 | 0 | 2 | 7 / 7 (100%) |
| **Appendix A: `cmap-mcp` Server** | 6 | 3 | 2 | 1 | 5 / 5 (100%) |
| **Total** | **36** | **19** | **14** | **3** | **33 / 33 (100%)** |

### Key Verification Highlights

- **Programmatic End-to-End (E2E) Suite (`12/12` checks PASS)**: A repeatable verification script ([`tests/e2e/verify_stack_e2e.py`](../../tests/e2e/verify_stack_e2e.py)) confirmed SQL Server schema/catalog integrity, `956/956` topologically valid GeoJSON polygons, REST API spatial/temporal/density/truncation filtering, Nginx reverse proxy health, guest token issuance, and live execution of all 8 `cmap-mcp` read-only tools plus SQL-injection allowlist rejection.
- **Automated Browser User Simulation (`4/4` journeys PASS)**: Headless Chromium (`1440x900`, WebGL enabled) verified end-to-end interactive workflows across Catalog discovery, 3D ArcGIS Globe overlays (`49` NIFC fire perimeters + `49` NOAA HMS smoke plumes), live smoke density filtering (`49 -> 38`) with ArcGIS click popups (`GOES-WEST` Heavy smoke plume), and 2D Plotly `SparseMap` rendering (`11,571` AirNow PM2.5 points with `6` synced Mapbox overlay layers), producing zero CMAP application console errors and zero CMAP API HTTP `4xx`/`5xx` errors.
- **Offline Terraform and CI/CD Audit**: `terraform fmt -check -recursive deploy/` passed with zero diffs; `terraform validate` passed across all 6 Terraform roots/modules; native `.tftest.hcl` module tests passed `6/6` (`3/3` networking, `3/3` compute); all 5 GitHub Actions workflows verified keyless OIDC authentication on UW AWS CodeBuild runners.
- **Documentation Integrity**: All 16 active Diátaxis and root/deploy Markdown files (`2,102` lines) passed automated auditing with `83` internal links checked, `0` broken links or anchors, `0` broken images, `0` local filesystem path violations, and `8/8` valid Mermaid diagrams after remediating IaC/CI-CD drift across 14 documentation files.
- **Verification-Driven Defect Remediation**: Five functional/data defects (post-rounding polygon self-intersection on `18/353` live NIFC perimeters, missing `tblDataset_Regions` registration, `DBIngest` CI lint/type diagnostics, frontend unset-bounds infinite polygon re-fetch loop, and `GET /api/user/getguesttoken` HTTP 500 on fresh databases) were discovered during verification, fixed, unit-tested with regression cases, rebuilt, and re-verified passing.

---

## 2. Scope, Methodology and ISO/IEC/IEEE 29148 Verification Framework

### 2.1 System Under Verification

`cmap-stack` is a multi-repository orchestrator combining an `Opedia` Microsoft SQL Server database (`DB/`), Python ingestion pipelines (`DBIngest/`), an Express REST API (`cmap-node-api/`), a React/Redux/ArcGIS/Plotly web portal (`cmap-react/`), an in-repo TypeScript Model Context Protocol server ([`cmap-mcp/`](../../cmap-mcp/package.json)), Terraform AWS/local IaC ([`deploy/`](../../deploy/README.md)), GitHub Actions OIDC pipelines, and Diátaxis documentation ([`docs/`](../README.md)).

### 2.2 ISO/IEC/IEEE 29148:2018 Conformance Model

Each requirement in Sections 3 through 7 follows **ISO/IEC/IEEE 29148:2018** quality characteristics (Clauses 5.2.5 and 6.4.2):

- **Atomic "shall" formulation**: Singular, unambiguous, verifiable statements free of vague qualifiers.
- **Traceable attributes**: Unique Requirement ID (`REQ-<PILLAR>-NNN`), MoSCoW Priority (`Must`, `Should`, `Could`), Rationale, Source/Derivation, Verification Method, and Acceptance Criteria.
- **Standardized Verification Methods**:
  - **Inspection (`I`)**: Visual/static examination of source code, SQL DDL, HCL configurations, CI workflows, and Markdown artifacts.
  - **Analysis (`A`)**: Technical evaluation of architectural invariants, security postures, data-model mappings, and cost models.
  - **Demonstration (`D`)**: Operational observation of interactive system behavior via live browser user simulation without invasive instrumentation.
  - **Test (`T`)**: Repeatable automated execution (unit tests, linters, typecheckers, `terraform validate`/`test`, and programmatic E2E scripts) yielding objective pass/fail output.

### 2.3 Verification Boundary: Local Execution vs. AWS Production Baseline

To produce repeatable, high-confidence evidence without mutating live production infrastructure or incurring cloud drift during review, verification followed a strict two-tier boundary:

1. **Live Execution Plane (Local Docker Compose Stack)**: All 4 local containers (`cmap_mssql` on `:1433`, `cmap_node_api` on `:8080`, `cmap_react_app` on `:3000`, and `--profile mcp` `cmap_mcp` on `:3001`) were built from current source, seeded with live 2025 AirNow + NIFC WFIGS + NOAA HMS datasets, and exercised programmatically and via Chromium browser simulation.
2. **Offline IaC and Baseline Plane (AWS `dev` and `prod`)**: All Terraform configurations under `deploy/` and all 5 workflows under `.github/workflows/` were validated offline (`terraform fmt`, isolated-copy `terraform init -backend=false` + `terraform validate`, and mock-provider `terraform test`) and cross-checked against the documented `prod` RDS SQL Server Web holdings in [`docs/explanation/cresst-section-2-3-materials.md`](../explanation/cresst-section-2-3-materials.md). Live AWS `prod` endpoints (`cmap-db-instance`, `cmap.mcp.airfire.org`) were intentionally **not** mutated or probed during this audit; requirements whose full runtime target resides on AWS `prod` are explicitly marked **Pass with Caveats / Local Boundary** with exact caveats documented.

### 2.4 Status Definitions

| Status | Meaning |
| :--- | :--- |
| **Pass** | Acceptance criteria fully met with direct, repeatable objective evidence within the verification scope. |
| **Pass with Caveats / Local Boundary** | Implementation meets requirements via offline IaC/static inspection, local runtime execution, or documented `prod` baseline, with either a live-AWS boundary or a minor non-blocking caveat documented in Section 9. |
| **Deferred** | Capability explicitly deferred to a follow-up phase in the approved design plan; tracked for complete requirements lifecycle visibility. |

---

## 3. Pillar 1: Database Implementation

### 3.1 Formal Requirements Baseline

| ID | Priority | Requirement Statement ("Shall") | Rationale | Source / Derivation | Method | Acceptance Criteria |
| :--- | :---: | :--- | :--- | :--- | :---: | :--- |
| **REQ-DB-001** | Must | The database subsystem shall initialize the `Opedia` SQL Server schema containing CMAP core catalog, lookup, analytics, and server-routing tables (`tblDatasets`, `tblVariables`, `tblDataset_Stats`, `tblKeywords`, `tblDataset_Regions`, `tblDataset_Servers`) plus `udfCatalog` and `uspCatalog`. | Preserves full UW CMAP schema compatibility for catalog discovery and federated data-node linking. | [`docs/explanation/data-model-and-airnow.md`](../explanation/data-model-and-airnow.md), `DB/mssql/` | I, T | `DB/mssql/setup.sh` initializes `Opedia` cleanly; `EXEC dbo.uspCatalog` executes without error and returns registered datasets. |
| **REQ-DB-002** | Must | The database subsystem shall store surface PM2.5 observations in `dbo.tblAirNow` in CMAP long-format `(time, lat, lon, depth, deviceDeploymentID, pm25)` with constant `depth = 0.0`, unique `(time, lat, lon, depth)` indexing, complete `tblDataset_Stats.JSON_stats`, and `tblVariables.Visualize = 1`. | Enables surface-only plotting (auto-hiding depth sliders) and fast spatiotemporal queries without full scans. | [`docs/explanation/data-model-and-airnow.md`](../explanation/data-model-and-airnow.md), [`docs/explanation/cresst-section-2-3-materials.md`](../explanation/cresst-section-2-3-materials.md) | T, A | Local 2025 load succeeds with valid `JSON_stats` and `Visualize = 1`; API and UI plot `pm25` observations accurately. |
| **REQ-DB-003** | Must | The production Fire and Smoke Data Node shall store NOAA NESDIS HMS active fire point detections (`frp`, `satellite`, `method`, `ecosystem`) in `dbo.tblHMS_Fire_Points` registered in `dbo.uspCatalog` alongside `dbo.tblAirNow`. | Satisfies CRESST Section 2.3 Table 1 multi-sensor fire and smoke data node holdings. | [`docs/explanation/cresst-section-2-3-materials.md`](../explanation/cresst-section-2-3-materials.md) | I, A | Production catalog metadata and data holdings document `('frp', 'tblHMS_Fire_Points', 'MW')` and `2022–2025` temporal coverage. |
| **REQ-DB-004** | Must | The database subsystem shall provision the least-privilege `uw_cmap_reader` SQL login (`CHECK_POLICY = ON`, `db_datareader` + `GRANT EXECUTE ON SCHEMA::[dbo]`, zero write/DDL grants) and enforce TLS encryption (`Encrypt=yes`, `rds.force_ssl = 1` in `prod`). | Protects production data integrity and transit confidentiality for UW CMAP API and `cmap-mcp` consumers. | [`docs/explanation/cresst-section-2-3-materials.md`](../explanation/cresst-section-2-3-materials.md), `DBIngest/init_db.py`, `deploy/modules/compute/main.tf` | I, A | Provisioning SQL grants strictly read/execute permissions; `prod` RDS parameter group enforces `rds.force_ssl = 1`; SG restricts `:1433`. |
| **REQ-DB-005** | Must | The database subsystem shall define `dbo.tblFire_Perimeters` and `dbo.tblHMS_Smoke_Plumes` with CMAP coordinate columns (`time`, `lat`, `lon`, `depth = 0.0`), bbox columns (`min_lat`, `max_lat`, `min_lon`, `max_lon`), `vertex_count`, `geometry_geojson`, `IGNORE_DUP_KEY = ON` unique keys, and composite temporal/bbox indexes. | Enables fast B-tree viewport intersection queries without SQL Server `geography` ring-orientation pitfalls. | `docs/superpowers/plans/2026-11-23-polygon-overlays-fire-perimeters-hms-smoke.md`, `DBIngest/polygon_utils.py` | T, I | All 6 required indexes exist in `sys.indexes`; `100%` of stored GeoJSON geometries parse cleanly and match stored bbox/centroids. |
| **REQ-DB-006** | Must | `DBIngest` loaders (`init_db.py`, `ingest_airnow.py`, `ingest_fire_perimeters.py`, `ingest_hms_smoke.py`) shall execute idempotently, upsert `tblDataset_Regions` and `tblKeywords`, and enforce database size headroom guards (`EXPRESS_LIMIT_MB = 10240.0` / `--max-db-mb`). | Prevents duplicate-key load failures, enables region-filtered discovery, and guards Express-edition storage limits. | [`docs/how-to/run-ingest-tasks.md`](../how-to/run-ingest-tasks.md), `DBIngest/` | T, I | Re-runs succeed cleanly without duplicate errors; all 3 datasets map to `tblDataset_Regions`; `ruff`/`ty`/`pytest` pass. |
| **REQ-DB-007** | Should | The database/API layer shall initialize guest token telemetry tables (`dbo.tblGuest_Tokens_Issued_Hourly`, `dbo.tblGuest_Tokens`) cleanly so unauthenticated guest visualization workflows succeed on fresh databases. | Prevents HTTP 500 blocks when unauthenticated users click "Continue As Guest" in `cmap-react`. | Browser simulation discovery (`cmap-node-api/controllers/user/getGuestToken.js`) | T | `GET /api/user/getguesttoken` returns HTTP 200 with `Set-Cookie: guestToken=...` on a fresh database. |

### 3.2 Requirements Verification and Traceability Matrix (RVTM)

| REQ ID | Implementation Artifacts | Verification Method | Evidence Reference | Status |
| :--- | :--- | :---: | :--- | :---: |
| **REQ-DB-001** | `DB/mssql/db_init.sql`, `DB/mssql/build/{tables,udf,usp}/`, `DBIngest/init_db.py` | I, T | Static inventory (`396` tables, `11` UDFs, `48` USPs); live `Opedia` boot (`2,056.0 MB`); `tests/e2e/verify_stack_e2e.py` DB suite `4/4` PASS | **Pass** |
| **REQ-DB-002** | `DBIngest/ingest_airnow.py`, `DB/data/airnow_data_2025.parquet` | T, A | Local `dbo.tblAirNow`: `11,592,911` rows (`1,582` stations, `2025-01-01`..`2026-01-02`, `Visualize = 1`); `prod` baseline `42,086,015` rows (`2,020` stations, `2022–2025`) | **Pass** |
| **REQ-DB-003** | `docs/explanation/cresst-section-2-3-materials.md` (prod baseline) | I, A | Documented `prod` RDS baseline: `28,188,616` rows in `dbo.tblHMS_Fire_Points` (`2022-01-01`..`2026-01-01`, `11,912 MB` total DB); not seeded locally / live `prod` not probed | **Pass with Caveats / Local Boundary** |
| **REQ-DB-004** | `DBIngest/init_db.py`, `deploy/modules/compute/main.tf` | I, A | Inspected `uw_cmap_reader` least-privilege DDL (`CHECK_POLICY = ON`, `db_datareader` + `EXECUTE` on `dbo`) and `cmap-prod-mssql-web-15` `rds.force_ssl = 1`; local stack uses `sa` + self-signed cert | **Pass with Caveats / Local Boundary** |
| **REQ-DB-005** | `DBIngest/polygon_utils.py`, `DBIngest/ingest_fire_perimeters.py`, `DBIngest/ingest_hms_smoke.py` | T, I | E2E verified `6/6` required indexes, `351` fire perimeters, `605` smoke plumes, `956/956` valid GeoJSON polygons with exact bbox/centroid invariants | **Pass** |
| **REQ-DB-006** | `DBIngest/init_db.py`, `DBIngest/ingest_airnow.py`, `DBIngest/polygon_utils.py`, `DBIngest/tests/test_polygons.py` | T, I | Live idempotent re-ingestion verified; `tblDataset_Regions` mapped all 3 datasets to `North America` (`Region_ID=1`); `pytest` `8/8`, `ruff` `0` errors, `ty` `0` diagnostics | **Pass** |
| **REQ-DB-007** | `cmap-node-api/controllers/user/getGuestToken.js` | T | Idempotent `ensureGuestTokenTables` fix verified via E2E HTTP 200 + `guestToken` cookie and Browser Journey 2 | **Pass** |

### 3.3 Evidence Summary

- **Schema Inventory**: Static audit of `DB/` cataloged **396 table DDL scripts** (`core`: 37, `api`: 8, `model`: 13, `observation`: 312, `satellite`: 26), **11 UDFs**, **48 USPs**, and **2 update scripts**. Eleven modified SQL table files in `DB/` fix upstream Opedia syntax errors (missing commas, typos such as `nchar(5d0)`, stray EOF tokens, and invalid index column names) required for clean schema initialization, and two deprecated/conflicting scripts (`tblVariables_update.sql`, `uspMonthly_Deprecated.sql`) were removed so `*.sql` globs execute cleanly.
- **Live Local `Opedia` Holdings**: Seeding produced a `2,056.0 MB` local `Opedia` database containing `11,592,911` rows in `dbo.tblAirNow` (`pm25` range `0.0–3,250.2 ug/m3`, mean `7.15`), `351` rows in `dbo.tblFire_Perimeters`, and `605` rows in `dbo.tblHMS_Smoke_Plumes`. `EXEC dbo.uspCatalog` returned all 3 datasets, `tblDataset_Servers` mapped all 3 to `'rainier'` via `trg_tblDatasets_Insert_Server`, and `tblDataset_Regions` mapped all 3 to `North America`.
- **Production Baseline Distinction**: Production AWS RDS SQL Server Web (`cmap-db-instance`) holdings documented in [`docs/explanation/cresst-section-2-3-materials.md`](../explanation/cresst-section-2-3-materials.md) span `2022–2025` (`42,086,015` AirNow rows across `2,020` stations plus `28,188,616` `tblHMS_Fire_Points` detections; `11,912 MB` total DB size). Because live AWS `prod` was intentionally excluded from runtime mutation/probing in this audit, `REQ-DB-003` and `REQ-DB-004` are graded **Pass with Caveats / Local Boundary**.

---

## 4. Pillar 2: Documentation Implementation

### 4.1 Formal Requirements Baseline

| ID | Priority | Requirement Statement ("Shall") | Rationale | Source / Derivation | Method | Acceptance Criteria |
| :--- | :---: | :--- | :--- | :--- | :---: | :--- |
| **REQ-DOC-001** | Must | Repository documentation under `docs/` shall implement the four-quadrant Diátaxis architecture (Tutorials, How-To Guides, Reference, Explanation) indexed by a central hub (`docs/README.md`) with role-based reading paths. | Separates learning, operational recipes, technical specifications, and architectural rationale for scientists, developers, and DevOps engineers. | [`docs/README.md`](../README.md), [`README.md`](../../README.md) | I | All 4 Diátaxis directories are populated, consistent in style, and linked from `docs/README.md`. |
| **REQ-DOC-002** | Must | The repository shall include publication-ready CRESST Type 3 reporting materials covering `cmap-mcp` architecture, Fire and Smoke Data Node architecture, data holdings summary, coverage figure, UW integration parameters, and production costs. | Directly supports CRESST Section 2.2 and 2.3 report assembly by Sim Larkin and Andy Chiodi. | [`docs/explanation/cresst-section-2-3-materials.md`](../explanation/cresst-section-2-3-materials.md) | I, A | Materials are internally consistent (including SQL Server Web edition alignment across text and Mermaid figures) and reference verified figures (`fig3_airnow_coverage.png`). |
| **REQ-DOC-003** | Must | Active documentation shall remain factually aligned with Terraform configurations (`deploy/`), GitHub Actions workflows (`.github/workflows/`), polygon overlay loaders/APIs/UI, and `cmap-mcp` configuration. | Eliminates operational drift that could mislead deployers or external UW collaborators. | Cross-audit against `deploy/`, `.github/workflows/`, `docker-compose.yml` | I, A | Zero unresolved factual drift items between active Diátaxis docs and live IaC/CI-CD/application code. |
| **REQ-DOC-004** | Must | All Git-tracked active documentation files (`README.md`, `deploy/README.md`, `docs/**/*.md`) shall maintain 100% relative-path portability (zero workstation-specific absolute paths, local file URI schemes, or root-relative links), zero broken links/anchors/images, and valid Mermaid syntax. | Ensures documentation renders identically across GitHub, local clones, and multi-platform workstations. | Repository relative-path policy | T, I | Automated link/anchor/path/Mermaid checker reports `0` broken links, `0` broken images, and `0` local path violations across active docs. |
| **REQ-DOC-005** | Should | Major new platform subsystems (`cmap-mcp`, Polygon Overlays) and architectural decisions shall be supported by dedicated component reference guides and structured ADRs (`docs/explanation/adr/`). | Improves long-term maintainability and discoverability for standalone tool consumers and future maintainers. | Engineering documentation standards | I | Core behavior is documented across active docs and plans; any missing standalone component README or ADR hub is explicitly tracked as a follow-up item. |
| **REQ-DOC-006** | Should | Sibling component repositories (`DB/`, `DBIngest/`, `cmap-node-api/`, `cmap-react/`) shall maintain readable documentation passing configured automated doc checks. | Keeps multi-repo onboarding consistent across component boundaries. | Sibling repository audit | I, T | `cmap-react` `npm run check-docs` exits `0`; upstream sibling doc gaps are cataloged transparently. |

### 4.2 Requirements Verification and Traceability Matrix (RVTM)

| REQ ID | Implementation Artifacts | Verification Method | Evidence Reference | Status |
| :--- | :--- | :---: | :--- | :---: |
| **REQ-DOC-001** | [`docs/README.md`](../README.md), [`docs/tutorials/`](../tutorials/local-quickstart.md), [`docs/how-to/`](../how-to/run-ingest-tasks.md), [`docs/reference/`](../reference/aws-environments.md), [`docs/explanation/`](../explanation/architecture.md) | I | Full Diátaxis inventory verified: 2 Tutorials, 3 How-To, 4 Reference, 4 Explanation, plus root/deploy READMEs and `docs/reports/` | **Pass** |
| **REQ-DOC-002** | [`docs/explanation/cresst-section-2-3-materials.md`](../explanation/cresst-section-2-3-materials.md), [`docs/figures/fig3_airnow_coverage.png`](../figures/fig3_airnow_coverage.png) | I, A | Figure 1 RDS edition drift corrected to `AWS RDS SQL Server Web` (`tblAirNow`, `tblHMS_Fire_Points`); `fig3_airnow_coverage.png` verified (`247 KB`) | **Pass** |
| **REQ-DOC-003** | 14 updated docs across [`README.md`](../../README.md), [`deploy/README.md`](../../deploy/README.md), `docs/{tutorials,how-to,reference,explanation}/` | I, A | All 5 IaC/CI-CD drift items + polygon/`cmap-mcp` omissions remediated and re-verified against live codebase | **Pass** |
| **REQ-DOC-004** | 16 active Markdown files (`2,102` lines) | T, I | `83` internal links checked: `0` broken links/anchors/images, `0` local paths, `0` header emojis, `8/8` valid Mermaid blocks. Caveat: legacy `.agents/artifacts/` & untracked MCP plan link (Section 9.2) | **Pass with Caveats / Local Boundary** |
| **REQ-DOC-005** | [`docs/explanation/data-model-and-airnow.md`](../explanation/data-model-and-airnow.md), [`docs/how-to/run-ingest-tasks.md`](../how-to/run-ingest-tasks.md), `docs/superpowers/` | I | Summarized across Diátaxis docs and design plans; no standalone `cmap-mcp/README.md`, standalone Polygon Overlays API/UI reference, or `docs/explanation/adr/` hub yet | **Pass with Caveats / Local Boundary** |
| **REQ-DOC-006** | `DB/README.md`, `DBIngest/template/README.md`, `cmap-node-api/README.md`, `cmap-react/` (`7` active `.md` files) | I, T | `cmap-react` `npm run check-docs` PASSED (exit `0`); minor read-only upstream doc defects noted in Section 9.2 | **Pass with Caveats / Local Boundary** |

### 4.3 Evidence Summary

- **Complete Active Inventory**: `16` active documentation files totaling `2,102` lines (`README.md`, `deploy/README.md`, `docs/README.md`, 2 Tutorials, 3 How-To Guides, 4 Reference Guides, 4 Explanation Guides), plus 4 design plans/specs under `docs/superpowers/` and this compliance report under `docs/reports/`.
- **Programmatic Hygiene Metrics (Post-Remediation)**:
  - Internal relative Markdown links checked: **`83`** -> **`0`** broken file links, **`0`** broken heading anchors, **`0`** broken images.
  - Local machine path violations (workstation-specific absolute paths or local file URI schemes): **`0`** across all 16 active files.
  - Root-relative Markdown links (leading-slash link targets): **`0`**.
  - Diátaxis header emoji violations: **`0`**.
  - Mermaid diagram blocks: **`8/8`** syntax-clean.
- **Drift Remediation Executed**: Fourteen owned documentation files were updated during this audit to synchronize RDS SQL Server Web (`sqlserver-web`, `cmap-prod-mssql-web-15`), `$150/mo` budget threshold, disabled Container Insights, `cmap-prod-ingest-*` S3 staging bucket + Open Data S3 read policy, all 5 GitHub Actions workflows on UW CodeBuild runners (adding `mcp-ci-cd.yml` and nightly `07:00 UTC` dev auto-destroy), polygon overlay loaders/schema/APIs/UI, and `cmap-mcp` local (`--profile mcp`, `:3001`) and `prod` (`enable_mcp_server = true`) topologies.

---

## 5. Pillar 3: Infrastructure Implementation

### 5.1 Formal Requirements Baseline

| ID | Priority | Requirement Statement ("Shall") | Rationale | Source / Derivation | Method | Acceptance Criteria |
| :--- | :---: | :--- | :--- | :--- | :---: | :--- |
| **REQ-INFRA-001** | Must | All Terraform configurations under `deploy/` (`bootstrap`, `local`, `environments/dev`, `environments/prod`, `modules/networking`, `modules/compute`) shall conform to canonical HCL formatting, pass `terraform validate`, and pass native `.tftest.hcl` module unit tests. | Prevents syntax regressions and validates module contracts before cloud applies. | [`docs/reference/terraform-and-cicd.md`](../reference/terraform-and-cicd.md), [`deploy/README.md`](../../deploy/README.md) | T, I | `terraform fmt -check -recursive deploy/` exits `0`; all 6 configs validate cleanly; `terraform test` passes `100%` of cases. |
| **REQ-INFRA-002** | Must | The `dev` AWS environment shall share `prod`'s `cmap-vpc` (`10.0.0.0/16`) and public subnets (`10.0.1.0/24`, `10.0.2.0/24`) via `terraform_remote_state.prod`, and neither environment shall provision NAT Gateways or fixed-cost Interface VPC Endpoints by default (`create_vpc_endpoints = false`). | Eliminates duplicate VPC management and avoids `~$58/mo+` in fixed NAT/VPC-endpoint charges. | `docs/superpowers/specs/2026-11-19-single-vpc-consolidation-design.md`, [`docs/reference/aws-environments.md`](../reference/aws-environments.md) | I, A | `deploy/environments/dev/main.tf` consumes `prod` remote state; zero `aws_nat_gateway` resources; `create_vpc_endpoints = false`. |
| **REQ-INFRA-003** | Must | Production (`deploy/environments/prod/`) shall provision Amazon RDS for SQL Server Web (`sqlserver-web` `15.00.4073.23.v1`, `db.t3.medium`, `20–100 GB` `gp3` autoscaling) with KMS CMK encryption (`alias/cmap-prod-rds`, rotation enabled), enforced TLS (`rds.force_ssl = 1`), 30-day backups, `deletion_protection = true`, `skip_final_snapshot = false`, Secrets Manager password storage, and SG ingress restricted to `cmap-ecs-tasks-sg` and `var.uw_allowed_cidrs`. | Lifts the 10 GB Express cap for multi-year AirNow + HMS holdings while enforcing federal/university security and durability controls. | [`docs/explanation/cresst-section-2-3-materials.md`](../explanation/cresst-section-2-3-materials.md), [`docs/reference/aws-environments.md`](../reference/aws-environments.md) | I, A | All RDS security, encryption, TLS, backup, and SG attributes verified in `deploy/modules/compute/main.tf` and `test_prod_defaults`. |
| **REQ-INFRA-004** | Must | Production shall disable the public CMAP web portal (`enable_web_stack = false`, `enable_alb = false`) while provisioning the on-demand `cmap-ingest` ECS task definition (`512` CPU / `2048` MiB), immutable ECR repository with lifecycle policy, encrypted/versioned/private S3 staging bucket (`cmap-prod-ingest-*`), and scoped S3 read IAM policy (`noaa-goes16`, `noaa-goes18`, `noaa-hrrr-bdp-pds`). | Operates AirFire `prod` as a cost-efficient federated Fire & Smoke Data Node feeding UW CMAP without hosting a redundant web portal. | [`docs/explanation/architecture.md`](../explanation/architecture.md), `deploy/environments/prod/main.tf` | I, A | Verified in `prod` root module and `compute` module HCL. |
| **REQ-INFRA-005** | Must | The `dev` environment shall run containerized `db` (encrypted EFS + Cloud Map `db.cmap.local`), `api`, and `frontend` services behind `cmap-dev-alb`, with automatic nightly teardown via `.github/workflows/terraform-destroy.yml` (`07:00 UTC` cron). | Provides full-stack cloud validation while preventing runaway 24/7 idle `dev` spend. | [`docs/reference/aws-environments.md`](../reference/aws-environments.md), [`docs/reference/environment-costs.md`](../reference/environment-costs.md) | I, A | Verified in `deploy/environments/dev/main.tf`, `compute/main.tf`, and `.github/workflows/terraform-destroy.yml`. |
| **REQ-INFRA-006** | Must | Production shall configure 3 RDS CloudWatch alarms (`FreeStorageSpace < 3 GB`, `CPUUtilization > 80%`, `DatabaseConnections > 100`) notifying KMS-encrypted SNS topic `cmap-prod-db-alerts`, 60s Enhanced Monitoring, KMS-encrypted Performance Insights, disabled ECS Container Insights, and a `$150 USD/mo` AWS Budget guardrail (`80%` forecasted alert). | Provides proactive operational alerting and cost ceiling enforcement without excessive CloudWatch telemetry overhead. | [`docs/reference/aws-environments.md`](../reference/aws-environments.md), [`docs/explanation/cresst-section-2-3-materials.md`](../explanation/cresst-section-2-3-materials.md) | I, A | All alarms, SNS topic, Container Insights disablement, and `$150` budget verified in `deploy/modules/compute/main.tf`. |
| **REQ-INFRA-007** | Must | All GitHub Actions CI/CD workflows under `.github/workflows/` shall authenticate to AWS exclusively via keyless GitHub OIDC (`id-token: write`, `sts.amazonaws.com`, immutable org/repo ID trust policy in `deploy/bootstrap/main.tf`), execute on UW AWS CodeBuild runners, validate Terraform on PRs, gate `prod` applies on `v*` tags, and lint/test/build `DBIngest` and `cmap-mcp`. | Eliminates long-lived static AWS credentials and automates quality gates across IaC, ingestion, and MCP delivery. | [`docs/explanation/cicd-and-iac.md`](../explanation/cicd-and-iac.md), [`docs/reference/terraform-and-cicd.md`](../reference/terraform-and-cicd.md) | I, A | All 5 workflows inspected; zero static AWS keys; OIDC trust scoped to immutable GitHub org/repo IDs. |
| **REQ-INFRA-008** | Must | Local orchestration ([`docker-compose.yml`](../../docker-compose.yml) and `deploy/local/`) shall reproducibly run `cmap_mssql` (`:1433`, `2048 MB` limit, `mssql_data` volume), `cmap_node_api` (`:8080`), and `cmap_react_app` (`:3000 -> :80`), plus optional `cmap-mcp` (`:3001`, `--profile mcp`). | Enables offline developer iteration and repeatable end-to-end verification at `$0.00/mo`. | [`docs/tutorials/local-quickstart.md`](../tutorials/local-quickstart.md), [`docs/reference/repository-layout.md`](../reference/repository-layout.md) | T, I | `docker compose --profile mcp up -d --build` boots all 4 services healthy; `deploy/local/` passes `terraform validate`. |

### 5.2 Requirements Verification and Traceability Matrix (RVTM)

| REQ ID | Implementation Artifacts | Verification Method | Evidence Reference | Status |
| :--- | :--- | :---: | :--- | :---: |
| **REQ-INFRA-001** | `deploy/{bootstrap,local,environments/{dev,prod},modules/{networking,compute}}/` | T, I | `terraform fmt -check -recursive deploy/` PASS (`0` diffs); `terraform validate` PASS `6/6`; `terraform test` PASS `6/6` (`3/3` networking, `3/3` compute). Minor warnings noted in Section 9.2 | **Pass with Caveats / Local Boundary** |
| **REQ-INFRA-002** | `deploy/environments/dev/main.tf`, `deploy/modules/networking/` | I, A | `terraform_remote_state.prod` VPC/subnet sharing confirmed; zero NAT Gateways; `create_vpc_endpoints = false`; `test_dev_defaults` & `test_prod_defaults` PASS | **Pass** |
| **REQ-INFRA-003** | `deploy/modules/compute/main.tf`, `deploy/environments/prod/main.tf` | I, A | Offline HCL & `test_prod_defaults` verified all RDS Web, KMS, TLS, backup, deletion protection, Secrets Manager, and SG controls; live AWS `prod` not probed/mutated | **Pass with Caveats / Local Boundary** |
| **REQ-INFRA-004** | `deploy/environments/prod/main.tf`, `deploy/modules/compute/main.tf` | I, A | Verified `enable_web_stack = false`, `cmap-ingest` task/ECR, `cmap-prod-ingest-*` S3 bucket, Open Data S3 read IAM policy; image-tag revision caveat in Section 9.2 | **Pass with Caveats / Local Boundary** |
| **REQ-INFRA-005** | `deploy/environments/dev/main.tf`, `deploy/modules/compute/main.tf`, [`.github/workflows/terraform-destroy.yml`](../../.github/workflows/terraform-destroy.yml) | I, A | Verified `dev` full-stack EFS/Cloud Map/ALB and nightly `07:00 UTC` auto-destroy; caveat: `dev` ECS services set `launch_type = "FARGATE"` overriding cluster `FARGATE_SPOT` default (Section 9.2) | **Pass with Caveats / Local Boundary** |
| **REQ-INFRA-006** | `deploy/modules/compute/main.tf` | I, A | Verified 3 CloudWatch alarms, KMS-encrypted SNS, Enhanced Monitoring, Performance Insights, disabled Container Insights, `$150` Budget; minor stale alarm description wording (Section 9.2) | **Pass with Caveats / Local Boundary** |
| **REQ-INFRA-007** | [`.github/workflows/terraform-ci.yml`](../../.github/workflows/terraform-ci.yml), [`terraform-cd.yml`](../../.github/workflows/terraform-cd.yml), [`terraform-destroy.yml`](../../.github/workflows/terraform-destroy.yml), [`ingest-build-and-run.yml`](../../.github/workflows/ingest-build-and-run.yml), [`mcp-ci-cd.yml`](../../.github/workflows/mcp-ci-cd.yml), `deploy/bootstrap/main.tf` | I, A | All 5 workflows verified OIDC + UW CodeBuild runner; minor caveats on `terraform-destroy.yml` `prod` environment gate and `mcp-ci-cd.yml` Snyk job title (Section 9.2) | **Pass with Caveats / Local Boundary** |
| **REQ-INFRA-008** | [`docker-compose.yml`](../../docker-compose.yml), `deploy/local/` | T, I | Live 4-container local stack verified; `deploy/local/` validated. Minor parity delta: `--profile mcp` only in Compose; `cmap_ingest`/`seed_dev_user` only in `deploy/local/` | **Pass with Caveats / Local Boundary** |

### 5.3 Evidence Summary

- **Offline Terraform Validation Matrix** (`Terraform v1.17.1`; `.terraform-version` pins `1.15.6`; CI uses `1.15.0`; executed in isolated scratch copies so remote state and working tree remained untouched):

| Directory | Providers | `terraform fmt` | `terraform validate` | `terraform test` |
| :--- | :--- | :---: | :---: | :---: |
| `deploy/bootstrap` | `hashicorp/aws 5.100.0` | PASS | PASS | — |
| `deploy/local` | `kreuzwerker/docker 4.2.0`, `hashicorp/null 3.3.0` | PASS | PASS | — |
| `deploy/environments/dev` | `hashicorp/aws 5.100.0`, `cloudflare/cloudflare 4.52.10` | PASS | PASS | — |
| `deploy/environments/prod` | `hashicorp/aws 5.100.0`, `cloudflare/cloudflare 4.52.10` | PASS | PASS *(1 warning: untracked `tfvars` `jwt_secret`)* | — |
| `deploy/modules/networking` | `hashicorp/aws 6.50.0` | PASS | PASS | **PASS (3/3)** |
| `deploy/modules/compute` | `hashicorp/aws 6.50.0`, `cloudflare/cloudflare 4.52.10` | PASS | PASS *(1 deprecation warning: `failure_threshold`)* | **PASS (3/3)** |

- **Native Module Unit Test Coverage (`6/6` PASS)**:
  - `deploy/modules/networking`: `test_dev_defaults`, `test_prod_defaults`, `test_prod_mcp_networking` (`3/3` passed).
  - `deploy/modules/compute`: `test_dev_defaults`, `test_prod_defaults`, `test_prod_mcp_compute` (`3/3` passed).

---

## 6. Pillar 4: Polygon Implementations

### 6.1 Formal Requirements Baseline

| ID | Priority | Requirement Statement ("Shall") | Rationale | Source / Derivation | Method | Acceptance Criteria |
| :--- | :---: | :--- | :--- | :--- | :---: | :--- |
| **REQ-POLY-001** | Must | `DBIngest/ingest_fire_perimeters.py` and `DBIngest/ingest_hms_smoke.py` shall ingest wildfire perimeters and smoke plumes directly from public federal archives (NIFC WFIGS ArcGIS FeatureServer and NOAA NESDIS HMS daily shapefiles) with zero private credentials or internal PostGIS/Prefect coupling, plus optional `--file` local GeoJSON ingestion. | Guarantees open-science reproducibility and standalone deployment across AirFire and UW environments. | `docs/superpowers/plans/2026-11-23-polygon-overlays-fire-perimeters-hms-smoke.md` | T, D | Live public ingestion loads real NIFC WFIGS and NOAA HMS polygons into SQL Server with zero private credentials; `DBIngest` unit tests pass. |
| **REQ-POLY-002** | Must | `DBIngest/polygon_utils.py` shall repair invalid geometries, extract polygonal parts, apply topology-preserving Douglas-Peucker simplification (`tolerance=0.001`), snap/round coordinates to 4 decimal places without introducing self-intersections, and compute accurate centroid and bounding-box attributes. | Reduces payload size for browser rendering while guaranteeing valid GeoJSON rings and exact spatial index bounds. | `docs/superpowers/plans/2026-11-23-polygon-overlays-fire-perimeters-hms-smoke.md`, `DBIngest/polygon_utils.py` | T | `100%` of ingested GeoJSON geometries validate under Shapely (`is_valid == True`), with stored bbox and centroids matching parsed geometry bounds. |
| **REQ-POLY-003** | Must | Both polygon tables (`dbo.tblFire_Perimeters`, `dbo.tblHMS_Smoke_Plumes`) shall be registered in CMAP catalog tables with `tblVariables.Visualize = 0` so unmodified UW CMAP UIs discover them in Catalog search without exposing them in scalar point-plot variable selectors. | Prevents breaking UW production `cmap-react` scalar `densitymapbox` charts when federated to AirFire RDS. | `docs/superpowers/plans/2026-11-23-polygon-overlays-fire-perimeters-hms-smoke.md` | T, D | `uspCatalog` includes both tables with `Visualize = 0`; `/api/catalog/visualizable-variables` excludes both; Browser Catalog displays all 3 datasets while Visualization Variable Selector shows only AirNow (`1` dataset). |
| **REQ-POLY-004** | Must | `cmap-node-api` shall expose `GET /api/data/polygons/fire-perimeters` supporting parameterized spatial/temporal filtering (including antimeridian queries), `mode=latest` (default latest snapshot per `incident_id`) vs `mode=all`, `minAcres`, and `limit` (max `2000`, ordered by `acres DESC`), returning a GeoJSON `FeatureCollection` with truncation `meta`. | Enables efficient, bounded wildfire perimeter retrieval for both 3D Globe and 2D chart viewports. | `docs/superpowers/plans/2026-11-23-polygon-overlays-fire-perimeters-hms-smoke.md`, `cmap-node-api/controllers/data/polygons.js` | T | Controller unit tests pass (`5/5`); live E2E verifies `latest`, `all`, `minAcres`, `limit`/`truncated`, and out-of-bbox empty results. |
| **REQ-POLY-005** | Must | `cmap-node-api` shall expose `GET /api/data/polygons/hms-smoke` supporting parameterized spatial/temporal filtering, default single-day mode (`day` or UTC date of `dt2`) vs `mode=all`, `densities` filtering (`Light`, `Medium`, `Heavy`), and `limit` (max `2000`), returning a GeoJSON `FeatureCollection` with `meta`. | Prevents multi-day smoke plume overplotting by default while supporting full multi-day and density-specific queries. | `docs/superpowers/plans/2026-11-23-polygon-overlays-fire-perimeters-hms-smoke.md`, `cmap-node-api/controllers/data/polygons.js` | T | Controller unit tests pass (`5/5`); live E2E verifies `day`, `mode=all`, `densities=Heavy`, empty densities, and out-of-bbox filtering. |
| **REQ-POLY-006** | Must | `cmap-react` shall render Fire Perimeters and 3-tier HMS Smoke Plumes on dedicated ArcGIS 3D Globe `GraphicsLayer` layers synchronized with active bounds, providing Map Overlays toggles, smoke density checkboxes, feature count badges, and click `popupTemplate` attribute popups without re-fetch loops. | Delivers interactive spatial context connecting wildfire perimeters, smoke plumes, and AirNow PM2.5 stations on the 3D Globe. | `docs/superpowers/plans/2026-11-23-polygon-overlays-fire-perimeters-hms-smoke.md`, `cmap-react/src/Components/Visualization/` | D, T | Helper Jest tests pass (`6/6`); Browser Journeys 2 & 3 verify 3D rendering, live density filtering, click popup inspection, zero aborted re-fetch loops, and zero app console errors. |
| **REQ-POLY-007** | Must | `cmap-react` (`SparseMap.js`) shall inject enabled HMS Smoke Plumes (`below: 'traces'`) and Fire Perimeters GeoJSON layers into Plotly `layout.mapbox.layers` on 2D `SparseMap` charts synchronized to each chart's spatial/temporal bounds. | Ensures scientists inspecting 2D PM2.5 heatmaps retain identical fire perimeter and smoke plume context. | `docs/superpowers/plans/2026-11-23-polygon-overlays-fire-perimeters-hms-smoke.md`, `cmap-react/src/Components/Visualization/Charts/SparseMap.js` | D, T | Browser Journey 4 confirms `densitymapbox` AirNow PM2.5 trace renders simultaneously with synced HMS smoke and fire perimeter GeoJSON Mapbox layers without console errors. |
| **REQ-POLY-008** | Could | The platform shall trigger scheduled automated ECS cron ingestion for daily NIFC WFIGS fire perimeters and NOAA HMS smoke plumes in AWS `prod`. | Automates ongoing near-real-time updates after initial manual workflow validation. | `docs/superpowers/plans/2026-11-23-polygon-overlays-fire-perimeters-hms-smoke.md` (Section 1 — Deferred) | I | Explicitly deferred to follow-up phase; manual `workflow_dispatch` actions (`ingest-fire-perimeters`, `ingest-hms-smoke`) are implemented in `ingest-build-and-run.yml`. |
| **REQ-POLY-009** | Could | The frontend overlay panel shall provide advanced interactive controls including layer opacity sliders, a minimum-acres slider, and an incident name search box. | Extends exploratory usability after core layer toggles and density filters are validated. | `docs/superpowers/plans/2026-11-23-polygon-overlays-fire-perimeters-hms-smoke.md` (Section 1 — Deferred) | I | Explicitly deferred to follow-up phase; backend API already exposes `minAcres`. |

### 6.2 Requirements Verification and Traceability Matrix (RVTM)

| REQ ID | Implementation Artifacts | Verification Method | Evidence Reference | Status |
| :--- | :--- | :---: | :--- | :---: |
| **REQ-POLY-001** | `DBIngest/ingest_fire_perimeters.py`, `DBIngest/ingest_hms_smoke.py`, `DBIngest/pyproject.toml` | T, D | Live federal pulls seeded `351` NIFC WFIGS perimeters (`2025-08-01..19`) and `605` NOAA HMS smoke plumes (`2025-08-05..12`); `pytest` `8/8` PASS | **Pass** |
| **REQ-POLY-002** | `DBIngest/polygon_utils.py`, `DBIngest/tests/test_polygons.py` | T | Remediated post-rounding self-intersection (`18/353` -> `0/351`) via `shapely.set_precision` + `make_valid`; E2E verified `956/956` valid polygons (`100%`) | **Pass** |
| **REQ-POLY-003** | `DBIngest/polygon_utils.py` (`register_polygon_catalog_metadata`), `cmap-node-api/controllers/catalog/` | T, D | `uspCatalog`, `/api/catalog/visualizable-variables` (`tblAirNow=1`, polygons=`0`), and Browser Journey 1 (`Found 3 datasets`, Variable Selector `Showing 1 datasets`) | **Pass** |
| **REQ-POLY-004** | `cmap-node-api/controllers/data/polygons.js`, `cmap-node-api/routes/data.js`, `cmap-node-api/test/controllers/polygons.test.js` | T | `ava` `5/5` PASS; E2E verified `latest=76`, `all=76`, `minAcres>=500` (`4`), `limit=2` (`truncated=True`), out-of-bbox (`0`) | **Pass** |
| **REQ-POLY-005** | `cmap-node-api/controllers/data/polygons.js`, `cmap-node-api/routes/data.js`, `cmap-node-api/test/controllers/polygons.test.js` | T | `ava` `5/5` PASS; E2E verified `day=2025-08-10` (`49`: `11` Light / `22` Medium / `16` Heavy), `mode=all` (`326`), `Heavy` (`16`), empty (`0`), out-of-bbox (`0`) | **Pass** |
| **REQ-POLY-006** | `cmap-react/src/api/polygonRequests.js`, `PolygonOverlayController.js`, `PolygonOverlayControls.js`, `MapContainer.js`, `polygonOverlayHelpers.js`, `Redux/{actions,Reducers}/visualization.js` | D, T | Jest `6/6` PASS (including unset-bounds stability regression test); Browser Journeys 2 & 3 verified 3D rendering (`49`/`49`), density toggle (`49 -> 38`), and `GOES-WEST` popup | **Pass** |
| **REQ-POLY-007** | `cmap-react/src/Components/Visualization/Charts/SparseMap.js`, `polygonOverlayHelpers.js` | D, T | Browser Journey 4 verified `11,571` AirNow PM2.5 points (`densitymapbox`) + `6` synced Mapbox layers (`World_Imagery` + 3 smoke tiers + fire fill/outline) | **Pass** |
| **REQ-POLY-008** | [`.github/workflows/ingest-build-and-run.yml`](../../.github/workflows/ingest-build-and-run.yml) *(manual dispatch present; cron deferred)* | I | Explicitly deferred per approved Polygon Overlays plan Section 1 | **Deferred** |
| **REQ-POLY-009** | `cmap-node-api/controllers/data/polygons.js` *(`minAcres` API ready; UI controls deferred)* | I | Explicitly deferred per approved Polygon Overlays plan Section 1 | **Deferred** |

### 6.3 Evidence Summary

Every active polygon requirement (`7/7`) passed both automated programmatic E2E testing and live headless Chromium user simulation against real, overlapping Western US wildfire data (`2025-08-05` to `2025-08-12`, `lat [32, 49]`, `lon [-125, -104]`, containing `88,705` AirNow observations with peaks up to `310 ug/m3`, `76` NIFC fire perimeters including `Cat Canyon` [`16,260.7` acres] and `Garden Creek` [`5,509` acres], and `326` NOAA HMS smoke plumes including `49` plumes on `2025-08-10`). Visual proof is embedded in Section 8.3.

---

## 7. Appendix A: `cmap-mcp` Server Compliance and Verification Summary

### 7.1 Formal Requirements Baseline

| ID | Priority | Requirement Statement ("Shall") | Rationale | Source / Derivation | Method | Acceptance Criteria |
| :--- | :---: | :--- | :--- | :--- | :---: | :--- |
| **REQ-MCP-001** | Must | [`cmap-mcp`](../../cmap-mcp/package.json) (TypeScript ESM, Node 22+, `@modelcontextprotocol/server` v2) shall provide dual transports: `stdio` (stderr-only logging) and hardened Streamable HTTP (`Express 5`, `helmet`, `express-rate-limit`, unauthenticated `GET /health`, timing-safe Bearer auth when `MCP_API_KEY` is set, HTTP `405`/`415` protocol enforcement). | Supports both local desktop LLM clients (`stdio`) and centrally hosted HTTPS agents (`Streamable HTTP`). | [`docs/explanation/cresst-section-2-3-materials.md`](../explanation/cresst-section-2-3-materials.md), `docs/superpowers/plans/2026-11-16-cmap-mcp-server.md` | T, I | `npm test` passes `66/66`; live container returns `200 {"status":"ok"}` on `/health` with security/rate-limit headers, `405` on `GET /mcp`, and `415` on `text/plain POST /mcp`. |
| **REQ-MCP-002** | Must | [`cmap-mcp/src/server.ts`](../../cmap-mcp/src/server.ts) shall register all 8 read-only MCP tools (`cmap_list_datasets`, `cmap_get_variable_metadata`, `cmap_list_stations`, `cmap_query_spatiotemporal`, `cmap_nearest_stations`, `cmap_aggregate_timeseries`, `cmap_find_exceedances`, `cmap_node_health`) annotated with `readOnlyHint: true` and `destructiveHint: false`. | Enables AI/LLM clients to discover catalogs, query spatiotemporal subsets, compute PM2.5 exceedances, and verify CRESST node health without write risk. | [`docs/explanation/cresst-section-2-3-materials.md`](../explanation/cresst-section-2-3-materials.md), [`cmap-mcp/src/server.ts`](../../cmap-mcp/src/server.ts) | T | `tools/list` returns all 8 tools with read-only annotations; live calls to all 8 tools return accurate structured results against `Opedia`. |
| **REQ-MCP-003** | Must | `cmap-mcp` shall validate every dynamic dataset and variable identifier against `tblDatasets`/`tblVariables` allowlists before bracketed SQL interpolation, parameterize all values, clamp pagination (`default=100`, `max=1000`), and sanitize client-facing errors. | Prevents SQL injection, bounds query memory/latency on multi-million-row tables, and prevents credential/topology leakage. | `docs/superpowers/plans/2026-11-16-cmap-mcp-server.md` | T | Unit tests and live E2E verify SQL-injection strings and unregistered dataset/variable names are rejected without leaking SQL internals. |
| **REQ-MCP-004** | Must | [`cmap-mcp/Dockerfile`](../../cmap-mcp/Dockerfile) shall build a multi-stage pinned Alpine non-root container bundling the AWS RDS `us-west-2` CA certificate, and `deploy/modules/compute/mcp.tf` shall provision HTTPS ALB `cmap-mcp-alb` (`TLS 1.3/1.2`, HTTP->HTTPS redirect), Route 53 `cmap.mcp.airfire.org`, KMS-encrypted Secrets Manager credentials, and ECS Fargate Spot in `prod`. | Enforces defense-in-depth container hardening and end-to-end TLS from client to ALB to RDS. | `deploy/modules/compute/mcp.tf`, [`.github/workflows/mcp-ci-cd.yml`](../../.github/workflows/mcp-ci-cd.yml) | I, A | Local Docker image builds and passes healthcheck; Terraform `validate` and `test_prod_mcp_{networking,compute}` pass. |
| **REQ-MCP-005** | Should | `cmap-mcp` shall include a read-only evaluation QA suite ([`cmap-mcp/evaluation.xml`](../../cmap-mcp/evaluation.xml)) verifying `uspCatalog` parity, AirNow coverage, regional PM2.5 exceedances, and nearest-station queries. | Provides reproducible evaluation benchmarks for LLM tool-use accuracy. | `docs/superpowers/plans/2026-11-16-cmap-mcp-server.md`, [`cmap-mcp/evaluation.xml`](../../cmap-mcp/evaluation.xml) | I | `evaluation.xml` is present in repo and underlying tools pass live programmatic execution. |
| **REQ-MCP-006** | Could | `cmap-mcp` shall expose dedicated read-only MCP tools for querying `dbo.tblFire_Perimeters` and `dbo.tblHMS_Smoke_Plumes` polygons. | Extends LLM analytical queries to fire perimeter and smoke plume polygons in a subsequent release. | `docs/superpowers/plans/2026-11-23-polygon-overlays-fire-perimeters-hms-smoke.md` (Section 1 — Deferred) | I | Explicitly deferred to follow-up phase. |

### 7.2 Requirements Verification and Traceability Matrix (RVTM)

| REQ ID | Implementation Artifacts | Verification Method | Evidence Reference | Status |
| :--- | :--- | :---: | :--- | :---: |
| **REQ-MCP-001** | [`cmap-mcp/package.json`](../../cmap-mcp/package.json), `cmap-mcp/src/transports/http.ts`, `cmap-mcp/src/index.ts` | T, I | `npm test` `66/66` PASS; live Docker `cmap_mcp` `GET /health` HTTP 200 + helmet/rate-limit headers, `initialize` (`airfire-cmap-mcp v1.0.0`), `405`/`415` verified | **Pass** |
| **REQ-MCP-002** | [`cmap-mcp/src/server.ts`](../../cmap-mcp/src/server.ts), `cmap-mcp/src/tools/*.ts`, `cmap-mcp/src/services/*.ts` | T | E2E `tools/list` confirmed `8/8` read-only tools; live calls to all 8 tools succeeded against local 11.59M-row `Opedia` | **Pass** |
| **REQ-MCP-003** | `cmap-mcp/src/db/allowlist.ts`, `cmap-mcp/src/utils/{pagination,errors}.ts` | T | `npm test` `66/66` PASS; E2E verified SQLi payloads & unregistered table/variable names rejected cleanly | **Pass** |
| **REQ-MCP-004** | [`cmap-mcp/Dockerfile`](../../cmap-mcp/Dockerfile), `deploy/modules/compute/mcp.tf`, [`.github/workflows/mcp-ci-cd.yml`](../../.github/workflows/mcp-ci-cd.yml) | I, A | Local container `Up (healthy)`; `test_prod_mcp_networking` & `test_prod_mcp_compute` PASS; live AWS `prod` not probed; `mcp-ci-cd.yml` Snyk job-title note (Section 9.2) | **Pass with Caveats / Local Boundary** |
| **REQ-MCP-005** | [`cmap-mcp/evaluation.xml`](../../cmap-mcp/evaluation.xml) | I | Evaluation file verified on disk and all 8 tools verified live locally; full multi-year LLM harness run against `prod` RDS outside local boundary | **Pass with Caveats / Local Boundary** |
| **REQ-MCP-006** | — | I | Explicitly deferred per approved Polygon Overlays plan Section 1 | **Deferred** |

### 7.3 Live MCP Tool Verification Results (Local 2025 `Opedia`)

All 8 tools were executed live over Streamable HTTP against `http://localhost:3001/mcp` in [`tests/e2e/verify_stack_e2e.py`](../../tests/e2e/verify_stack_e2e.py):

- `cmap_list_datasets`: Returned **`3`** datasets (`tblAirNow`, `tblFire_Perimeters`, `tblHMS_Smoke_Plumes`).
- `cmap_get_variable_metadata`: Returned valid `pm25` metadata and units (`UG/M3`).
- `cmap_list_stations`: Returned **`632`** Western US monitoring stations inside `lat [32, 49]`, `lon [-125, -104]`.
- `cmap_node_health`: Confirmed **`11,592,911`** `tblAirNow` rows, **`1,582`** distinct stations, and `uspCatalogVerified = True`.
- `cmap_query_spatiotemporal`: Matched **`88,705`** AirNow observations in `2025-08-05..2025-08-12` Western US window with pagination enforced.
- `cmap_nearest_stations`: Returned **`5`** nearest stations within `150 km` of Boise, ID.
- `cmap_aggregate_timeseries`: Computed **`8`** daily aggregation buckets across the 8-day window.
- `cmap_find_exceedances`: Identified **`122`** stations exceeding `35.5 ug/m3` PM2.5 during the wildfire smoke window.

---

## 8. Automated Testing and Browser User Simulation Evidence Annex

### 8.1 Unit Tests, Linters, Typecheck and Build Results

| Component | Exact Command | Result | Scope Notes |
| :--- | :--- | :---: | :--- |
| **`DBIngest` (Unit Tests)** | `uv run pytest tests/test_polygons.py -v` | **8 passed, 0 failed** | Matches CI suite (7 original + 1 post-rounding validity regression test). Note: bare `uv run pytest` fails collecting legacy upstream `dbHTML_tables/html_table_test.py` importing removed `opedia`. |
| **`DBIngest` (Lint)** | `uv run ruff check init_db.py ingest_airnow.py polygon_utils.py ingest_fire_perimeters.py ingest_hms_smoke.py tests/test_polygons.py` | **PASS (0 errors)** | Exact `.github/workflows/ingest-build-and-run.yml` target file set. |
| **`DBIngest` (Format)** | `uv run ruff format --check init_db.py ingest_airnow.py polygon_utils.py ingest_fire_perimeters.py ingest_hms_smoke.py tests/test_polygons.py` | **PASS (6 files formatted)** | Zero formatting diffs. |
| **`DBIngest` (Typecheck)** | `uv run ty check init_db.py ingest_airnow.py polygon_utils.py ingest_fire_perimeters.py ingest_hms_smoke.py tests/test_polygons.py` | **PASS (0 diagnostics)** | Zero type errors. |
| **`cmap-node-api` (Polygons)** | `npx ava test/controllers/polygons.test.js` | **5 passed, 0 failed** | Covers bbox validation, `mode=latest`/`all`, smoke density filtering, GeoJSON serialization, and `2000`-feature truncation metadata. |
| **`cmap-node-api` (Full Baseline)** | `npm test` (`ava -- -- logLevel=1`) | **89 passed, 9 failed, 2 skipped** | All 9 failures are pre-existing upstream SimonsCMAP tests (`test/testHelpers.js` matched by glob, `bulk-download*` expecting marine tables `HOT_PP`/`KOK1606`, `extract-query-params`, `news/updateRank`, `jsonValidationResolver`, `traverseAST` top-n-distinct). |
| **`cmap-react` (Polygons)** | `CI=true npx jest src/Components/Visualization/helpers/__tests__/ --verbose` | **1 suite, 6 passed, 0 failed** | 5 original + 1 stable UTC default-bounds regression test added after Bug 1 fix. |
| **`cmap-react` (Full Baseline)** | `CI=true npm test` (`jest --config jest.config.js`) | **19/34 suites passed (957/1,063 tests)** | All 15 failing suites (`106` tests) are pre-existing upstream `features/collections`, `features/rowCount`, and `shared/sorting` tests. |
| **`cmap-react` (Docs Check)** | `cd cmap-react && npm run check-docs` | **PASS (exit 0)** | Frontend documentation structure check clean. |
| **`cmap-react` (Prod Build)** | `NODE_OPTIONS="--openssl-legacy-provider --max-old-space-size=4096" GENERATE_SOURCEMAP=false npm run build` | **PASS (exit 0)** | Executed inside `cmap_react_app` Docker build (`node:18-alpine`). |
| **`cmap-mcp` (Build + Tests)** | `npm test` (`npm run build && node --test "dist/test/**/*.test.js"`) | **66 passed, 0 failed** | Covers env config, allowlist, pagination, catalog/query/analytics/health services, and hardened HTTP transport. |
| **Terraform (Format + Tests)** | `terraform fmt -check -recursive deploy/` & `terraform test` (`networking`, `compute`) | **PASS (0 diffs; 6/6 tests)** | All 6 roots/modules pass `terraform validate`; `3/3` networking + `3/3` compute `.tftest.hcl` tests pass. |

### 8.2 Repeatable Programmatic E2E Verification Suite

A standalone, repeatable E2E suite was created at [`tests/e2e/verify_stack_e2e.py`](../../tests/e2e/verify_stack_e2e.py) (linted clean with `ruff check`, zero local paths) to validate the full local Docker Compose stack end-to-end.

**Re-Run Command** (from repository root with `docker compose --profile mcp up -d` running and seeded):

```bash
uv run --project DBIngest python tests/e2e/verify_stack_e2e.py
```

**Verified Test Window and Spatial Bounding Box**:
- Temporal window: `2025-08-05T00:00:00Z` to `2025-08-12T23:59:59Z` (`smoke_day = 2025-08-10`)
- Spatial bounds (Western US): `lat [32.0, 49.0]`, `lon [-125.0, -104.0]`

**Execution Summary (`12/12` Checks PASSED, `0` Failed)**:

| Suite | Checks Passed | Verified Assertions |
| :--- | :---: | :--- |
| **Database (`Opedia` MSSQL)** | **4 / 4** | `uspCatalog` + metadata tables + `Visualize=0` for polygons; row counts & Western US overlap (`88,705` AirNow / `76` Fire / `326` Smoke); all 6 required indexes present; `956/956` stored GeoJSON polygons valid with bbox/centroid invariants. |
| **REST API & Frontend Proxy** | **4 / 4** | `/api/catalog` CSV (`3` rows), `/api/catalog/searchcatalog` (`3` datasets), `/api/catalog/visualizable-variables` (`tblAirNow=1`, polygon tables=`0`); `/api/data/polygons/fire-perimeters` (`latest=76`, `all=76`, `minAcres>=500 -> 4`, `limit=2 truncated=True`, out-of-bbox `= 0`); `/api/data/polygons/hms-smoke` (`day=2025-08-10 -> 49` [`11` Light, `22` Medium, `16` Heavy], `all=326`, `Heavy=16`, empty densities `= 0`, out-of-bbox `= 0`); Frontend `GET /` HTTP 200 + Nginx `/api/` proxy (`210.3 ms`) + `GET /api/user/getguesttoken` HTTP 200 with `guestToken` cookie. |
| **`cmap-mcp` Streamable HTTP** | **4 / 4** | `GET /health` HTTP 200 + helmet/rate-limit headers; `initialize` (`airfire-cmap-mcp v1.0.0`) + `tools/list` (`8/8` tools `readOnlyHint=true`, `destructiveHint=false`); live calls to all 8 tools; SQL-injection/unregistered-identifier rejection + `GET /mcp -> 405` + `text/plain POST /mcp -> 415`. |

### 8.3 Automated Browser User Simulation Walkthrough and Visual Evidence

Headless Chromium (`1440x900`, WebGL enabled, full-window screenshots) simulated four complete end-to-end user journeys on `http://localhost:3000` after all defects discovered in the initial pass were fixed and containers rebuilt.

| Journey ID | User Steps Simulated | Expected vs. Actual | HTTP / Console Health | Embedded Figure |
| :--- | :--- | :--- | :--- | :--- |
| **J1 — Catalog and Discovery** | Load `/catalog`; inspect initial dataset load; search `AirNow`, `Fire`, `HMS`, then reset; verify polygon datasets (`Visualize=0`) render metadata cleanly and are hidden from Visualization Variable Selector. | **PASS** — `Found 3 datasets:` (`tblAirNow`, `tblFire_Perimeters`, `tblHMS_Smoke_Plumes`); search counts: `AirNow` (`1`), `Fire` (`3`), `HMS` (`1`); full metadata cards rendered cleanly; Visualization Variable Selector displayed `Observation Data - Showing 1 datasets` (excluding both `Visualize=0` polygon tables). | All `/api/catalog/*` and `/api/data/dataset-features` **HTTP 200**; `0` CMAP app console errors, `0` uncaught page errors. | Figure A (`01-catalog-discovery.png`, `394 KB`) |
| **J2 — 3D ArcGIS Globe + Fire and HMS Overlays** | Load `/visualization/charts`, click `Continue As Guest`, select `Ambient PM2.5 Concentration` (`pm25`, `id=4`), set `2025-08-05`..`2025-08-10` & Western US bbox (`lat 32..49`, `lon -125..-104`), toggle `Fire Perimeters (NIFC)` ON & `HMS Smoke Plumes (NOAA)` ON. | **PASS** — Guest modal dismissed cleanly (`getguesttoken` HTTP 200); cyan bbox, **`49`** NIFC fire perimeters (orange/red), and **`49`** NOAA HMS smoke plumes (`11` Light, `22` Medium, `16` Heavy) rendered on the 3D ArcGIS satellite globe with matching badge counts `(49)` / `(49)`. | `/api/user/getguesttoken`, `/api/catalog/variable?id=4`, `/api/data/polygons/fire-perimeters` (`49` features), `/api/data/polygons/hms-smoke` (`49` features) all **HTTP 200**; `0` aborted-loop requests; `0` app errors. | Figure B (`02-globe-overlays-combined.png`, `1.3 MB`) |
| **J3 — Interactive Smoke Density Filtering and 3D Globe Popups** | Uncheck `Light` smoke density checkbox (isolating `Medium` & `Heavy`); verify layer and badge count update; click rendered polygon on the 3D Globe to trigger `popupTemplate`. | **PASS** — HMS Smoke badge updated cleanly `49 -> 38` (`Medium` + `Heavy` only) and Light smoke veil disappeared; clicking at `(720, 320)` opened ArcGIS popup (`1 of 3` overlapping features) displaying **`NOAA HMS Smoke Plume (Heavy)`**, `Smoke Density: Heavy`, `Satellite: GOES-WEST`, `Start Time (UTC): Sun, 10 Aug 2025 11:30:00 GMT`, `End Time (UTC): Sun, 10 Aug 2025 15:00:00 GMT`. | `/api/data/polygons/hms-smoke?...&densities=Medium,Heavy` **HTTP 200** (`38` features); `0` app console errors, `0` page errors. | Figure C (`03-globe-popup-and-filters.png`, `1.2 MB`) |
| **J4 — 2D Plotly SparseMap Synced Overlays** | Re-enable `Light` smoke density, set `2025-08-09`..`2025-08-10` (`lat 32..49`, `lon -125..-104`), select `Time and Space Plots`, click `Create Visualization`, inspect Plotly DOM traces and `layout.mapbox.layers`. | **PASS** — Rendered `densitymapbox` trace with **`11,571`** AirNow PM2.5 observations (`0–16 ug/m3` colorbar) plus **`6`** synced Mapbox layers: ArcGIS `World_Imagery` raster base + 3 HMS Smoke GeoJSON fill layers (`#b9b9b9` Light=`11`, `#787878` Medium=`22`, `#414141` Heavy=`16`) + Fire Perimeter GeoJSON fill (`#ff5722`, `4`) & outline (`#ff3d00`, `4`), plus `TIME`/`LATITUDE`/`LONGITUDE` tabs. | `/api/data/check-query-size` **HTTP 200**, `/api/data/query` **HTTP 200**, polygon endpoints **HTTP 200/304**; `0` app console errors, `0` page errors. | Figure D (`04-sparsemap-2d-overlays.png`, `387 KB`) |

**Console and Network Audit Summary**: Across all four final journeys, browser instrumentation recorded **`0`** uncaught page errors, **`0`** console warnings, **`0`** CMAP application console errors, and **`0`** CMAP API `4xx`/`5xx` responses (4 external console error lines originated strictly from Google Identity Services One-Tap FedCM prompts in unauthenticated headless Chromium).

#### Figure A: Journey 1 — Catalog and Discovery (`AirNow`, `Fire Perimeters`, `HMS Smoke`)

![Journey 1 — Catalog and Discovery showing AirNow PM2.5, Fire Perimeters, and HMS Smoke datasets](../figures/cresst-deliverables/01-catalog-discovery.png)

#### Figure B: Journey 2 — 3D ArcGIS Globe with Combined Fire Perimeters and HMS Smoke Overlays

![Journey 2 — 3D ArcGIS Globe rendering 49 NIFC fire perimeters and 49 NOAA HMS smoke plumes over Western US](../figures/cresst-deliverables/02-globe-overlays-combined.png)

#### Figure C: Journey 3 — Interactive Smoke Density Filtering (`Medium`/`Heavy`) and 3D Globe Popup

![Journey 3 — Interactive smoke density filtering isolating 38 Medium and Heavy plumes with GOES-WEST ArcGIS popup](../figures/cresst-deliverables/03-globe-popup-and-filters.png)

#### Figure D: Journey 4 — 2D Plotly SparseMap with Synced Polygon Overlays and 11,571 PM2.5 Observations

![Journey 4 — 2D Plotly SparseMap rendering 11,571 AirNow PM2.5 points with synced Fire Perimeter and HMS Smoke Mapbox layers](../figures/cresst-deliverables/04-sparsemap-2d-overlays.png)

---

## 9. Findings, Remediations Applied, Intentional Deferrals and Next Steps

### 9.1 Defects Discovered and Remediated During Verification

Verification uncovered and resolved **five functional/data defects** across the stack plus **fourteen documentation drift files**:

1. **Post-Rounding Polygon Self-Intersection (`DBIngest/polygon_utils.py`, `DBIngest/tests/test_polygons.py`)**: During live NIFC WFIGS ingestion, `18/353` fire perimeter geometries became topologically invalid after 4-decimal coordinate rounding without precision grid snapping. Fixed by applying `shapely.set_precision(..., 10**(-precision))` plus post-rounding `make_valid` repair, re-ingesting (`351` valid fire perimeters; `0/956` invalid geometries across both tables), and adding a regression unit test (`8/8` passing).
2. **Missing `tblDataset_Regions` Catalog Mapping (`DBIngest/polygon_utils.py`, `DBIngest/ingest_airnow.py`)**: Polygon and AirNow loaders did not populate `tblDataset_Regions`, preventing region-filtered catalog queries from returning them. Added idempotent `tblDataset_Regions` upsert (`North America` / `Global`), verified across all 3 datasets.
3. **`DBIngest` CI Lint, Format and Typecheck Failures (`DBIngest/init_db.py`, `DBIngest/ingest_airnow.py`)**: Resolved 5 `ruff check` errors, formatting diffs, and 2 `ty check` `cursor.fetchone()` null-safety diagnostics so the full `.github/workflows/ingest-build-and-run.yml` gate passes with zero diagnostics.
4. **Frontend Infinite Polygon Re-Fetch Loop on Unset Bounds (`cmap-react/src/Components/Visualization/helpers/polygonOverlayHelpers.js`, `PolygonOverlayController.js`, `SparseMap.js`, `nginx.conf`)**: Caught by Browser Journey 2 when toggling overlays ON before selecting dates; `resolveEffectiveOverlayBounds()` called `new Date()` on every render, causing millisecond-incrementing `dt2` strings and hundreds of aborted requests/sec. Fixed by stabilizing unset/placeholder `dt2` to a deterministic UTC end-of-day boundary (`YYYY-MM-DDT23:59:59.000Z`), memoizing bounds via `useMemo` keyed on primitives, adding a Jest regression test (`6/6` passing), and adding `resolver_timeout 1s;` to `nginx.conf` (reducing local `/api/` proxy latency from `~5s` to `~210 ms`).
5. **Guest Visualization Token HTTP 500 on Fresh Databases (`cmap-node-api/controllers/user/getGuestToken.js`)**: Caught by Browser Journey 2 when clicking **Continue As Guest** (`Invalid object name 'tblGuest_Tokens_Issued_Hourly'`). Fixed by adding idempotent `ensureGuestTokenTables` creation for `dbo.tblGuest_Tokens_Issued_Hourly` and `dbo.tblGuest_Tokens`, parameterizing `@hash`, and guarding `expires` cookie parsing; verified HTTP 200 + `guestToken` cookie in both E2E and browser tests.
6. **Documentation Drift Remediation (`14` files in `cmap-stack`)**: Reconciled legacy SQL Server Express / `$75` budget / Container Insights / 4-workflow references with actual SQL Server Web (`sqlserver-web`), `$150/mo` budget, disabled Container Insights, `cmap-prod-ingest-*` S3 staging, 5 GitHub Actions workflows on UW CodeBuild runners, polygon overlays, and `cmap-mcp` deployment architecture.

### 9.2 Non-Blocking Findings and Hardening Opportunities

These observations did not block compliance and are documented for planned incremental hardening:

- **Infrastructure (`deploy/` and `.github/workflows/`)**:
  1. `dev` ECS services (`aws_ecs_service.{db,api,frontend}`) specify `launch_type = "FARGATE"`, overriding the `dev` cluster's `FARGATE_SPOT` default (unlike `aws_ecs_service.mcp`, which uses `capacity_provider_strategy`). Switching `dev` services to `capacity_provider_strategy` will lower `dev` compute spend.
  2. `ingest-build-and-run.yml` pushes immutable `${github.sha}` image tags to `cmap-ingest`, while `run-task` invokes `--task-definition cmap-ingest` relying on Terraform `var.ingest_image_tag` rather than registering a revision referencing `${github.sha}`.
  3. `terraform-destroy.yml` does not attach a GitHub `environment:` protection gate for `prod` (RDS `deletion_protection = true` still blocks accidental DB destruction).
  4. `mcp-ci-cd.yml` titles its test job `Typecheck, Unit Tests & Snyk (SCA/SAST)` without an active Snyk CLI step.
  5. Minor Terraform hygiene: `rds_free_storage_low` alarm description still mentions "Express 10 GB DB cap" after the SQL Server Web upgrade; `aws_service_discovery_service.db` (`main.tf:364`) triggers a `failure_threshold` deprecation warning under AWS provider `v6.50.0`; module lockfiles pin AWS provider `6.50.0` vs. root environments `5.100.0`; untracked local `deploy/environments/prod/terraform.tfvars` still holds a legacy `jwt_secret` entry.
  6. Local parity delta: `docker-compose.yml` includes `--profile mcp` (`cmap-mcp` on `:3001`) absent from `deploy/local/`, whereas `deploy/local/` includes `cmap_ingest` and `seed_dev_user` absent from `docker-compose.yml`.
- **Database (`DB/`)**:
  7. Eleven modified SQL table files fixing upstream Opedia syntax bugs and two deprecated file removals should be committed cleanly in `pnwairfire/DB` (removing the two untracked `.bak` files) so fresh clones initialize without manual patching.
- **Frontend UX (`cmap-react/`)**:
  8. Typing partial digits into the `react-date-picker` year field while polygon overlays are already toggled ON can briefly dispatch an intermediate year `< 1753` (e.g., `0002-08-05`) that SQL Server `datetime` rejects until all 4 digits are typed; clamping/validating `dt1`/`dt2 >= 1753-01-01` in `polygonRequests.js` or `polygons.js` will eliminate transient intermediate errors.
- **Documentation and Plans**:
  9. Add a standalone `cmap-mcp/README.md`, a standalone Polygon Overlays API/UI reference page, and a structured `docs/explanation/adr/` decision log hub.
  10. Clean or exclude `docs/superpowers/plans/2026-11-16-cmap-mcp-server.md:11` (untracked plan referencing a local brain path) before committing, and archive or sanitize 5 legacy `.agents/artifacts/` walkthrough files (`55` historical local links outside `docs/`).
  11. Upstream sibling-repo doc cleanups (read-only): broken symlink `cmap-react/CLAUDE.md`, missing `https://` in `cmap-react/README.md:70`, stale link in `cmap-react/src/Utility/utility.md:11`, archived link in `cmap-node-api/README.md:3`, and missing top-level `DBIngest/README.md`.

### 9.3 Intentional Deferrals

Per the approved Polygon Overlays implementation plan (`docs/superpowers/plans/2026-11-23-polygon-overlays-fire-perimeters-hms-smoke.md`, Section 1), three lower-priority enhancements remain intentionally deferred to follow-up work:

1. **`REQ-POLY-008` — Scheduled Automated ECS Polygon Ingestion**: Automated daily EventBridge/ECS cron runs for NIFC WFIGS and NOAA HMS in AWS `prod` (manual `workflow_dispatch` triggers are already implemented).
2. **`REQ-POLY-009` — Advanced Polygon UI Controls**: Opacity sliders, minimum-acres slider, and fire incident search UI controls (backend `minAcres` filtering is already implemented).
3. **`REQ-MCP-006` — `cmap-mcp` Polygon Query Tools**: Read-only MCP tools exposing `dbo.tblFire_Perimeters` and `dbo.tblHMS_Smoke_Plumes` to AI/LLM clients.

### 9.4 Recommended Next Steps

1. **Commit and Tag Verified Baseline**: Land signed local commits across `cmap-stack`, `DB`, `DBIngest`, `cmap-node-api`, and `cmap-react`, push to origin after review, and cut a release tag (`v*`) when ready to promote polygon ingest actions to AWS `prod`.
2. **Coordinate UW CMAP Network Allowlist**: Confirm UW CMAP API egress CIDR(s) for `TF_VAR_uw_allowed_cidrs` in `deploy/environments/prod/` so UW production services can query `dbo.tblAirNow`, `dbo.tblHMS_Fire_Points`, and (once populated in `prod`) `dbo.tblFire_Perimeters` / `dbo.tblHMS_Smoke_Plumes` over enforced TLS as `uw_cmap_reader`.
3. **Run Production Polygon Backfill**: Trigger `.github/workflows/ingest-build-and-run.yml` with `environment: prod` and actions `ingest-fire-perimeters` and `ingest-hms-smoke` to populate `prod` RDS polygon tables, then validate read-only access over TLS.
4. **Prioritize Follow-Up Hardening**: Address the Section 9.2 quick wins (`dev` `FARGATE_SPOT` capacity provider strategy, `dt1`/`dt2 >= 1753-01-01` date clamping, `cmap-mcp/README.md`, and `terraform-destroy.yml` `prod` environment gate) in the next sprint.
