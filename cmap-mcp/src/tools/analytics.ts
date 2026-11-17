import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { DbClient } from "../db/client.js";
import {
  aggregateTimeseries,
  findExceedances,
  type AggregatedBucket,
  type AggregationGranularity,
  type ExceedanceRankBy,
  type ExceedanceStation,
} from "../services/analyticsService.js";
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

const aggregatedBucketSchema = z.object({
  period: z.string(),
  minTime: z.string().nullable(),
  maxTime: z.string().nullable(),
  min: z.number().nullable(),
  max: z.number().nullable(),
  mean: z.number().nullable(),
  stddev: z.number().nullable(),
  count: z.number(),
});

const exceedanceStationSchema = z.object({
  lat: z.number(),
  lon: z.number(),
  deviceDeploymentId: z.string().nullable(),
  exceedanceCount: z.number(),
  peakValue: z.number(),
  meanValue: z.number().nullable(),
  firstExceedanceTime: z.string().nullable(),
  lastExceedanceTime: z.string().nullable(),
});

function formatNum(value: number | null, digits: number = 2): string {
  return value !== null ? value.toFixed(digits) : "N/A";
}

function formatAggregatedMarkdown(
  datasetName: string,
  tableName: string,
  variable: string,
  granularity: AggregationGranularity,
  buckets: AggregatedBucket[],
  total: number,
  offset: number,
  hasMore: boolean,
  nextOffset: number | null,
): string {
  if (buckets.length === 0) {
    return `No observations matched for **${datasetName}.${variable}** (table \`${tableName}\`, granularity \`${granularity}\`).`;
  }
  const lines = [
    `Aggregated **${total}** \`${granularity}\` bucket(s) for **${datasetName}.${variable}** (table \`${tableName}\`, showing ${buckets.length} from offset ${offset}).`,
    "",
  ];
  for (const b of buckets) {
    lines.push(
      `- **${b.period}**: mean=${formatNum(b.mean)}, min=${formatNum(b.min)}, max=${formatNum(b.max)}, stddev=${formatNum(b.stddev)}, n=${b.count.toLocaleString("en-US")}`,
    );
  }
  if (hasMore && nextOffset !== null) {
    lines.push("", `More buckets available; pass \`offset: ${nextOffset}\` for the next page.`);
  }
  return lines.join("\n");
}

function formatExceedancesMarkdown(
  datasetName: string,
  tableName: string,
  variable: string,
  threshold: number,
  rankBy: ExceedanceRankBy,
  exceedances: ExceedanceStation[],
  total: number,
  offset: number,
  hasMore: boolean,
  nextOffset: number | null,
): string {
  if (exceedances.length === 0) {
    return `No stations exceeded **${variable} >= ${threshold}** in **${datasetName}** (table \`${tableName}\`).`;
  }
  const lines = [
    `Found **${total}** station(s) with **${variable} >= ${threshold}** in **${datasetName}** (table \`${tableName}\`, ranked by \`${rankBy}\`, showing ${exceedances.length} from offset ${offset}).`,
    "",
  ];
  for (const ex of exceedances) {
    const idLabel = ex.deviceDeploymentId ?? "(no deviceDeploymentID)";
    lines.push(
      `- **${idLabel}** (${ex.lat.toFixed(4)}, ${ex.lon.toFixed(4)}): peak=**${ex.peakValue.toFixed(2)}**, mean=${formatNum(ex.meanValue)}, exceedances=${ex.exceedanceCount.toLocaleString("en-US")} (${ex.firstExceedanceTime ?? "?"} to ${ex.lastExceedanceTime ?? "?"})`,
    );
  }
  if (hasMore && nextOffset !== null) {
    lines.push("", `More stations available; pass \`offset: ${nextOffset}\` for the next page.`);
  }
  return lines.join("\n");
}

/**
 * Registers CMAP server-side analytics tools on `McpServer`:
 * - `cmap_aggregate_timeseries`
 * - `cmap_find_exceedances`
 */
export function registerAnalyticsTools(server: McpServer, db: DbClient): void {
  server.registerTool(
    "cmap_aggregate_timeseries",
    {
      title: "Aggregate Time Series",
      description:
        "Compute server-side temporal aggregations (hourly, daily, monthly, or overall min, max, mean, stddev, count) for an allowlisted CMAP dataset and variable over a required ISO-8601 time window.",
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
          .describe("Required inclusive start ISO-8601 timestamp (e.g. '2025-08-01T00:00:00Z')."),
        endTime: z
          .string()
          .trim()
          .min(1)
          .describe("Required inclusive end ISO-8601 timestamp (e.g. '2025-08-31T23:59:59Z')."),
        granularity: z
          .enum(["hourly", "daily", "monthly", "overall"])
          .optional()
          .describe("Temporal bucket granularity: hourly, daily (default), monthly, or overall."),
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
          .describe("Maximum buckets to return (default 100, max 1000)."),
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
        granularity: z.enum(["hourly", "daily", "monthly", "overall"]),
        hasDeviceDeploymentId: z.boolean(),
        buckets: z.array(aggregatedBucketSchema),
        pagination: pageMetaSchema,
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        const result = await aggregateTimeseries(db, args);
        return {
          content: [
            {
              type: "text",
              text: formatAggregatedMarkdown(
                result.datasetName,
                result.tableName,
                result.variable,
                result.granularity,
                result.buckets,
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
        return formatMcpError(err, "cmap_aggregate_timeseries");
      }
    },
  );

  server.registerTool(
    "cmap_find_exceedances",
    {
      title: "Find Threshold Exceedances",
      description:
        "Identify monitoring stations where a variable meets or exceeds a numeric threshold (default tblAirNow pm25 >= 35.5 ug/m3) over a required ISO-8601 time window, ranked by peak value or exceedance count.",
      inputSchema: z.object({
        datasetName: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("Allowlisted CMAP dataset or table name (default 'tblAirNow')."),
        variable: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("Registered variable short name column (default 'pm25')."),
        threshold: z
          .number()
          .optional()
          .describe("Inclusive exceedance threshold (default 35.5 ug/m3 for PM2.5)."),
        startTime: z
          .string()
          .trim()
          .min(1)
          .describe("Required inclusive start ISO-8601 timestamp (e.g. '2025-08-01T00:00:00Z')."),
        endTime: z
          .string()
          .trim()
          .min(1)
          .describe("Required inclusive end ISO-8601 timestamp (e.g. '2025-08-31T23:59:59Z')."),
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
        rankBy: z
          .enum(["peak", "count"])
          .optional()
          .describe("Ranking order: 'peak' (highest value first, default) or 'count' (most exceedances first)."),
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
        variable: z.string(),
        threshold: z.number(),
        rankBy: z.enum(["peak", "count"]),
        hasDeviceDeploymentId: z.boolean(),
        exceedances: z.array(exceedanceStationSchema),
        pagination: pageMetaSchema,
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        const result = await findExceedances(db, args);
        return {
          content: [
            {
              type: "text",
              text: formatExceedancesMarkdown(
                result.datasetName,
                result.tableName,
                result.variable,
                result.threshold,
                result.rankBy,
                result.exceedances,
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
        return formatMcpError(err, "cmap_find_exceedances");
      }
    },
  );
}
