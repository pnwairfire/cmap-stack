import test from "node:test";
import assert from "node:assert/strict";
import type { DbClient, SqlParamValue } from "../../src/db/client.js";
import {
  aggregateTimeseries,
  findExceedances,
  getNodeHealth,
} from "../../src/services/analyticsService.js";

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

function assertNoUndefinedParams(calls: QueryCall[]): void {
  for (const call of calls) {
    if (call.params !== undefined) {
      for (const [key, val] of Object.entries(call.params)) {
        assert.notEqual(val, undefined, `SQL param @${key} must not be undefined`);
      }
    }
  }
}

test("aggregateTimeseries supports hourly, daily, monthly, and overall bucketing with server-side stats", async () => {
  for (const [granularity, expectedPeriod, expectedSqlPattern] of [
    ["hourly", "2025-08-01T14:00:00.000Z", /DATEADD\(hour,\s*DATEDIFF\(hour,\s*0,\s*\[time\]\),\s*0\)/i],
    ["daily", "2025-08-01", /DATEADD\(day,\s*DATEDIFF\(day,\s*0,\s*\[time\]\),\s*0\)/i],
    ["monthly", "2025-08", /DATEADD\(month,\s*DATEDIFF\(month,\s*0,\s*\[time\]\),\s*0\)/i],
    ["overall", "overall", /HAVING\s+COUNT\(/i],
  ] as const) {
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
          { COLUMN_NAME: "pm25" },
        ];
      }
      if (/SELECT\s+COUNT\(\*\)\s+AS\s+\[total\]/i.test(sql) || /CASE\s+WHEN\s+COUNT/i.test(sql)) {
        return [{ total: 1 }];
      }
      return [
        {
          periodStart: new Date("2025-08-01T14:00:00.000Z"),
          minTime: new Date("2025-08-01T14:00:00.000Z"),
          maxTime: new Date("2025-08-01T14:59:00.000Z"),
          min: 5.2,
          max: 48.9,
          mean: 19.4,
          stddev: granularity === "overall" ? null : 11.3,
          count: granularity === "overall" ? 1 : 24,
        },
      ];
    });

    const result = await aggregateTimeseries(db, {
      datasetName: "tblAirNow",
      variable: "pm25",
      startTime: "2025-08-01T00:00:00Z",
      endTime: "2025-08-31T23:59:59Z",
      granularity,
    });

    assertNoUndefinedParams(calls);
    const dataCall = calls[calls.length - 1]!;
    assert.match(dataCall.sql, expectedSqlPattern);
    assert.match(dataCall.sql, /MIN\(CAST\(\[pm25\] AS float\)\)\s+AS\s+\[min\]/i);
    assert.match(dataCall.sql, /MAX\(CAST\(\[pm25\] AS float\)\)\s+AS\s+\[max\]/i);
    assert.match(dataCall.sql, /AVG\(CAST\(\[pm25\] AS float\)\)\s+AS\s+\[mean\]/i);
    assert.match(dataCall.sql, /STDEV\(CAST\(\[pm25\] AS float\)\)\s+AS\s+\[stddev\]/i);
    assert.match(dataCall.sql, /COUNT\(CAST\(\[pm25\] AS float\)\)\s+AS\s+\[count\]/i);
    assert.match(dataCall.sql, /OFFSET @offset ROWS\s+FETCH NEXT @limit ROWS ONLY/i);

    assert.equal(dataCall.params?.latMin, null);
    assert.equal(dataCall.params?.latMax, null);
    assert.equal(dataCall.params?.lonMin, null);
    assert.equal(dataCall.params?.lonMax, null);
    assert.equal(dataCall.params?.deviceDeploymentId, null);
    assert.equal(dataCall.params?.limit, 100);
    assert.equal(dataCall.params?.offset, 0);

    assert.equal(result.granularity, granularity);
    assert.equal(result.buckets.length, 1);
    assert.equal(result.buckets[0]?.period, expectedPeriod);
    assert.equal(result.buckets[0]?.min, 5.2);
    assert.equal(result.buckets[0]?.max, 48.9);
    assert.equal(result.buckets[0]?.mean, 19.4);
    assert.equal(result.buckets[0]?.stddev, granularity === "overall" ? null : 11.3);
    assert.equal(result.buckets[0]?.count, granularity === "overall" ? 1 : 24);
  }
});

