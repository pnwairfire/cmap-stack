import type { DbClient, SqlParamValue } from "./client.js";

const SAFE_IDENTIFIER_RE = /^[A-Za-z0-9_]+$/;

export interface ValidatedTarget {
  tableName: string;
  variableName?: string;
}

interface AllowlistRow {
  Dataset_Name?: string;
  Table_Name?: string;
  Short_Name?: string;
}

/**
 * Validates `datasetName` (and optional `variable`) against `dbo.tblDatasets` and
 * `dbo.tblVariables` using parameterized SQL, enforces exact match and `^[A-Za-z0-9_]+$`,
 * and returns the safe SQL table and variable column identifiers.
 */
export async function validateDatasetAndVariable(
  db: DbClient,
  datasetName: string,
  variable?: string,
): Promise<ValidatedTarget> {
  if (typeof datasetName !== "string" || datasetName.trim().length === 0) {
    throw new Error(
      "Dataset name is required and not registered in CMAP. Call cmap_list_datasets to see available datasets.",
    );
  }

  if (variable !== undefined && (typeof variable !== "string" || variable.trim().length === 0)) {
    throw new Error(
      `Variable name is empty and not registered for dataset "${datasetName}". Call cmap_list_datasets or cmap_get_variable_metadata to inspect valid variables.`,
    );
  }

  const params: Record<string, SqlParamValue> = { datasetName };
  let sql = `
    SELECT TOP 1
      d.[Dataset_Name],
      v.[Table_Name],
      v.[Short_Name]
    FROM [dbo].[tblDatasets] AS d
    INNER JOIN [dbo].[tblVariables] AS v
      ON v.[Dataset_ID] = d.[ID]
    WHERE (d.[Dataset_Name] = @datasetName OR v.[Table_Name] = @datasetName)
  `;

  if (variable !== undefined) {
    sql += " AND v.[Short_Name] = @variable";
    params.variable = variable;
  }

  const result = await db.query<AllowlistRow>(sql, params);
  const row = result.recordset[0];

  if (
    row === undefined ||
    (row.Dataset_Name !== datasetName && row.Table_Name !== datasetName)
  ) {
    const varContext = variable !== undefined ? ` with variable "${variable}"` : "";
    throw new Error(
      `Dataset "${datasetName}"${varContext} is not registered in CMAP (tblDatasets/tblVariables). Call cmap_list_datasets to see available datasets.`,
    );
  }

  const resolvedTable = row.Table_Name ?? row.Dataset_Name;
  if (typeof resolvedTable !== "string" || !SAFE_IDENTIFIER_RE.test(resolvedTable)) {
    throw new Error(
      `Dataset "${datasetName}" is not registered with a valid SQL table identifier. Call cmap_list_datasets to inspect registered datasets.`,
    );
  }

  if (variable !== undefined) {
    if (row.Short_Name !== variable || !SAFE_IDENTIFIER_RE.test(row.Short_Name)) {
      throw new Error(
        `Variable "${variable}" is not registered for dataset "${datasetName}" in CMAP (tblVariables). Call cmap_list_datasets or cmap_get_variable_metadata to see valid variables.`,
      );
    }
    return {
      tableName: resolvedTable,
      variableName: row.Short_Name,
    };
  }

  return { tableName: resolvedTable };
}
