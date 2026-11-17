import test from "node:test";
import assert from "node:assert/strict";
import type { DbClient, SqlParamValue } from "../../src/db/client.js";
import {
  getVariableMetadata,
  listDatasets,
  listStations,
} from "../../src/services/catalogService.js";

interface QueryCall {
  sql: string;
  params: Record<string, SqlParamValue> | undefined;
}

function createMockDb(
  handler: (sql: string, params?: Record<string, SqlParamValue>) => unknown[],
): { db: DbClient; calls: QueryCall[] } {
  const calls: QueryCall[] = [];
  const db: DbClient = {
    async query<T = Record<string, unknown>>(
      sql: string,
      params?: Record<string, SqlParamValue>,
    ) {
      calls.push({ sql, params });
      return { recordset: handler(sql, params) as T[] };
    },
    async close() {},
  };
  return { db, calls };
}

test("listDatasets queries tblDatasets + tblDataset_Stats with default limit 50 and parses JSON_stats", async () => {
  const { db, calls } = createMockDb((sql) => {
    if (/SELECT\s+COUNT\(\*\)/i.test(sql)) {
      return [{ total: 1 }];
    }
    return [
      {
        datasetId: 1,
        datasetName: "tblAirNow",
        longName: "AirNow Hourly Ambient PM2.5 Concentration",
        dataSource: "US EPA AirNow API",
        distributor: "US EPA, AirNow",
        description: "Hourly PM2.5 observations",
        climatology: false,
        releaseDate: "2026-01-02",
        version: "1.0",
        jsonStats: JSON.stringify({
          time: { min: "2022-01-01T00:00:00Z", max: "2026-01-02T00:00:00Z", count: 42086015 },
          lat: { min: 17.26, max: 70.13, count: 42086015 },
          lon: { min: -161.79, max: -60.17 },
          depth: { min: 0, max: 0 },
          pm25: {
            count: 42086015,
            mean: 8.4,
            std: 12.1,
            min: 0,
            "25%": 3.5,
            "50%": 6.1,
            "75%": 10.2,
            max: 985.0,
          },
        }),
      },
    ];
  });

  const result = await listDatasets(db);

  assert.equal(calls.length, 2);
  for (const call of calls) {
    assert.ok(call.params !== undefined);
    for (const [k, v] of Object.entries(call.params)) {
      assert.notEqual(v, undefined, `SQL param ${k} must not be undefined`);
    }
    assert.equal(call.params.searchPattern, null);
  }
  assert.equal(calls[1]?.params?.limit, 50);
  assert.equal(calls[1]?.params?.offset, 0);
  assert.match(calls[1]?.sql ?? "", /FROM \[dbo\]\.\[tblDatasets\]/i);
  assert.match(calls[1]?.sql ?? "", /LEFT JOIN \[dbo\]\.\[tblDataset_Stats\]/i);

  assert.equal(result.pagination.limit, 50);
  assert.equal(result.pagination.offset, 0);
  assert.equal(result.pagination.total, 1);
  assert.equal(result.pagination.hasMore, false);
  assert.equal(result.datasets.length, 1);
  assert.equal(result.datasets[0]?.datasetName, "tblAirNow");
  assert.deepEqual(result.datasets[0]?.temporalBounds, {
    min: "2022-01-01T00:00:00Z",
    max: "2026-01-02T00:00:00Z",
  });
  assert.deepEqual(result.datasets[0]?.spatialBounds, {
    latMin: 17.26,
    latMax: 70.13,
    lonMin: -161.79,
    lonMax: -60.17,
    depthMin: 0,
    depthMax: 0,
  });
  assert.equal(result.datasets[0]?.rowCount, 42086015);
  assert.equal(result.datasets[0]?.statsSummary?.pm25?.mean, 8.4);
  assert.equal(result.datasets[0]?.statsSummary?.pm25?.p50, 6.1);
});

