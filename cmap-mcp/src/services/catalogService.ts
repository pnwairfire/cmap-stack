import { validateDatasetAndVariable } from "../db/allowlist.js";
import type { DbClient } from "../db/client.js";
import { buildPageMeta, clampPagination, type PageMeta } from "../utils/pagination.js";
import { resolveOptionalNonEmptyString } from "../utils/validation.js";

const DEFAULT_DATASETS_LIMIT = 50;
const DEFAULT_STATIONS_LIMIT = 100;
const DEFAULT_STATIONS_DATASET = "tblAirNow";

export interface TemporalBounds {
  min: string | null;
  max: string | null;
}

export interface SpatialBounds {
  latMin: number | null;
  latMax: number | null;
  lonMin: number | null;
  lonMax: number | null;
  depthMin: number | null;
  depthMax: number | null;
}

export interface VariableStatsSummary {
  count: number | null;
  mean: number | null;
  std: number | null;
  min: number | null;
  p25: number | null;
  p50: number | null;
  p75: number | null;
  max: number | null;
}

export interface DatasetSummary {
  datasetId: number;
  datasetName: string;
  longName: string | null;
  dataSource: string | null;
  distributor: string | null;
  description: string | null;
  climatology: boolean | null;
  releaseDate: string | null;
  version: string | null;
  temporalBounds: TemporalBounds | null;
  spatialBounds: SpatialBounds | null;
  rowCount: number | null;
  statsSummary: Record<string, VariableStatsSummary> | null;
}

export interface ListDatasetsInput {
  search?: string;
  limit?: number;
  offset?: number;
}

export interface ListDatasetsResult {
  datasets: DatasetSummary[];
  pagination: PageMeta;
}

export interface GetVariableMetadataInput {
  datasetName: string;
  variableShortName?: string;
}

export interface VariableMetadata {
  variableId: number;
  datasetName: string;
  datasetLongName: string | null;
  tableName: string | null;
  shortName: string | null;
  longName: string | null;
  unit: string | null;
  sensor: string | null;
  make: string | null;
  temporalResolution: string | null;
  spatialResolution: string | null;
  studyDomain: string | null;
  processStage: string | null;
  temporalCoverageBegin: string | null;
  temporalCoverageEnd: string | null;
  latCoverageBegin: string | null;
  latCoverageEnd: string | null;
  lonCoverageBegin: string | null;
  lonCoverageEnd: string | null;
  gridMapping: string | null;
  keywords: string | null;
  comment: string | null;
  visualize: boolean;
  hasDepth: boolean | null;
}

export interface GetVariableMetadataResult {
  datasetName: string;
  tableName: string;
  variables: VariableMetadata[];
}

export interface ListStationsInput {
  datasetName?: string;
  latMin?: number;
  latMax?: number;
  lonMin?: number;
  lonMax?: number;
  limit?: number;
  offset?: number;
}

export interface StationSummary {
  lat: number;
  lon: number;
  deviceDeploymentId: string | null;
  observationCount: number;
  minTime: string | null;
  maxTime: string | null;
}

export interface ListStationsResult {
  datasetName: string;
  tableName: string;
  hasDeviceDeploymentId: boolean;
  stations: StationSummary[];
  pagination: PageMeta;
}

interface CountRow {
  total?: number;
}

interface DatasetRow {
  datasetId: number;
  datasetName: string;
  longName: string | null;
  dataSource: string | null;
  distributor: string | null;
  description: string | null;
  climatology: boolean | number | null;
  releaseDate: Date | string | number | null;
  version: string | number | null;
  jsonStats: string | null;
}

interface VariableRow {
  variableId: number;
  datasetName: string;
  datasetLongName: string | null;
  tableName: string | null;
  shortName: string | null;
  longName: string | null;
  unit: string | null;
  sensor: string | null;
  make: string | null;
  temporalResolution: string | null;
  spatialResolution: string | null;
  studyDomain: string | null;
  processStage: string | null;
  temporalCoverageBegin: Date | string | number | null;
  temporalCoverageEnd: Date | string | number | null;
  latCoverageBegin: string | number | null;
  latCoverageEnd: string | number | null;
  lonCoverageBegin: string | number | null;
  lonCoverageEnd: string | number | null;
  gridMapping: string | null;
  keywords: string | null;
  comment: string | null;
  visualize: number | boolean | null;
  hasDepth: boolean | number | null;
}

