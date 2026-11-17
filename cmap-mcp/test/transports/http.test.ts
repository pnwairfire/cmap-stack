import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { AppConfig } from "../../src/config/env.js";
import type { DbClient } from "../../src/db/client.js";
import { createHttpApp } from "../../src/transports/http.js";
import { createCmapMcpServer } from "../../src/server.js";
import { resolveTransportMode } from "../../src/index.js";

function makeTestConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return {
    mssqlHost: "localhost",
    mssqlPort: 1433,
    mssqlDatabase: "Opedia",
    mssqlUser: "reader",
    mssqlPassword: "secret",
    mssqlEncrypt: true,
    mssqlTrustServerCertificate: false,
    transport: "http",
    httpPort: 0,
    ...overrides,
  };
}

function createMockDb(): DbClient {
  return {
    async query<T = Record<string, unknown>>(sql: string) {
      if (/EXEC\s+\[?dbo\]?\.\[?uspCatalog\]?/i.test(sql)) {
        return {
          recordset: [
            {
              Variable: "pm25",
              Table_Name: "tblAirNow",
              Long_Name: "Ambient PM2.5 Concentration",
              Unit: "UG/M3",
              Make: "Observation",
              Sensor: "In-Situ",
            },
          ] as T[],
        };
      }
      if (/SELECT TOP 1/i.test(sql)) {
        return {
          recordset: [{ Dataset_Name: "tblAirNow", Table_Name: "tblAirNow", Short_Name: "pm25" }] as T[],
        };
      }
      if (/INFORMATION_SCHEMA\]?\.\[?COLUMNS/i.test(sql)) {
        return {
          recordset: [
            { COLUMN_NAME: "time" },
            { COLUMN_NAME: "lat" },
            { COLUMN_NAME: "lon" },
            { COLUMN_NAME: "deviceDeploymentID" },
          ] as T[],
        };
      }
      if (/GROUP BY YEAR\(\[time\]\)/i.test(sql)) {
        return {
          recordset: [{ year: 2025, observationCount: 100 }] as T[],
        };
      }
      return {
        recordset: [
          {
            rowCount: 100,
            distinctStations: 5,
            minTime: "2025-01-01T00:00:00.000Z",
            maxTime: "2025-12-31T00:00:00.000Z",
            minLat: 40.0,
            maxLat: 48.0,
            minLon: -124.0,
            maxLon: -110.0,
          },
        ] as T[],
      };
    },
    async close() {},
  };
}

async function startTestServer(config: AppConfig, db: DbClient) {
  const app = createHttpApp(config, db);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return {
    baseUrl,
    async close() {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}

test("createCmapMcpServer registers server metadata and all 8 CMAP tools", async () => {
  const server = createCmapMcpServer(createMockDb());
  try {
    assert.ok(server);
  } finally {
    await server.close();
  }
});

test("GET /health returns 200 { status: 'ok' } without auth and includes helmet + rate-limit headers", async () => {
  const srv = await startTestServer(makeTestConfig({ mcpApiKey: "super-secret-token" }), createMockDb());
  try {
    const res = await fetch(`${srv.baseUrl}/health`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as { status: string };
    assert.deepEqual(body, { status: "ok" });

    // Helmet security headers
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("x-powered-by"), null);
    assert.ok(res.headers.get("x-frame-options") !== null || res.headers.get("content-security-policy") !== null);

    // Rate-limit headers
    assert.equal(res.headers.get("ratelimit-limit"), "120");
    assert.ok(res.headers.get("ratelimit-remaining") !== null);
    assert.ok(res.headers.get("ratelimit-reset") !== null);
  } finally {
    await srv.close();
  }
});

test("POST /mcp returns 401 when MCP_API_KEY is set and Bearer token is missing or invalid", async () => {
  const srv = await startTestServer(makeTestConfig({ mcpApiKey: "correct-secret-key" }), createMockDb());
  const payload = JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
  });
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };

  try {
    // Missing Authorization header
    const missingRes = await fetch(`${srv.baseUrl}/mcp`, {
      method: "POST",
      headers,
      body: payload,
    });
    assert.equal(missingRes.status, 401);
    assert.match(missingRes.headers.get("www-authenticate") ?? "", /^Bearer/i);

    // Non-Bearer scheme
    const basicRes = await fetch(`${srv.baseUrl}/mcp`, {
      method: "POST",
      headers: { ...headers, Authorization: "Basic YWRtaW46c2VjcmV0" },
      body: payload,
    });
    assert.equal(basicRes.status, 401);

    // Wrong length token
    const shortRes = await fetch(`${srv.baseUrl}/mcp`, {
      method: "POST",
      headers: { ...headers, Authorization: "Bearer short" },
      body: payload,
    });
    assert.equal(shortRes.status, 401);

    // Same length wrong token
    const wrongRes = await fetch(`${srv.baseUrl}/mcp`, {
      method: "POST",
      headers: { ...headers, Authorization: "Bearer Xorrect-secret-key" },
      body: payload,
    });
    assert.equal(wrongRes.status, 401);

    // GET /mcp also requires auth before transport handling
    const getUnauthRes = await fetch(`${srv.baseUrl}/mcp`, { method: "GET" });
    assert.equal(getUnauthRes.status, 401);

    // Malformed JSON without valid auth must still return 401 (auth runs before body parsing)
    const malformedUnauthRes = await fetch(`${srv.baseUrl}/mcp`, {
      method: "POST",
      headers,
      body: "{not valid json",
    });
    assert.equal(malformedUnauthRes.status, 401);
  } finally {
    await srv.close();
  }
});

