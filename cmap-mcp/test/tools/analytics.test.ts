import test from "node:test";
import assert from "node:assert/strict";
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server";
import type { DbClient } from "../../src/db/client.js";
import { registerAnalyticsTools } from "../../src/tools/analytics.js";

function createTestHarness(db: DbClient) {
  const server = new McpServer({ name: "test-cmap-analytics", version: "1.0.0" });
  registerAnalyticsTools(server, db);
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

test("registerAnalyticsTools exposes read-only annotations and executes both analytics tools", async () => {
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
            { COLUMN_NAME: "deviceDeploymentID" },
            { COLUMN_NAME: "pm25" },
          ] as T[],
        };
      }
      if (/SELECT\s+COUNT\(\*\)\s+AS\s+\[total\]/i.test(sql)) {
        return { recordset: [{ total: 1 }] as T[] };
      }
      if (/STDEV\(/i.test(sql)) {
        return {
          recordset: [
            {
              periodStart: "2025-08-01T00:00:00.000Z",
              minTime: "2025-08-01T00:00:00.000Z",
              maxTime: "2025-08-01T23:00:00.000Z",
              min: 4.1,
              max: 42.3,
              mean: 16.5,
              stddev: 8.9,
              count: 240,
            },
          ] as T[],
        };
      }
      return {
        recordset: [
          {
            lat: 47.4,
            lon: -120.3,
            deviceDeploymentId: "wenatchee_01",
            exceedanceCount: 15,
            peakValue: 142.8,
            meanValue: 68.4,
            firstExceedanceTime: "2025-08-10T01:00:00.000Z",
            lastExceedanceTime: "2025-08-11T05:00:00.000Z",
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
      ["cmap_aggregate_timeseries", "cmap_find_exceedances"],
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

    const aggResp = await harness.sendRequest("tools/call", {
      name: "cmap_aggregate_timeseries",
      arguments: {
        datasetName: "tblAirNow",
        variable: "pm25",
        startTime: "2025-08-01T00:00:00Z",
        endTime: "2025-08-02T00:00:00Z",
        granularity: "daily",
      },
    });
    const aggResult = aggResp.result as {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
      structuredContent: { buckets: Array<{ period: string; mean: number }> };
    };
    assert.notEqual(aggResult.isError, true);
    assert.match(aggResult.content[0]?.text ?? "", /2025-08-01/);
    assert.equal(aggResult.structuredContent.buckets[0]?.mean, 16.5);

    const excResp = await harness.sendRequest("tools/call", {
      name: "cmap_find_exceedances",
      arguments: {
        startTime: "2025-08-01T00:00:00Z",
        endTime: "2025-08-31T23:59:59Z",
      },
    });
    const excResult = excResp.result as {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
      structuredContent: {
        threshold: number;
        exceedances: Array<{ deviceDeploymentId: string; peakValue: number }>;
      };
    };
    assert.notEqual(excResult.isError, true);
    assert.match(excResult.content[0]?.text ?? "", /wenatchee_01/);
    assert.equal(excResult.structuredContent.threshold, 35.5);
    assert.equal(excResult.structuredContent.exceedances[0]?.peakValue, 142.8);
  } finally {
    await harness.close();
  }
});

test("registerAnalyticsTools wraps DB errors via formatMcpError", async () => {
  const failingDb: DbClient = {
    async query() {
      const err = new Error("RequestError: Execution Timeout Expired on secret-rds.internal");
      (err as unknown as Record<string, unknown>).code = "ETIMEOUT";
      throw err;
    },
    async close() {},
  };

  const harness = createTestHarness(failingDb);
  await harness.connect();

  try {
    const resp = await harness.sendRequest("tools/call", {
      name: "cmap_find_exceedances",
      arguments: {
        startTime: "2025-08-01T00:00:00Z",
        endTime: "2025-08-02T00:00:00Z",
      },
    });
    const result = resp.result as {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
    };
    assert.equal(result.isError, true);
    assert.match(result.content[0]?.text ?? "", /timed out/i);
    assert.doesNotMatch(result.content[0]?.text ?? "", /secret-rds\.internal/);
  } finally {
    await harness.close();
  }
});

test("registerAnalyticsTools rejects whitespace-only deviceDeploymentID and datasetName at Zod schema validation", async () => {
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
    const aggResp = await harness.sendRequest("tools/call", {
      name: "cmap_aggregate_timeseries",
      arguments: {
        datasetName: "tblAirNow",
        variable: "pm25",
        startTime: "2025-08-01T00:00:00Z",
        endTime: "2025-08-02T00:00:00Z",
        deviceDeploymentID: "   ",
      },
    });
    const aggErr = aggResp.error as { code?: number } | undefined;
    const aggRes = aggResp.result as { isError?: boolean } | undefined;
    assert.ok(aggErr !== undefined || aggRes?.isError === true, "Expected schema validation error for whitespace deviceDeploymentID");

    const excResp = await harness.sendRequest("tools/call", {
      name: "cmap_find_exceedances",
      arguments: {
        datasetName: "   ",
        startTime: "2025-08-01T00:00:00Z",
        endTime: "2025-08-02T00:00:00Z",
      },
    });
    const excErr = excResp.error as { code?: number } | undefined;
    const excRes = excResp.result as { isError?: boolean } | undefined;
    assert.ok(excErr !== undefined || excRes?.isError === true, "Expected schema validation error for whitespace datasetName");
    assert.equal(dbCalls, 0);
  } finally {
    await harness.close();
  }
});
