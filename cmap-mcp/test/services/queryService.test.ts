import test from "node:test";
import assert from "node:assert/strict";
import type { DbClient, SqlParamValue } from "../../src/db/client.js";
import {
  findNearestStations,
  querySpatiotemporal,
} from "../../src/services/queryService.js";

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

test("querySpatiotemporal validates allowlist, checks columns, uses OFFSET/FETCH NEXT, and computes hasMore", async () => {
  const { db, calls } = createMockDb((sql) => {
    if (/SELECT TOP 1/i.test(sql)) {
      return [{ Dataset_Name: "tblAirNow", Table_Name: "tblAirNow", Short_Name: "pm25" }];
    }
    if (/INFORMATION_SCHEMA\]?\.\[?COLUMNS/i.test(sql)) {
      return [
        { COLUMN_NAME: "time" },
        { COLUMN_NAME: "lat" },
        { COLUMN_NAME: "lon" },
        { COLUMN_NAME: "depth" },
        { COLUMN_NAME: "deviceDeploymentID" },
        { COLUMN_NAME: "pm25" },
      ];
    }
    if (/SELECT\s+COUNT\(\*\)/i.test(sql)) {
      return [{ total: 250 }];
    }
    return [
      {
        time: new Date("2025-08-01T12:00:00.000Z"),
        lat: 47.6062,
        lon: -122.3321,
        depth: 0,
        deviceDeploymentId: "station_seattle_01",
        value: 42.5,
      },
      {
        time: new Date("2025-08-01T13:00:00.000Z"),
        lat: 47.6062,
        lon: -122.3321,
        depth: 0,
        deviceDeploymentId: "station_seattle_01",
        value: 55.1,
      },
    ];
  });

  const result = await querySpatiotemporal(db, {
    datasetName: "tblAirNow",
    variable: "pm25",
    startTime: "2025-08-01T00:00:00Z",
    endTime: "2025-08-02T00:00:00Z",
    latMin: 45,
    latMax: 49,
    lonMin: -125,
    lonMax: -116,
    depthMin: 0,
    depthMax: 10,
    deviceDeploymentID: "station_seattle_01",
    limit: 5000,
    offset: -5,
  });

  assert.equal(calls.length, 4);
  const countCall = calls[2]!;
  const dataCall = calls[3]!;

  assert.match(countCall.sql, /FROM \[dbo\]\.\[tblAirNow\]/i);
  assert.match(countCall.sql, /\[lat\] IS NOT NULL\s+AND \[lon\] IS NOT NULL/i);
  assert.match(dataCall.sql, /\[pm25\] AS \[value\]/i);
  assert.match(dataCall.sql, /\[deviceDeploymentID\] AS \[deviceDeploymentId\]/i);
  assert.match(dataCall.sql, /OFFSET @offset ROWS\s+FETCH NEXT @limit ROWS ONLY/i);

  for (const call of calls) {
    if (call.params !== undefined) {
      for (const [k, v] of Object.entries(call.params)) {
        assert.notEqual(v, undefined, `SQL param ${k} must not be undefined`);
      }
    }
  }

  assert.equal(dataCall.params?.limit, 1000);
  assert.equal(dataCall.params?.offset, 0);
  assert.equal(dataCall.params?.latMin, 45);
  assert.equal(dataCall.params?.latMax, 49);
  assert.equal(dataCall.params?.lonMin, -125);
  assert.equal(dataCall.params?.lonMax, -116);
  assert.equal(dataCall.params?.depthMin, 0);
  assert.equal(dataCall.params?.depthMax, 10);
  assert.equal(dataCall.params?.deviceDeploymentId, "station_seattle_01");
  assert.ok(dataCall.params?.startTime instanceof Date);
  assert.ok(dataCall.params?.endTime instanceof Date);

  assert.equal(result.datasetName, "tblAirNow");
  assert.equal(result.tableName, "tblAirNow");
  assert.equal(result.variable, "pm25");
  assert.equal(result.hasDeviceDeploymentId, true);
  assert.equal(result.pagination.total, 250);
  assert.equal(result.pagination.limit, 1000);
  assert.equal(result.pagination.offset, 0);
  assert.equal(result.pagination.returned, 2);
  assert.equal(result.pagination.hasMore, true);
  assert.equal(result.pagination.nextOffset, 2);
  assert.equal(result.rows[0]?.time, "2025-08-01T12:00:00.000Z");
  assert.equal(result.rows[0]?.value, 42.5);
});

