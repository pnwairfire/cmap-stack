/**
 * Normalizes an optional string input. When provided (`value !== undefined`),
 * rejects empty or whitespace-only values instead of silently falling back or
 * dropping filters.
 */
export function resolveOptionalNonEmptyString(
  value: string | undefined,
  fieldName: string,
): string | undefined;
export function resolveOptionalNonEmptyString(
  value: string | undefined,
  fieldName: string,
  defaultValue: string,
): string;
export function resolveOptionalNonEmptyString(
  value: string | undefined,
  fieldName: string,
  defaultValue?: string,
): string | undefined {
  if (value === undefined) {
    return defaultValue;
  }
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Invalid ${fieldName}: cannot be empty or whitespace-only.`);
  }
  return value.trim();
}
