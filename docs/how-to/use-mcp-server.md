# Use the CMAP MCP Server

`cmap-mcp` is a read-only Model Context Protocol (MCP) server that lets AI assistants—such as Claude, Cursor, and Antigravity—query your CMAP SQL Server (`Opedia`) database directly instead of guessing from training data.

It supports two transports:
- **Streamable HTTP (`--http`)** for Docker Compose and shared cloud deployments (like `https://cmap.mcp.airfire.org/mcp`).
- **Standard I/O (`--stdio`)** for running the server as a local subprocess spawned directly by an AI client.

## Start the Server Locally

### With Docker Compose (HTTP)

From the root of `cmap-stack`, start the stack with the `mcp` profile enabled:

```bash
docker compose --profile mcp up -d --build
```

This builds `cmap-mcp/` and serves Streamable HTTP on `http://localhost:3001/mcp` alongside a health check at `http://localhost:3001/health`. To require a Bearer token on `/mcp`, set `MCP_API_KEY` in your root `.env` file before starting Compose.

Verify it is up:

```bash
curl http://localhost:3001/health
```

### Directly on Your Machine (stdio or HTTP)

Requires Node.js 22+.

```bash
cd cmap-mcp
cp .env.example .env
npm ci
npm run build
```

Edit `cmap-mcp/.env` to point at your SQL Server instance. Against local Docker SQL Server (which uses a self-signed TLS certificate), set `MSSQL_HOST=localhost`, `MSSQL_USER=sa`, `MSSQL_PASSWORD=<your-password>`, and `MSSQL_TRUST_SERVER_CERT=true`. Against AWS RDS, keep `MSSQL_TRUST_SERVER_CERT=false` and set `MSSQL_CA_CERT_PATH` to the AWS RDS CA bundle.

Run over stdio or HTTP:

```bash
npm run start:stdio
# or
npm run start:http
```

## Connect an AI Client

### Connecting over HTTP (Local Docker or Production)

For MCP clients that accept a Streamable HTTP endpoint (such as Antigravity, Cursor, or Claude Code), point them at `/mcp` and include the `Authorization` header if `MCP_API_KEY` is configured:

```json
{
  "mcpServers": {
    "cmap": {
      "url": "http://localhost:3001/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_MCP_API_KEY"
      }
    }
  }
}
```

For the production AirFire node, replace the URL with `https://cmap.mcp.airfire.org/mcp` and use the production API key from AWS Secrets Manager (`cmap-mcp/prod/credentials`).

### Connecting over stdio (Local Subprocess)

For clients that launch local MCP processes (such as Claude Desktop), run `npm run build` in `cmap-mcp/` first, then configure:

```json
{
  "mcpServers": {
    "cmap": {
      "command": "node",
      "args": ["/path/to/cmap-stack/cmap-mcp/dist/src/index.js", "--stdio"],
      "env": {
        "MSSQL_HOST": "localhost",
        "MSSQL_PORT": "1433",
        "MSSQL_DATABASE": "Opedia",
        "MSSQL_USER": "sa",
        "MSSQL_PASSWORD": "YourStrong!Passw0rd",
        "MSSQL_ENCRYPT": "true",
        "MSSQL_TRUST_SERVER_CERT": "true"
      }
    }
  }
}
```

Replace `/path/to/cmap-stack` with your local clone path.

## Available Tools

`cmap-mcp` exposes eight read-only tools:

| Tool | What it does |
| :--- | :--- |
| `cmap_list_datasets` | Searches `tblDatasets` and `tblKeywords` to list available datasets and variables. |
| `cmap_get_variable_metadata` | Returns units, sensor/make classifications, coverage bounds, and `JSON_stats` for a dataset variable. |
| `cmap_list_stations` | Lists distinct monitoring stations (`lat`, `lon`, and `deviceDeploymentID` when present) within optional bounds. |
| `cmap_query_spatiotemporal` | Queries raw observations over a required ISO-8601 time range and optional bounding box, depth, or station filter. |
| `cmap_nearest_stations` | Finds up to 25 stations within a radius (up to 500 km) of a latitude/longitude point. |
| `cmap_aggregate_timeseries` | Computes hourly, daily, or monthly min/mean/max/count summaries over a time window and area. |
| `cmap_find_exceedances` | Ranks stations where a variable meets or exceeds a threshold (defaults to `pm25 >= 35.5` ug/m3 in `tblAirNow`). |
| `cmap_node_health` | Checks SQL Server connectivity, `dbo.uspCatalog` parity, row counts, distinct station counts, and annual breakdowns. |

Example questions an AI client can answer using these tools:
- *"Check node health and tell me how many AirNow PM2.5 observations are stored per year."*
- *"Which monitoring stations within 50 km of Missoula, MT exceeded 35.5 ug/m3 PM2.5 in August 2023?"*
- *"Compute daily average PM2.5 across the NY/NJ/PA corridor during June 2023 and find the peak day."*

## How Security and Custom Datasets Work

`cmap-mcp` never accepts arbitrary SQL. Every dataset name and variable column is validated against `dbo.tblDatasets` and `dbo.tblVariables` before any query is built, identifiers are restricted to `^[A-Za-z0-9_]+$`, all filter values use parameterized SQL, and inputs are validated with Zod.

Because the allowlist reads directly from the CMAP catalog tables, any new point or gridded dataset you register in `tblDatasets` and `tblVariables` is immediately available to AI clients with no code changes. Columns like `deviceDeploymentID` are detected dynamically.

One current limitation: polygon tables (`tblFire_Perimeters`, `tblHMS_Smoke_Plumes`) appear in catalog searches, but `cmap-mcp` does not yet include dedicated tools for querying polygon geometries.

In production, `cmap-mcp` runs on ECS Fargate Spot behind an HTTPS load balancer (`cmap-mcp-alb`) and connects to RDS over verified TLS using the read-only `uw_cmap_reader` database login. See [Infrastructure Reference](../reference/infrastructure.md) for deployment details and [Deploy to AWS](deploy-to-aws.md) for secret rotation.

## Testing and Verification

```bash
cd cmap-mcp
npm run typecheck
npm test
```

For end-to-end prompt evaluations against a live 2022–2025 `tblAirNow` database, see [cmap-mcp/evaluation.xml](../../cmap-mcp/evaluation.xml).