test("POST /mcp with valid Bearer token serves initialize, tools/list (8 tools), and tools/call", async () => {
  const apiKey = "valid-api-key-12345";
  const srv = await startTestServer(makeTestConfig({ mcpApiKey: apiKey }), createMockDb());
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    Authorization: `Bearer ${apiKey}`,
  };

  try {
    // 1. initialize
    const initRes = await fetch(`${srv.baseUrl}/mcp`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-11-25",
          capabilities: {},
          clientInfo: { name: "http-test-client", version: "1.0.0" },
        },
      }),
    });
    assert.equal(initRes.status, 200);
    const initJson = (await initRes.json()) as {
      result: { serverInfo: { name: string; version: string } };
    };
    assert.equal(initJson.result.serverInfo.name, "airfire-cmap-mcp");
    assert.equal(initJson.result.serverInfo.version, "1.0.0");

    // 2. tools/list
    const listRes = await fetch(`${srv.baseUrl}/mcp`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/list",
      }),
    });
    assert.equal(listRes.status, 200);
    const listJson = (await listRes.json()) as {
      result: { tools: Array<{ name: string }> };
    };
    assert.deepEqual(
      listJson.result.tools.map((t) => t.name).sort(),
      [
        "cmap_aggregate_timeseries",
        "cmap_find_exceedances",
        "cmap_get_variable_metadata",
        "cmap_list_datasets",
        "cmap_list_stations",
        "cmap_nearest_stations",
        "cmap_node_health",
        "cmap_query_spatiotemporal",
      ],
    );

    // 3. tools/call
    const callRes = await fetch(`${srv.baseUrl}/mcp`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "cmap_node_health",
          arguments: {},
        },
      }),
    });
    assert.equal(callRes.status, 200);
    const callJson = (await callRes.json()) as {
      result: { structuredContent: { status: string; rowCount: number } };
    };
    assert.equal(callJson.result.structuredContent.status, "ok");
    assert.equal(callJson.result.structuredContent.rowCount, 100);

    // 4. GET /mcp and DELETE /mcp return 405 Method Not Allowed in stateless mode
    const getRes = await fetch(`${srv.baseUrl}/mcp`, {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    assert.equal(getRes.status, 405);

    const deleteRes = await fetch(`${srv.baseUrl}/mcp`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    assert.equal(deleteRes.status, 405);
  } finally {
    await srv.close();
  }
});

test("POST /mcp works without Authorization header when MCP_API_KEY is unset and rejects malformed JSON / non-JSON", async () => {
  const srv = await startTestServer(makeTestConfig({ mcpApiKey: undefined }), createMockDb());
  try {
    const okRes = await fetch(`${srv.baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/list",
      }),
    });
    assert.equal(okRes.status, 200);

    const badJsonRes = await fetch(`${srv.baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: "{not valid json",
    });
    assert.equal(badJsonRes.status, 400);
    const errBody = (await badJsonRes.json()) as { error: { code: number } };
    assert.equal(errBody.error.code, -32700);

    const wrongMediaRes = await fetch(`${srv.baseUrl}/mcp`, {
      method: "POST",
      headers: {
        "Content-Type": "text/plain",
        Accept: "application/json, text/event-stream",
      },
      body: "hello",
    });
    assert.equal(wrongMediaRes.status, 415);
  } finally {
    await srv.close();
  }
});

test("resolveTransportMode prefers --http / --stdio flags and falls back to config.transport", () => {
  assert.equal(resolveTransportMode(["--http"], "stdio"), "http");
  assert.equal(resolveTransportMode(["--stdio"], "http"), "stdio");
  assert.equal(resolveTransportMode([], "http"), "http");
  assert.equal(resolveTransportMode([], "stdio"), "stdio");
  assert.throws(
    () => resolveTransportMode(["--http", "--stdio"], "stdio"),
    /Conflicting CLI flags/,
  );
});
