import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../../src/config/env.js";

test("loadConfig parses valid env and applies defaults", () => {
  const cfg = loadConfig({
    MSSQL_HOST: "localhost",
    MSSQL_USER: "uw_cmap_reader",
    MSSQL_PASSWORD: "secret",
  });
  assert.equal(cfg.mssqlHost, "localhost");
  assert.equal(cfg.mssqlUser, "uw_cmap_reader");
  assert.equal(cfg.mssqlPassword, "secret");
  assert.equal(cfg.mssqlPort, 1433);
  assert.equal(cfg.mssqlDatabase, "Opedia");
  assert.equal(cfg.mssqlEncrypt, true);
  assert.equal(cfg.mssqlTrustServerCertificate, false);
  assert.equal(cfg.mssqlCaCertPath, undefined);
  assert.equal(cfg.transport, "stdio");
  assert.equal(cfg.httpPort, 3001);
  assert.equal(cfg.mcpApiKey, undefined);
});

test("loadConfig parses explicit overrides and boolean strings accurately", () => {
  const cfg = loadConfig({
    MSSQL_HOST: "rds.example.internal",
    MSSQL_PORT: "1434",
    MSSQL_DATABASE: "OpediaTest",
    MSSQL_USER: "reader",
    MSSQL_PASSWORD: "pw",
    MSSQL_ENCRYPT: "false",
    MSSQL_TRUST_SERVER_CERT: "true",
    MSSQL_CA_CERT_PATH: "/etc/ssl/certs/rds-ca.pem",
    MCP_TRANSPORT: "http",
    PORT: "8080",
    MCP_API_KEY: "test-api-key",
  });
  assert.equal(cfg.mssqlHost, "rds.example.internal");
  assert.equal(cfg.mssqlPort, 1434);
  assert.equal(cfg.mssqlDatabase, "OpediaTest");
  assert.equal(cfg.mssqlEncrypt, false);
  assert.equal(cfg.mssqlTrustServerCertificate, true);
  assert.equal(cfg.mssqlCaCertPath, "/etc/ssl/certs/rds-ca.pem");
  assert.equal(cfg.transport, "http");
  assert.equal(cfg.httpPort, 8080);
  assert.equal(cfg.mcpApiKey, "test-api-key");
});

test("loadConfig treats empty optional env vars as undefined", () => {
  const cfg = loadConfig({
    MSSQL_HOST: "localhost",
    MSSQL_USER: "uw_cmap_reader",
    MSSQL_PASSWORD: "secret",
    MSSQL_CA_CERT_PATH: "",
    MCP_API_KEY: "   ",
  });
  assert.equal(cfg.mssqlCaCertPath, undefined);
  assert.equal(cfg.mcpApiKey, undefined);
});

test("loadConfig throws actionable error when required MSSQL_HOST is missing", () => {
  assert.throws(
    () =>
      loadConfig({
        MSSQL_USER: "uw_cmap_reader",
        MSSQL_PASSWORD: "secret",
      }),
    /MSSQL_HOST/,
  );
});

test("loadConfig throws actionable error when required MSSQL_USER or MSSQL_PASSWORD is missing", () => {
  assert.throws(() => loadConfig({}), /MSSQL_HOST/);
  assert.throws(
    () =>
      loadConfig({
        MSSQL_HOST: "localhost",
        MSSQL_PASSWORD: "secret",
      }),
    /MSSQL_USER/,
  );
  assert.throws(
    () =>
      loadConfig({
        MSSQL_HOST: "localhost",
        MSSQL_USER: "uw_cmap_reader",
      }),
    /MSSQL_PASSWORD/,
  );
});

test("loadConfig rejects invalid port, boolean, or transport values", () => {
  assert.throws(
    () =>
      loadConfig({
        MSSQL_HOST: "localhost",
        MSSQL_USER: "uw_cmap_reader",
        MSSQL_PASSWORD: "secret",
        MSSQL_PORT: "not-a-number",
      }),
    /MSSQL_PORT/,
  );
  assert.throws(
    () =>
      loadConfig({
        MSSQL_HOST: "localhost",
        MSSQL_USER: "uw_cmap_reader",
        MSSQL_PASSWORD: "secret",
        MSSQL_ENCRYPT: "maybe",
      }),
    /MSSQL_ENCRYPT/,
  );
  assert.throws(
    () =>
      loadConfig({
        MSSQL_HOST: "localhost",
        MSSQL_USER: "uw_cmap_reader",
        MSSQL_PASSWORD: "secret",
        MCP_TRANSPORT: "websocket",
      }),
    /MCP_TRANSPORT/,
  );
});

test("loadConfig parses MCP_TRUST_PROXY defaults and integer/boolean values", () => {
  const base = {
    MSSQL_HOST: "localhost",
    MSSQL_USER: "uw_cmap_reader",
    MSSQL_PASSWORD: "secret",
  };
  assert.equal(loadConfig(base).trustProxy, false);
  assert.equal(loadConfig({ ...base, MCP_TRUST_PROXY: "1" }).trustProxy, 1);
  assert.equal(loadConfig({ ...base, MCP_TRUST_PROXY: "true" }).trustProxy, true);
  assert.throws(() => loadConfig({ ...base, MCP_TRUST_PROXY: "invalid" }), /MCP_TRUST_PROXY/);
});
