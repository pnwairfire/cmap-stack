import { validateDatasetAndVariable } from "../db/allowlist.js";
import type { DbClient, SqlParamValue } from "../db/client.js";
import { buildPageMeta, clampPagination, type PageMeta } from "../utils/pagination.js";
import { resolveOptionalNonEmptyString } from "../utils/validation.js";

const DEFAULT_ANALYTICS_LIMIT = 100;
const DEFAULT_EXCEEDANCE_DATASET = "tblAirNow";
const DEFAULT_EXCEEDANCE_VARIABLE = "pm25";
const DEFAULT_EXCEEDANCE_THRESHOLD = 35.5;
const DEFAULT_HEALTH_DATASET = "tblAirNow";

const ISO_8601_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:?\d{2})?)?$/i;

export type AggregationGranularity = "hourly" | "daily" | "monthly" | "overall";
export type ExceedanceRankBy = "peak" | "count";

export interface AggregateTimeseriesInput {
  datasetName: string;
  variable: string;
  startTime: string;
  endTime: string;
  granularity?: AggregationGranularity;
  latMin?: number;
  latMax?: number;
  lonMin?: number;
  lonMax?: number;
  deviceDeploymentID?: string;
  limit?: number;
  offset?: number;
}

export interface AggregatedBucket {
  period: string;
  minTime: string | null;
  maxTime: string | null;
  min: number | null;
  max: number | null;
  mean: number | null;
  stddev: number | null;
  count: number;
}

export interface AggregateTimeseriesResult {
  datasetName: string;
  tableName: string;
  variable: string;
  granularity: AggregationGranularity;
  hasDeviceDeploymentId: boolean;
  buckets: AggregatedBucket[];
  pagination: PageMeta;
}

export interface FindExceedancesInput {
  datasetName?: string;
  variable?: string;
  threshold?: number;
  startTime: string;
  endTime: string;
  latMin?: number;
  latMax?: number;
  lonMin?: number;
  lonMax?: number;
  rankBy?: ExceedanceRankBy;
  limit?: number;
  offset?: number;
}

export interface ExceedanceStation {
  lat: number;
  lon: number;
  deviceDeploymentId: string | null;
  exceedanceCount: number;
  peakValue: number;
  meanValue: number | null;
  firstExceedanceTime: string | null;
  lastExceedanceTime: string | null;
}

export interface FindExceedancesResult {
  datasetName: string;
  tableName: string;
  variable: string;
  threshold: number;
  rankBy: ExceedanceRankBy;
  hasDeviceDeploymentId: boolean;
  exceedances: ExceedanceStation[];
  pagination: PageMeta;
}

export interface NodeHealthInput {
  datasetName?: string;
}

export interface CatalogEntryMatch {
  variable: string | null;
  tableName: string | null;
  longName: string | null;
  unit: string | null;
  make: string | null;
  sensor: string | null;
}

export interface AnnualObservationCount {
  year: number;
  observationCount: number;
}

export interface NodeHealthResult {
  status: "ok";
  datasetName: string;
  tableName: string;
  hasDeviceDeploymentId: boolean;
  uspCatalogVerified: boolean;
  uspCatalogRowCount: number;
  catalogEntries: CatalogEntryMatch[];
  rowCount: number;
  distinctStations: number;
  temporalBounds: {
    min: string | null;
    max: string | null;
  };
  spatialBounds: {
    latMin: number | null;
    latMax: number | null;
    lonMin: number | null;
    lonMax: number | null;
  };
  annualCounts: AnnualObservationCount[];
  checkedAt: string;
}

interface ColumnRow {
  COLUMN_NAME?: string;
}

interface CountRow {
  total?: number | string;
}

interface RawBucketRow {
  periodStart?: Date | string | null;
  minTime?: Date | string | null;
  maxTime?: Date | string | null;
  min?: number | string | null;
  max?: number | string | null;
  mean?: number | string | null;
  stddev?: number | string | null;
  count?: number | string | null;
}

interface RawExceedanceRow {
  lat?: number | string | null;
  lon?: number | string | null;
  deviceDeploymentId?: string | null;
  exceedanceCount?: number | string | null;
  peakValue?: number | string | null;
  meanValue?: number | string | null;
  firstExceedanceTime?: Date | string | null;
  lastExceedanceTime?: Date | string | null;
}