test("querySpatiotemporal handles datasets without deviceDeploymentID and defaults limit=100, offset=0, optional params=null", async () => {
  const { db, calls } = createMockDb((sql) => {
    if (/SELECT TOP 1/i.test(sql)) {
      return [{ Dataset_Name: "tblSeaFlow", Table_Name: "tblSeaFlow", Short_Name: "prochloro" }];
    }
    if (/INFORMATION_SCHEMA\]?\.\[?COLUMNS/i.test(sql)) {
      return [
        { COLUMN_NAME: "time" },
        { COLUMN_NAME: "lat" },
        { COLUMN_NAME: "lon" },
        { COLUMN_NAME: "depth" },
        { COLUMN_NAME: "prochloro" },
      ];
    }
    if (/SELECT\s+COUNT\(\*\)/i.test(sql)) {
      return [{ total: 1 }];
    }
    return [
      {
        time: "2020-05-01T00:00:00Z",
        lat: 22.75,
        lon: -158.0,
        depth: 5,
        deviceDeploymentId: null,
        value: 123.4,
      },
    ];
  });

  const result = await querySpatiotemporal(db, {
    datasetName: "tblSeaFlow",
    variable: "prochloro",
    startTime: "2020-05-01T00:00:00Z",
    endTime: "2020-05-02T00:00:00Z",
  });

  assert.equal(result.hasDeviceDeploymentId, false);
  assert.equal(result.pagination.limit, 100);
  assert.equal(result.pagination.offset, 0);
  assert.equal(result.pagination.hasMore, false);
  assert.equal(result.pagination.nextOffset, null);
  assert.equal(result.rows[0]?.deviceDeploymentId, null);

  const dataCall = calls[3]!;
  assert.doesNotMatch(dataCall.sql, /WHERE[\s\S]*\[deviceDeploymentID\]\s*=/i);
  assert.equal(dataCall.params?.latMin, null);
  assert.equal(dataCall.params?.latMax, null);
  assert.equal(dataCall.params?.lonMin, null);
  assert.equal(dataCall.params?.lonMax, null);
  assert.equal(dataCall.params?.depthMin, null);
  assert.equal(dataCall.params?.depthMax, null);
});

test("querySpatiotemporal rejects unregistered dataset/variable, invalid dates, and inverted bounds", async () => {
  const { db } = createMockDb((sql) => {
    if (/SELECT TOP 1/i.test(sql)) {
      return [];
    }
    return [];
  });

  await assert.rejects(
    () =>
      querySpatiotemporal(db, {
        datasetName: "tblEvil; DROP TABLE tblAirNow",
        variable: "pm25",
        startTime: "2025-08-01T00:00:00Z",
        endTime: "2025-08-02T00:00:00Z",
      }),
    /not registered/i,
  );

  await assert.rejects(
    () =>
      querySpatiotemporal(db, {
        datasetName: "tblAirNow",
        variable: "pm25",
        startTime: "not-a-date",
        endTime: "2025-08-02T00:00:00Z",
      }),
    /ISO-8601/i,
  );

  await assert.rejects(
    () =>
      querySpatiotemporal(db, {
        datasetName: "tblAirNow",
        variable: "pm25",
        startTime: "2025-08-03T00:00:00Z",
        endTime: "2025-08-02T00:00:00Z",
      }),
    /startTime.*endTime/i,
  );

  await assert.rejects(
    () =>
      querySpatiotemporal(db, {
        datasetName: "tblAirNow",
        variable: "pm25",
        startTime: "2025-08-01T00:00:00Z",
        endTime: "2025-08-02T00:00:00Z",
        latMin: 50,
        latMax: 40,
      }),
    /latMin.*latMax/i,
  );

  await assert.rejects(
    () =>
      querySpatiotemporal(db, {
        datasetName: "tblAirNow",
        variable: "pm25",
        startTime: "2025-08-01T00:00:00Z",
        endTime: "2025-08-02T00:00:00Z",
        lonMin: -100,
        lonMax: -120,
      }),
    /lonMin.*lonMax/i,
  );

  await assert.rejects(
    () =>
      querySpatiotemporal(db, {
        datasetName: "tblAirNow",
        variable: "pm25",
        startTime: "2025-08-01T00:00:00Z",
        endTime: "2025-08-02T00:00:00Z",
        depthMin: 100,
        depthMax: 10,
      }),
    /depthMin.*depthMax/i,
  );
});

test("querySpatiotemporal rejects deviceDeploymentID filter when dataset lacks that column", async () => {
  const { db } = createMockDb((sql) => {
    if (/SELECT TOP 1/i.test(sql)) {
      return [{ Dataset_Name: "tblSeaFlow", Table_Name: "tblSeaFlow", Short_Name: "prochloro" }];
    }
    if (/INFORMATION_SCHEMA\]?\.\[?COLUMNS/i.test(sql)) {
      return [
        { COLUMN_NAME: "time" },
        { COLUMN_NAME: "lat" },
        { COLUMN_NAME: "lon" },
        { COLUMN_NAME: "depth" },
        { COLUMN_NAME: "prochloro" },
      ];
    }
    return [];
  });

  await assert.rejects(
    () =>
      querySpatiotemporal(db, {
        datasetName: "tblSeaFlow",
        variable: "prochloro",
        startTime: "2020-05-01T00:00:00Z",
        endTime: "2020-05-02T00:00:00Z",
        deviceDeploymentID: "abc",
      }),
    /deviceDeploymentID/i,
  );
});

