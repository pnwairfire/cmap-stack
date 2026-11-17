import fs from "node:fs";
import mssql from "mssql";
import type { AppConfig } from "../config/env.js";

export type SqlParamValue = string | number | boolean | Date | null | undefined;

export interface DbQueryResult<T = Record<string, unknown>> {
  recordset: T[];
  rowsAffected?: number[];
}

export interface DbClient {
  query<T = Record<string, unknown>>(
    sql: string,
    params?: Record<string, SqlParamValue>,
  ): Promise<DbQueryResult<T>>;
  close(): Promise<void>;
}

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_CONNECTION_TIMEOUT_MS = 15_000;

/**
 * Builds a `mssql.config` object from `AppConfig` with TLS and a 30s request timeout.
 * Loads an optional RDS/custom CA certificate bundle from `config.mssqlCaCertPath`.
 */
export function buildPoolConfig(config: AppConfig): mssql.config {
  const options: NonNullable<mssql.config["options"]> = {
    encrypt: config.mssqlEncrypt,
    trustServerCertificate: config.mssqlTrustServerCertificate,
  };

  if (config.mssqlCaCertPath !== undefined) {
    try {
      const caPem = fs.readFileSync(config.mssqlCaCertPath, "utf8");
      options.cryptoCredentialsDetails = { ca: caPem };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Failed to read MSSQL CA certificate at "${config.mssqlCaCertPath}": ${reason}`,
      );
    }
  }

  return {
    server: config.mssqlHost,
    port: config.mssqlPort,
    database: config.mssqlDatabase,
    user: config.mssqlUser,
    password: config.mssqlPassword,
    connectionTimeout: DEFAULT_CONNECTION_TIMEOUT_MS,
    requestTimeout: DEFAULT_REQUEST_TIMEOUT_MS,
    pool: {
      min: 0,
      max: 10,
      idleTimeoutMillis: 30_000,
    },
    options,
  };
}

/**
 * Opens a connected `mssql.ConnectionPool` wrapped behind the `DbClient` interface.
 * Logs pool-level errors to `stderr` only so `stdio` MCP framing is never corrupted.
 */
export async function createDbPool(config: AppConfig): Promise<DbClient> {
  const poolConfig = buildPoolConfig(config);
  const pool = new mssql.ConnectionPool(poolConfig);

  pool.on("error", (err: unknown) => {
    console.error("[cmap-mcp] MSSQL connection pool error:", err);
  });

  await pool.connect();

  return {
    async query<T = Record<string, unknown>>(
      sql: string,
      params?: Record<string, SqlParamValue>,
    ): Promise<DbQueryResult<T>> {
      const request = pool.request();
      if (params !== undefined) {
        for (const [name, value] of Object.entries(params)) {
          if (value !== undefined) {
            request.input(name, value);
          }
        }
      }
      const result = await request.query<T>(sql);
      return {
        recordset: result.recordset ?? [],
        rowsAffected: result.rowsAffected,
      };
    },
    async close(): Promise<void> {
      await pool.close();
    },
  };
}
