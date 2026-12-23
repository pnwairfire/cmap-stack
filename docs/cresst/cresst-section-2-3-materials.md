# CRESST Type 3 Report Materials: Sections 2.2 & 2.3 (MCP Server and Fire & Smoke Data Node)

## Figure 1: Schematic Diagram of the `cmap-mcp` Server Architecture

```mermaid
flowchart LR
    LLM["AI / LLM Clients<br/>(Claude, Antigravity, Cursor, Custom Agents)"]
    subgraph MCP["cmap-mcp (TypeScript / Node 22, Read-Only)"]
        Transport["Dual Transport<br/>--stdio | --http (Express 5 + Helmet + Rate Limit + Bearer Auth)"]
        Tools["8 Read-Only MCP Tools<br/>Catalog: cmap_list_datasets, cmap_get_variable_metadata, cmap_list_stations<br/>Query: cmap_query_spatiotemporal, cmap_nearest_stations<br/>Analytics & Health: cmap_aggregate_timeseries, cmap_find_exceedances, cmap_node_health"]
        Allowlist["SQL Table/Column Allowlist & Zod Input Validation"]
        Transport --> Tools --> Allowlist
    end
    RDS[("AWS RDS SQL Server Web<br/>Opedia Database (tblAirNow, tblHMS_Fire_Points)<br/>uw_cmap_reader · Enforced TLS :1433")]

    LLM <-- "MCP JSON-RPC" --> Transport
    Allowlist -- "TLS :1433 (Read-Only)" --> RDS
```

---

## Table 1: Summary of Data Holdings in the AirFire CMAP Data Node

| Data Category | Variables | Spatial Coverage | Spatial Resolution | Temporal Coverage | Temporal Resolution | Volume / Scale | Source(s) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Surface air quality | `pm25` (`UG/M3`, Ambient PM2.5 Concentration) | North America (`17.26° N` to `70.13° N`, `-161.79° W` to `-60.17° W`) | 2,020 point monitoring stations (irregular) | `2022-01-01` to `2026-01-02` (UTC) | Hourly | 42,086,015 observations (`dbo.tblAirNow`, `Dataset_ID=1`, `Visualize=1`) | US EPA AirNow / USFS AirFire |
| Satellite active fire detections | `frp` (`MW`, Fire Radiative Power), `satellite`, `method`, `ecosystem` | North America & Western Hemisphere HMS coverage | Point detections (MODIS / VIIRS / GOES / AVHRR) | `2022-01-01` to `2026-01-01` (UTC) | Sub-daily / per-overpass | 28,188,616 detections (`dbo.tblHMS_Fire_Points`, `Dataset_ID=2`, `Visualize=1`) | NOAA NESDIS HMS / USFS AirFire |
| Wildfire perimeter progressions | GeoJSON polygons, `incident_id`, `perimeter_id`, `incident_name`, `acres`, `state`, `source` | Pacific Northwest (`2023–2026` AirFire progression archive) | Simplified polygons (4-decimal coords, `0.001°` tolerance) | `2023-06-08` to `2026-12-22` (UTC) | Per perimeter update (up to 60 snapshots/fire) | 5,109 snapshots for 1,661 unique fires (473 multi-snapshot; `dbo.tblFire_Perimeters`, `Dataset_ID=3`, `Visualize=0`) | NIFC (via AirFire cleaned progression archive) |
| Smoke plumes | Qualitative `Light`, `Medium`, `Heavy` density polygons, `satellite`, `start_time`, `end_time` | North America (NOAA HMS coverage) | Simplified polygons (visual GOES classification) | `2022-01-01` to `2025-12-31` (UTC) | Sub-daily (variable polygons/day) | 78,988 polygons (`49,776` Light, `19,630` Medium, `9,582` Heavy; `dbo.tblHMS_Smoke_Plumes`, `Dataset_ID=4`, `Visualize=0`; `16,840.0 MB` total `Opedia` DB) | NOAA NESDIS HMS / USFS AirFire |

---

## Figure 2: Architecture of the Fire and Smoke Data Node

