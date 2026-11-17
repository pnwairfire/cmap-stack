import { z } from "zod";

export type McpTransport = "stdio" | "http";

export interface AppConfig {
  mssqlHost: string;
  mssqlPort: number;
  mssqlDatabase: string;
  mssqlUser: string;
  mssqlPassword: string;
  mssqlEncrypt: boolean;
  mssqlTrustServerCertificate: boolean;
  mssqlCaCertPath?: string;
  transport: McpTransport;
  httpPort: number;
  mcpApiKey?: string;
  trustProxy?: boolean | number;
}

function emptyToUndefined(value: unknown): unknown {
  if (typeof value !== "string") {
    return value;
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

function requiredString(name: string): z.ZodType<string> {
  return z.preprocess(
    emptyToUndefined,
    z.string({ error: `${name} is required` }).min(1, `${name} is required`),
  );
}

function optionalString(): z.ZodType<string | undefined> {
  return z.preprocess(emptyToUndefined, z.string().optional());
}

function defaultString(defaultValue: string, name: string): z.ZodType<string> {
  return z.preprocess(
    emptyToUndefined,
    z.string({ error: `${name} must be a non-empty string` }).min(1).default(defaultValue),
  );
}

function portSchema(defaultPort: number, name: string): z.ZodType<number> {
  return z.preprocess(
    emptyToUndefined,
    z
      .union([z.number(), z.string()])
      .optional()
      .transform((val, ctx) => {
        if (val === undefined) {
          return defaultPort;
        }
        const raw = typeof val === "number" ? String(val) : val;
        if (!/^\d+$/.test(raw)) {
          ctx.addIssue({
            code: "custom",
            message: `${name} must be an integer between 1 and 65535`,
          });
          return z.NEVER;
        }
        const parsed = Number(raw);
        if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
          ctx.addIssue({
            code: "custom",
            message: `${name} must be an integer between 1 and 65535`,
          });
          return z.NEVER;
        }
        return parsed;
      }),
  );
}

function booleanSchema(defaultValue: boolean, name: string): z.ZodType<boolean> {
  return z.preprocess(
    emptyToUndefined,
    z
      .union([z.boolean(), z.string()])
      .optional()
      .transform((val, ctx) => {
        if (val === undefined) {
          return defaultValue;
        }
        if (typeof val === "boolean") {
          return val;
        }
        const normalized = val.toLowerCase();
        if (normalized === "true" || normalized === "1" || normalized === "yes") {
          return true;
        }
        if (normalized === "false" || normalized === "0" || normalized === "no") {
          return false;
        }
        ctx.addIssue({
          code: "custom",
          message: `${name} must be a boolean string ("true" | "false" | "1" | "0")`,
        });
        return z.NEVER;
      }),
  );
}

const envSchema = z.object({
  MSSQL_HOST: requiredString("MSSQL_HOST"),
  MSSQL_PORT: portSchema(1433, "MSSQL_PORT"),
  MSSQL_DATABASE: defaultString("Opedia", "MSSQL_DATABASE"),
  MSSQL_USER: requiredString("MSSQL_USER"),
  MSSQL_PASSWORD: requiredString("MSSQL_PASSWORD"),
  MSSQL_ENCRYPT: booleanSchema(true, "MSSQL_ENCRYPT"),
  MSSQL_TRUST_SERVER_CERT: booleanSchema(false, "MSSQL_TRUST_SERVER_CERT"),
  MSSQL_CA_CERT_PATH: optionalString(),
  MCP_TRANSPORT: z.preprocess(
    emptyToUndefined,
    z.enum(["stdio", "http"], { error: 'MCP_TRANSPORT must be "stdio" or "http"' }).default("stdio"),
  ),
  PORT: portSchema(3001, "PORT"),
  MCP_API_KEY: optionalString(),
  MCP_TRUST_PROXY: z.preprocess(
    emptyToUndefined,
    z
      .union([z.boolean(), z.number(), z.string()])
      .optional()
      .transform((val, ctx) => {
        if (val === undefined) {
          return false;
        }
        if (typeof val === "boolean") {
          return val;
        }
        if (typeof val === "number") {
          if (Number.isInteger(val) && val >= 0) {
            return val === 0 ? false : val;
          }
          ctx.addIssue({
            code: "custom",
            message: "MCP_TRUST_PROXY must be a boolean or non-negative integer",
          });
          return z.NEVER;
        }
        const normalized = val.toLowerCase();
        if (normalized === "true") {
          return true;
        }
        if (normalized === "false" || normalized === "0") {
          return false;
        }
        if (/^\d+$/.test(normalized)) {
          return Number(normalized);
        }
        ctx.addIssue({
          code: "custom",
          message: 'MCP_TRUST_PROXY must be "true", "false", or a non-negative integer (e.g., "1")',
        });
        return z.NEVER;
      }),
  ),
});

/**
 * Validates and normalizes process environment variables into a typed `AppConfig`.
 * Throws an Error listing every invalid or missing variable without echoing secret values.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => {
        const key = issue.path.length > 0 ? issue.path.join(".") : "env";
        return `${key}: ${issue.message}`;
      })
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const parsed = result.data;
  return {
    mssqlHost: parsed.MSSQL_HOST,
    mssqlPort: parsed.MSSQL_PORT,
    mssqlDatabase: parsed.MSSQL_DATABASE,
    mssqlUser: parsed.MSSQL_USER,
    mssqlPassword: parsed.MSSQL_PASSWORD,
    mssqlEncrypt: parsed.MSSQL_ENCRYPT,
    mssqlTrustServerCertificate: parsed.MSSQL_TRUST_SERVER_CERT,
    ...(parsed.MSSQL_CA_CERT_PATH !== undefined
      ? { mssqlCaCertPath: parsed.MSSQL_CA_CERT_PATH }
      : {}),
    transport: parsed.MCP_TRANSPORT,
    httpPort: parsed.PORT,
    ...(parsed.MCP_API_KEY !== undefined ? { mcpApiKey: parsed.MCP_API_KEY } : {}),
    trustProxy: parsed.MCP_TRUST_PROXY,
  };
}
