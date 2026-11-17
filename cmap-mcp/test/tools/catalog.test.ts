import test from "node:test";
import assert from "node:assert/strict";
import { InMemoryTransport, McpServer } from "@modelcontextprotocol/server";
import type { DbClient } from "../../src/db/client.js";
import { registerCatalogTools } from "../../src/tools/catalog.js";

function createTestHarness(db: DbClient) {
  const server = new McpServer({ name: "test-cmap", version: "1.0.0" });
  registerCatalogTools(server, db);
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

test("registerCatalogTools exposes read-only annotations and executes all 3 tools", async () => {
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
          ] as T[],
        };
      }
      if (/SELECT\s+COUNT\(\*\)/i.test(sql)) {
        return { recordset: [{ total: 1 }] as T[] };
      }
      if (/FROM \[dbo\]\.\[tblDatasets\]/i.test(sql)) {
        return {
          recordset: [
            {
              datasetId: 1,
              datasetName: "tblAirNow",
              longName: "AirNow PM2.5",
              dataSource: "EPA",
              distributor: "EPA",
              description: "Hourly PM2.5",
              climatology: false,
              releaseDate: "2026-01-02",
              version: "1.0",
              jsonStats: JSON.stringify({
                time: { min: "2022-01-01T00:00:00Z", max: "2026-01-02T00:00:00Z", count: 100 },
                lat: { min: 17.26, max: 70.13, count: 100 },
                lon: { min: -161.79, max: -60.17 },
                depth: { min: 0, max: 0 },
              }),
            },
          ] as T[],
        };
      }
      if (/FROM \[dbo\]\.\[tblVariables\]/i.test(sql)) {
        return {
          recordset: [
            {
              variableId: 1,
              datasetName: "tblAirNow",
              datasetLongName: "AirNow PM2.5",
              tableName: "tblAirNow",
              shortName: "pm25",
              longName: "Ambient PM2.5 Concentration",
              unit: "UG/M3",
              sensor: "In-Situ",
              make: "Observation",
              temporalResolution: "Hourly",
              spatialResolution: "Irregular",
              studyDomain: "Atmosphere",
              processStage: "Reprocessed",
              temporalCoverageBegin: "2022-01-01",
              temporalCoverageEnd: "2026-01-02",
              latCoverageBegin: "17.26",
              latCoverageEnd: "70.13",
              lonCoverageBegin: "-161.79",
              lonCoverageEnd: "-60.17",
              gridMapping: null,
              keywords: "pm25",
              comment: null,
              visualize: 1,
              hasDepth: false,
            },
          ] as T[],
        };
      }
      return {
        recordset: [
          {
            lat: 47.6,
            lon: -122.3,
            deviceDeploymentId: "station_1",
            observationCount: 100,
            minTime: "2025-01-01T00:00:00.000Z",
            maxTime: "2025-01-05T00:00:00.000Z",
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
      ["cmap_get_variable_metadata", "cmap_list_datasets", "cmap_list_stations"],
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

    const dsCall = await harness.sendRequest("tools/call", {
      name: "cmap_list_datasets",
      arguments: {},
    });
    const dsResult = dsCall.result as {
      content: Array<{ type: string; text: string }>;
      structuredContent: { datasets: Array<{ datasetName: string }> };
      isError?: boolean;
    };
    assert.notEqual(dsResult.isError, true);
    assert.match(dsResult.content[0]?.text ?? "", /tblAirNow/);
    assert.equal(dsResult.structuredContent.datasets[0]?.datasetName, "tblAirNow");

    const varCall = await harness.sendRequest("tools/call", {
      name: "cmap_get_variable_metadata",
      arguments: { datasetName: "tblAirNow", variableShortName: "pm25" },
    });
    const varResult = varCall.result as {
      content: Array<{ type: string; text: string }>;
      structuredContent: { variables: Array<{ shortName: string }> };
      isError?: boolean;
    };
    assert.notEqual(varResult.isError, true);
    assert.match(varResult.content[0]?.text ?? "", /pm25/);
    assert.equal(varResult.structuredContent.variables[0]?.shortName, "pm25");

    const stCall = await harness.sendRequest("tools/call", {
      name: "cmap_list_stations",
      arguments: {},
    });
    const stResult = stCall.result as {
      content: Array<{ type: string; text: string }>;
      structuredContent: { stations: Array<{ deviceDeploymentId: string | null }> };
      isError?: boolean;
    };
    assert.notEqual(stResult.isError, true);
    assert.match(stResult.content[0]?.text ?? "", /station_1/);
    assert.equal(stResult.structuredContent.stations[0]?.deviceDeploymentId, "station_1");
  } finally {
    await harness.close();
  }
});

test("registerCatalogTools wraps DB errors cleanly via formatMcpError", async () => {
  const failingDb: DbClient = {
    async query() {
      const err = new Error("RequestError: login failed for internal-rds.example");
      (err as unknown as Record<string, unknown>).code = "ELOGIN";
      throw err;
    },
    async close() {},
  };

  const harness = createTestHarness(failingDb);
  await harness.connect();

  try {
    const callResp = await harness.sendRequest("tools/call", {
      name: "cmap_list_datasets",
      arguments: {},
    });
    const result = callResp.result as {
      isError?: boolean;
      content: Array<{ type: string; text: string }>;
    };
    assert.equal(result.isError, true);
    assert.match(result.content[0]?.text ?? "", /authentication failed/i);
    assert.doesNotMatch(result.content[0]?.text ?? "", /internal-rds\.example/);
  } finally {
    await harness.close();
  }
});

test("registerCatalogTools rejects whitespace-only datasetName in cmap_list_stations at Zod schema validation", async () => {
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
      name: "cmap_list_stations",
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