interface ColumnRow {
  COLUMN_NAME?: string;
}

interface StationRow {
  lat: number;
  lon: number;
  deviceDeploymentId: string | null;
  observationCount: number;
  minTime: Date | string | null;
  maxTime: Date | string | null;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_\[]/g, (ch) => `\\${ch}`);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function toTrimmedString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function toOptionalBoolean(value: unknown): boolean | null {
  if (typeof value === "boolean") {
    return value;
  }
  if (typeof value === "number") {
    return value !== 0;
  }
  return null;
}

function toIsoString(value: Date | string | number | null | undefined): string | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : null;
  }
  return toTrimmedString(value);
}

function toScalarString(value: string | number | null | undefined): string | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : null;
  }
  return toTrimmedString(value);
}

const COORDINATE_STAT_KEYS = new Set(["time", "lat", "lon", "depth"]);

function parseDatasetStats(rawJson: string | null): {
  temporalBounds: TemporalBounds | null;
  spatialBounds: SpatialBounds | null;
  rowCount: number | null;
  statsSummary: Record<string, VariableStatsSummary> | null;
} {
  if (typeof rawJson !== "string" || rawJson.trim().length === 0) {
    return {
      temporalBounds: null,
      spatialBounds: null,
      rowCount: null,
      statsSummary: null,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      temporalBounds: null,
      spatialBounds: null,
      rowCount: null,
      statsSummary: null,
    };
  }

  if (!isPlainObject(parsed)) {
    return {
      temporalBounds: null,
      spatialBounds: null,
      rowCount: null,
      statsSummary: null,
    };
  }

  const timeObj = isPlainObject(parsed.time) ? parsed.time : undefined;
  const latObj = isPlainObject(parsed.lat) ? parsed.lat : undefined;
  const lonObj = isPlainObject(parsed.lon) ? parsed.lon : undefined;
  const depthObj = isPlainObject(parsed.depth) ? parsed.depth : undefined;

  const timeMin = toTrimmedString(timeObj?.min);
  const timeMax = toTrimmedString(timeObj?.max);
  const temporalBounds: TemporalBounds | null =
    timeMin !== null || timeMax !== null ? { min: timeMin, max: timeMax } : null;

  const latMin = toFiniteNumber(latObj?.min);
  const latMax = toFiniteNumber(latObj?.max);
  const lonMin = toFiniteNumber(lonObj?.min);
  const lonMax = toFiniteNumber(lonObj?.max);
  const depthMin = toFiniteNumber(depthObj?.min);
  const depthMax = toFiniteNumber(depthObj?.max);

  const hasSpatial =
    latMin !== null ||
    latMax !== null ||
    lonMin !== null ||
    lonMax !== null ||
    depthMin !== null ||
    depthMax !== null;

  const spatialBounds: SpatialBounds | null = hasSpatial
    ? { latMin, latMax, lonMin, lonMax, depthMin, depthMax }
    : null;

  const rowCount = toFiniteNumber(latObj?.count) ?? toFiniteNumber(timeObj?.count);

  const varEntries: Record<string, VariableStatsSummary> = {};
  for (const [key, val] of Object.entries(parsed)) {
    if (COORDINATE_STAT_KEYS.has(key) || !isPlainObject(val)) {
      continue;
    }
    varEntries[key] = {
      count: toFiniteNumber(val.count),
      mean: toFiniteNumber(val.mean),
      std: toFiniteNumber(val.std),
      min: toFiniteNumber(val.min),
      p25: toFiniteNumber(val["25%"]),
      p50: toFiniteNumber(val["50%"]),
      p75: toFiniteNumber(val["75%"]),
      max: toFiniteNumber(val.max),
    };
  }

  return {
    temporalBounds,
    spatialBounds,
    rowCount,
    statsSummary: Object.keys(varEntries).length > 0 ? varEntries : null,
  };
}

/**
 * Lists registered CMAP datasets from `dbo.tblDatasets` joined with `dbo.tblDataset_Stats`.
 * Supports optional keyword filtering across name, description, and source, with bounded pagination.
 */
