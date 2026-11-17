import test from "node:test";
import assert from "node:assert/strict";
import { buildPageMeta, clampPagination } from "../../src/utils/pagination.js";

test("clampPagination enforces default 100 and max 1000", () => {
  assert.deepEqual(clampPagination(undefined, undefined), { limit: 100, offset: 0 });
  assert.deepEqual(clampPagination(5000, -5), { limit: 1000, offset: 0 });
});

test("clampPagination clamps minimum limit to 1, floors decimals, and respects custom defaultLimit", () => {
  assert.deepEqual(clampPagination(0, 10), { limit: 1, offset: 10 });
  assert.deepEqual(clampPagination(-25, 4.9), { limit: 1, offset: 4 });
  assert.deepEqual(clampPagination(25.8, 12), { limit: 25, offset: 12 });
  assert.deepEqual(clampPagination(undefined, undefined, 50), { limit: 50, offset: 0 });
  assert.deepEqual(clampPagination(Number.NaN, Number.POSITIVE_INFINITY, 2000), {
    limit: 1000,
    offset: 0,
  });
});

test("buildPageMeta computes hasMore and nextOffset accurately", () => {
  assert.deepEqual(buildPageMeta(250, 100, 0, 100), {
    total: 250,
    limit: 100,
    offset: 0,
    returned: 100,
    hasMore: true,
    nextOffset: 100,
  });

  assert.deepEqual(buildPageMeta(250, 100, 200, 50), {
    total: 250,
    limit: 100,
    offset: 200,
    returned: 50,
    hasMore: false,
    nextOffset: null,
  });

  assert.deepEqual(buildPageMeta(0, 100, 0, 0), {
    total: 0,
    limit: 100,
    offset: 0,
    returned: 0,
    hasMore: false,
    nextOffset: null,
  });
});
