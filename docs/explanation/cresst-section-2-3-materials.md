# CRESST Type 3 Report Materials: Sections 2.1, 2.2, and 2.3

## Section 2.1: Diátaxis Documentation Suite and Playbook

The repository now includes a structured [Diátaxis documentation hub](../README.md) serving as the technical playbook for deploying and extending the CMAP data node:

- **Tutorials**: [Local Quickstart](../tutorials/local-quickstart.md), [Ingesting a Custom Dataset](../tutorials/ingest-custom-dataset.md)
- **How-To Guides**: [Bootstrap AWS Infrastructure](../how-to/bootstrap-aws.md), [Deploy Environments](../how-to/deploy-environments.md), [Run Ingest Tasks](../how-to/run-ingest-tasks.md)
- **Reference**: [Repository Layout](../reference/repository-layout.md), [AWS Environments](../reference/aws-environments.md), [Environment Costs](../reference/environment-costs.md), [Terraform and CI/CD](../reference/terraform-and-cicd.md)
- **Explanation**: [System Architecture](architecture.md), [Data Model and AirNow](data-model-and-airnow.md), [CI/CD and IaC Design](cicd-and-iac.md)

---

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
    RDS[("AWS RDS SQL Server Express<br/>Opedia Database (tblAirNow)<br/>uw_cmap_reader · Enforced TLS :1433")]

    LLM <-- "MCP JSON-RPC" --> Transport
    Allowlist -- "TLS :1433 (Read-Only)" --> RDS
```

---

## Table 1: Summary of Data Holdings in the AirFire CMAP Data Node

| Data Category | Variables | Spatial Coverage | Spatial Resolution | Temporal Coverage | Temporal Resolution | Volume / Scale | Source(s) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Surface air quality | `pm25` (`UG/M3`, Ambient PM2.5 Concentration) | North America (`17.26° N` to `70.13° N`, `-161.79° W` to `-60.17° W`) | 2,020 point monitoring stations (irregular) | `2022-01-01` to `2026-01-02` (UTC) | Hourly | 42,086,015 observations (`7,432 MB` in `dbo.tblAirNow`) | US EPA AirNow / USFS AirFire |
| Satellite active fire detections | `frp` (`MW`, Fire Radiative Power), `satellite`, `method`, `ecosystem` | North America | Point detections (MODIS / VIIRS / GOES / AVHRR) | `2022–2025` | Sub-daily / per-overpass | `dbo.tblHMS_Fire_Points` (ingestion in progress) | NOAA NESDIS HMS / USFS AirFire |

---

## Figure 2: Architecture of the Fire and Smoke Data Node

```mermaid
flowchart LR
    subgraph AirFire_Data["Data Sources and Ingestion"]
        S3[("AirFire S3 Staging &<br/>AWS Open Data S3")]
        HMS["NOAA HMS Daily<br/>Fire Detections (HTTPS)"]
        ECS["AWS ECS Fargate Spot<br/>(cmap-ingest: uv + boto3 + pyodbc + RDS CA)"]
        S3 --> ECS
        HMS --> ECS
    end

    subgraph AirFire_AWS["AirFire AWS Account (us-west-2)"]
        RDS[("AWS RDS SQL Server Express<br/>Opedia Database (tblAirNow, tblHMS_Fire_Points)<br/>KMS Encrypted · Enforced TLS (rds.force_ssl=1)<br/>30-Day Backups · Deletion Protection")]
        CW["CloudWatch Alarms & SNS<br/>(FreeStorage, CPU, Connections, $75 Budget)"]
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

---

## Figure 3: Geographic and Temporal Coverage

See [fig3_airnow_coverage.png](../figures/fig3_airnow_coverage.png) for the geographic distribution of the 2,020 AirNow monitoring stations (`2022–2025`) and annual observation counts (`9.64M` in 2022, `10.20M` in 2023, `10.71M` in 2024, `11.59M` in 2025; `42.09M` total deduplicated rows).

---

## UW CMAP Integration Reference

- **SQL Server Endpoint**: `cmap-db-instance.cx7b6gvf3kxs.us-west-2.rds.amazonaws.com`
- **Port**: `1433`
- **Database**: `Opedia`
- **Read-Only Login**: `uw_cmap_reader` (`db_datareader` + `EXECUTE` on `dbo`)
- **TLS**: Enforced (`Encrypt=yes;TrustServerCertificate=no` with AWS RDS `us-west-2` / global CA bundle)
- **Catalog Verification**: `EXEC dbo.uspCatalog` returns `('pm25', 'tblAirNow', 'Ambient PM2.5 Concentration', 'UG/M3', 'Observation', 'In-Situ')`
- **Network Prerequisite**: Add UW CMAP API egress IP/CIDR(s) to `uw_allowed_cidrs` in `deploy/environments/prod` (`TF_VAR_uw_allowed_cidrs`) before UW connects.