export async function listDatasets(
  db: DbClient,
  input: ListDatasetsInput = {},
): Promise<ListDatasetsResult> {
  const { limit, offset } = clampPagination(input.limit, input.offset, DEFAULT_DATASETS_LIMIT);
  const trimmedSearch = input.search?.trim();
  const searchPattern =
    trimmedSearch !== undefined && trimmedSearch.length > 0
      ? `%${escapeLikePattern(trimmedSearch)}%`
      : null;

  const whereClause = `
    WHERE (
      @searchPattern IS NULL
      OR d.[Dataset_Name] LIKE @searchPattern ESCAPE '\\'
      OR d.[Dataset_Long_Name] LIKE @searchPattern ESCAPE '\\'
      OR d.[Description] LIKE @searchPattern ESCAPE '\\'
      OR d.[Data_Source] LIKE @searchPattern ESCAPE '\\'
    )
  `;

  const countSql = `
    SELECT COUNT(*) AS [total]
    FROM [dbo].[tblDatasets] AS d
    ${whereClause}
  `;

  const dataSql = `
    SELECT
      d.[ID] AS [datasetId],
      d.[Dataset_Name] AS [datasetName],
      d.[Dataset_Long_Name] AS [longName],
      d.[Data_Source] AS [dataSource],
      d.[Distributor] AS [distributor],
      d.[Description] AS [description],
      d.[Climatology] AS [climatology],
      d.[Dataset_Release_Date] AS [releaseDate],
      d.[Dataset_Version] AS [version],
      s.[JSON_stats] AS [jsonStats]
    FROM [dbo].[tblDatasets] AS d
    LEFT JOIN [dbo].[tblDataset_Stats] AS s
      ON s.[Dataset_ID] = d.[ID]
    ${whereClause}
    ORDER BY d.[Dataset_Name] ASC, d.[ID] ASC
    OFFSET @offset ROWS
    FETCH NEXT @limit ROWS ONLY
  `;

  const [countRes, dataRes] = await Promise.all([
    db.query<CountRow>(countSql, { searchPattern }),
    db.query<DatasetRow>(dataSql, { searchPattern, offset, limit }),
  ]);

  const total = Number(countRes.recordset[0]?.total ?? 0);
  const datasets: DatasetSummary[] = dataRes.recordset.map((row) => {
    const parsedStats = parseDatasetStats(row.jsonStats);
    return {
      datasetId: Number(row.datasetId),
      datasetName: row.datasetName,
      longName: toTrimmedString(row.longName),
      dataSource: toTrimmedString(row.dataSource),
      distributor: toTrimmedString(row.distributor),
      description: toTrimmedString(row.description),
      climatology: toOptionalBoolean(row.climatology),
      releaseDate: toIsoString(row.releaseDate),
      version: toScalarString(row.version),
      temporalBounds: parsedStats.temporalBounds,
      spatialBounds: parsedStats.spatialBounds,
      rowCount: parsedStats.rowCount,
      statsSummary: parsedStats.statsSummary,
    };
  });

  return {
    datasets,
    pagination: buildPageMeta(total, limit, offset, datasets.length),
  };
}

/**
 * Retrieves detailed CMAP variable metadata for an allowlisted dataset (and optional variable).
 * Joins `tblVariables` with `tblDatasets`, `tblSensors`, `tblMakes`, `tblTemporal_Resolutions`,
 * `tblSpatial_Resolutions`, `tblStudy_Domains`, and `tblProcess_Stages`.
 */
