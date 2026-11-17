import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { DbClient } from "../db/client.js";
import {
  findNearestStations,
  querySpatiotemporal,
  type NearestStation,
  type SpatiotemporalRow,
} from "../services/queryService.js";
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

const spatiotemporalRowSchema = z.object({
  time: z.string().nullable(),
  lat: z.number(),
  lon: z.number(),
  depth: z.number().nullable(),
  deviceDeploymentId: z.string().nullable(),
  value: z.union([z.number(), z.string()]).nullable(),
});

const nearestStationSchema = z.object({
  lat: z.number(),
  lon: z.number(),
  deviceDeploymentId: z.string().nullable(),
  distanceKm: z.number(),
  observationCount: z.number(),
  minTime: z.string().nullable(),
  maxTime: z.string().nullable(),
});

function formatSpatiotemporalMarkdown(
  datasetName: string,
  tableName: string,
  variable: string,
  rows: SpatiotemporalRow[],
  total: number,
  offset: number,
  hasMore: boolean,
  nextOffset: number | null,
): string {
  if (rows.length === 0) {
    return `No observations matched for **${datasetName}.${variable}** (table \`${tableName}\`).`;
  }
  const lines = [
    `Found **${total.toLocaleString("en-US")}** observation(s) for **${datasetName}.${variable}** (table \`${tableName}\`, showing ${rows.length} from offset ${offset}).`,
    "",
  ];
  for (const row of rows) {
    const station = row.deviceDeploymentId ? ` [${row.deviceDeploymentId}]` : "";
    const depth = row.depth !== null ? ` depth=${row.depth}m` : "";
    const val = row.value !== null ? String(row.value) : "null";
    lines.push(
      `- \`${row.time ?? "?"}\` (${row.lat.toFixed(4)}, ${row.lon.toFixed(4)})${station}${depth}: **${val}**`,
    );
  }
  if (hasMore && nextOffset !== null) {
    lines.push("", `More rows available; pass \`offset: ${nextOffset}\` for the next page.`);
  }
  return lines.join("\n");
}

function formatNearestStationsMarkdown(
  datasetName: string,
  tableName: string,
  center: { lat: number; lon: number },
  radiusKm: number,
  total: number,
  stations: NearestStation[],
): string {
  if (stations.length === 0) {
    return `No stations found within ${radiusKm} km of (${center.lat.toFixed(4)}, ${center.lon.toFixed(4)}) in **${datasetName}** (table \`${tableName}\`).`;
  }
  const lines = [
    `Found **${total}** station(s) within **${radiusKm} km** of (${center.lat.toFixed(4)}, ${center.lon.toFixed(4)}) in **${datasetName}** (table \`${tableName}\`, showing nearest ${stations.length}).`,
    "",
  ];
  for (const st of stations) {
    const idLabel = st.deviceDeploymentId ?? "(no deviceDeploymentID)";
    lines.push(
      `- **${idLabel}** — **${st.distanceKm.toFixed(2)} km** (${st.lat.toFixed(4)}, ${st.lon.toFixed(4)}, ${st.observationCount.toLocaleString("en-US")} obs, ${st.minTime ?? "?"} to ${st.maxTime ?? "?"})`,
    );
  }
  return lines.join("\n");
}

/**
 * Registers CMAP spatiotemporal and nearest-station query tools on `McpServer`:
 * - `cmap_query_spatiotemporal`
 * - `cmap_nearest_stations`
 */
