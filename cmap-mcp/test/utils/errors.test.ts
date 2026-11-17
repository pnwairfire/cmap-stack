import test from "node:test";
import assert from "node:assert/strict";
import { formatMcpError } from "../../src/utils/errors.js";

test("formatMcpError logs full error to stderr and returns actionable timeout guidance", () => {
  const originalError = console.error;
  const logged: unknown[][] = [];
  console.error = (...args: unknown[]) => {
    logged.push(args);
  };

  try {
    const sqlTimeout = Object.assign(new Error("Timeout: Request failed to complete in 30000ms"), {
      code: "ETIMEOUT",
      name: "RequestError",
      serverName: "secret-rds-host.internal",
    });

    const res = formatMcpError(sqlTimeout, "cmap_query_spatiotemporal");
    assert.equal(res.isError, true);
    assert.equal(res.content.length, 1);
    const text = res.content[0]?.text ?? "";
    assert.match(text, /cmap_query_spatiotemporal/);
    assert.match(text, /timed out/i);
    assert.match(text, /cmap_aggregate_timeseries/);
    assert.doesNotMatch(text, /secret-rds-host\.internal/);
    assert.equal(logged.length, 1);
  } finally {
    console.error = originalError;
  }
});

test("formatMcpError hides raw SQL details on EREQUEST/ELOGIN and preserves safe validation errors", () => {
  const originalError = console.error;
  console.error = () => {};

  try {
    const sqlErr = Object.assign(new Error("Invalid object name 'dbo.tblSecret' on 10.0.1.42"), {
      code: "EREQUEST",
      name: "RequestError",
    });
    const sqlRes = formatMcpError(sqlErr, "cmap_list_stations");
    assert.equal(sqlRes.isError, true);
    assert.doesNotMatch(sqlRes.content[0]?.text ?? "", /10\.0\.1\.42|tblSecret/);

    const loginErr = Object.assign(new Error("Login failed for user 'uw_cmap_reader'"), {
      code: "ELOGIN",
      name: "ConnectionError",
    });
    const loginRes = formatMcpError(loginErr, "cmap_node_health");
    assert.equal(loginRes.isError, true);
    assert.doesNotMatch(loginRes.content[0]?.text ?? "", /uw_cmap_reader/);

    const validationErr = new Error('Dataset "tblMissing" is not registered in CMAP.');
    const valRes = formatMcpError(validationErr, "cmap_query_spatiotemporal");
    assert.equal(valRes.isError, true);
    assert.match(valRes.content[0]?.text ?? "", /tblMissing.*not registered/);
  } finally {
    console.error = originalError;
  }
});
