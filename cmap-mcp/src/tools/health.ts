import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { DbClient } from "../db/client.js";
import { getNodeHealth, type NodeHealthResult } from "../services/analyticsService.js";
import { formatMcpError } from "../utils/errors.js";

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

const catalogEntryMatchSchema = z.object({
  variable: z.string().nullable(),
  tableName: z.string().nullable(),
  longName: z.string().nullable(),
  unit: z.string().nullable(),
  make: z.string().nullable(),
  sensor: z.string().nullable(),
});

const annualCountSchema = z.object({
  year: z.number(),
  observationCount: z.number(),
});

function formatHealthMarkdown(result: NodeHealthResult): string {
  const latBounds =
    result.spatialBounds.latMin !== null && result.spatialBounds.latMax !== null
      ? `${result.spatialBounds.latMin.toFixed(2)} to ${result.spatialBounds.latMax.toFixed(2)}`
      : "N/A";
  const lonBounds =
    result.spatialBounds.lonMin !== null && result.spatialBounds.lonMax !== null
      ? `${result.spatialBounds.lonMin.toFixed(2)} to ${result.spatialBounds.lonMax.toFixed(2)}`
      : "N/A";
  const timeBounds = `${result.temporalBounds.min ?? "?"} to ${result.temporalBounds.max ?? "?"}`;

  const lines = [
    `CRESST Node Health for **${result.datasetName}** (table \`${result.tableName}\`): **${result.status.toUpperCase()}**`,
    `- \`dbo.uspCatalog\` verified: **${result.uspCatalogVerified}** (${result.uspCatalogRowCount} total catalog rows, ${result.catalogEntries.length} matching dataset)`,
    `- Live row count: **${result.rowCount.toLocaleString("en-US")}**`,
    `- Distinct stations: **${result.distinctStations.toLocaleString("en-US")}**`,
    `- Temporal bounds: ${timeBounds}`,
    `- Spatial bounds: lat ${latBounds}, lon ${lonBounds}`,
  ];

  if (result.annualCounts.length > 0) {
    lines.push("", "Annual observation counts:");
    for (const entry of result.annualCounts) {
      lines.push(`- **${entry.year}**: ${entry.observationCount.toLocaleString("en-US")}`);
    }
  }

  return lines.join("\n");
}

/**
 * Registers CRESST node health & parity verification tools on `McpServer`:
 * - `cmap_node_health`
 */
export function registerHealthTools(server: McpServer, db: DbClient): void {
  server.registerTool(
    "cmap_node_health",
    {
      title: "CMAP Node Health & CRESST Verification",
      description:
        "Verify SQL Server connectivity and dbo.uspCatalog parity, and compute live row count, distinct station count, temporal/spatial bounds, and annual observation counts for an allowlisted CMAP dataset (default 'tblAirNow').",
      inputSchema: z.object({
        datasetName: z
          .string()
          .trim()
          .min(1)
          .optional()
          .describe("Allowlisted CMAP dataset or table name (default 'tblAirNow')."),
      }),
      outputSchema: z.object({
        status: z.literal("ok"),
        datasetName: z.string(),
        tableName: z.string(),
        hasDeviceDeploymentId: z.boolean(),
        uspCatalogVerified: z.boolean(),
        uspCatalogRowCount: z.number(),
        catalogEntries: z.array(catalogEntryMatchSchema),
        rowCount: z.number(),
        distinctStations: z.number(),
        temporalBounds: z.object({
          min: z.string().nullable(),
          max: z.string().nullable(),
        }),
        spatialBounds: z.object({
          latMin: z.number().nullable(),
          latMax: z.number().nullable(),
          lonMin: z.number().nullable(),
          lonMax: z.number().nullable(),
        }),
        annualCounts: z.array(annualCountSchema),
        checkedAt: z.string(),
      }),
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) => {
      try {
        const result = await getNodeHealth(db, args);
        return {
          content: [
            {
              type: "text",
              text: formatHealthMarkdown(result),
            },
          ],
          structuredContent: { ...result },
        };
      } catch (err) {
        return formatMcpError(err, "cmap_node_health");
      }
    },
  );
}
