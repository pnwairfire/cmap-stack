export interface McpErrorResult {
  [key: string]: unknown;
  isError: true;
  content: Array<{ type: "text"; text: string }>;
}

const SQL_DRIVER_ERROR_NAMES = new Set([
  "RequestError",
  "ConnectionError",
  "MSSQLError",
  "TransactionError",
  "PreparedStatementError",
]);

const SQL_CONNECTION_CODES = new Set([
  "ESOCKET",
  "ECONNCLOSED",
  "ENOTOPEN",
  "ENOCONN",
  "EINSTLOOKUP",
]);

const SQL_DRIVER_CODES = new Set([
  "ETIMEOUT",
  "ELOGIN",
  "EDRIVER",
  "EREQUEST",
  "EABORT",
  "ECANCEL",
  "EARGS",
  "EINJECT",
  "EALREADYCONNECTED",
  "EALREADYCONNECTING",
  "EALREADYBEGUN",
  "EREQINPROG",
  "ENOTBEGUN",
  "EALREADYPREPARED",
  "ENOTPREPARED",
  ...SQL_CONNECTION_CODES,
]);

interface ErrorLike {
  name?: unknown;
  code?: unknown;
  message?: unknown;
  originalError?: unknown;
}

function getErrorCode(err: unknown): string | undefined {
  if (typeof err !== "object" || err === null) {
    return undefined;
  }
  const e = err as ErrorLike;
  if (typeof e.code === "string") {
    return e.code;
  }
  if (typeof e.originalError === "object" && e.originalError !== null) {
    const inner = e.originalError as ErrorLike;
    if (typeof inner.code === "string") {
      return inner.code;
    }
  }
  return undefined;
}

function isSqlDriverError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) {
    return false;
  }
  const e = err as ErrorLike;
  const code = getErrorCode(err);
  if (code !== undefined && SQL_DRIVER_CODES.has(code)) {
    return true;
  }
  if (typeof e.name === "string" && SQL_DRIVER_ERROR_NAMES.has(e.name)) {
    return true;
  }
  return false;
}

function sanitizeMessage(message: string): string {
  const firstLine = message.split(/\r?\n/, 1)[0] ?? "";
  return firstLine.trim().slice(0, 300);
}

/**
 * Logs full error details to `stderr` (`console.error`) and returns a sanitized,
 * actionable MCP tool error payload without leaking SQL internals, hostnames, or credentials.
 */
export function formatMcpError(err: unknown, context: string): McpErrorResult {
  console.error(`[cmap-mcp] Error in ${context}:`, err);

  const code = getErrorCode(err);
  const message = err instanceof Error ? err.message : "";

  if (code === "ETIMEOUT" || (isSqlDriverError(err) && /timeout/i.test(message))) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: `Error in ${context}: Database query timed out (30s limit). Narrow the startTime/endTime date range, add spatial bounds (latMin/latMax, lonMin/lonMax), or use cmap_aggregate_timeseries for server-side aggregation.`,
        },
      ],
    };
  }

  if (code === "ELOGIN") {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: `Error in ${context}: Database authentication failed. Verify the configured read-only SQL Server credentials.`,
        },
      ],
    };
  }

  if (code !== undefined && SQL_CONNECTION_CODES.has(code)) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: `Error in ${context}: Unable to connect to the CMAP SQL Server. Retry shortly or verify network and TLS settings.`,
        },
      ],
    };
  }

  if (isSqlDriverError(err)) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: `Error in ${context}: Database query failed. Verify your datasetName, variable, and filter parameters and try again.`,
        },
      ],
    };
  }

  if (err instanceof Error && err.message.trim().length > 0) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: `Error in ${context}: ${sanitizeMessage(err.message)}`,
        },
      ],
    };
  }

  return {
    isError: true,
    content: [
      {
        type: "text",
        text: `Error in ${context}: An unexpected error occurred.`,
      },
    ],
  };
}