export async function getVariableMetadata(
  db: DbClient,
  input: GetVariableMetadataInput,
): Promise<GetVariableMetadataResult> {
  const datasetName = input.datasetName.trim();
  const variableShortName =
    input.variableShortName !== undefined ? input.variableShortName.trim() : undefined;

  const validated = await validateDatasetAndVariable(db, datasetName, variableShortName);

  const sql = `
    SELECT
      v.[ID] AS [variableId],
      d.[Dataset_Name] AS [datasetName],
      d.[Dataset_Long_Name] AS [datasetLongName],
      v.[Table_Name] AS [tableName],
      v.[Short_Name] AS [shortName],
      v.[Long_Name] AS [longName],
      v.[Unit] AS [unit],
      sen.[Sensor] AS [sensor],
      mk.[Make] AS [make],
      tr.[Temporal_Resolution] AS [temporalResolution],
      sr.[Spatial_Resolution] AS [spatialResolution],
      sd.[Study_Domain] AS [studyDomain],
      ps.[Process_Stage_Long] AS [processStage],
      v.[Temporal_Coverage_Begin] AS [temporalCoverageBegin],
      v.[Temporal_Coverage_End] AS [temporalCoverageEnd],
      v.[Lat_Coverage_Begin] AS [latCoverageBegin],
      v.[Lat_Coverage_End] AS [latCoverageEnd],
      v.[Lon_Coverage_Begin] AS [lonCoverageBegin],
      v.[Lon_Coverage_End] AS [lonCoverageEnd],
      v.[Grid_Mapping] AS [gridMapping],
      v.[Keywords] AS [keywords],
      v.[Comment] AS [comment],
      v.[Visualize] AS [visualize],
      v.[Has_Depth] AS [hasDepth]
    FROM [dbo].[tblVariables] AS v
    INNER JOIN [dbo].[tblDatasets] AS d
      ON d.[ID] = v.[Dataset_ID]
    LEFT JOIN [dbo].[tblSensors] AS sen
      ON sen.[ID] = v.[Sensor_ID]
    LEFT JOIN [dbo].[tblMakes] AS mk
      ON mk.[ID] = v.[Make_ID]
    LEFT JOIN [dbo].[tblTemporal_Resolutions] AS tr
      ON tr.[ID] = v.[Temporal_Res_ID]
    LEFT JOIN [dbo].[tblSpatial_Resolutions] AS sr
      ON sr.[ID] = v.[Spatial_Res_ID]
    LEFT JOIN [dbo].[tblStudy_Domains] AS sd
      ON sd.[ID] = v.[Study_Domain_ID]
    LEFT JOIN [dbo].[tblProcess_Stages] AS ps
      ON ps.[ID] = v.[Process_ID]
    WHERE (d.[Dataset_Name] = @datasetName OR v.[Table_Name] = @datasetName)
      AND (@variableShortName IS NULL OR v.[Short_Name] = @variableShortName)
    ORDER BY v.[Short_Name] ASC, v.[ID] ASC
  `;

  const result = await db.query<VariableRow>(sql, {
    datasetName,
    variableShortName: validated.variableName ?? null,
  });

  const variables: VariableMetadata[] = result.recordset.map((row) => ({
    variableId: Number(row.variableId),
    datasetName: row.datasetName,
    datasetLongName: toTrimmedString(row.datasetLongName),
    tableName: toTrimmedString(row.tableName),
    shortName: toTrimmedString(row.shortName),
    longName: toTrimmedString(row.longName),
    unit: toTrimmedString(row.unit),
    sensor: toTrimmedString(row.sensor),
    make: toTrimmedString(row.make),
    temporalResolution: toTrimmedString(row.temporalResolution),
    spatialResolution: toTrimmedString(row.spatialResolution),
    studyDomain: toTrimmedString(row.studyDomain),
    processStage: toTrimmedString(row.processStage),
    temporalCoverageBegin: toIsoString(row.temporalCoverageBegin),
    temporalCoverageEnd: toIsoString(row.temporalCoverageEnd),
    latCoverageBegin: toScalarString(row.latCoverageBegin),
    latCoverageEnd: toScalarString(row.latCoverageEnd),
    lonCoverageBegin: toScalarString(row.lonCoverageBegin),
    lonCoverageEnd: toScalarString(row.lonCoverageEnd),
    gridMapping: toTrimmedString(row.gridMapping),
    keywords: toTrimmedString(row.keywords),
    comment: toTrimmedString(row.comment),
    visualize: Number(row.visualize ?? 0) === 1 || row.visualize === true,
    hasDepth: toOptionalBoolean(row.hasDepth),
  }));

  return {
    datasetName,
    tableName: validated.tableName,
    variables,
  };
}

/**
 * Lists distinct station locations (`lat`, `lon`, and `deviceDeploymentID` when present on the table)
 * for an allowlisted CMAP dataset (default `tblAirNow`), with optional bounding-box filtering
 * and bounded pagination (`default 100`, `max 1000`).
 */
