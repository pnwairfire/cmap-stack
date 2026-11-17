export const DEFAULT_PAGE_LIMIT = 100;
export const MAX_PAGE_LIMIT = 1000;
export const MIN_PAGE_LIMIT = 1;

export interface PaginationBounds {
  limit: number;
  offset: number;
}

export interface PageMeta {
  total: number;
  limit: number;
  offset: number;
  returned: number;
  hasMore: boolean;
  nextOffset: number | null;
}

/**
 * Normalizes `limit` (default 100, clamped to 1..1000) and `offset` (min 0)
 * so SQL Server `OFFSET ... FETCH NEXT ...` queries remain bounded and valid.
 */
export function clampPagination(
  limit?: number,
  offset?: number,
  defaultLimit: number = DEFAULT_PAGE_LIMIT,
): PaginationBounds {
  const safeDefault = Number.isFinite(defaultLimit)
    ? Math.max(MIN_PAGE_LIMIT, Math.min(MAX_PAGE_LIMIT, Math.floor(defaultLimit)))
    : DEFAULT_PAGE_LIMIT;

  const clampedLimit =
    limit !== undefined && Number.isFinite(limit)
      ? Math.max(MIN_PAGE_LIMIT, Math.min(MAX_PAGE_LIMIT, Math.floor(limit)))
      : safeDefault;

  const clampedOffset =
    offset !== undefined && Number.isFinite(offset)
      ? Math.max(0, Math.floor(offset))
      : 0;

  return {
    limit: clampedLimit,
    offset: clampedOffset,
  };
}

/**
 * Computes consistent pagination metadata (`total`, `hasMore`, `nextOffset`)
 * from total matching rows, clamped `limit`/`offset`, and returned row count.
 */
export function buildPageMeta(
  totalOrCount: number,
  limit: number,
  offset: number,
  returned: number,
): PageMeta {
  const total = Number.isFinite(totalOrCount) ? Math.max(0, Math.floor(totalOrCount)) : 0;
  const safeReturned = Number.isFinite(returned) ? Math.max(0, Math.floor(returned)) : 0;
  const safeOffset = Number.isFinite(offset) ? Math.max(0, Math.floor(offset)) : 0;
  const hasMore = safeReturned > 0 && safeOffset + safeReturned < total;

  return {
    total,
    limit,
    offset: safeOffset,
    returned: safeReturned,
    hasMore,
    nextOffset: hasMore ? safeOffset + safeReturned : null,
  };
}
