import test from "node:test";
import assert from "node:assert/strict";
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server";
import type { DbClient } from "../../src/db/client.js";
import { registerQueryTools } from "../../src/tools/query.js";

function createTestHarness(db: DbClient) {
  const server = new McpServer({ name: "test-cmap-query", version: "1.0.0" });
  registerQueryTools(server, db);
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

test("registerQueryTools exposes read-only annotations and executes both query tools", async () => {
  const mockDb: DbClient = {
    async query<T = Record<string, unknown>>(sql: string) {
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
            { COLUMN_NAME: "depth" },
            { COLUMN_NAME: "deviceDeploymentID" },
            { COLUMN_NAME: "pm25" },
          ] as T[],
        };
      }
      if (/SELECT\s+COUNT\(\*\)/i.test(sql)) {
        return { recordset: [{ total: 1 }] as T[] };
      }
      if (/ACOS\(/i.test(sql)) {
        return {
          recordset: [
            {
              lat: 47.6062,
              lon: -122.3321,
              deviceDeploymentId: "sea_01",
              distanceKm: 1.23,
              observationCount: 500,
              minTime: "2025-08-01T00:00:00.000Z",
              maxTime: "2025-08-31T23:00:00.000Z",
              totalMatching: 1,
            },
          ] as T[],
        };
      }
      return {
        recordset: [
          {
            time: "2025-08-01T00:00:00.000Z",
            lat: 47.6062,
            lon: -122.3321,
            depth: 0,
            deviceDeploymentId: "sea_01",
            value: 18.7,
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
      tools.map((t) => t.name).sort(),
      ["cmap_nearest_stations", "cmap_query_spatiotemporal"],
    );
    for (const tool of tools) {
      assert.deepEqual(tool.annotations, {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      });
      assert.ok(tool.outputSchema !== undefined);
    }

    const qCall = await harness.sendRequest("tools/call", {
      name: "cmap_query_spatiotemporal",
      arguments: {
        datasetName: "tblAirNow",
        variable: "pm25",
        startTime: "2025-08-01T00:00:00Z",
        endTime: "2025-08-02T00:00:00Z",
      },
    });
    const qResult = qCall.result as {
      content: Array<{ type: string; text: string }>;
      structuredContent: { rows: Array<{ value: number }> };
      isError?: boolean;
    };
    assert.notEqual(qResult.isError, true);
    assert.match(qResult.content[0]?.text ?? "", /18\.7/);
    assert.equal(qResult.structuredContent.rows[0]?.value, 18.7);

    const nCall = await harness.sendRequest("tools/call", {
      name: "cmap_nearest_stations",
      arguments: {
        lat: 47.6,
        lon: -122.3,
      },
    });
    const nResult = nCall.result as {
      content: Array<{ type: string; text: string }>;
      structuredContent: { stations: Array<{ distanceKm: number }>; total: number };
      isError?: boolean;
    };
    assert.notEqual(nResult.isError, true);
    assert.match(nResult.content[0]?.text ?? "", /sea_01/);
    assert.equal(nResult.structuredContent.total, 1);
    assert.equal(nResult.structuredContent.stations[0]?.distanceKm, 1.23);
  } finally {
    await harness.close();
  }
});

test("registerQueryTools returns empty list with total=0 when no nearest stations match", async () => {
  const emptyDb: DbClient = {
    async query<T = Record<string, unknown>>(sql: string) {
      if (/SELECT TOP 1/i.test(sql)) {
        return {
          recordset: [{ Dataset_Name: "tblAirNow", Table_Name: "tblAirNow", Short_Name: "pm25" }] as T[],
        };
      }
      if (/INFORMATION_SCHEMA\]?\.\[?COLUMNS/i.test(sql)) {
        return {
          recordset: [{ COLUMN_NAME: "time" }, { COLUMN_NAME: "lat" }, { COLUMN_NAME: "lon" }] as T[],
        };
      }
      return { recordset: [] as T[] };
    },
    async close() {},
  };

  const harness = createTestHarness(emptyDb);
  await harness.connect();

  try {
    const resp = await harness.sendRequest("tools/call", {
      name: "cmap_nearest_stations",
      arguments: { lat: 0, lon: 0, radiusKm: 0 },
    });
    const result = resp.result as {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
      structuredContent: { total: number; stations: unknown[] };
    };
    assert.notEqual(result.isError, true);
    assert.match(result.content[0]?.text ?? "", /No stations found within 0 km/i);
    assert.equal(result.structuredContent.total, 0);
    assert.deepEqual(result.structuredContent.stations, []);
  } finally {
    await harness.close();
  }
});

test("registerQueryTools wraps DB errors cleanly via formatMcpError", async () => {
  const failingDb: DbClient = {
    async query() {
      const err = new Error("RequestError: Execution Timeout Expired on internal-rds.example");
      (err as unknown as Record<string, unknown>).code = "ETIMEOUT";
      throw err;
    },
    async close() {},
  };

  const harness = createTestHarness(failingDb);
  await harness.connect();

  try {
    const callResp = await harness.sendRequest("tools/call", {
      name: "cmap_query_spatiotemporal",
      arguments: {
        datasetName: "tblAirNow",
        variable: "pm25",
        startTime: "2025-08-01T00:00:00Z",
        endTime: "2025-08-02T00:00:00Z",
      },
    });
    const result = callResp.result as {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
    };
    assert.equal(result.isError, true);
    assert.match(result.content[0]?.text ?? "", /timed out/i);
    assert.doesNotMatch(result.content[0]?.text ?? "", /internal-rds\.example/);
  } finally {
    await harness.close();
  }
});

test("registerQueryTools rejects whitespace-only deviceDeploymentID and datasetName at Zod schema validation", async () => {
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
    const qResp = await harness.sendRequest("tools/call", {
      name: "cmap_query_spatiotemporal",
      arguments: {
        datasetName: "tblAirNow",
        variable: "pm25",
        startTime: "2025-08-01T00:00:00Z",
        endTime: "2025-08-02T00:00:00Z",
        deviceDeploymentID: "   ",
      },
    });
    const qErr = qResp.error as { code?: number; message?: string } | undefined;
    const qRes = qResp.result as { isError?: boolean } | undefined;
    assert.ok(qErr !== undefined || qRes?.isError === true, "Expected schema validation error for whitespace deviceDeploymentID");

    const nResp = await harness.sendRequest("tools/call", {
      name: "cmap_nearest_stations",
      arguments: {
        lat: 47.6,
        lon: -122.3,
        datasetName: "   ",
      },
    });
    const nErr = nResp.error as { code?: number; message?: string } | undefined;
    const nRes = nResp.result as { isError?: boolean } | undefined;
    assert.ok(nErr !== undefined || nRes?.isError === true, "Expected schema validation error for whitespace datasetName");
    assert.equal(dbCalls, 0);
  } finally {
    await harness.close();
  }
});