test("aggregateTimeseries clamps pagination, passes bbox/deviceDeploymentID, and validates inputs", async () => {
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
        { COLUMN_NAME: "pm25" },
      ];
    }
    if (/SELECT\s+COUNT\(\*\)/i.test(sql)) {
      return [{ total: 150 }];
    }
    return [
      {
        periodStart: new Date("2025-08-01T00:00:00.000Z"),
        minTime: new Date("2025-08-01T00:00:00.000Z"),
        maxTime: new Date("2025-08-01T23:00:00.000Z"),
        min: 10,
        max: 20,
        mean: 15,
        stddev: 3.5,
        count: 24,
      },
    ];
  });

  const result = await aggregateTimeseries(db, {
    datasetName: "tblAirNow",
    variable: "pm25",
    startTime: "2025-08-01T00:00:00Z",
    endTime: "2025-08-31T23:59:59Z",
    latMin: 45,
    latMax: 49,
    lonMin: -125,
    lonMax: -116,
    deviceDeploymentID: "sea_01",
    limit: 5000,
    offset: 10,
  });

  assertNoUndefinedParams(calls);
  const dataCall = calls[3]!;
  assert.equal(dataCall.params?.limit, 1000);
  assert.equal(dataCall.params?.offset, 10);
  assert.equal(dataCall.params?.deviceDeploymentId, "sea_01");
  assert.equal(result.granularity, "daily");
  assert.equal(result.pagination.total, 150);
  assert.equal(result.pagination.hasMore, true);
  assert.equal(result.pagination.nextOffset, 11);

  await assert.rejects(
    () =>
      aggregateTimeseries(db, {
        datasetName: "tblAirNow",
        variable: "pm25",
        startTime: "2025-08-10T00:00:00Z",
        endTime: "2025-08-01T00:00:00Z",
      }),
    /startTime.*endTime/i,
  );

  await assert.rejects(
    () =>
      aggregateTimeseries(db, {
        datasetName: "tblAirNow",
        variable: "pm25",
        startTime: "2025-08-01T00:00:00Z",
        endTime: "2025-08-02T00:00:00Z",
        latMin: 50,
        latMax: 40,
      }),
    /latMin.*latMax/i,
  );
});

test("findExceedances defaults to tblAirNow pm25 >= 35.5, casts threshold to float, excludes NULLs, and supports peak/count ranking", async () => {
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
        { COLUMN_NAME: "pm25" },
      ];
    }
    if (/SELECT\s+COUNT\(\*\)\s+AS\s+\[total\]/i.test(sql)) {
      return [{ total: 2 }];
    }
    return [
      {
        lat: 47.4,
        lon: -120.3,
        deviceDeploymentId: "wenatchee_01",
        exceedanceCount: 48,
        peakValue: 185.2,
        meanValue: 78.4,
        firstExceedanceTime: new Date("2025-08-10T01:00:00.000Z"),
        lastExceedanceTime: new Date("2025-08-12T23:00:00.000Z"),
      },
      {
        lat: 47.6,
        lon: -122.3,
        deviceDeploymentId: "sea_01",
        exceedanceCount: 60,
        peakValue: 92.1,
        meanValue: 52.0,
        firstExceedanceTime: new Date("2025-08-09T05:00:00.000Z"),
        lastExceedanceTime: new Date("2025-08-13T18:00:00.000Z"),
      },
    ];
  });

  const defaultResult = await findExceedances(db, {
    startTime: "2025-08-01T00:00:00Z",
    endTime: "2025-08-31T23:59:59Z",
  });

  assertNoUndefinedParams(calls);
  const defaultDataCall = calls[3]!;
  assert.equal(defaultDataCall.params?.threshold, 35.5);
  assert.match(
    defaultDataCall.sql,
    /CAST\(\[pm25\] AS float\)\s*>=\s*CAST\(@threshold AS float\)/i,
  );
  assert.match(defaultDataCall.sql, /\[lat\] IS NOT NULL\s+AND \[lon\] IS NOT NULL/i);
  assert.match(defaultDataCall.sql, /\[pm25\] IS NOT NULL/i);
  assert.match(defaultDataCall.sql, /ORDER BY \[peakValue\] DESC,\s*\[exceedanceCount\] DESC/i);

  assert.equal(defaultResult.datasetName, "tblAirNow");
  assert.equal(defaultResult.variable, "pm25");
  assert.equal(defaultResult.threshold, 35.5);
  assert.equal(defaultResult.rankBy, "peak");
  assert.equal(defaultResult.exceedances.length, 2);
  assert.equal(defaultResult.exceedances[0]?.peakValue, 185.2);
  assert.equal(defaultResult.pagination.total, 2);

  // Also test integer threshold + rankBy: "count"
  const countCallsStart = calls.length;
  const countResult = await findExceedances(db, {
    startTime: "2025-08-01T00:00:00Z",
    endTime: "2025-08-31T23:59:59Z",
    threshold: 50,
    rankBy: "count",
    limit: 25,
    offset: 0,
  });
  const countDataCall = calls[countCallsStart + 3]!;
  assert.equal(countDataCall.params?.threshold, 50);
  assert.match(countDataCall.sql, /CAST\(@threshold AS float\)/i);
  assert.match(countDataCall.sql, /ORDER BY \[exceedanceCount\] DESC,\s*\[peakValue\] DESC/i);
  assert.equal(countResult.rankBy, "count");
  assert.equal(countResult.threshold, 50);
});