test("findNearestStations clamps radiusKm (<=500) and k (<=25), uses clamped ACOS SQL, and returns distance-sorted stations", async () => {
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
    return [
      {
        lat: 47.6062,
        lon: -122.3321,
        deviceDeploymentId: "sea_01",
        distanceKm: 0,
        observationCount: 1000,
        minTime: new Date("2025-01-01T00:00:00.000Z"),
        maxTime: new Date("2025-12-31T23:00:00.000Z"),
        totalMatching: 3,
      },
      {
        lat: 47.65,
        lon: -122.3,
        deviceDeploymentId: "sea_02",
        distanceKm: 5.42,
        observationCount: 800,
        minTime: new Date("2025-01-01T00:00:00.000Z"),
        maxTime: new Date("2025-12-31T23:00:00.000Z"),
        totalMatching: 3,
      },
    ];
  });

  const result = await findNearestStations(db, {
    lat: 47.6062,
    lon: -122.3321,
    radiusKm: 900,
    k: 100,
    startTime: "2025-01-01T00:00:00Z",
    endTime: "2025-12-31T23:59:59Z",
  });

  assert.equal(calls.length, 3);
  const queryCall = calls[2]!;
  assert.match(queryCall.sql, /ACOS\(/i);
  assert.match(queryCall.sql, /WHEN\s+calc\.\[dot\]\s*>\s*1\.0\s+THEN\s+1\.0/i);
  assert.match(queryCall.sql, /WHEN\s+calc\.\[dot\]\s*<\s*-1\.0\s+THEN\s+-1\.0/i);
  assert.match(queryCall.sql, /SELECT TOP \(@k\)/i);

  assert.equal(queryCall.params?.radiusKm, 500);
  assert.equal(queryCall.params?.k, 25);
  assert.equal(queryCall.params?.lat, 47.6062);
  assert.equal(queryCall.params?.lon, -122.3321);
  assert.ok(queryCall.params?.startTime instanceof Date);
  assert.ok(queryCall.params?.endTime instanceof Date);

  assert.equal(result.datasetName, "tblAirNow");
  assert.equal(result.radiusKm, 500);
  assert.equal(result.k, 25);
  assert.equal(result.total, 3);
  assert.equal(result.stations.length, 2);
  assert.equal(result.stations[0]?.distanceKm, 0);
  assert.equal(result.stations[1]?.distanceKm, 5.42);
});

test("findNearestStations handles antimeridian wrap, polar coordinates, zero radius, and empty results cleanly", async () => {
  // 1. Antimeridian wrap (lon = 179.5, radiusKm = 200)
  const { db: antiDb, calls: antiCalls } = createMockDb((sql) => {
    if (/SELECT TOP 1/i.test(sql)) {
      return [{ Dataset_Name: "tblAirNow", Table_Name: "tblAirNow", Short_Name: "pm25" }];
    }
    if (/INFORMATION_SCHEMA\]?\.\[?COLUMNS/i.test(sql)) {
      return [{ COLUMN_NAME: "time" }, { COLUMN_NAME: "lat" }, { COLUMN_NAME: "lon" }];
    }
    return [];
  });

  const antiRes = await findNearestStations(antiDb, {
    lat: 52,
    lon: 179.5,
    radiusKm: 200,
  });

  assert.equal(antiRes.total, 0);
  assert.deepEqual(antiRes.stations, []);
  const antiSql = antiCalls[2]!.sql;
  assert.match(antiSql, /\[lon\]\s*>=\s*@lonMin\s+OR\s+\[lon\]\s*<=\s*@lonMax/i);
  assert.ok((antiCalls[2]!.params?.lonMax as number) < 0);

  // 2. Polar coordinate (lat = 89.9, radiusKm = 50) -> no lon restriction
  const { db: polarDb, calls: polarCalls } = createMockDb((sql) => {
    if (/SELECT TOP 1/i.test(sql)) {
      return [{ Dataset_Name: "tblAirNow", Table_Name: "tblAirNow", Short_Name: "pm25" }];
    }
    if (/INFORMATION_SCHEMA\]?\.\[?COLUMNS/i.test(sql)) {
      return [{ COLUMN_NAME: "time" }, { COLUMN_NAME: "lat" }, { COLUMN_NAME: "lon" }];
    }
    return [];
  });

  const polarRes = await findNearestStations(polarDb, {
    lat: 89.9,
    lon: 10,
    radiusKm: 50,
  });
  assert.equal(polarRes.total, 0);
  assert.doesNotMatch(polarCalls[2]!.sql, /\[lon\]\s*>=/i);

  // 3. Zero radius (radiusKm = 0)
  const { db: zeroDb, calls: zeroCalls } = createMockDb((sql) => {
    if (/SELECT TOP 1/i.test(sql)) {
      return [{ Dataset_Name: "tblAirNow", Table_Name: "tblAirNow", Short_Name: "pm25" }];
    }
    if (/INFORMATION_SCHEMA\]?\.\[?COLUMNS/i.test(sql)) {
      return [{ COLUMN_NAME: "time" }, { COLUMN_NAME: "lat" }, { COLUMN_NAME: "lon" }];
    }
    return [];
  });

  const zeroRes = await findNearestStations(zeroDb, {
    lat: 47.6,
    lon: -122.3,
    radiusKm: -10,
  });
  assert.equal(zeroRes.radiusKm, 0);
  assert.equal(zeroCalls[2]!.params?.radiusKm, 0);
  assert.equal(zeroRes.total, 0);
  assert.deepEqual(zeroRes.stations, []);

  // 4. Rejects invalid coordinates and inverted time ranges
  await assert.rejects(
    () => findNearestStations(zeroDb, { lat: 95, lon: 0 }),
    /Invalid latitude/i,
  );
  await assert.rejects(
    () => findNearestStations(zeroDb, { lat: 0, lon: -190 }),
    /Invalid longitude/i,
  );
  await assert.rejects(
    () =>
      findNearestStations(zeroDb, {
        lat: 47.6,
        lon: -122.3,
        startTime: "2025-08-02T00:00:00Z",
        endTime: "2025-08-01T00:00:00Z",
      }),
    /startTime.*endTime/i,
  );
});

