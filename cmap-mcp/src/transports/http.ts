import crypto from "node:crypto";
import { Readable } from "node:stream";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import express, {
  type NextFunction,
  type Request as ExpressRequest,
  type Response as ExpressResponse,
} from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import {
  WebStandardStreamableHTTPServerTransport,
  createMcpHandler,
  isJsonContentType,
  isLegacyRequest,
} from "@modelcontextprotocol/server";
import type { AppConfig } from "../config/env.js";
import type { DbClient } from "../db/client.js";
import { createCmapMcpServer } from "../server.js";

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 120;
const MAX_JSON_BODY_BYTES = 1_048_576; // 1 MiB

class HttpRequestError extends Error {
  readonly status: number;
  readonly jsonRpcCode: number;

  constructor(status: number, jsonRpcCode: number, message: string) {
    super(message);
    this.name = "HttpRequestError";
    this.status = status;
    this.jsonRpcCode = jsonRpcCode;
  }
}

/**
 * Constant-time Bearer token check against `expectedKey` using SHA-256 digests
 * so buffer lengths are always identical (32 bytes) with no length side-channel.
 */
function isValidBearerToken(authHeader: string | undefined, expectedKey: string): boolean {
  if (typeof authHeader !== "string") {
    return false;
  }
  const match = /^Bearer\s+(.+)$/i.exec(authHeader);
  if (!match || match[1] === undefined) {
    return false;
  }
  const providedDigest = crypto.createHash("sha256").update(match[1], "utf8").digest();
  const expectedDigest = crypto.createHash("sha256").update(expectedKey, "utf8").digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

/**
 * Converts an Express request (whose JSON body may already be parsed by `express.json()`)
 * into a Web Standard `Request` suitable for `@modelcontextprotocol/server`.
 */
function toWebRequest(req: ExpressRequest, signal: AbortSignal): Request {
  const rawHost = req.get("host");
  const host = rawHost ?? "127.0.0.1";

  if (host.length === 0 || /[\s@/\\?#]/.test(host)) {
    throw new HttpRequestError(400, -32600, "Bad Request: Invalid Host header");
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(`${req.protocol}://${host}${req.originalUrl}`);
  } catch {
    throw new HttpRequestError(400, -32600, "Bad Request: Invalid Host header or request URL");
  }

  if (parsedUrl.username !== "" || parsedUrl.password !== "") {
    throw new HttpRequestError(400, -32600, "Bad Request: Invalid Host header");
  }

  try {
    const headers = new Headers();

    for (const [key, value] of Object.entries(req.headers)) {
      if (Array.isArray(value)) {
        for (const item of value) {
          headers.append(key, item);
        }
      } else if (value !== undefined) {
        headers.set(key, value);
      }
    }

    return new Request(parsedUrl, {
      method: req.method,
      headers,
      signal,
    });
  } catch {
    throw new HttpRequestError(400, -32600, "Bad Request: Invalid request headers or URL");
  }
}

/**
 * Writes a Web Standard `Response` back onto an Express `Response`.
 */
async function writeWebResponse(res: ExpressResponse, webResponse: Response): Promise<void> {
  res.status(webResponse.status);
  webResponse.headers.forEach((value, key) => {
    res.setHeader(key, value);
  });

  if (webResponse.body === null) {
    res.end();
    return;
  }

  const nodeStream = Readable.fromWeb(webResponse.body as unknown as WebReadableStream);
  await new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      nodeStream.off("error", onError);
      res.off("error", onError);
      res.off("finish", onFinish);
      res.off("close", onClose);
    };
    const onError = (err: Error) => {
      cleanup();
      nodeStream.destroy();
      reject(err);
    };
    const onFinish = () => {
      cleanup();
      resolve();
    };
    const onClose = () => {
      cleanup();
      nodeStream.destroy();
      resolve();
    };

    nodeStream.on("error", onError);
    res.on("error", onError);
    res.on("finish", onFinish);
    res.on("close", onClose);
    nodeStream.pipe(res);
  });
}

/**
 * Builds a hardened Express application exposing:
 * - `GET /health` (unauthenticated health probe)
 * - `/mcp` (`POST`, `GET`, `DELETE` via stateless Streamable HTTP, Bearer-protected when `config.mcpApiKey` is set)
 */
