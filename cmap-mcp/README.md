# cmap-mcp

Read-only Model Context Protocol (MCP) server for CMAP (`Opedia`) SQL Server databases. Built with TypeScript, Node.js 22, Express 5, `mssql`, and Zod.

For full setup, client configuration (Claude, Cursor, Antigravity), tool descriptions, and security details, see [docs/how-to/use-mcp-server.md](../docs/how-to/use-mcp-server.md).

## Quick Commands

```bash
npm ci
npm run typecheck   # TypeScript typecheck
npm run build       # Compile to dist/
npm test            # Build and run unit tests (node:test)
npm run start:stdio # Run over stdio
npm run start:http  # Run Streamable HTTP on PORT (default 3001)
```

## Configuration

Copy `.env.example` to `.env` for local runs. Key environment variables:

| Variable | Default | Notes |
| :--- | :--- | :--- |
| `MSSQL_HOST` | `localhost` | SQL Server hostname (`db` inside Docker Compose). |
| `MSSQL_PORT` | `1433` | SQL Server TCP port. |
| `MSSQL_DATABASE` | `Opedia` | CMAP database name. |
| `MSSQL_USER` | `uw_cmap_reader` | Read-only SQL login (`sa` in default Compose setup). |
| `MSSQL_PASSWORD` | — | Database password. |
| `MSSQL_ENCRYPT` | `true` | Enforce TLS encryption to SQL Server. |
| `MSSQL_TRUST_SERVER_CERT` | `false` | Set `true` only for local Docker's self-signed cert. |
| `MSSQL_CA_CERT_PATH` | — | Optional PEM CA bundle path (used for AWS RDS). |
| `MCP_TRANSPORT` | `stdio` | `stdio` or `http` (CLI `--stdio` / `--http` overrides). |
| `PORT` | `3001` | HTTP listen port (`/mcp` and `/health`). |
| `MCP_API_KEY` | — | Optional Bearer token required on HTTP `/mcp` requests. |

## Container and CI/CD

- Local Compose: `docker compose --profile mcp up -d --build` from the repo root.
- Production CI/CD: `.github/workflows/mcp-ci-cd.yml` runs `typecheck` and `test`, pushes immutable `cmap-mcp:<sha>` images to ECR, and rolls `cmap-mcp-service` in `prod` on `v*` tags or manual `workflow_dispatch`.
- Live evaluation benchmark: `evaluation.xml` (10 ground-truth Q&A pairs for 2022–2025 `tblAirNow`).
