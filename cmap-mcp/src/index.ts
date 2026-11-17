import fs from "node:fs";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { config as loadDotenv } from "dotenv";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { loadConfig, type McpTransport } from "./config/env.js";
import { createDbPool, type DbClient } from "./db/client.js";
import { createCmapMcpServer } from "./server.js";
import { createHttpApp } from "./transports/http.js";

/**
 * Resolves the active MCP transport from CLI flags (`--http` / `--stdio`),
 * falling back to `configTransport` (from `MCP_TRANSPORT`).
 */
export function resolveTransportMode(argv: string[], configTransport: McpTransport): McpTransport {
  const hasHttp = argv.includes("--http");
  const hasStdio = argv.includes("--stdio");

  if (hasHttp && hasStdio) {
    throw new Error("Conflicting CLI flags: specify only one of --http or --stdio");
  }
  if (hasHttp) {
    return "http";
  }
  if (hasStdio) {
    return "stdio";
  }
  return configTransport;
}

async function main(): Promise<void> {
  // Load .env silently so stdio JSON-RPC framing on stdout is never corrupted.
  loadDotenv({ quiet: true });

  const config = loadConfig(process.env);
  const transport = resolveTransportMode(process.argv.slice(2), config.transport);
  const db: DbClient = await createDbPool(config);

  let httpServer: http.Server | undefined;
  let closeMcpHandler: (() => Promise<void>) | undefined;
  let stdioHandle: { close(): Promise<void> } | undefined;
  let shuttingDown = false;

  const shutdown = async (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.error(`[cmap-mcp] Received ${signal}, shutting down...`);

    const tasks: Array<Promise<unknown>> = [];
    if (stdioHandle !== undefined) {
      tasks.push(stdioHandle.close());
    }
    if (closeMcpHandler !== undefined) {
      tasks.push(closeMcpHandler());
    }
    if (httpServer !== undefined) {
      const serverToClose = httpServer;
      serverToClose.closeIdleConnections();
      tasks.push(
        new Promise<void>((resolve, reject) => {
          serverToClose.close((err) => (err ? reject(err) : resolve()));
        }),
      );
    }

    await Promise.allSettled(tasks);
    await db.close().catch((err) => {
      console.error("[cmap-mcp] Error closing MSSQL pool:", err);
    });
    process.exit(0);
  };

  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  if (transport === "http") {
    const app = createHttpApp(config, db);
    if (typeof app.locals.closeMcpHandler === "function") {
      closeMcpHandler = app.locals.closeMcpHandler as () => Promise<void>;
    }
    httpServer = http.createServer(app);

    await new Promise<void>((resolve, reject) => {
      httpServer!.once("error", reject);
      httpServer!.listen(config.httpPort, () => {
        httpServer!.off("error", reject);
        resolve();
      });
    });

    console.error(`[cmap-mcp] Streamable HTTP server listening on port ${config.httpPort}`);
    return;
  }

  stdioHandle = serveStdio(() => createCmapMcpServer(db), {
    onerror: (err) => {
      console.error("[cmap-mcp] stdio transport error:", err);
    },
  });

  process.stdin.once("close", () => {
    void shutdown("STDIN_CLOSE");
  });

  console.error("[cmap-mcp] stdio MCP server ready");
}

function isMainEntrypoint(): boolean {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  try {
    return fs.realpathSync(entry) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMainEntrypoint()) {
  main().catch((err) => {
    console.error("[cmap-mcp] Fatal startup error:", err);
    process.exit(1);
  });
}
