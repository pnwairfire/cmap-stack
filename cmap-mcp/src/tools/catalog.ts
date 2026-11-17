import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { DbClient } from "../db/client.js";
import {
  getVariableMetadata,
  listDatasets,
  listStations,
  type DatasetSummary,
  type StationSummary,
  type VariableMetadata,
} from "../services/catalogService.js";
import { formatMcpError } from "../utils/errors.js";

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const pageMetaSchema = z.object({
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
  returned: z.number(),
  hasMore: z.boolean(),
  nextOffset: z.number().nullable(),
});

const variableStatsSummarySchema = z.object({
  count: z.number().nullable(),
  mean: z.number().nullable(),
  std: z.number().nullable(),
  min: z.number().nullable(),
  p25: z.number().nullable(),
  p50: z.number().nullable(),
  p75: z.number().nullable(),
  max: z.number().nullable(),
});

const datasetSummarySchema = z.object({
  datasetId: z.number(),
  datasetName: z.string(),
  longName: z.string().nullable(),
  dataSource: z.string().nullable(),
  distributor: z.string().nullable(),
  description: z.string().nullable(),
  climatology: z.boolean().nullable(),
  releaseDate: z.string().nullable(),
  version: z.string().nullable(),
  temporalBounds: z
    .object({
      min: z.string().nullable(),
      max: z.string().nullable(),
    })
    .nullable(),
  spatialBounds: z
    .object({
      latMin: z.number().nullable(),
      latMax: z.number().nullable(),
      lonMin: z.number().nullable(),
      lonMax: z.number().nullable(),
      depthMin: z.number().nullable(),
      depthMax: z.number().nullable(),
    })
    .nullable(),
  rowCount: z.number().nullable(),
  statsSummary: z.record(z.string(), variableStatsSummarySchema).nullable(),
});

const variableMetadataSchema = z.object({
  variableId: z.number(),
  datasetName: z.string(),
  datasetLongName: z.string().nullable(),
  tableName: z.string().nullable(),
  shortName: z.string().nullable(),
  longName: z.string().nullable(),
  unit: z.string().nullable(),
  sensor: z.string().nullable(),
  make: z.string().nullable(),
  temporalResolution: z.string().nullable(),
  spatialResolution: z.string().nullable(),
  studyDomain: z.string().nullable(),
  processStage: z.string().nullable(),
  temporalCoverageBegin: z.string().nullable(),
  temporalCoverageEnd: z.string().nullable(),
  latCoverageBegin: z.string().nullable(),
  latCoverageEnd: z.string().nullable(),
  lonCoverageBegin: z.string().nullable(),
  lonCoverageEnd: z.string().nullable(),
  gridMapping: z.string().nullable(),
  keywords: z.string().nullable(),
  comment: z.string().nullable(),
  visualize: z.boolean(),
  hasDepth: z.boolean().nullable(),
});

const stationSummarySchema = z.object({
  lat: z.number(),
  lon: z.number(),
  deviceDeploymentId: z.string().nullable(),
  observationCount: z.number(),
  minTime: z.string().nullable(),
  maxTime: z.string().nullable(),
});

function formatDatasetsMarkdown(
  datasets: DatasetSummary[],
  total: number,
  offset: number,
  hasMore: boolean,
  nextOffset: number | null,
): string {
  if (datasets.length === 0) {
    return "No datasets matched the query.";
  }
  const lines = [
    `Found **${total}** dataset(s) (showing ${datasets.length} from offset ${offset}).`,
    "",
  ];
  for (const ds of datasets) {
    const title = ds.longName ? `${ds.datasetName} — ${ds.longName}` : ds.datasetName;
    const timeRange = ds.temporalBounds
      ? `${ds.temporalBounds.min ?? "?"} to ${ds.temporalBounds.max ?? "?"}`
      : "N/A";
    const rows = ds.rowCount !== null ? ds.rowCount.toLocaleString("en-US") : "N/A";
    lines.push(`- **${title}** (rows: ${rows}, time: ${timeRange})`);
  }
  if (hasMore && nextOffset !== null) {
    lines.push("", `More results available; pass \`offset: ${nextOffset}\` for the next page.`);
  }
  return lines.join("\n");
}

function formatVariablesMarkdown(
  datasetName: string,
  tableName: string,
  variables: VariableMetadata[],
): string {
  if (variables.length === 0) {
    return `No variable metadata found for dataset "${datasetName}" (table "${tableName}").`;
  }
  const lines = [
    `Variable metadata for **${datasetName}** (table \`${tableName}\`): ${variables.length} variable(s).`,
    "",
  ];
  for (const v of variables) {
    const unit = v.unit ? ` [${v.unit}]` : "";
    const meta = [v.sensor, v.make, v.temporalResolution, v.spatialResolution, v.studyDomain]
      .filter(Boolean)
      .join(" · ");
    lines.push(
      `- **${v.shortName ?? "(unnamed)"}**${unit}${v.longName ? `: ${v.longName}` : ""}${meta ? ` (${meta})` : ""}`,
    );
  }
  return lines.join("\n");
}

