import { McpServer } from "@modelcontextprotocol/server";
import type { DbClient } from "./db/client.js";
import { registerAnalyticsTools } from "./tools/analytics.js";
import { registerCatalogTools } from "./tools/catalog.js";
import { registerHealthTools } from "./tools/health.js";
import { registerQueryTools } from "./tools/query.js";

/**
 * Creates a fresh `McpServer` instance configured as `airfire-cmap-mcp` v1.0.0
 * and registers all 8 read-only CMAP tools.
 */
export function createCmapMcpServer(db: DbClient): McpServer {
  const server = new McpServer({
    name: "airfire-cmap-mcp",
    version: "1.0.0",
  });

  registerCatalogTools(server, db);
  registerQueryTools(server, db);
  registerAnalyticsTools(server, db);
  registerHealthTools(server, db);

  return server;
}