test("findExceedances handles datasets without deviceDeploymentID and rejects invalid threshold", async () => {
  const { db } = createMockDb((sql) => {
    if (/SELECT TOP 1/i.test(sql)) {
      return [{ Dataset_Name: "tblGrid", Table_Name: "tblGrid", Short_Name: "pm25" }];
    }
    if (/INFORMATION_SCHEMA\]?\.\[?COLUMNS/i.test(sql)) {
      return [
        { COLUMN_NAME: "time" },
        { COLUMN_NAME: "lat" },
        { COLUMN_NAME: "lon" },
        { COLUMN_NAME: "pm25" },
      ];
    }
    if (/SELECT\s+COUNT\(\*\)/i.test(sql)) {
      return [{ total: 0 }];
    }
    return [];
  });

  const res = await findExceedances(db, {
    datasetName: "tblGrid",
    variable: "pm25",
    startTime: "2025-08-01T00:00:00Z",
    endTime: "2025-08-02T00:00:00Z",
  });
  assert.equal(res.hasDeviceDeploymentId, false);
  assert.deepEqual(res.exceedances, []);
  assert.equal(res.pagination.total, 0);

  await assert.rejects(
    () =>
      findExceedances(db, {
        startTime: "2025-08-01T00:00:00Z",
        endTime: "2025-08-02T00:00:00Z",
        threshold: Number.NaN,
      }),
    /threshold/i,
  );
});

test("getNodeHealth runs EXEC dbo.uspCatalog, computes live bounds/counts, and returns annual observation breakdown", async () => {
  const { db, calls } = createMockDb((sql) => {
    if (/EXEC\s+\[?dbo\]?\.\[?uspCatalog\]?/i.test(sql)) {
      return [
        {
          Variable: "pm25",
          Table_Name: "tblAirNow",
          Long_Name: "Ambient PM2.5 Concentration",
          Unit: "UG/M3",
          Make: "Observation",
          Sensor: "In-Situ",
        },
        {
          Variable: "sst",
          Table_Name: "tblModis",
          Long_Name: "Sea Surface Temperature",
          Unit: "C",
          Make: "Observation",
          Sensor: "Satellite",
        },
      ];
    }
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
    if (/GROUP BY YEAR\(\[time\]\)/i.test(sql)) {
      return [
        { year: 2022, observationCount: "9640000" },
        { year: 2023, observationCount: "10200000" },
        { year: 2024, observationCount: "10710000" },
        { year: 2025, observationCount: "11536015" },
      ];
    }
    return [
      {
        rowCount: "42086015",
        distinctStations: 2020,
        minTime: new Date("2022-01-01T00:00:00.000Z"),
        maxTime: new Date("2026-01-02T00:00:00.000Z"),
        minLat: 17.26,
        maxLat: 70.13,
        minLon: -161.79,
        maxLon: -60.17,
      },
    ];
  });

  const health = await getNodeHealth(db);

  assert.ok(calls.some((c) => /EXEC\s+\[?dbo\]?\.\[?uspCatalog\]?/i.test(c.sql)));
  assert.ok(calls.some((c) => /COUNT\(DISTINCT \[deviceDeploymentID\]\)/i.test(c.sql)));
  assert.ok(calls.some((c) => /GROUP BY YEAR\(\[time\]\)/i.test(c.sql)));

  assert.equal(health.status, "ok");
  assert.equal(health.datasetName, "tblAirNow");
  assert.equal(health.tableName, "tblAirNow");
  assert.equal(health.hasDeviceDeploymentId, true);
  assert.equal(health.uspCatalogVerified, true);
  assert.equal(health.uspCatalogRowCount, 2);
  assert.equal(health.catalogEntries.length, 1);
  assert.equal(health.catalogEntries[0]?.variable, "pm25");
  assert.equal(health.catalogEntries[0]?.unit, "UG/M3");
  assert.equal(health.rowCount, 42086015);
  assert.equal(health.distinctStations, 2020);
  assert.deepEqual(health.temporalBounds, {
    min: "2022-01-01T00:00:00.000Z",
    max: "2026-01-02T00:00:00.000Z",
  });
  assert.deepEqual(health.spatialBounds, {
    latMin: 17.26,
    latMax: 70.13,
    lonMin: -161.79,
    lonMax: -60.17,
  });
  assert.deepEqual(health.annualCounts, [
    { year: 2022, observationCount: 9640000 },
    { year: 2023, observationCount: 10200000 },
    { year: 2024, observationCount: 10710000 },
    { year: 2025, observationCount: 11536015 },
  ]);
});