function formatStationsMarkdown(
  datasetName: string,
  tableName: string,
  stations: StationSummary[],
  total: number,
  offset: number,
  hasMore: boolean,
  nextOffset: number | null,
): string {
  if (stations.length === 0) {
    return `No stations matched in **${datasetName}** (table \`${tableName}\`).`;
  }
  const lines = [
    `Found **${total}** station(s) in **${datasetName}** (table \`${tableName}\`, showing ${stations.length} from offset ${offset}).`,
    "",
  ];
  for (const st of stations) {
    const idLabel = st.deviceDeploymentId ?? "(no deviceDeploymentID)";
    lines.push(
      `- **${idLabel}** (${st.lat.toFixed(4)}, ${st.lon.toFixed(4)}) — ${st.observationCount.toLocaleString("en-US")} obs (${st.minTime ?? "?"} to ${st.maxTime ?? "?"})`,
    );
  }
  if (hasMore && nextOffset !== null) {
    lines.push("", `More stations available; pass \`offset: ${nextOffset}\` for the next page.`);
  }
  return lines.join("\n");
}

/**
 * Registers CMAP catalog and station discovery tools on `McpServer`:
 * - `cmap_list_datasets`
 * - `cmap_get_variable_metadata`
 * - `cmap_list_stations`
 */
export function registerCatalogTools(server: McpServer, db: DbClient): void {
  server.registerTool(
    "cmap_list_datasets",
    {
      title: "List CMAP Datasets",
      description:
        "List registered CMAP datasets from dbo.tblDatasets joined with dbo.tblDataset_Stats, with optional keyword search and bounded pagination.",
      inputSchema: z.object({
        search: z
          .string()
          .optional()
          .describe("Optional keyword filter matching dataset name, long name, description, or source."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(1000)
          .optional()
          .describe("Maximum datasets to return (default 50, max 1000)."),
        offset: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe("Pagination offset (default 0)."),
      }),
      outputSchema: z.object({
        datasets: z.array(datasetSummarySchema),
        pagination: pageMetaSchema,
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        const result = await listDatasets(db, args);
        return {
          content: [
            {
              type: "text",
              text: formatDatasetsMarkdown(
                result.datasets,
                result.pagination.total,
                result.pagination.offset,
                result.pagination.hasMore,
                result.pagination.nextOffset,
              ),
            },
          ],
          structuredContent: { ...result },
        };
      } catch (err) {
        return formatMcpError(err, "cmap_list_datasets");
      }
    },
  );

  server.registerTool(
    "cmap_get_variable_metadata",
    {
      title: "Get Variable Metadata",
      description:
        "Retrieve CMAP variable metadata (units, sensor, make, temporal/spatial resolution, study domain, coverage bounds) for an allowlisted dataset and optional variable.",
      inputSchema: z.object({
        datasetName: z
          .string()
          .trim()
          .min(1)
          .describe("CMAP dataset name or table name registered in tblDatasets/tblVariables (e.g. 'tblAirNow')."),
        variableShortName: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("Optional variable short name column (e.g. 'pm25')."),
      }),
      outputSchema: z.object({
        datasetName: z.string(),
        tableName: z.string(),
        variables: z.array(variableMetadataSchema),
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        const result = await getVariableMetadata(db, args);
        return {
          content: [
            {
              type: "text",
              text: formatVariablesMarkdown(
                result.datasetName,
                result.tableName,
                result.variables,
              ),
            },
          ],
          structuredContent: { ...result },
        };
      } catch (err) {
        return formatMcpError(err, "cmap_get_variable_metadata");
      }
    },
  );

  server.registerTool(
    "cmap_list_stations",
    {
      title: "List Monitoring Stations",
      description:
        "List distinct monitoring stations/locations (lat, lon, and deviceDeploymentID when present) with observation counts and time ranges for an allowlisted CMAP dataset (default 'tblAirNow').",
      inputSchema: z.object({
        datasetName: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("Allowlisted dataset or table name (default 'tblAirNow')."),
        latMin: z.number().min(-90).max(90).optional().describe("Minimum latitude (-90 to 90)."),
        latMax: z.number().min(-90).max(90).optional().describe("Maximum latitude (-90 to 90)."),
        lonMin: z.number().min(-180).max(180).optional().describe("Minimum longitude (-180 to 180)."),
        lonMax: z.number().min(-180).max(180).optional().describe("Maximum longitude (-180 to 180)."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(1000)
          .optional()
          .describe("Maximum stations to return (default 100, max 1000)."),
        offset: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe("Pagination offset (default 0)."),
      }),
      outputSchema: z.object({
        datasetName: z.string(),
        tableName: z.string(),
        hasDeviceDeploymentId: z.boolean(),
        stations: z.array(stationSummarySchema),
        pagination: pageMetaSchema,
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        const result = await listStations(db, args);
        return {
          content: [
            {
              type: "text",
              text: formatStationsMarkdown(
                result.datasetName,
                result.tableName,
                result.stations,
                result.pagination.total,
                result.pagination.offset,
                result.pagination.hasMore,
                result.pagination.nextOffset,
              ),
            },
          ],
          structuredContent: { ...result },
        };
      } catch (err) {
        return formatMcpError(err, "cmap_list_stations");
      }
    },
  );
}