test("listDatasets applies escaped LIKE search filter, clamps pagination, and handles invalid JSON_stats", async () => {
  const { db, calls } = createMockDb((sql) => {
    if (/SELECT\s+COUNT\(\*\)/i.test(sql)) {
      return [{ total: 1500 }];
    }
    return [
      {
        datasetId: 2,
        datasetName: "tblCustom",
        longName: null,
        dataSource: null,
        distributor: null,
        description: null,
        climatology: null,
        releaseDate: null,
        version: null,
        jsonStats: "{not-valid-json",
      },
    ];
  });

  const result = await listDatasets(db, {
    search: "  100%_pm[25]  ",
    limit: 5000,
    offset: -10,
  });

  assert.equal(calls[0]?.params?.searchPattern, "%100\\%\\_pm\\[25]%");
  assert.equal(calls[1]?.params?.searchPattern, "%100\\%\\_pm\\[25]%");
  assert.equal(calls[1]?.params?.limit, 1000);
  assert.equal(calls[1]?.params?.offset, 0);
  assert.equal(result.pagination.total, 1500);
  assert.equal(result.pagination.limit, 1000);
  assert.equal(result.pagination.offset, 0);
  assert.equal(result.pagination.hasMore, true);
  assert.equal(result.pagination.nextOffset, 1);
  assert.equal(result.datasets[0]?.temporalBounds, null);
  assert.equal(result.datasets[0]?.spatialBounds, null);
  assert.equal(result.datasets[0]?.statsSummary, null);
});

test("getVariableMetadata validates via allowlist and joins CMAP reference tables", async () => {
  const { db, calls } = createMockDb((sql) => {
    if (/SELECT TOP 1/i.test(sql)) {
      return [{ Dataset_Name: "tblAirNow", Table_Name: "tblAirNow", Short_Name: "pm25" }];
    }
    return [
      {
        variableId: 10,
        datasetName: "tblAirNow",
        datasetLongName: "AirNow Hourly PM2.5",
        tableName: "tblAirNow",
        shortName: "pm25",
        longName: "Ambient PM2.5 Concentration",
        unit: "UG/M3",
        sensor: "In-Situ",
        make: "Observation",
        temporalResolution: "Hourly",
        spatialResolution: "Irregular",
        studyDomain: "Atmosphere",
        processStage: "Reprocessed data",
        temporalCoverageBegin: "2022-01-01",
        temporalCoverageEnd: "2026-01-02",
        latCoverageBegin: "17.26",
        latCoverageEnd: "70.13",
        lonCoverageBegin: "-161.79",
        lonCoverageEnd: "-60.17",
        gridMapping: null,
        keywords: "pm25, airnow, smoke",
        comment: null,
        visualize: 1,
        hasDepth: false,
      },
    ];
  });

  const result = await getVariableMetadata(db, { datasetName: "tblAirNow" });

  assert.equal(calls.length, 2);
  assert.match(calls[0]?.sql ?? "", /SELECT TOP 1/i);
  assert.equal(calls[1]?.params?.datasetName, "tblAirNow");
  assert.equal(calls[1]?.params?.variableShortName, null);
  assert.match(calls[1]?.sql ?? "", /tblSensors/i);
  assert.match(calls[1]?.sql ?? "", /tblMakes/i);
  assert.match(calls[1]?.sql ?? "", /tblTemporal_Resolutions/i);
  assert.match(calls[1]?.sql ?? "", /tblSpatial_Resolutions/i);
  assert.match(calls[1]?.sql ?? "", /tblStudy_Domains/i);

  assert.equal(result.datasetName, "tblAirNow");
  assert.equal(result.tableName, "tblAirNow");
  assert.equal(result.variables.length, 1);
  assert.equal(result.variables[0]?.shortName, "pm25");
  assert.equal(result.variables[0]?.sensor, "In-Situ");
  assert.equal(result.variables[0]?.visualize, true);
});

test("getVariableMetadata rejects unregistered dataset or variable via allowlist", async () => {
  const { db } = createMockDb(() => []);
  await assert.rejects(
    () => getVariableMetadata(db, { datasetName: "tblBogus; DROP TABLE tblAirNow" }),
    /not registered/i,
  );
});

