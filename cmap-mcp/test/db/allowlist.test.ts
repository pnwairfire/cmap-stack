import test from "node:test";
import assert from "node:assert/strict";
import { validateDatasetAndVariable } from "../../src/db/allowlist.js";

test("validateDatasetAndVariable rejects unregistered or injection-like names", async () => {
  const mockDb = {
    query: async () => ({ recordset: [{ Dataset_Name: "tblAirNow", Short_Name: "pm25" }] }),
    close: async () => {},
  };
  await assert.rejects(
    () => validateDatasetAndVariable(mockDb as any, "tblAirNow; DROP TABLE tblAirNow--", "pm25"),
    /not registered/i,
  );
  const ok = await validateDatasetAndVariable(mockDb as any, "tblAirNow", "pm25");
  assert.deepEqual(ok, { tableName: "tblAirNow", variableName: "pm25" });
});

test("validateDatasetAndVariable rejects empty datasetName or empty variable and mentions cmap_list_datasets", async () => {
  const mockDb = {
    query: async () => ({ recordset: [] }),
    close: async () => {},
  };
  await assert.rejects(
    () => validateDatasetAndVariable(mockDb as any, "", "pm25"),
    /cmap_list_datasets/i,
  );
  await assert.rejects(
    () => validateDatasetAndVariable(mockDb as any, "tblMissing"),
    /cmap_list_datasets/i,
  );
  await assert.rejects(
    () => validateDatasetAndVariable(mockDb as any, "tblAirNow", "   "),
    /not registered/i,
  );
});

test("validateDatasetAndVariable prefers Table_Name from tblVariables and rejects unsafe DB identifiers", async () => {
  const calls: Array<{ sql: string; params: Record<string, unknown> | undefined }> = [];
  const mockDb = {
    query: async (sql: string, params?: Record<string, unknown>) => {
      calls.push({ sql, params });
      return {
        recordset: [{ Dataset_Name: "AirNow_Dataset", Table_Name: "tblAirNow", Short_Name: "pm25" }],
      };
    },
    close: async () => {},
  };

  const res = await validateDatasetAndVariable(mockDb as any, "AirNow_Dataset", "pm25");
  assert.deepEqual(res, { tableName: "tblAirNow", variableName: "pm25" });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.params?.datasetName, "AirNow_Dataset");
  assert.equal(calls[0]?.params?.variable, "pm25");

  const datasetOnly = await validateDatasetAndVariable(mockDb as any, "AirNow_Dataset");
  assert.deepEqual(datasetOnly, { tableName: "tblAirNow" });

  const unsafeDb = {
    query: async () => ({
      recordset: [{ Dataset_Name: "bad;table", Table_Name: "bad;table", Short_Name: "pm25" }],
    }),
    close: async () => {},
  };
  await assert.rejects(
    () => validateDatasetAndVariable(unsafeDb as any, "bad;table", "pm25"),
    /not registered|invalid/i,
  );
});