export function createHttpApp(config: AppConfig, db: DbClient): express.Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy ?? false);

  app.use(helmet());
  app.use(
    rateLimit({
      windowMs: RATE_LIMIT_WINDOW_MS,
      limit: RATE_LIMIT_MAX_REQUESTS,
      standardHeaders: true,
      legacyHeaders: false,
    }),
  );

  const modernHandler = createMcpHandler(() => createCmapMcpServer(db), {
    legacy: "reject",
    maxRequestBodySize: MAX_JSON_BODY_BYTES,
    onerror: (err) => {
      console.error("[cmap-mcp] HTTP MCP handler error:", err);
    },
  });

  app.locals.closeMcpHandler = () => modernHandler.close();

  app.get("/health", (_req: ExpressRequest, res: ExpressResponse) => {
    res.status(200).json({ status: "ok" });
  });

  app.use("/mcp", (req: ExpressRequest, res: ExpressResponse, next: NextFunction) => {
    if (config.mcpApiKey === undefined) {
      next();
      return;
    }
    if (!isValidBearerToken(req.headers.authorization, config.mcpApiKey)) {
      res.setHeader("WWW-Authenticate", "Bearer");
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    next();
  });

  // Parse JSON bodies only after Bearer authentication succeeds on /mcp.
  app.use("/mcp", express.json({ limit: "1mb" }));

  app.all("/mcp", async (req: ExpressRequest, res: ExpressResponse) => {
    const abortController = new AbortController();
    const onResClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on("close", onResClose);

    try {
      if (req.method.toUpperCase() === "POST" && !isJsonContentType(req.headers["content-type"] ?? null)) {
        res.status(415).json({
          jsonrpc: "2.0",
          error: {
            code: -32000,
            message: "Unsupported Media Type: Content-Type must be application/json",
          },
          id: null,
        });
        return;
      }

      const webRequest = toWebRequest(req, abortController.signal);
      const parsedBody = req.method.toUpperCase() === "POST" ? req.body : undefined;

      if (await isLegacyRequest(webRequest, parsedBody, { maxRequestBodySize: MAX_JSON_BODY_BYTES })) {
        if (req.method.toUpperCase() !== "POST") {
          res.setHeader("Allow", "POST");
          res.status(405).json({
            jsonrpc: "2.0",
            error: {
              code: -32000,
              message: "Method not allowed.",
            },
            id: null,
          });
          return;
        }

        const server = createCmapMcpServer(db);
        const transport = new WebStandardStreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
          maxRequestBodySize: MAX_JSON_BODY_BYTES,
        });

        try {
          await server.connect(transport);
          const webResponse = await transport.handleRequest(webRequest, {
            ...(parsedBody !== undefined ? { parsedBody } : {}),
          });
          await writeWebResponse(res, webResponse);
        } finally {
          await Promise.allSettled([transport.close(), server.close()]);
        }
        return;
      }

      const webResponse = await modernHandler.fetch(webRequest, {
        ...(parsedBody !== undefined ? { parsedBody } : {}),
      });
      await writeWebResponse(res, webResponse);
    } catch (err) {
      if (err instanceof HttpRequestError) {
        if (!res.headersSent) {
          res.status(err.status).json({
            jsonrpc: "2.0",
            error: { code: err.jsonRpcCode, message: err.message },
            id: null,
          });
        } else if (!res.writableEnded) {
          res.end();
        }
        return;
      }

      console.error("[cmap-mcp] Unhandled /mcp request error:", err);
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: { code: -32603, message: "Internal server error" },
          id: null,
        });
      } else if (!res.writableEnded) {
        res.end();
      }
    } finally {
      res.off("close", onResClose);
    }
  });

  // Handle body-parser SyntaxError / PayloadTooLargeError / UnsupportedMediaTypeError cleanly without leaking stack traces
  app.use((err: unknown, _req: ExpressRequest, res: ExpressResponse, _next: NextFunction) => {
    const status =
      typeof err === "object" && err !== null && "status" in err && typeof err.status === "number"
        ? err.status
        : typeof err === "object" &&
            err !== null &&
            "statusCode" in err &&
            typeof err.statusCode === "number"
          ? err.statusCode
          : 500;

    if (status === 400) {
      res.status(400).json({
        jsonrpc: "2.0",
        error: { code: -32700, message: "Parse error: Invalid JSON" },
        id: null,
      });
      return;
    }

    if (status === 413) {
      res.status(413).json({
        jsonrpc: "2.0",
        error: { code: -32000, message: "Request body exceeds 1mb limit" },
        id: null,
      });
      return;
    }

    if (status === 415) {
      res.status(415).json({
        jsonrpc: "2.0",
        error: {
          code: -32000,
          message: "Unsupported Media Type: Unsupported charset or media type",
        },
        id: null,
      });
      return;
    }

    console.error("[cmap-mcp] Express error middleware caught:", err);
    res.status(500).json({
      jsonrpc: "2.0",
      error: { code: -32603, message: "Internal server error" },
      id: null,
    });
  });

  return app;
}