test("listStations defaults to tblAirNow, uses deviceDeploymentID when present, and filters bounding box", async () => {
  const { db, calls } = createMockDb((sql) => {
    if (/SELECT TOP 1/i.test(sql)) {
      return [{ Dataset_Name: "tblAirNow", Table_Name: "tblAirNow", Short_Name: "pm25" }];
    }
    if (/INFORMATION_SCHEMA\]?\.\[?COLUMNS/i.test(sql)) {
      return [
        { COLUMN_NAME: "time" },
        { COLUMN_NAME: "lat" },
        { COLUMN_NAME: "lon" },
        { COLUMN_NAME: "deviceDeploymentID" },
      ];
    }
    if (/SELECT\s+COUNT\(\*\)/i.test(sql)) {
      return [{ total: 2 }];
    }
    return [
      {
        lat: 47.6062,
        lon: -122.3321,
        deviceDeploymentId: "abc_123",
        observationCount: 8760,
        minTime: new Date("2025-01-01T00:00:00.000Z"),
        maxTime: new Date("2025-12-31T23:00:00.000Z"),
      },
    ];
  });

  const result = await listStations(db, {
    latMin: 45,
    latMax: 49,
    lonMin: -125,
    lonMax: -116,
    limit: 2000,
    offset: 1,
  });

  assert.equal(calls.length, 4);
  assert.equal(result.datasetName, "tblAirNow");
  assert.equal(result.tableName, "tblAirNow");
  assert.equal(result.hasDeviceDeploymentId, true);
  assert.equal(result.pagination.limit, 1000);
  assert.equal(result.pagination.offset, 1);
  assert.equal(result.pagination.total, 2);
  assert.equal(result.pagination.hasMore, false);
  assert.equal(result.stations.length, 1);
  assert.equal(result.stations[0]?.deviceDeploymentId, "abc_123");
  assert.equal(result.stations[0]?.minTime, "2025-01-01T00:00:00.000Z");
  assert.equal(result.stations[0]?.maxTime, "2025-12-31T23:00:00.000Z");

  const dataCall = calls[3];
  assert.match(dataCall?.sql ?? "", /GROUP BY \[lat\], \[lon\], \[deviceDeploymentID\]/i);
  assert.equal(dataCall?.params?.latMin, 45);
  assert.equal(dataCall?.params?.latMax, 49);
  assert.equal(dataCall?.params?.lonMin, -125);
  assert.equal(dataCall?.params?.lonMax, -116);
});

test("listStations handles CMAP datasets without deviceDeploymentID cleanly and defaults pagination to 100", async () => {
  const { db, calls } = createMockDb((sql) => {
    if (/SELECT TOP 1/i.test(sql)) {
      return [{ Dataset_Name: "tblSeaFlow", Table_Name: "tblSeaFlow", Short_Name: "prochloro" }];
    }
    if (/INFORMATION_SCHEMA\]?\.\[?COLUMNS/i.test(sql)) {
      return [{ COLUMN_NAME: "time" }, { COLUMN_NAME: "lat" }, { COLUMN_NAME: "lon" }];
    }
    if (/SELECT\s+COUNT\(\*\)/i.test(sql)) {
      return [{ total: 1 }];
    }
    return [
      {
        lat: 22.75,
        lon: -158.0,
        deviceDeploymentId: null,
        observationCount: 42,
        minTime: "2020-05-01T00:00:00Z",
        maxTime: "2020-05-10T00:00:00Z",
      },
    ];
  });

  const result = await listStations(db, { datasetName: "tblSeaFlow" });

  assert.equal(result.hasDeviceDeploymentId, false);
  assert.equal(result.pagination.limit, 100);
  assert.equal(result.stations[0]?.deviceDeploymentId, null);
  assert.doesNotMatch(calls[3]?.sql ?? "", /GROUP BY.*deviceDeploymentID/i);
  assert.equal(calls[3]?.params?.latMin, null);
  assert.equal(calls[3]?.params?.latMax, null);
  assert.equal(calls[3]?.params?.lonMin, null);
  assert.equal(calls[3]?.params?.lonMax, null);
});