```mermaid
flowchart LR
    subgraph AirFire_Data["Data Sources and Ingestion"]
        S3[("AirFire S3 Staging & AWS Open Data S3<br/>Air Quality Observations (EPA AirNow)")]
        HTTPS["Federal HTTPS Feeds<br/>NOAA HMS Fire Detections & Smoke Plumes<br/>NIFC WFIGS Fire Perimeters"]
        ECS["AWS ECS Fargate Spot<br/>(cmap-ingest: uv + boto3 + pyodbc + RDS CA)"]
        S3 --> ECS
        HTTPS --> ECS
    end

    subgraph AirFire_AWS["AirFire AWS Account (us-west-2)"]
        RDS[("AWS RDS SQL Server Web<br/>Opedia Database (tblAirNow, tblHMS_Fire_Points,<br/>tblFire_Perimeters, tblHMS_Smoke_Plumes)<br/>KMS Encrypted · Enforced TLS (rds.force_ssl=1)<br/>30-Day Backups · Deletion Protection")]
        CW["CloudWatch Alarms & SNS<br/>(FreeStorage, CPU, Connections, $150 Budget)"]
        ECS -- "TLS :1433 (dbadmin)" --> RDS
        RDS --> CW
    end

    subgraph UW_CMAP["University of Washington CMAP & AI Clients"]
        API["UW cmap-node-api<br/>(tblDataset_Servers Linked Node)"]
        UI["UW CMAP Web Portal<br/>(cmap-react)"]
        MCP["cmap-mcp Server<br/>(8 Read-Only MCP Tools: stdio / HTTP)"]
        API <--> UI
    end

    API -- "TLS :1433 (uw_cmap_reader)<br/>Strict UW IP Allowlist" --> RDS
    MCP -- "TLS :1433 (uw_cmap_reader)" --> RDS
```

Rendered report figures: [fig2_architecture.png](../figures/fig2_architecture.png) (split by S3 vs. HTTPS transport) and [fig2_architecture_sim_s3.png](../figures/fig2_architecture_sim_s3.png) (alternate S3 data-source label variant).

---

## Figure 3: Geographic and Temporal Coverage

See [fig3_airnow_coverage.png](../figures/fig3_airnow_coverage.png) for the geographic distribution of the 2,020 AirNow monitoring stations (`2022–2025`) and annual observation counts (`9.64M` in 2022, `10.20M` in 2023, `10.71M` in 2024, `11.59M` in 2025; `42.09M` total deduplicated rows).

---

## UW CMAP Integration Reference

- **SQL Server Endpoint**: `<prod-rds-endpoint>.us-west-2.rds.amazonaws.com` *(provided out-of-band to authorized UW CMAP operators)*
- **Port**: `1433`
- **Database**: `Opedia`
- **Read-Only Login**: `uw_cmap_reader` (`db_datareader` + `EXECUTE` on `dbo`)
- **TLS**: Enforced (`Encrypt=yes;TrustServerCertificate=no` with AWS RDS `us-west-2` / global CA bundle)
- **Catalog Verification**: `EXEC dbo.uspCatalog` returns both `('pm25', 'tblAirNow', 'UG/M3')` and `('frp', 'tblHMS_Fire_Points', 'MW')` as `uw_cmap_reader` over enforced TLS
- **Network Prerequisite**: Add UW CMAP API egress IP/CIDR(s) to `uw_allowed_cidrs` in `deploy/environments/prod` (`TF_VAR_uw_allowed_cidrs`) before UW connects.

---

## Infrastructure Cost Summary (`prod`, `us-west-2`)

- **RDS SQL Server Web (`db.t3.medium`, Single-AZ, License Included)**: `~$121.18/mo` (`$0.1660/hr`, upgraded from `sqlserver-ex` at `~$64.24/mo` to lift the 10 GB per-database cap for full 2022–2025 AirNow + HMS fire holdings).
- **Storage (`gp3`, 30 GB allocated / 100 GB autoscale)** & **30-day Backups**: `~$3.45–$11.50/mo` (`$0.115/GB-mo`; current `Opedia` DB is `16,840.0 MB`, including the AirNow preview covering index and both polygon tables).
- **Ingestion (`cmap-ingest` on ECS Fargate Spot + S3 Staging)**: On-demand only (~pennies per batch run; `~$58/mo` in fixed Interface VPC Endpoint charges eliminated by running batch tasks in public subnets).
- **Guardrail**: `$150/mo` forecasted AWS Budget alert (`aws_budgets_budget.prod_monthly`).
