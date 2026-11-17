import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { buildPoolConfig } from "../../src/db/client.js";
import type { AppConfig } from "../../src/config/env.js";

test("buildPoolConfig configures 30s requestTimeout, TLS options, and optional CA bundle", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cmap-mcp-cert-"));
  const caPath = path.join(tmpDir, "rds-ca.pem");
  fs.writeFileSync(caPath, "-----BEGIN CERTIFICATE-----\nFAKECERT\n-----END CERTIFICATE-----\n", "utf8");

  try {
    const baseConfig: AppConfig = {
      mssqlHost: "rds.example.internal",
      mssqlPort: 1433,
      mssqlDatabase: "Opedia",
      mssqlUser: "uw_cmap_reader",
      mssqlPassword: "secret",
      mssqlEncrypt: true,
      mssqlTrustServerCertificate: false,
      mssqlCaCertPath: caPath,
      transport: "stdio",
      httpPort: 3001,
    };

    const poolCfg = buildPoolConfig(baseConfig);
    assert.equal(poolCfg.server, "rds.example.internal");
    assert.equal(poolCfg.port, 1433);
    assert.equal(poolCfg.database, "Opedia");
    assert.equal(poolCfg.requestTimeout, 30000);
    assert.equal(poolCfg.options?.encrypt, true);
    assert.equal(poolCfg.options?.trustServerCertificate, false);
    assert.ok(poolCfg.options?.cryptoCredentialsDetails?.ca);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("buildPoolConfig throws clear error when MSSQL_CA_CERT_PATH does not exist", () => {
  const badConfig: AppConfig = {
    mssqlHost: "localhost",
    mssqlPort: 1433,
    mssqlDatabase: "Opedia",
    mssqlUser: "uw_cmap_reader",
    mssqlPassword: "secret",
    mssqlEncrypt: true,
    mssqlTrustServerCertificate: false,
    mssqlCaCertPath: "/nonexistent/path/rds-ca.pem",
    transport: "stdio",
    httpPort: 3001,
  };

  assert.throws(() => buildPoolConfig(badConfig), /CA certificate/i);
});