test("listStations rejects inverted bounding box coordinates", async () => {
  const { db } = createMockDb(() => []);
  await assert.rejects(
    () => listStations(db, { latMin: 50, latMax: 40 }),
    /latMin.*latMax/i,
  );
  await assert.rejects(
    () => listStations(db, { lonMin: -100, lonMax: -120 }),
    /lonMin.*lonMax/i,
  );
});

test("getVariableMetadata filters by validated variableShortName when provided", async () => {
  const { db, calls } = createMockDb((sql) => {
    if (/SELECT TOP 1/i.test(sql)) {
      return [{ Dataset_Name: "AirNow_Dataset", Table_Name: "tblAirNow", Short_Name: "pm25" }];
    }
    return [
      {
        variableId: 10,
        datasetName: "AirNow_Dataset",
        datasetLongName: "AirNow Hourly PM2.5",
        tableName: "tblAirNow",
        shortName: "pm25",
        longName: "Ambient PM2.5 Concentration",
        unit: "UG/M3",
        sensor: "In-Situ",
        make: "Observation",
        temporalResolution: "Hourly",
        spatialResolution: "Irregular",
        studyDomain: "Atmosphere",
        processStage: null,
        temporalCoverageBegin: null,
        temporalCoverageEnd: null,
        latCoverageBegin: null,
        latCoverageEnd: null,
        lonCoverageBegin: null,
        lonCoverageEnd: null,
        gridMapping: null,
        keywords: null,
        comment: null,
        visualize: 0,
        hasDepth: null,
      },
    ];
  });

  const result = await getVariableMetadata(db, {
    datasetName: "AirNow_Dataset",
    variableShortName: "pm25",
  });

  assert.equal(calls[0]?.params?.variable, "pm25");
  assert.equal(calls[1]?.params?.variableShortName, "pm25");
  assert.equal(result.tableName, "tblAirNow");
  assert.equal(result.variables[0]?.visualize, false);
});

test("listStations throws actionable error if table lacks standard time/lat/lon columns", async () => {
  const { db } = createMockDb((sql) => {
    if (/SELECT TOP 1/i.test(sql)) {
      return [{ Dataset_Name: "tblMetaOnly", Table_Name: "tblMetaOnly", Short_Name: "x" }];
    }
    if (/INFORMATION_SCHEMA\]?\.\[?COLUMNS/i.test(sql)) {
      return [{ COLUMN_NAME: "time" }];
    }
    return [];
  });

  await assert.rejects(
    () => listStations(db, { datasetName: "tblMetaOnly" }),
    /does not expose standard CMAP \[time\], \[lat\], and \[lon\]/i,
  );
});