interface RawHealthSummaryRow {
  rowCount?: number | string | null;
  distinctStations?: number | string | null;
  minTime?: Date | string | null;
  maxTime?: Date | string | null;
  minLat?: number | string | null;
  maxLat?: number | string | null;
  minLon?: number | string | null;
  maxLon?: number | string | null;
}

interface RawAnnualRow {
  year?: number | string | null;
  observationCount?: number | string | null;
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

function validateSpatialBounds(input: {
  latMin?: number;
  latMax?: number;
  lonMin?: number;
  lonMax?: number;
}): void {
  const { latMin, latMax, lonMin, lonMax } = input;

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

  if (latMin !== undefined && latMax !== undefined && latMin > latMax) {
    throw new Error("Invalid bounding box: latMin cannot be greater than latMax.");
  }
  if (lonMin !== undefined && lonMax !== undefined && lonMin > lonMax) {
    throw new Error("Invalid bounding box: lonMin cannot be greater than lonMax.");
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

function getBucketExpression(granularity: Exclude<AggregationGranularity, "overall">): string {
  switch (granularity) {
    case "hourly":
      return "DATEADD(hour, DATEDIFF(hour, 0, [time]), 0)";
    case "daily":
      return "DATEADD(day, DATEDIFF(day, 0, [time]), 0)";
    case "monthly":
      return "DATEADD(month, DATEDIFF(month, 0, [time]), 0)";
  }
}

function formatPeriodLabel(
  granularity: AggregationGranularity,
  periodStart: Date | string | null | undefined,
): string {
  if (granularity === "overall") {
    return "overall";
  }
  const iso = toIsoString(periodStart);
  if (iso === null) {
    return "unknown";
  }
  if (granularity === "daily") {
    return iso.slice(0, 10);
  }
  if (granularity === "monthly") {
    return iso.slice(0, 7);
  }
  return iso;
}

function getCaseInsensitiveField(
  row: Record<string, unknown>,
  candidates: string[],
): string | null {
  const lowerMap = new Map<string, unknown>();
  for (const [key, value] of Object.entries(row)) {
    lowerMap.set(key.toLowerCase(), value);
  }
  for (const candidate of candidates) {
    const val = lowerMap.get(candidate.toLowerCase());
    if (typeof val === "string") {
      const trimmed = val.trim();
      if (trimmed.length > 0) {
        return trimmed;
      }
    }
  }
  return null;
}

interface PreparedAnalyticsTarget {
  datasetName: string;
  tableName: string;
  variableName: string;
  startDate: Date;
  endDate: Date;
  hasDeviceDeploymentId: boolean;
  limit: number;
  offset: number;
}

async function prepareAnalyticsTarget(
  db: DbClient,
  input: {
    datasetName: string;
    variable: string;
    startTime: string;
    endTime: string;
    latMin?: number;
    latMax?: number;
    lonMin?: number;
    lonMax?: number;
    deviceDeploymentID?: string;
    limit?: number;
    offset?: number;
  },
): Promise<PreparedAnalyticsTarget> {
  const startDate = parseIsoDate(input.startTime, "startTime");
  const endDate = parseIsoDate(input.endTime, "endTime");
  if (startDate.getTime() > endDate.getTime()) {
    throw new Error("Invalid time range: startTime must be less than or equal to endTime.");
  }

  validateSpatialBounds(input);
  const { limit, offset } = clampPagination(input.limit, input.offset, DEFAULT_ANALYTICS_LIMIT);

  const validated = await validateDatasetAndVariable(db, input.datasetName, input.variable);
  const tableName = validated.tableName;
  const variableName = validated.variableName;

  if (!variableName) {
    throw new Error(
      `Variable "${input.variable}" is not registered for dataset "${input.datasetName}" in CMAP.`,
    );
  }

  const presentCols = await inspectTableColumns(db, tableName, [
    "time",
    "lat",
    "lon",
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
      `Dataset "${input.datasetName}" (table "${tableName}") does not expose required CMAP columns ([time], [lat], [lon], [${variableName}]).`,
    );
  }

  return {
    datasetName: input.datasetName,
    tableName,
    variableName,
    startDate,
    endDate,
    hasDeviceDeploymentId: presentCols.has("deviceDeploymentID"),
    limit,
    offset,
  };
}

/**
 * Performs server-side temporal aggregation (`hourly`, `daily`, `monthly`, or `overall`)
 * for an allowlisted CMAP dataset and variable over a required ISO-8601 time window.
 * Computes `min`, `max`, `mean`, `stddev`, and `count` in SQL Server with bounded pagination.
 */
export async function aggregateTimeseries(
  db: DbClient,
  input: AggregateTimeseriesInput,
): Promise<AggregateTimeseriesResult> {
  const datasetName = input.datasetName.trim();
  const variable = input.variable.trim();
  const granularity: AggregationGranularity = input.granularity ?? "daily";

  if (
    granularity !== "hourly" &&
    granularity !== "daily" &&
    granularity !== "monthly" &&
    granularity !== "overall"
  ) {
    throw new Error(
      `Invalid granularity "${String(granularity)}": expected "hourly", "daily", "monthly", or "overall".`,
    );
  }

  const normalizedDeviceId =
    resolveOptionalNonEmptyString(input.deviceDeploymentID, "deviceDeploymentID") ?? null;

  const target = await prepareAnalyticsTarget(db, {
    ...input,
    datasetName,
    variable,
  });

  if (!target.hasDeviceDeploymentId && normalizedDeviceId !== null) {
    throw new Error(
      `Dataset "${datasetName}" (table "${target.tableName}") does not have a [deviceDeploymentID] column to filter on.`,
    );
  }

  const { tableName, variableName, startDate, endDate, hasDeviceDeploymentId, limit, offset } =
    target;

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
    `[${variableName}] IS NOT NULL`,
    "(@latMin IS NULL OR [lat] >= @latMin)",
    "(@latMax IS NULL OR [lat] <= @latMax)",
    "(@lonMin IS NULL OR [lon] >= @lonMin)",
    "(@lonMax IS NULL OR [lon] <= @lonMax)",
  ];

  if (hasDeviceDeploymentId) {
    queryParams.deviceDeploymentId = normalizedDeviceId;
    predicates.push("(@deviceDeploymentId IS NULL OR [deviceDeploymentID] = @deviceDeploymentId)");
  }

  const whereClause = `WHERE ${predicates.join("\n      AND ")}`;
  const castExpr = `CAST([${variableName}] AS float)`;

  let countSql: string;
  let dataSql: string;

  if (granularity === "overall") {
    countSql = `
      SELECT CASE WHEN COUNT(${castExpr}) > 0 THEN 1 ELSE 0 END AS [total]
      FROM [dbo].[${tableName}]
      ${whereClause}
    `;
    dataSql = `
      SELECT
        MIN([time]) AS [periodStart],
        MIN([time]) AS [minTime],
        MAX([time]) AS [maxTime],
        MIN(${castExpr}) AS [min],
        MAX(${castExpr}) AS [max],
        AVG(${castExpr}) AS [mean],
        STDEV(${castExpr}) AS [stddev],
        COUNT(${castExpr}) AS [count]
      FROM [dbo].[${tableName}]
      ${whereClause}
      HAVING COUNT(${castExpr}) > 0
      ORDER BY MIN([time]) ASC
      OFFSET @offset ROWS
      FETCH NEXT @limit ROWS ONLY
    `;
  } else {
    const bucketExpr = getBucketExpression(granularity);
    countSql = `
      SELECT COUNT(*) AS [total]
      FROM (
        SELECT 1 AS [bucket]
        FROM [dbo].[${tableName}]
        ${whereClause}
        GROUP BY ${bucketExpr}
      ) AS buckets
    `;
    dataSql = `
      SELECT
        ${bucketExpr} AS [periodStart],
        MIN([time]) AS [minTime],
        MAX([time]) AS [maxTime],
        MIN(${castExpr}) AS [min],
        MAX(${castExpr}) AS [max],
        AVG(${castExpr}) AS [mean],
        STDEV(${castExpr}) AS [stddev],
        COUNT(${castExpr}) AS [count]
      FROM [dbo].[${tableName}]
      ${whereClause}
      GROUP BY ${bucketExpr}
      ORDER BY [periodStart] ASC
      OFFSET @offset ROWS
      FETCH NEXT @limit ROWS ONLY
    `;
  }

  const [countRes, dataRes] = await Promise.all([
    db.query<CountRow>(countSql, queryParams),
    db.query<RawBucketRow>(dataSql, { ...queryParams, offset, limit }),
  ]);

  const total = Number(countRes.recordset[0]?.total ?? 0);
  const buckets: AggregatedBucket[] = dataRes.recordset
    .map((row) => ({
      period: formatPeriodLabel(granularity, row.periodStart),
      minTime: toIsoString(row.minTime),
      maxTime: toIsoString(row.maxTime),
      min: toOptionalFiniteNumber(row.min),
      max: toOptionalFiniteNumber(row.max),
      mean: toOptionalFiniteNumber(row.mean),
      stddev: toOptionalFiniteNumber(row.stddev),
      count: Number(row.count ?? 0),
    }))
    .filter((b) => Number.isFinite(b.count) && b.count > 0);

  return {
    datasetName,
    tableName,
    variable: variableName,
    granularity,
    hasDeviceDeploymentId,
    buckets,
    pagination: buildPageMeta(total, limit, offset, buckets.length),
  };
}

/**
 * Identifies monitoring stations where `[variable] >= @threshold` (default `tblAirNow`,
 * `pm25 >= 35.5` ug/m3) within a required ISO-8601 time window and optional bounding box,
 * ranked by peak concentration or exceedance count with bounded pagination.
 */
export async function findExceedances(
  db: DbClient,
  input: FindExceedancesInput,
): Promise<FindExceedancesResult> {
  const datasetName = resolveOptionalNonEmptyString(
    input.datasetName,
    "datasetName",
    DEFAULT_EXCEEDANCE_DATASET,
  );
  const variable = resolveOptionalNonEmptyString(
    input.variable,
    "variable",
    DEFAULT_EXCEEDANCE_VARIABLE,
  );
  const threshold = input.threshold ?? DEFAULT_EXCEEDANCE_THRESHOLD;
  const rankBy: ExceedanceRankBy = input.rankBy ?? "peak";

  if (!Number.isFinite(threshold)) {
    throw new Error("Invalid threshold: threshold must be a finite number.");
  }
  if (rankBy !== "peak" && rankBy !== "count") {
    throw new Error(`Invalid rankBy "${String(rankBy)}": expected "peak" or "count".`);
  }

  const { tableName, variableName, startDate, endDate, hasDeviceDeploymentId, limit, offset } =
    await prepareAnalyticsTarget(db, {
      ...input,
      datasetName,
      variable,
    });
  const castVarExpr = `CAST([${variableName}] AS float)`;

  const queryParams: Record<string, SqlParamValue> = {
    startTime: startDate,
    endTime: endDate,
    threshold,
    latMin: input.latMin ?? null,
    latMax: input.latMax ?? null,
    lonMin: input.lonMin ?? null,
    lonMax: input.lonMax ?? null,
  };

  const whereClause = `
    WHERE [time] >= @startTime
      AND [time] <= @endTime
      AND [lat] IS NOT NULL
      AND [lon] IS NOT NULL
      AND [${variableName}] IS NOT NULL
      AND ${castVarExpr} >= CAST(@threshold AS float)
      AND (@latMin IS NULL OR [lat] >= @latMin)
      AND (@latMax IS NULL OR [lat] <= @latMax)
      AND (@lonMin IS NULL OR [lon] >= @lonMin)
      AND (@lonMax IS NULL OR [lon] <= @lonMax)
  `;

  const groupByCols = hasDeviceDeploymentId ? "[lat], [lon], [deviceDeploymentID]" : "[lat], [lon]";
  const selectDevice = hasDeviceDeploymentId
    ? "[deviceDeploymentID] AS [deviceDeploymentId]"
    : "CAST(NULL AS nvarchar(100)) AS [deviceDeploymentId]";
  const tieBreaker = hasDeviceDeploymentId
    ? "[lat] ASC, [lon] ASC, [deviceDeploymentID] ASC"
    : "[lat] ASC, [lon] ASC";
  const orderBy =
    rankBy === "count"
      ? `ORDER BY [exceedanceCount] DESC, [peakValue] DESC, ${tieBreaker}`
      : `ORDER BY [peakValue] DESC, [exceedanceCount] DESC, ${tieBreaker}`;

  const countSql = `
    SELECT COUNT(*) AS [total]
    FROM (
      SELECT 1 AS [station]
      FROM [dbo].[${tableName}]
      ${whereClause}
      GROUP BY ${groupByCols}
    ) AS exceedance_stations
  `;

  const dataSql = `
    SELECT
      [lat],
      [lon],
      ${selectDevice},
      COUNT(*) AS [exceedanceCount],
      MAX(${castVarExpr}) AS [peakValue],
      AVG(${castVarExpr}) AS [meanValue],
      MIN([time]) AS [firstExceedanceTime],
      MAX([time]) AS [lastExceedanceTime]
    FROM [dbo].[${tableName}]
    ${whereClause}
    GROUP BY ${groupByCols}
    ${orderBy}
    OFFSET @offset ROWS
    FETCH NEXT @limit ROWS ONLY
  `;

  const [countRes, dataRes] = await Promise.all([
    db.query<CountRow>(countSql, queryParams),
    db.query<RawExceedanceRow>(dataSql, { ...queryParams, offset, limit }),
  ]);

  const total = Number(countRes.recordset[0]?.total ?? 0);
  const exceedances: ExceedanceStation[] = dataRes.recordset
    .filter(
      (row) =>
        row.lat !== null &&
        row.lat !== undefined &&
        row.lon !== null &&
        row.lon !== undefined &&
        row.peakValue !== null &&
        row.peakValue !== undefined &&
        Number.isFinite(Number(row.lat)) &&
        Number.isFinite(Number(row.lon)) &&
        Number.isFinite(Number(row.peakValue)) &&
        Number.isFinite(Number(row.exceedanceCount)),
    )
    .map((row) => ({
      lat: Number(row.lat),
      lon: Number(row.lon),
      deviceDeploymentId: toTrimmedString(row.deviceDeploymentId),
      exceedanceCount: Number(row.exceedanceCount),
      peakValue: Number(row.peakValue),
      meanValue: toOptionalFiniteNumber(row.meanValue),
      firstExceedanceTime: toIsoString(row.firstExceedanceTime),
      lastExceedanceTime: toIsoString(row.lastExceedanceTime),
    }));

  return {
    datasetName,
    tableName,
    variable: variableName,
    threshold,
    rankBy,
    hasDeviceDeploymentId,
    exceedances,
    pagination: buildPageMeta(total, limit, offset, exceedances.length),
  };
}

/**
 * Verifies CMAP node connectivity and CRESST Table 1 / Figure 3 parity by executing
 * `EXEC dbo.uspCatalog`, computing live row count, distinct station count, spatial/temporal
 * bounds, and annual observation counts (`YEAR([time])`) for an allowlisted dataset.
 */
export async function getNodeHealth(
  db: DbClient,
  input: NodeHealthInput = {},
): Promise<NodeHealthResult> {
  const datasetName = resolveOptionalNonEmptyString(
    input.datasetName,
    "datasetName",
    DEFAULT_HEALTH_DATASET,
  );

  const validated = await validateDatasetAndVariable(db, datasetName);
  const tableName = validated.tableName;

  const catalogRes = await db.query<Record<string, unknown>>("EXEC [dbo].[uspCatalog]");

  const catalogEntries: CatalogEntryMatch[] = catalogRes.recordset
    .map((row) => ({
      variable: getCaseInsensitiveField(row, ["Variable", "Short_Name"]),
      tableName: getCaseInsensitiveField(row, ["Table_Name", "TableName"]),
      longName: getCaseInsensitiveField(row, ["Long_Name", "Dataset_Long_Name"]),
      unit: getCaseInsensitiveField(row, ["Unit", "Units"]),
      make: getCaseInsensitiveField(row, ["Make"]),
      sensor: getCaseInsensitiveField(row, ["Sensor"]),
    }))
    .filter((entry) => {
      const entryTable = entry.tableName?.toLowerCase();
      return (
        entryTable === tableName.toLowerCase() ||
        entryTable === datasetName.toLowerCase()
      );
    });

  const presentCols = await inspectTableColumns(db, tableName, [
    "time",
    "lat",
    "lon",
    "deviceDeploymentID",
  ]);

  if (!presentCols.has("time") || !presentCols.has("lat") || !presentCols.has("lon")) {
    throw new Error(
      `Dataset "${datasetName}" (table "${tableName}") does not expose standard CMAP [time], [lat], and [lon] columns for node health inspection.`,
    );
  }

  const hasDeviceDeploymentId = presentCols.has("deviceDeploymentID");

  const summarySql = hasDeviceDeploymentId
    ? `
      SELECT
        COUNT_BIG(*) AS [rowCount],
        COUNT(DISTINCT [deviceDeploymentID]) AS [distinctStations],
        MIN([time]) AS [minTime],
        MAX([time]) AS [maxTime],
        MIN(CAST([lat] AS float)) AS [minLat],
        MAX(CAST([lat] AS float)) AS [maxLat],
        MIN(CAST([lon] AS float)) AS [minLon],
        MAX(CAST([lon] AS float)) AS [maxLon]
      FROM [dbo].[${tableName}]
    `
    : `
      SELECT
        COUNT_BIG(*) AS [rowCount],
        MIN([time]) AS [minTime],
        MAX([time]) AS [maxTime],
        MIN(CAST([lat] AS float)) AS [minLat],
        MAX(CAST([lat] AS float)) AS [maxLat],
        MIN(CAST([lon] AS float)) AS [minLon],
        MAX(CAST([lon] AS float)) AS [maxLon]
      FROM [dbo].[${tableName}]
    `;

  const annualSql = `
    SELECT
      YEAR([time]) AS [year],
      COUNT_BIG(*) AS [observationCount]
    FROM [dbo].[${tableName}]
    WHERE [time] IS NOT NULL
    GROUP BY YEAR([time])
    ORDER BY YEAR([time]) ASC
  `;

  const distinctStationsSql = `
    SELECT COUNT_BIG(*) AS [distinctStations]
    FROM (
      SELECT DISTINCT [lat], [lon]
      FROM [dbo].[${tableName}]
      WHERE [lat] IS NOT NULL
        AND [lon] IS NOT NULL
    ) AS stations
  `;

  const [summaryRes, annualRes, stationCountRes] = await Promise.all([
    db.query<RawHealthSummaryRow>(summarySql),
    db.query<RawAnnualRow>(annualSql),
    hasDeviceDeploymentId
      ? Promise.resolve(null)
      : db.query<{ distinctStations?: number | string }>(distinctStationsSql),
  ]);

  const summary = summaryRes.recordset[0] ?? {};
  const rowCount = Number(summary.rowCount ?? 0);
  const distinctStations = hasDeviceDeploymentId
    ? Number(summary.distinctStations ?? 0)
    : Number(stationCountRes?.recordset[0]?.distinctStations ?? 0);

  const annualCounts: AnnualObservationCount[] = annualRes.recordset
    .map((row) => ({
      year: Number(row.year),
      observationCount: Number(row.observationCount ?? 0),
    }))
    .filter((entry) => Number.isFinite(entry.year) && Number.isFinite(entry.observationCount));

  return {
    status: "ok",
    datasetName,
    tableName,
    hasDeviceDeploymentId,
    uspCatalogVerified: catalogRes.recordset.length > 0 && catalogEntries.length > 0,
    uspCatalogRowCount: catalogRes.recordset.length,
    catalogEntries,
    rowCount: Number.isFinite(rowCount) ? rowCount : 0,
    distinctStations: Number.isFinite(distinctStations) ? distinctStations : 0,
    temporalBounds: {
      min: toIsoString(summary.minTime),
      max: toIsoString(summary.maxTime),
    },
    spatialBounds: {
      latMin: toOptionalFiniteNumber(summary.minLat),
      latMax: toOptionalFiniteNumber(summary.maxLat),
      lonMin: toOptionalFiniteNumber(summary.minLon),
      lonMax: toOptionalFiniteNumber(summary.maxLon),
    },
    annualCounts,
    checkedAt: new Date().toISOString(),
  };
}
