import { validateDatasetAndVariable } from "../db/allowlist.js";
import type { DbClient, SqlParamValue } from "../db/client.js";
import { buildPageMeta, clampPagination, type PageMeta } from "../utils/pagination.js";

const DEFAULT_QUERY_LIMIT = 100;
const DEFAULT_NEAREST_DATASET = "tblAirNow";
const DEFAULT_RADIUS_KM = 50;
const MAX_RADIUS_KM = 500;
const DEFAULT_K = 5;
const MAX_K = 25;
const EARTH_RADIUS_KM = 6371.0;
const GEO_BOX_EPSILON_DEG = 1e-6;

const ISO_8601_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:?\d{2})?)?$/i;

export interface QuerySpatiotemporalInput {
  datasetName: string;
  variable: string;
  startTime: string;
  endTime: string;
  latMin?: number;
  latMax?: number;
  lonMin?: number;
  lonMax?: number;
  depthMin?: number;
  depthMax?: number;
  deviceDeploymentID?: string;
  limit?: number;
  offset?: number;
}

export interface SpatiotemporalRow {
  time: string | null;
  lat: number;
  lon: number;
  depth: number | null;
  deviceDeploymentId: string | null;
  value: number | string | null;
}

export interface QuerySpatiotemporalResult {
  datasetName: string;
  tableName: string;
  variable: string;
  hasDeviceDeploymentId: boolean;
  rows: SpatiotemporalRow[];
  pagination: PageMeta;
}

export interface FindNearestStationsInput {
  lat: number;
  lon: number;
  radiusKm?: number;
  k?: number;
  datasetName?: string;
  startTime?: string;
  endTime?: string;
}

export interface NearestStation {
  lat: number;
  lon: number;
  deviceDeploymentId: string | null;
  distanceKm: number;
  observationCount: number;
  minTime: string | null;
  maxTime: string | null;
}

export interface FindNearestStationsResult {
  datasetName: string;
  tableName: string;
  center: { lat: number; lon: number };
  radiusKm: number;
  k: number;
  hasDeviceDeploymentId: boolean;
  total: number;
  stations: NearestStation[];
}

interface ColumnRow {
  COLUMN_NAME?: string;
}

interface CountRow {
  total?: number;
}

interface RawSpatiotemporalRow {
  time: Date | string | null;
  lat: number | null;
  lon: number | null;
  depth: number | null;
  deviceDeploymentId: string | null;
  value: number | string | null;
}

interface RawNearestStationRow {
  lat: number | null;
  lon: number | null;
  deviceDeploymentId: string | null;
  distanceKm: number | null;
  observationCount: number;
  minTime: Date | string | null;
  maxTime: Date | string | null;
  totalMatching?: number;
}

function toTrimmedString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toIsoString(value: Date | string | null | undefined): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  return toTrimmedString(value);
}

function toOptionalFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function toScalarValue(value: unknown): number | string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === "string") {
    return value;
  }
  return String(value);
}