test("getNodeHealth falls back to distinct (lat, lon) station count when deviceDeploymentID is absent", async () => {
  const { db, calls } = createMockDb((sql) => {
    if (/EXEC\s+\[?dbo\]?\.\[?uspCatalog\]?/i.test(sql)) {
      return [
        {
          Variable: "temp",
          Table_Name: "tblSurface",
          Long_Name: "Temperature",
          Unit: "C",
          Make: "Observation",
          Sensor: "In-Situ",
        },
      ];
    }
    if (/SELECT TOP 1/i.test(sql)) {
      return [{ Dataset_Name: "tblSurface", Table_Name: "tblSurface", Short_Name: "temp" }];
    }
    if (/INFORMATION_SCHEMA\]?\.\[?COLUMNS/i.test(sql)) {
      return [{ COLUMN_NAME: "time" }, { COLUMN_NAME: "lat" }, { COLUMN_NAME: "lon" }];
    }
    if (/SELECT DISTINCT \[lat\], \[lon\]/i.test(sql)) {
      return [{ distinctStations: 14 }];
    }
    if (/GROUP BY YEAR\(\[time\]\)/i.test(sql)) {
      return [{ year: 2024, observationCount: 500 }];
    }
    return [
      {
        rowCount: 500,
        minTime: new Date("2024-01-01T00:00:00.000Z"),
        maxTime: new Date("2024-12-31T23:00:00.000Z"),
        minLat: 44.0,
        maxLat: 48.0,
        minLon: -124.0,
        maxLon: -118.0,
      },
    ];
  });

  const health = await getNodeHealth(db, { datasetName: "tblSurface" });

  assert.equal(health.hasDeviceDeploymentId, false);
  assert.equal(health.distinctStations, 14);
  assert.equal(health.rowCount, 500);
  assert.ok(calls.some((c) => /SELECT DISTINCT \[lat\], \[lon\]/i.test(c.sql)));
});

test("aggregateTimeseries, findExceedances, and getNodeHealth reject whitespace-only deviceDeploymentID, datasetName, and variable", async () => {
  const { db, calls } = createMockDb(() => []);

  for (const blank of ["", "   "]) {
    await assert.rejects(
      () =>
        aggregateTimeseries(db, {
          datasetName: "tblAirNow",
          variable: "pm25",
          startTime: "2025-08-01T00:00:00Z",
          endTime: "2025-08-02T00:00:00Z",
          deviceDeploymentID: blank,
        }),
      /Invalid deviceDeploymentID/i,
    );

    await assert.rejects(
      () =>
        findExceedances(db, {
          datasetName: blank,
          startTime: "2025-08-01T00:00:00Z",
          endTime: "2025-08-02T00:00:00Z",
        }),
      /Invalid datasetName/i,
    );

    await assert.rejects(
      () =>
        findExceedances(db, {
          variable: blank,
          startTime: "2025-08-01T00:00:00Z",
          endTime: "2025-08-02T00:00:00Z",
        }),
      /Invalid variable/i,
    );

    await assert.rejects(
      () => getNodeHealth(db, { datasetName: blank }),
      /Invalid datasetName/i,
    );
  }

  assert.equal(calls.length, 0);
});

test("getNodeHealth validates dataset allowlist before executing EXEC dbo.uspCatalog", async () => {
  const { db, calls } = createMockDb((sql) => {
    if (/SELECT TOP 1/i.test(sql)) {
      return [];
    }
    throw new Error(`Unexpected query executed after failed allowlist check: ${sql}`);
  });

  await assert.rejects(
    () => getNodeHealth(db, { datasetName: "tblBogus; DROP TABLE tblAirNow" }),
    /not registered/i,
  );

  assert.equal(calls.length, 1);
  assert.match(calls[0]!.sql, /SELECT TOP 1/i);
  assert.ok(!calls.some((c) => /uspCatalog/i.test(c.sql)));
});