test("querySpatiotemporal handles tables without depth column and rejects depth filter when depth is absent", async () => {
  const { db } = createMockDb((sql) => {
    if (/SELECT TOP 1/i.test(sql)) {
      return [{ Dataset_Name: "tblSurface", Table_Name: "tblSurface", Short_Name: "pm25" }];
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
      return [{ total: 1 }];
    }
    return [
      {
        time: "2025-08-01T00:00:00Z",
        lat: 45.5,
        lon: -122.6,
        depth: null,
        deviceDeploymentId: null,
        value: 9.1,
      },
    ];
  });

  const ok = await querySpatiotemporal(db, {
    datasetName: "tblSurface",
    variable: "pm25",
    startTime: "2025-08-01T00:00:00Z",
    endTime: "2025-08-02T00:00:00Z",
  });
  assert.equal(ok.rows[0]?.depth, null);

  await assert.rejects(
    () =>
      querySpatiotemporal(db, {
        datasetName: "tblSurface",
        variable: "pm25",
        startTime: "2025-08-01T00:00:00Z",
        endTime: "2025-08-02T00:00:00Z",
        depthMin: 0,
      }),
    /\[depth\] column/i,
  );
});

test("findNearestStations casts @lat, @lon, s.[lat], and s.[lon] to float before RADIANS to avoid SQL Server integer truncation", async () => {
  const { db, calls } = createMockDb((sql) => {
    if (/SELECT TOP 1/i.test(sql)) {
      return [{ Dataset_Name: "tblAirNow", Table_Name: "tblAirNow", Short_Name: "pm25" }];
    }
    if (/INFORMATION_SCHEMA\]?\.\[?COLUMNS/i.test(sql)) {
      return [{ COLUMN_NAME: "time" }, { COLUMN_NAME: "lat" }, { COLUMN_NAME: "lon" }];
    }
    return [];
  });

  await findNearestStations(db, { lat: 47, lon: -122 });

  const sql = calls[2]!.sql;
  assert.match(sql, /RADIANS\(CAST\(@lat AS float\)\)/i);
  assert.match(sql, /RADIANS\(CAST\(@lon AS float\)\)/i);
  assert.match(sql, /RADIANS\(CAST\(s\.\[lat\] AS float\)\)/i);
  assert.match(sql, /RADIANS\(CAST\(s\.\[lon\] AS float\)\)/i);
});

test("querySpatiotemporal and findNearestStations reject whitespace-only deviceDeploymentID and datasetName", async () => {
  const { db, calls } = createMockDb(() => []);

  for (const blank of ["", "   "]) {
    await assert.rejects(
      () =>
        querySpatiotemporal(db, {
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
        findNearestStations(db, {
          lat: 47.6,
          lon: -122.3,
          datasetName: blank,
        }),
      /Invalid datasetName/i,
    );
  }

  assert.equal(calls.length, 0);
});
