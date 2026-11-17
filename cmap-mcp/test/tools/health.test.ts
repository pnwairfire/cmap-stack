import test from "node:test";
import assert from "node:assert/strict";
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server";
import type { DbClient } from "../../src/db/client.js";
import { registerHealthTools } from "../../src/tools/health.js";

function createTestHarness(db: DbClient) {
  const server = new McpServer({ name: "test-cmap-health", version: "1.0.0" });
  registerHealthTools(server, db);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  let nextId = 1;
  const pending = new Map<number, (msg: Record<string, unknown>) => void>();

  clientTransport.onmessage = (msg) => {
    const record = msg as unknown as Record<string, unknown>;
    const id = record.id;
    if (typeof id === "number" && pending.has(id)) {
      const resolve = pending.get(id)!;
      pending.delete(id);
      resolve(record);
    }
  };

  async function sendRequest(method: string, params?: Record<string, unknown>) {
    const id = nextId++;
    const responsePromise = new Promise<Record<string, unknown>>((resolve) => {
      pending.set(id, resolve);
    });
    await clientTransport.send({
      jsonrpc: "2.0",
      id,
      method,
      ...(params !== undefined ? { params } : {}),
    });
    return responsePromise;
  }

  return {
    async connect() {
      await server.connect(serverTransport);
      await clientTransport.start();
      await sendRequest("initialize", {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "test-client", version: "1.0.0" },
      });
      await clientTransport.send({
        jsonrpc: "2.0",
        method: "notifications/initialized",
      });
    },
    sendRequest,
    async close() {
      await clientTransport.close();
      await server.close();
    },
  };
}

test("registerHealthTools exposes cmap_node_health with read-only annotations and CRESST output", async () => {
  const mockDb: DbClient = {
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
          recordset: [
            { year: 2024, observationCount: 10710000 },
            { year: 2025, observationCount: 11590000 },
          ] as T[],
        };
      }
      return {
        recordset: [
          {
            rowCount: 42086015,
            distinctStations: 2020,
            minTime: "2022-01-01T00:00:00.000Z",
            maxTime: "2026-01-02T00:00:00.000Z",
            minLat: 17.26,
            maxLat: 70.13,
            minLon: -161.79,
            maxLon: -60.17,
          },
        ] as T[],
      };
    },
    async close() {},
  };

  const harness = createTestHarness(mockDb);
  await harness.connect();

  try {
    const listResp = await harness.sendRequest("tools/list");
    const tools = (listResp.result as { tools: Array<Record<string, unknown>> }).tools;
    assert.deepEqual(
      tools.map((t) => t.name),
      ["cmap_node_health"],
    );
    assert.deepEqual(tools[0]?.annotations, {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    assert.ok(tools[0]?.outputSchema !== undefined);

    const callResp = await harness.sendRequest("tools/call", {
      name: "cmap_node_health",
      arguments: {},
    });
    const result = callResp.result as {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
      structuredContent: {
        status: string;
        rowCount: number;
        distinctStations: number;
        uspCatalogVerified: boolean;
        annualCounts: Array<{ year: number; observationCount: number }>;
      };
    };

    assert.notEqual(result.isError, true);
    assert.match(result.content[0]?.text ?? "", /42,086,015/);
    assert.match(result.content[0]?.text ?? "", /2,020/);
    assert.equal(result.structuredContent.status, "ok");
    assert.equal(result.structuredContent.rowCount, 42086015);
    assert.equal(result.structuredContent.distinctStations, 2020);
    assert.equal(result.structuredContent.uspCatalogVerified, true);
    assert.equal(result.structuredContent.annualCounts.length, 2);
  } finally {
    await harness.close();
  }
});

test("registerHealthTools wraps DB auth/connection errors via formatMcpError", async () => {
  const failingDb: DbClient = {
    async query() {
      const err = new Error("Login failed for user 'uw_cmap_reader'");
      (err as unknown as Record<string, unknown>).code = "ELOGIN";
      throw err;
    },
    async close() {},
  };

  const harness = createTestHarness(failingDb);
  await harness.connect();

  try {
    const resp = await harness.sendRequest("tools/call", {
      name: "cmap_node_health",
      arguments: {},
    });
    const result = resp.result as {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
    };
    assert.equal(result.isError, true);
    assert.match(result.content[0]?.text ?? "", /authentication failed/i);
  } finally {
    await harness.close();
  }
});

test("registerHealthTools rejects whitespace-only datasetName at Zod schema validation", async () => {
  let dbCalls = 0;
  const trackingDb: DbClient = {
    async query() {
      dbCalls++;
      return { recordset: [] };
    },
    async close() {},
  };

  const harness = createTestHarness(trackingDb);
  await harness.connect();

  try {
    const resp = await harness.sendRequest("tools/call", {
      name: "cmap_node_health",
      arguments: { datasetName: "   " },
    });
    const err = resp.error as { code?: number } | undefined;
    const res = resp.result as { isError?: boolean } | undefined;
    assert.ok(err !== undefined || res?.isError === true, "Expected schema validation error for whitespace datasetName");
    assert.equal(dbCalls, 0);
  } finally {
    await harness.close();
  }
});