export function registerQueryTools(server: McpServer, db: DbClient): void {
  server.registerTool(
    "cmap_query_spatiotemporal",
    {
      title: "Query Spatiotemporal Observations",
      description:
        "Query raw CMAP observations (time, lat, lon, depth, variable value, and deviceDeploymentID when present) from an allowlisted dataset within a required ISO-8601 time range and optional spatial/depth/station bounds.",
      inputSchema: z.object({
        datasetName: z
          .string()
          .trim()
          .min(1)
          .describe("Allowlisted CMAP dataset or table name (e.g. 'tblAirNow')."),
        variable: z
          .string()
          .trim()
          .min(1)
          .describe("Registered variable short name column (e.g. 'pm25')."),
        startTime: z
          .string()
          .trim()
          .min(1)
          .describe(
            "Required inclusive start timestamp in ISO-8601 format (e.g. '2025-08-01T00:00:00Z').",
          ),
        endTime: z
          .string()
          .trim()
          .min(1)
          .describe(
            "Required inclusive end timestamp in ISO-8601 format (e.g. '2025-08-02T00:00:00Z').",
          ),
        latMin: z.number().min(-90).max(90).optional().describe("Optional minimum latitude (-90 to 90)."),
        latMax: z.number().min(-90).max(90).optional().describe("Optional maximum latitude (-90 to 90)."),
        lonMin: z
          .number()
          .min(-180)
          .max(180)
          .optional()
          .describe("Optional minimum longitude (-180 to 180)."),
        lonMax: z
          .number()
          .min(-180)
          .max(180)
          .optional()
          .describe("Optional maximum longitude (-180 to 180)."),
        depthMin: z.number().optional().describe("Optional minimum depth in meters."),
        depthMax: z.number().optional().describe("Optional maximum depth in meters."),
        deviceDeploymentID: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("Optional station deviceDeploymentID filter (for datasets with deviceDeploymentID)."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(1000)
          .optional()
          .describe("Maximum rows to return (default 100, max 1000)."),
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
        variable: z.string(),
        hasDeviceDeploymentId: z.boolean(),
        rows: z.array(spatiotemporalRowSchema),
        pagination: pageMetaSchema,
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        const result = await querySpatiotemporal(db, args);
        return {
          content: [
            {
              type: "text",
              text: formatSpatiotemporalMarkdown(
                result.datasetName,
                result.tableName,
                result.variable,
                result.rows,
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
        return formatMcpError(err, "cmap_query_spatiotemporal");
      }
    },
  );

  server.registerTool(
    "cmap_nearest_stations",
    {
      title: "Find Nearest Monitoring Stations",
      description:
        "Find up to k (default 5, max 25) nearest distinct monitoring stations within radiusKm (default 50, max 500) of a target (lat, lon) coordinate for an allowlisted CMAP dataset (default 'tblAirNow').",
      inputSchema: z.object({
        lat: z.number().min(-90).max(90).describe("Target latitude in decimal degrees (-90 to 90)."),
        lon: z.number().min(-180).max(180).describe("Target longitude in decimal degrees (-180 to 180)."),
        radiusKm: z
          .number()
          .min(0)
          .optional()
          .describe("Search radius in kilometers (default 50; clamped to 0..500)."),
        k: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe("Maximum nearest stations to return (default 5; clamped to 1..25)."),
        datasetName: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("Allowlisted CMAP dataset or table name (default 'tblAirNow')."),
        startTime: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("Optional inclusive start ISO-8601 timestamp filter."),
        endTime: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("Optional inclusive end ISO-8601 timestamp filter."),
      }),
      outputSchema: z.object({
        datasetName: z.string(),
        tableName: z.string(),
        center: z.object({ lat: z.number(), lon: z.number() }),
        radiusKm: z.number(),
        k: z.number(),
        hasDeviceDeploymentId: z.boolean(),
        total: z.number(),
        stations: z.array(nearestStationSchema),
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        const result = await findNearestStations(db, args);
        return {
          content: [
            {
              type: "text",
              text: formatNearestStationsMarkdown(
                result.datasetName,
                result.tableName,
                result.center,
                result.radiusKm,
                result.total,
                result.stations,
              ),
            },
          ],
          structuredContent: { ...result },
        };
      } catch (err) {
        return formatMcpError(err, "cmap_nearest_stations");
      }
    },
  );
}