export async function listStations(
  db: DbClient,
  input: ListStationsInput = {},
): Promise<ListStationsResult> {
  const datasetName = resolveOptionalNonEmptyString(
    input.datasetName,
    "datasetName",
    DEFAULT_STATIONS_DATASET,
  );

  if (
    input.latMin !== undefined &&
    input.latMax !== undefined &&
    input.latMin > input.latMax
  ) {
    throw new Error("Invalid bounding box: latMin cannot be greater than latMax.");
  }
  if (
    input.lonMin !== undefined &&
    input.lonMax !== undefined &&
    input.lonMin > input.lonMax
  ) {
    throw new Error("Invalid bounding box: lonMin cannot be greater than lonMax.");
  }

  const { limit, offset } = clampPagination(input.limit, input.offset, DEFAULT_STATIONS_LIMIT);
  const validated = await validateDatasetAndVariable(db, datasetName);
  const tableName = validated.tableName;

  const colRes = await db.query<ColumnRow>(
    `
      SELECT [COLUMN_NAME]
      FROM [INFORMATION_SCHEMA].[COLUMNS]
      WHERE [TABLE_SCHEMA] = 'dbo'
        AND [TABLE_NAME] = @tableName
        AND [COLUMN_NAME] IN ('deviceDeploymentID', 'lat', 'lon', 'time')
    `,
    { tableName },
  );

  const presentCols = new Set(
    colRes.recordset
      .map((r) => r.COLUMN_NAME)
      .filter((name): name is string => typeof name === "string"),
  );

  if (!presentCols.has("lat") || !presentCols.has("lon") || !presentCols.has("time")) {
    throw new Error(
      `Dataset "${datasetName}" (table "${tableName}") does not expose standard CMAP [time], [lat], and [lon] columns for station listing.`,
    );
  }

  const hasDeviceDeploymentId = presentCols.has("deviceDeploymentID");

  const bboxParams = {
    latMin: input.latMin ?? null,
    latMax: input.latMax ?? null,
    lonMin: input.lonMin ?? null,
    lonMax: input.lonMax ?? null,
  };

  const whereClause = `
    WHERE [lat] IS NOT NULL
      AND [lon] IS NOT NULL
      AND (@latMin IS NULL OR [lat] >= @latMin)
      AND (@latMax IS NULL OR [lat] <= @latMax)
      AND (@lonMin IS NULL OR [lon] >= @lonMin)
      AND (@lonMax IS NULL OR [lon] <= @lonMax)
  `;

  const groupByClause = hasDeviceDeploymentId
    ? "GROUP BY [lat], [lon], [deviceDeploymentID]"
    : "GROUP BY [lat], [lon]";

  const orderByClause = hasDeviceDeploymentId
    ? "ORDER BY [deviceDeploymentID] ASC, [lat] ASC, [lon] ASC"
    : "ORDER BY [lat] ASC, [lon] ASC";

  const selectColumns = hasDeviceDeploymentId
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

  const countSql = `
    SELECT COUNT(*) AS [total]
    FROM (
      SELECT ${hasDeviceDeploymentId ? "[lat], [lon], [deviceDeploymentID]" : "[lat], [lon]"}
      FROM [dbo].[${tableName}]
      ${whereClause}
      ${groupByClause}
    ) AS stations
  `;

  const dataSql = `
    SELECT
      ${selectColumns}
    FROM [dbo].[${tableName}]
    ${whereClause}
    ${groupByClause}
    ${orderByClause}
    OFFSET @offset ROWS
    FETCH NEXT @limit ROWS ONLY
  `;

  const [countRes, dataRes] = await Promise.all([
    db.query<CountRow>(countSql, bboxParams),
    db.query<StationRow>(dataSql, { ...bboxParams, offset, limit }),
  ]);

  const total = Number(countRes.recordset[0]?.total ?? 0);
  const stations: StationSummary[] = dataRes.recordset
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
      lat: Number(row.lat),
      lon: Number(row.lon),
      deviceDeploymentId: toTrimmedString(row.deviceDeploymentId),
      observationCount: Number(row.observationCount),
      minTime: toIsoString(row.minTime),
      maxTime: toIsoString(row.maxTime),
    }));

  return {
    datasetName,
    tableName,
    hasDeviceDeploymentId,
    stations,
    pagination: buildPageMeta(total, limit, offset, stations.length),
  };
}