function parseIsoDate(raw: string, fieldName: string): Date {
  if (typeof raw !== "string" || raw.trim().length === 0) {
    throw new Error(`${fieldName} is required and must be a valid ISO-8601 timestamp.`);
  }
  const trimmed = raw.trim();
  const match = ISO_8601_RE.exec(trimmed);
  if (!match) {
    throw new Error(
      `Invalid ${fieldName} "${trimmed}": expected an ISO-8601 date/time string (e.g. "2025-08-01T00:00:00Z").`,
    );
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = match[4] !== undefined ? Number(match[4]) : 0;
  const minute = match[5] !== undefined ? Number(match[5]) : 0;
  const second = match[6] !== undefined ? Number(match[6]) : 0;
  const frac = match[7];
  const tz = match[8];

  const utcCheck = new Date(Date.UTC(year, month - 1, day));
  if (
    utcCheck.getUTCFullYear() !== year ||
    utcCheck.getUTCMonth() !== month - 1 ||
    utcCheck.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    throw new Error(`Invalid ${fieldName} "${trimmed}": calendar date or time is out of range.`);
  }

  const ms = frac !== undefined ? frac.slice(0, 3).padEnd(3, "0") : "000";
  let normalizedTz = "Z";
  if (tz !== undefined) {
    normalizedTz =
      tz.toUpperCase() === "Z"
        ? "Z"
        : tz.includes(":")
          ? tz
          : `${tz.slice(0, 3)}:${tz.slice(3)}`;
  }

  const isoNormalized =
    `${match[1]}-${match[2]}-${match[3]}T` +
    `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}.${ms}${normalizedTz}`;

  const parsed = new Date(isoNormalized);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid ${fieldName} "${trimmed}": unable to parse as ISO-8601 timestamp.`);
  }
  return parsed;
}

function validateSpatialAndDepthBounds(input: {
  latMin?: number;
  latMax?: number;
  lonMin?: number;
  lonMax?: number;
  depthMin?: number;
  depthMax?: number;
}): void {
  const { latMin, latMax, lonMin, lonMax, depthMin, depthMax } = input;

  for (const [name, val, min, max] of [
    ["latMin", latMin, -90, 90],
    ["latMax", latMax, -90, 90],
    ["lonMin", lonMin, -180, 180],
    ["lonMax", lonMax, -180, 180],
  ] as const) {
    if (val !== undefined && (!Number.isFinite(val) || val < min || val > max)) {
      throw new Error(`Invalid ${name}: must be a finite number between ${min} and ${max}.`);
    }
  }

  for (const [name, val] of [
    ["depthMin", depthMin],
    ["depthMax", depthMax],
  ] as const) {
    if (val !== undefined && !Number.isFinite(val)) {
      throw new Error(`Invalid ${name}: must be a finite number.`);
    }
  }

  if (latMin !== undefined && latMax !== undefined && latMin > latMax) {
    throw new Error("Invalid bounding box: latMin cannot be greater than latMax.");
  }
  if (lonMin !== undefined && lonMax !== undefined && lonMin > lonMax) {
    throw new Error("Invalid bounding box: lonMin cannot be greater than lonMax.");
  }
  if (depthMin !== undefined && depthMax !== undefined && depthMin > depthMax) {
    throw new Error("Invalid depth range: depthMin cannot be greater than depthMax.");
  }
}

async function inspectTableColumns(
  db: DbClient,
  tableName: string,
  candidateColumns: string[],
): Promise<Set<string>> {
  const params: Record<string, SqlParamValue> = { tableName };
  const placeholders = candidateColumns.map((col, idx) => {
    const paramName = `col${idx}`;
    params[paramName] = col;
    return `@${paramName}`;
  });

  const colRes = await db.query<ColumnRow>(
    `
      SELECT [COLUMN_NAME]
      FROM [INFORMATION_SCHEMA].[COLUMNS]
      WHERE [TABLE_SCHEMA] = 'dbo'
        AND [TABLE_NAME] = @tableName
        AND [COLUMN_NAME] IN (${placeholders.join(", ")})
    `,
    params,
  );

  return new Set(
    colRes.recordset
      .map((r) => r.COLUMN_NAME)
      .filter((name): name is string => typeof name === "string"),
  );
}

interface GeoBoundingBox {
  latMin: number;
  latMax: number;
  lonFilter: {
    wrapsAntimeridian: boolean;
    lonMin: number;
    lonMax: number;
  } | null;
}

function computeGeoSearchBox(lat: number, lon: number, radiusKm: number): GeoBoundingBox {
  const rRad = radiusKm / EARTH_RADIUS_KM;
  const rDeg = (rRad * 180) / Math.PI;

  const latMin = Math.max(-90, lat - rDeg - GEO_BOX_EPSILON_DEG);
  const latMax = Math.min(90, lat + rDeg + GEO_BOX_EPSILON_DEG);

  const latRad = (lat * Math.PI) / 180;
  const cosLat = Math.cos(latRad);
  const sinR = Math.sin(rRad);

  if (Math.abs(lat) + rDeg >= 90 || cosLat <= 1e-12 || sinR >= cosLat) {
    return { latMin, latMax, lonFilter: null };
  }

  const deltaLonDeg = (Math.asin(sinR / cosLat) * 180) / Math.PI + GEO_BOX_EPSILON_DEG;
  if (deltaLonDeg >= 180) {
    return { latMin, latMax, lonFilter: null };
  }

  const rawLonMin = lon - deltaLonDeg;
  const rawLonMax = lon + deltaLonDeg;

  if (rawLonMin < -180) {
    return {
      latMin,
      latMax,
      lonFilter: {
        wrapsAntimeridian: true,
        lonMin: rawLonMin + 360,
        lonMax: rawLonMax,
      },
    };
  }

  if (rawLonMax > 180) {
    return {
      latMin,
      latMax,
      lonFilter: {
        wrapsAntimeridian: true,
        lonMin: rawLonMin,
        lonMax: rawLonMax - 360,
      },
    };
  }

  return {
    latMin,
    latMax,
    lonFilter: {
      wrapsAntimeridian: false,
      lonMin: rawLonMin,
      lonMax: rawLonMax,
    },
  };
}

/**
 * Queries raw CMAP observations (`time`, `lat`, `lon`, `depth`, `[variable]`, and
 * `deviceDeploymentID` when present) from an allowlisted dataset table within a
 * required ISO-8601 time window and optional spatial/depth/station filters.
 */
export async function querySpatiotemporal(
  db: DbClient,
  input: QuerySpatiotemporalInput,
): Promise<QuerySpatiotemporalResult> {
  const datasetName = input.datasetName.trim();
  const variable = input.variable.trim();
  const startDate = parseIsoDate(input.startTime, "startTime");
  const endDate = parseIsoDate(input.endTime, "endTime");

  if (startDate.getTime() > endDate.getTime()) {
    throw new Error("Invalid time range: startTime must be less than or equal to endTime.");
  }

  validateSpatialAndDepthBounds(input);

  const deviceDeploymentId =
    input.deviceDeploymentID !== undefined ? input.deviceDeploymentID.trim() : undefined;
  const normalizedDeviceId =
    deviceDeploymentId !== undefined && deviceDeploymentId.length > 0 ? deviceDeploymentId : null;

  const { limit, offset } = clampPagination(input.limit, input.offset, DEFAULT_QUERY_LIMIT);

  const validated = await validateDatasetAndVariable(db, datasetName, variable);
  const tableName = validated.tableName;
  const variableName = validated.variableName;

  if (!variableName) {
    throw new Error(
      `Variable "${variable}" is not registered for dataset "${datasetName}" in CMAP.`,
    );
  }

  const presentCols = await inspectTableColumns(db, tableName, [
    "time",
    "lat",
    "lon",
    "depth",
    "deviceDeploymentID",
    variableName,
  ]);

  if (
    !presentCols.has("time") ||
    !presentCols.has("lat") ||
    !presentCols.has("lon") ||
    !presentCols.has(variableName)
  ) {
    throw new Error(
      `Dataset "${datasetName}" (table "${tableName}") does not expose required CMAP columns ([time], [lat], [lon], [${variableName}]).`,
    );
  }

  const hasDepth = presentCols.has("depth");
  const hasDeviceDeploymentId = presentCols.has("deviceDeploymentID");

  if (!hasDepth && (input.depthMin !== undefined || input.depthMax !== undefined)) {
    throw new Error(
      `Dataset "${datasetName}" (table "${tableName}") does not have a [depth] column to filter on.`,
    );
  }

  if (!hasDeviceDeploymentId && normalizedDeviceId !== null) {
    throw new Error(
      `Dataset "${datasetName}" (table "${tableName}") does not have a [deviceDeploymentID] column to filter on.`,
    );
  }

  const queryParams: Record<string, SqlParamValue> = {
    startTime: startDate,
    endTime: endDate,
    latMin: input.latMin ?? null,
    latMax: input.latMax ?? null,
    lonMin: input.lonMin ?? null,
    lonMax: input.lonMax ?? null,
  };

  const predicates = [
    "[time] >= @startTime",
    "[time] <= @endTime",
    "[lat] IS NOT NULL",
    "[lon] IS NOT NULL",
    "(@latMin IS NULL OR [lat] >= @latMin)",
    "(@latMax IS NULL OR [lat] <= @latMax)",
    "(@lonMin IS NULL OR [lon] >= @lonMin)",
    "(@lonMax IS NULL OR [lon] <= @lonMax)",
  ];

  if (hasDepth) {
    queryParams.depthMin = input.depthMin ?? null;
    queryParams.depthMax = input.depthMax ?? null;
    predicates.push(
      "(@depthMin IS NULL OR [depth] >= @depthMin)",
      "(@depthMax IS NULL OR [depth] <= @depthMax)",
    );
  }

  if (hasDeviceDeploymentId) {
    queryParams.deviceDeploymentId = normalizedDeviceId;
    predicates.push("(@deviceDeploymentId IS NULL OR [deviceDeploymentID] = @deviceDeploymentId)");
  }

  const whereClause = `WHERE ${predicates.join("\n      AND ")}`;

  const depthSelect = hasDepth ? "[depth]" : "CAST(NULL AS float) AS [depth]";
  const deviceSelect = hasDeviceDeploymentId
    ? "[deviceDeploymentID] AS [deviceDeploymentId]"
    : "CAST(NULL AS nvarchar(100)) AS [deviceDeploymentId]";
  const orderBy = hasDepth
    ? "ORDER BY [time] ASC, [lat] ASC, [lon] ASC, [depth] ASC"
    : "ORDER BY [time] ASC, [lat] ASC, [lon] ASC";

  const countSql = `
    SELECT COUNT(*) AS [total]
    FROM [dbo].[${tableName}]
    ${whereClause}
  `;

  const dataSql = `
    SELECT
      [time],
      [lat],
      [lon],
      ${depthSelect},
      ${deviceSelect},
      [${variableName}] AS [value]
    FROM [dbo].[${tableName}]
    ${whereClause}
    ${orderBy}
    OFFSET @offset ROWS
    FETCH NEXT @limit ROWS ONLY
  `;

  const [countRes, dataRes] = await Promise.all([
    db.query<CountRow>(countSql, queryParams),
    db.query<RawSpatiotemporalRow>(dataSql, { ...queryParams, offset, limit }),
  ]);

  const total = Number(countRes.recordset[0]?.total ?? 0);
  const rows: SpatiotemporalRow[] = dataRes.recordset
    .filter(
      (row) =>
        row.lat !== null &&
        row.lat !== undefined &&
        row.lon !== null &&
        row.lon !== undefined &&
        Number.isFinite(Number(row.lat)) &&
        Number.isFinite(Number(row.lon)),
    )
    .map((row) => ({
      time: toIsoString(row.time),
      lat: Number(row.lat),
      lon: Number(row.lon),
      depth: toOptionalFiniteNumber(row.depth),
      deviceDeploymentId: toTrimmedString(row.deviceDeploymentId),
      value: toScalarValue(row.value),
    }));

  return {
    datasetName,
    tableName,
    variable: variableName,
    hasDeviceDeploymentId,
    rows,
    pagination: buildPageMeta(total, limit, offset, rows.length),
  };
}

/**
 * Finds up to `k` (default 5, clamped 1..25) nearest distinct monitoring stations
 * within `radiusKm` (default 50, clamped 0..500) of `(lat, lon)` using clamped
 * spherical great-circle distance, handling polar, antimeridian, and zero-radius cases.
 */
export async function findNearestStations(
  db: DbClient,
  input: FindNearestStationsInput,
): Promise<FindNearestStationsResult> {
  if (!Number.isFinite(input.lat) || input.lat < -90 || input.lat > 90) {
    throw new Error("Invalid latitude: lat must be a finite number between -90 and 90.");
  }
  if (!Number.isFinite(input.lon) || input.lon < -180 || input.lon > 180) {
    throw new Error("Invalid longitude: lon must be a finite number between -180 and 180.");
  }

  const rawRadius = input.radiusKm ?? DEFAULT_RADIUS_KM;
  const radiusKm = Number.isFinite(rawRadius)
    ? Math.max(0, Math.min(MAX_RADIUS_KM, rawRadius))
    : DEFAULT_RADIUS_KM;

  const rawK = input.k ?? DEFAULT_K;
  const k = Number.isFinite(rawK)
    ? Math.max(1, Math.min(MAX_K, Math.floor(rawK)))
    : DEFAULT_K;

  const startDate =
    input.startTime !== undefined ? parseIsoDate(input.startTime, "startTime") : null;
  const endDate = input.endTime !== undefined ? parseIsoDate(input.endTime, "endTime") : null;

  if (startDate !== null && endDate !== null && startDate.getTime() > endDate.getTime()) {
    throw new Error("Invalid time range: startTime must be less than or equal to endTime.");
  }

  const datasetName = input.datasetName?.trim() || DEFAULT_NEAREST_DATASET;
  const validated = await validateDatasetAndVariable(db, datasetName);
  const tableName = validated.tableName;

  const presentCols = await inspectTableColumns(db, tableName, [
    "time",
    "lat",
    "lon",
    "deviceDeploymentID",
  ]);

  if (!presentCols.has("time") || !presentCols.has("lat") || !presentCols.has("lon")) {
    throw new Error(
      `Dataset "${datasetName}" (table "${tableName}") does not expose standard CMAP [time], [lat], and [lon] columns for station lookup.`,
    );
  }

  const hasDeviceDeploymentId = presentCols.has("deviceDeploymentID");
  const geoBox = computeGeoSearchBox(input.lat, input.lon, radiusKm);

  const params: Record<string, SqlParamValue> = {
    lat: input.lat,
    lon: input.lon,
    radiusKm,
    k,
    latMin: geoBox.latMin,
    latMax: geoBox.latMax,
    startTime: startDate,
    endTime: endDate,
  };

  const innerPredicates = [
    "[lat] IS NOT NULL",
    "[lon] IS NOT NULL",
    "[lat] >= @latMin",
    "[lat] <= @latMax",
    "(@startTime IS NULL OR [time] >= @startTime)",
    "(@endTime IS NULL OR [time] <= @endTime)",
  ];

  if (geoBox.lonFilter !== null) {
    params.lonMin = geoBox.lonFilter.lonMin;
    params.lonMax = geoBox.lonFilter.lonMax;
    if (geoBox.lonFilter.wrapsAntimeridian) {
      innerPredicates.push("([lon] >= @lonMin OR [lon] <= @lonMax)");
    } else {
      innerPredicates.push("([lon] >= @lonMin AND [lon] <= @lonMax)");
    }
  }

  const innerSelect = hasDeviceDeploymentId
    ? `
      [lat],
      [lon],
      [deviceDeploymentID] AS [deviceDeploymentId],
      COUNT(*) AS [observationCount],
      MIN([time]) AS [minTime],
      MAX([time]) AS [maxTime]
    `
    : `
      [lat],
      [lon],
      CAST(NULL AS nvarchar(100)) AS [deviceDeploymentId],
      COUNT(*) AS [observationCount],
      MIN([time]) AS [minTime],
      MAX([time]) AS [maxTime]
    `;

  const groupBy = hasDeviceDeploymentId
    ? "GROUP BY [lat], [lon], [deviceDeploymentID]"
    : "GROUP BY [lat], [lon]";

  const orderByTieBreaker = hasDeviceDeploymentId
    ? "s.[lat] ASC, s.[lon] ASC, s.[deviceDeploymentId] ASC"
    : "s.[lat] ASC, s.[lon] ASC";

  const sql = `
    WITH CandidateStations AS (
      SELECT
        ${innerSelect}
      FROM [dbo].[${tableName}]
      WHERE ${innerPredicates.join("\n        AND ")}
      ${groupBy}
    )
    SELECT TOP (@k)
      s.[lat],
      s.[lon],
      s.[deviceDeploymentId],
      dist.[distanceKm],
      s.[observationCount],
      s.[minTime],
      s.[maxTime],
      COUNT(*) OVER() AS [totalMatching]
    FROM CandidateStations AS s
    CROSS APPLY (
      SELECT
        SIN(RADIANS(CAST(@lat AS float))) * SIN(RADIANS(CAST(s.[lat] AS float))) +
        COS(RADIANS(CAST(@lat AS float))) * COS(RADIANS(CAST(s.[lat] AS float))) *
        COS(RADIANS(CAST(s.[lon] AS float)) - RADIANS(CAST(@lon AS float))) AS [dot]
    ) AS calc
    CROSS APPLY (
      SELECT
        ${EARTH_RADIUS_KM.toFixed(1)} * ACOS(
          CASE
            WHEN calc.[dot] > 1.0 THEN 1.0
            WHEN calc.[dot] < -1.0 THEN -1.0
            ELSE calc.[dot]
          END
        ) AS [distanceKm]
    ) AS dist
    WHERE dist.[distanceKm] <= @radiusKm
    ORDER BY dist.[distanceKm] ASC, ${orderByTieBreaker}
  `;

  const result = await db.query<RawNearestStationRow>(sql, params);

  const stations: NearestStation[] = result.recordset
    .filter(
      (row) =>
        row.lat !== null &&
        row.lat !== undefined &&
        row.lon !== null &&
        row.lon !== undefined &&
        row.distanceKm !== null &&
        row.distanceKm !== undefined &&
        Number.isFinite(Number(row.lat)) &&
        Number.isFinite(Number(row.lon)) &&
        Number.isFinite(Number(row.distanceKm)),
    )
    .map((row) => ({
      lat: Number(row.lat),
      lon: Number(row.lon),
      deviceDeploymentId: toTrimmedString(row.deviceDeploymentId),
      distanceKm: Math.max(0, Number(row.distanceKm)),
      observationCount: Number(row.observationCount),
      minTime: toIsoString(row.minTime),
      maxTime: toIsoString(row.maxTime),
    }));

  const firstRawTotal = result.recordset[0]?.totalMatching;
  const total =
    stations.length === 0
      ? 0
      : firstRawTotal !== undefined && Number.isFinite(Number(firstRawTotal))
        ? Number(firstRawTotal)
        : stations.length;

  return {
    datasetName,
    tableName,
    center: { lat: input.lat, lon: input.lon },
    radiusKm,
    k,
    hasDeviceDeploymentId,
    total,
    stations,
  };
}