test("listDatasets and getVariableMetadata preserve Date and numeric metadata column values", async () => {
  const { db: dsDb } = createMockDb((sql) => {
    if (/SELECT\s+COUNT\(\*\)/i.test(sql)) {
      return [{ total: 1 }];
    }
    return [
      {
        datasetId: 3,
        datasetName: "tblTyped",
        longName: "Typed Dataset",
        dataSource: "EPA",
        distributor: "EPA",
        description: "Desc",
        climatology: 0,
        releaseDate: new Date("2026-03-15T00:00:00.000Z"),
        version: 2.1,
        jsonStats: null,
      },
    ];
  });

  const dsRes = await listDatasets(dsDb);
  assert.equal(dsRes.datasets[0]?.releaseDate, "2026-03-15T00:00:00.000Z");
  assert.equal(dsRes.datasets[0]?.version, "2.1");

  const { db: varDb, calls: varCalls } = createMockDb((sql) => {
    if (/SELECT TOP 1/i.test(sql)) {
      return [{ Dataset_Name: "tblTyped", Table_Name: "tblTyped", Short_Name: "pm25" }];
    }
    return [
      {
        variableId: 4,
        datasetName: "tblTyped",
        datasetLongName: "Typed Dataset",
        tableName: "tblTyped",
        shortName: "pm25",
        longName: "PM2.5",
        unit: "UG/M3",
        sensor: "In-Situ",
        make: "Observation",
        temporalResolution: "Hourly",
        spatialResolution: "Irregular",
        studyDomain: "Atmosphere",
        processStage: null,
        temporalCoverageBegin: new Date("2022-01-01T00:00:00.000Z"),
        temporalCoverageEnd: new Date("2026-01-02T00:00:00.000Z"),
        latCoverageBegin: 17.26,
        latCoverageEnd: 70.13,
        lonCoverageBegin: -161.79,
        lonCoverageEnd: -60.17,
        gridMapping: null,
        keywords: null,
        comment: null,
        visualize: 1,
        hasDepth: 0,
      },
    ];
  });

  const varRes = await getVariableMetadata(varDb, {
    datasetName: "  tblTyped  ",
    variableShortName: "  pm25  ",
  });
  assert.equal(varCalls[1]?.params?.datasetName, "tblTyped");
  assert.equal(varCalls[1]?.params?.variableShortName, "pm25");
  assert.equal(varRes.datasetName, "tblTyped");
  assert.equal(varRes.variables[0]?.temporalCoverageBegin, "2022-01-01T00:00:00.000Z");
  assert.equal(varRes.variables[0]?.temporalCoverageEnd, "2026-01-02T00:00:00.000Z");
  assert.equal(varRes.variables[0]?.latCoverageBegin, "17.26");
  assert.equal(varRes.variables[0]?.latCoverageEnd, "70.13");
  assert.equal(varRes.variables[0]?.lonCoverageBegin, "-161.79");
  assert.equal(varRes.variables[0]?.lonCoverageEnd, "-60.17");
});

test("listStations enforces non-null lat/lon in SQL and excludes null coordinates without coercing to (0, 0)", async () => {
  const { db, calls } = createMockDb((sql) => {
    if (/SELECT TOP 1/i.test(sql)) {
      return [{ Dataset_Name: "tblAirNow", Table_Name: "tblAirNow", Short_Name: "pm25" }];
    }
    if (/INFORMATION_SCHEMA\]?\.\[?COLUMNS/i.test(sql)) {
      return [{ COLUMN_NAME: "time" }, { COLUMN_NAME: "lat" }, { COLUMN_NAME: "lon" }];
    }
    if (/SELECT\s+COUNT\(\*\)/i.test(sql)) {
      return [{ total: 1 }];
    }
    return [
      {
        lat: null,
        lon: null,
        deviceDeploymentId: null,
        observationCount: 5,
        minTime: null,
        maxTime: null,
      },
      {
        lat: 47.6,
        lon: -122.3,
        deviceDeploymentId: null,
        observationCount: 10,
        minTime: "2025-01-01T00:00:00Z",
        maxTime: "2025-01-02T00:00:00Z",
      },
    ];
  });

  const result = await listStations(db);
  assert.match(calls[2]?.sql ?? "", /\[lat\] IS NOT NULL\s+AND \[lon\] IS NOT NULL/i);
  assert.match(calls[3]?.sql ?? "", /\[lat\] IS NOT NULL\s+AND \[lon\] IS NOT NULL/i);
  assert.equal(result.stations.length, 1);
  assert.equal(result.stations[0]?.lat, 47.6);
  assert.equal(result.stations[0]?.lon, -122.3);
});

test("listStations rejects explicitly passed whitespace-only datasetName instead of falling back", async () => {
  const { db, calls } = createMockDb(() => []);

  for (const blank of ["", "   "]) {
    await assert.rejects(
      () => listStations(db, { datasetName: blank }),
      /Invalid datasetName/i,
    );
  }

  assert.equal(calls.length, 0);
});
