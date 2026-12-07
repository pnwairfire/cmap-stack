#!/usr/bin/env python3
"""Repeatable programmatic End-to-End (E2E) verification suite for the local CMAP stack.

Verifies all three active planes against the running local Docker Compose stack:
1. SQL Server (`Opedia`): schema, `dbo.uspCatalog`, AirNow + Fire Perimeters + HMS Smoke
   row counts, required bbox/temporal indexes, GeoJSON/Shapely geometry validity,
   `Visualize = 0` registration for polygon overlays, and overlapping space-time coverage.
2. `cmap-node-api` & `cmap-react` Nginx proxy: catalog endpoints, `visualizable-variables`
   exclusion of `Visualize = 0` polygon tables, `/api/data/polygons/fire-perimeters`
   (`mode=latest` vs `all`, `minAcres`, bbox filtering, `limit`/truncation metadata), and
   `/api/data/polygons/hms-smoke` (`mode=day` vs `all`, `densities` filtering, bbox filtering,
   GeoJSON FeatureCollection validity).
3. `cmap-mcp` HTTP transport: `/health` + security/rate-limit headers, `initialize`,
   `tools/list` (all 8 tools with read-only annotations), live execution of all 8 tools
   against `Opedia`, and allowlist/read-only/protocol enforcement.

Usage:
    uv run --project DBIngest python tests/e2e/verify_stack_e2e.py
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Any

import pyodbc
from shapely.geometry import shape


@dataclass
class CheckResult:
    suite: str
    name: str
    passed: bool
    duration_ms: float
    detail: str


class E2ERunner:
    def __init__(self) -> None:
        self.results: list[CheckResult] = []

    def run(self, suite: str, name: str, fn: Any) -> Any:
        t0 = time.perf_counter()
        try:
            detail = fn()
            elapsed = (time.perf_counter() - t0) * 1000.0
            self.results.append(
                CheckResult(
                    suite=suite,
                    name=name,
                    passed=True,
                    duration_ms=round(elapsed, 1),
                    detail=str(detail) if detail is not None else "OK",
                )
            )
            print(f"  [PASS] [{suite}] {name} ({elapsed:.1f} ms) - {detail}")
            return detail
        except Exception as exc:  # noqa: BLE001
            elapsed = (time.perf_counter() - t0) * 1000.0
            self.results.append(
                CheckResult(
                    suite=suite,
                    name=name,
                    passed=False,
                    duration_ms=round(elapsed, 1),
                    detail=f"{type(exc).__name__}: {exc}",
                )
            )
            print(f"  [FAIL] [{suite}] {name} ({elapsed:.1f} ms) - {type(exc).__name__}: {exc}")
            return None


def http_request(
    url: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    body: bytes | None = None,
    timeout: float = 30.0,
) -> tuple[int, dict[str, str], bytes]:
    req = urllib.request.Request(url, data=body, headers=headers or {}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            hdrs = {k.lower(): v for k, v in resp.headers.items()}
            return resp.status, hdrs, resp.read()
    except urllib.error.HTTPError as err:
        hdrs = {k.lower(): v for k, v in err.headers.items()}
        return err.code, hdrs, err.read()


def http_json(
    url: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    payload: dict[str, Any] | None = None,
    timeout: float = 30.0,
) -> tuple[int, dict[str, str], Any]:
    req_headers = dict(headers or {})
    body = None
    if payload is not None:
        body = json.dumps(payload).encode("utf-8")
        req_headers.setdefault("Content-Type", "application/json")
    status, resp_headers, raw = http_request(
        url, method=method, headers=req_headers, body=body, timeout=timeout
    )
    text = raw.decode("utf-8", errors="replace")
    parsed: Any = text
    if text.strip():
        try:
            parsed = json.loads(text)
        except json.JSONDecodeError:
            parsed = text
    return status, resp_headers, parsed


def connect_sql_server(
    server: str, port: int, database: str, user: str, password: str, tls_verify: bool
) -> pyodbc.Connection:
    trust = "no" if tls_verify else "yes"
    last_exc: Exception | None = None
    for driver in ("{ODBC Driver 18 for SQL Server}", "{ODBC Driver 17 for SQL Server}"):
        try:
            conn_str = (
                f"DRIVER={driver};SERVER={server},{port};DATABASE={database};"
                f"UID={user};PWD={password};Encrypt=yes;TrustServerCertificate={trust}"
            )
            return pyodbc.connect(conn_str, timeout=15)
        except pyodbc.Error as exc:
            last_exc = exc
    raise RuntimeError(f"Unable to connect to SQL Server at {server}:{port}: {last_exc}")


def assert_geojson_feature_collection(
    fc: Any,
    *,
    expected_layer: str,
    required_props: tuple[str, ...],
) -> None:
    assert isinstance(fc, dict), f"Expected dict, got {type(fc).__name__}"
    assert fc.get("type") == "FeatureCollection", f"Invalid GeoJSON type: {fc.get('type')}"
    assert isinstance(fc.get("features"), list), "features must be a list"
    meta = fc.get("meta")
    assert isinstance(meta, dict), "meta must be a dict"
    assert meta.get("layer") == expected_layer, f"Expected layer={expected_layer}, got {meta.get('layer')}"
    assert meta.get("returned") == len(fc["features"]), "meta.returned mismatch"

    for idx, feat in enumerate(fc["features"][:50]):
        assert feat.get("type") == "Feature", f"Feature[{idx}] missing type=Feature"
        geom = feat.get("geometry")
        assert isinstance(geom, dict) and geom.get("type") in ("Polygon", "MultiPolygon"), (
            f"Feature[{idx}] unexpected geometry type: {geom.get('type') if isinstance(geom, dict) else geom}"
        )
        shp = shape(geom)
        assert not shp.is_empty, f"Feature[{idx}] geometry is empty"
        assert shp.is_valid, f"Feature[{idx}] geometry is invalid"
        props = feat.get("properties")
        assert isinstance(props, dict), f"Feature[{idx}] missing properties"
        for key in required_props:
            assert key in props, f"Feature[{idx}] missing required property '{key}'"


def mcp_call(mcp_url: str, method: str, params: dict[str, Any] | None = None, req_id: int = 1) -> tuple[int, Any]:
    body: dict[str, Any] = {"jsonrpc": "2.0", "id": req_id, "method": method}
    if params is not None:
        body["params"] = params
    status, _hdrs, data = http_json(
        f"{mcp_url}/mcp",
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Accept": "application/json, text/event-stream",
        },
        payload=body,
    )
    return status, data


def run_db_checks(
    runner: E2ERunner,
    conn: pyodbc.Connection,
    *,
    dt1: str,
    dt2: str,
    lat1: float,
    lat2: float,
    lon1: float,
    lon2: float,
) -> dict[str, Any]:
    cursor = conn.cursor()
    metrics: dict[str, Any] = {}

    def check_catalog_and_visualize() -> str:
        cursor.execute("EXEC dbo.uspCatalog")
        cols = [col[0] for col in cursor.description]
        rows = [dict(zip(cols, r)) for r in cursor.fetchall()]
        assert len(rows) >= 3, f"Expected >= 3 catalog rows, got {len(rows)}"

        by_table = {r["Table_Name"]: r for r in rows}
        for tbl in ("tblAirNow", "tblFire_Perimeters", "tblHMS_Smoke_Plumes"):
            assert tbl in by_table, f"Table {tbl} missing from EXEC dbo.uspCatalog"

        assert int(by_table["tblAirNow"]["Visualize"]) == 1, "tblAirNow must have Visualize=1"
        assert int(by_table["tblFire_Perimeters"]["Visualize"]) == 0, "tblFire_Perimeters must have Visualize=0"
        assert int(by_table["tblHMS_Smoke_Plumes"]["Visualize"]) == 0, "tblHMS_Smoke_Plumes must have Visualize=0"

        for meta_tbl in ("tblDatasets", "tblVariables", "tblDataset_Stats", "tblKeywords", "tblDataset_Regions"):
            cursor.execute(f"SELECT COUNT(*) FROM dbo.{meta_tbl}")
            cnt = int(cursor.fetchone()[0])
            assert cnt > 0, f"Catalog table dbo.{meta_tbl} is empty"
            metrics[f"meta_{meta_tbl}"] = cnt

        metrics["uspCatalog_rows"] = len(rows)
        return (
            f"uspCatalog={len(rows)} rows; tblAirNow(Visualize=1), "
            f"tblFire_Perimeters(Visualize=0), tblHMS_Smoke_Plumes(Visualize=0)"
        )

    runner.run("db", "uspCatalog & catalog metadata registration", check_catalog_and_visualize)

    def check_row_counts_and_overlap() -> str:
        counts: dict[str, int] = {}
        for tbl in ("tblAirNow", "tblFire_Perimeters", "tblHMS_Smoke_Plumes"):
            cursor.execute(f"SELECT COUNT_BIG(*) FROM dbo.{tbl}")
            cnt = int(cursor.fetchone()[0])
            assert cnt > 0, f"dbo.{tbl} has 0 rows"
            counts[tbl] = cnt

        cursor.execute(
            """
            SELECT COUNT_BIG(*) FROM dbo.tblAirNow
            WHERE [time] >= ? AND [time] <= ?
              AND [lat] BETWEEN ? AND ? AND [lon] BETWEEN ? AND ?
            """,
            (dt1, dt2, lat1, lat2, lon1, lon2),
        )
        airnow_ov = int(cursor.fetchone()[0])
        assert airnow_ov > 0, "No tblAirNow rows in overlapping window/bbox"

        cursor.execute(
            """
            SELECT COUNT_BIG(*) FROM dbo.tblFire_Perimeters
            WHERE [time] >= ? AND [time] <= ?
              AND [min_lat] <= ? AND [max_lat] >= ?
              AND [min_lon] <= ? AND [max_lon] >= ?
            """,
            (dt1, dt2, lat2, lat1, lon2, lon1),
        )
        fire_ov = int(cursor.fetchone()[0])
        assert fire_ov > 0, "No tblFire_Perimeters rows in overlapping window/bbox"

        cursor.execute(
            """
            SELECT COUNT_BIG(*) FROM dbo.tblHMS_Smoke_Plumes
            WHERE [time] >= ? AND [time] <= ?
              AND [min_lat] <= ? AND [max_lat] >= ?
              AND [min_lon] <= ? AND [max_lon] >= ?
            """,
            (dt1, dt2, lat2, lat1, lon2, lon1),
        )
        smoke_ov = int(cursor.fetchone()[0])
        assert smoke_ov > 0, "No tblHMS_Smoke_Plumes rows in overlapping window/bbox"

        metrics["table_counts"] = counts
        metrics["overlap_counts"] = {
            "tblAirNow": airnow_ov,
            "tblFire_Perimeters": fire_ov,
            "tblHMS_Smoke_Plumes": smoke_ov,
        }
        return (
            f"total(AirNow={counts['tblAirNow']:,}, Fire={counts['tblFire_Perimeters']:,}, "
            f"Smoke={counts['tblHMS_Smoke_Plumes']:,}); "
            f"overlap(AirNow={airnow_ov:,}, Fire={fire_ov:,}, Smoke={smoke_ov:,})"
        )

    runner.run("db", "table row counts & overlapping space-time window", check_row_counts_and_overlap)

    def check_indexes() -> str:
        expected_indexes = {
            "tblAirNow": {"IX_tblAirNow_time_lat_lon_depth"},
            "tblFire_Perimeters": {
                "UX_tblFire_Perimeters_perimeter_id",
                "IX_tblFire_Perimeters_time_bbox",
                "IX_tblFire_Perimeters_incident_time",
            },
            "tblHMS_Smoke_Plumes": {
                "UX_tblHMS_Smoke_Plumes_plume_id",
                "IX_tblHMS_Smoke_Plumes_time_density_bbox",
            },
        }
        found_total = 0
        for tbl, req_idxs in expected_indexes.items():
            cursor.execute(
                """
                SELECT i.name
                FROM sys.indexes i
                JOIN sys.tables t ON i.object_id = t.object_id
                WHERE t.name = ? AND i.name IS NOT NULL
                """,
                (tbl,),
            )
            actual = {r[0] for r in cursor.fetchall()}
            missing = req_idxs - actual
            assert not missing, f"Missing indexes on {tbl}: {sorted(missing)}"
            found_total += len(req_idxs)
        return f"verified {found_total} required spatial/temporal/unique indexes across 3 tables"

    runner.run("db", "bbox, temporal, and deduplication indexes", check_indexes)

    def check_polygon_geometries() -> str:
        checked = 0
        for tbl in ("tblFire_Perimeters", "tblHMS_Smoke_Plumes"):
            cursor.execute(
                f"""
                SELECT [lat], [lon], [min_lat], [max_lat], [min_lon], [max_lon],
                       [vertex_count], [geometry_geojson]
                FROM dbo.{tbl}
                """
            )
            for row in cursor.fetchall():
                lat, lon, min_lat, max_lat, min_lon, max_lon, vcount, gj = row
                assert min_lat <= max_lat and min_lon <= max_lon, f"{tbl}: inverted bbox"
                assert min_lat <= lat <= max_lat and min_lon <= lon <= max_lon, f"{tbl}: centroid outside bbox"
                assert int(vcount) >= 4, f"{tbl}: vertex_count < 4"
                parsed = json.loads(gj)
                assert parsed.get("type") in ("Polygon", "MultiPolygon"), f"{tbl}: invalid geometry type"
                geom = shape(parsed)
                assert not geom.is_empty and geom.is_valid, f"{tbl}: invalid Shapely geometry"
                checked += 1
        return f"validated {checked} polygon GeoJSON geometries, bounding boxes, and centroids"

    runner.run("db", "polygon geometry validity & bbox invariants", check_polygon_geometries)

    cursor.close()
    return metrics


def run_api_checks(
    runner: E2ERunner,
    *,
    api_url: str,
    frontend_url: str,
    dt1: str,
    dt2: str,
    smoke_day: str,
    lat1: float,
    lat2: float,
    lon1: float,
    lon2: float,
) -> dict[str, Any]:
    metrics: dict[str, Any] = {}

    def check_catalog_endpoints() -> str:
        st, _, raw_csv = http_request(f"{api_url}/api/catalog")
        assert st == 200, f"/api/catalog failed: HTTP {st}"
        reader = csv.DictReader(io.StringIO(raw_csv.decode("utf-8", errors="replace")))
        cat_rows = list(reader)
        table_names = {item.get("Table_Name") for item in cat_rows}
        for tbl in ("tblAirNow", "tblFire_Perimeters", "tblHMS_Smoke_Plumes"):
            assert tbl in table_names, f"{tbl} missing from /api/catalog CSV"

        st_sc, _, sc = http_json(f"{api_url}/api/catalog/searchcatalog")
        assert st_sc == 200 and isinstance(sc, list), f"/api/catalog/searchcatalog failed: HTTP {st_sc}"
        sc_names = {item.get("Short_Name") for item in sc if isinstance(item, dict)}
        assert "tblAirNow" in sc_names, "tblAirNow missing from /api/catalog/searchcatalog"

        st_vis_an, _, vis_an = http_json(
            f"{api_url}/api/catalog/visualizable-variables?shortname=tblAirNow"
        )
        assert st_vis_an == 200 and isinstance(vis_an, dict), (
            f"/api/catalog/visualizable-variables?shortname=tblAirNow failed: HTTP {st_vis_an}"
        )
        assert len(vis_an.get("variables") or []) == 1, "Expected 1 visualizable variable (pm25) for tblAirNow"

        for poly_tbl in ("tblFire_Perimeters", "tblHMS_Smoke_Plumes"):
            st_vp, _, vis_p = http_json(
                f"{api_url}/api/catalog/visualizable-variables?shortname={poly_tbl}"
            )
            assert st_vp == 200 and isinstance(vis_p, dict), (
                f"/api/catalog/visualizable-variables?shortname={poly_tbl} failed: HTTP {st_vp}"
            )
            assert len(vis_p.get("variables") or []) == 0, (
                f"{poly_tbl} (Visualize=0) leaked into visualizable-variables"
            )

        metrics["api_catalog_rows"] = len(cat_rows)
        metrics["api_searchcatalog_rows"] = len(sc)
        return (
            f"/api/catalog={len(cat_rows)} CSV rows, /api/catalog/searchcatalog={len(sc)} datasets, "
            f"visualizable-variables(tblAirNow=1, polygon tables=0)"
        )

    runner.run("api", "catalog endpoints & Visualize=0 isolation", check_catalog_endpoints)

    def check_fire_perimeters_endpoint() -> str:
        base_params = {
            "dt1": dt1,
            "dt2": dt2,
            "lat1": lat1,
            "lat2": lat2,
            "lon1": lon1,
            "lon2": lon2,
        }
        qs_latest = urllib.parse.urlencode({**base_params, "mode": "latest"})
        st, _, fc_latest = http_json(f"{api_url}/api/data/polygons/fire-perimeters?{qs_latest}")
        assert st == 200, f"fire-perimeters mode=latest HTTP {st}"
        assert_geojson_feature_collection(
            fc_latest,
            expected_layer="fire-perimeters",
            required_props=("incident_id", "perimeter_id", "incident_name", "acres", "state", "time"),
        )
        assert fc_latest["meta"]["mode"] == "latest"
        assert len(fc_latest["features"]) > 0, "Expected >0 fire perimeters in Western US window"
        inc_ids = [f["properties"]["incident_id"] for f in fc_latest["features"]]
        assert len(inc_ids) == len(set(inc_ids)), "mode=latest returned duplicate incident_id values"

        qs_all = urllib.parse.urlencode({**base_params, "mode": "all"})
        st_all, _, fc_all = http_json(f"{api_url}/api/data/polygons/fire-perimeters?{qs_all}")
        assert st_all == 200, f"fire-perimeters mode=all HTTP {st_all}"
        assert_geojson_feature_collection(
            fc_all,
            expected_layer="fire-perimeters",
            required_props=("incident_id", "perimeter_id", "incident_name"),
        )
        assert fc_all["meta"]["mode"] == "all"
        assert fc_all["meta"]["totalMatched"] >= fc_latest["meta"]["totalMatched"], (
            "mode=all should match >= mode=latest rows"
        )

        # minAcres filter
        qs_acres = urllib.parse.urlencode({**base_params, "minAcres": 500})
        st_ac, _, fc_acres = http_json(f"{api_url}/api/data/polygons/fire-perimeters?{qs_acres}")
        assert st_ac == 200, f"fire-perimeters minAcres HTTP {st_ac}"
        assert len(fc_acres["features"]) > 0, "Expected >=1 fire perimeter with acres >= 500"
        for feat in fc_acres["features"]:
            assert (feat["properties"]["acres"] or 0) >= 500, "minAcres filter violated"

        # limit & truncation metadata
        qs_lim = urllib.parse.urlencode({**base_params, "limit": 2})
        st_lim, _, fc_lim = http_json(f"{api_url}/api/data/polygons/fire-perimeters?{qs_lim}")
        assert st_lim == 200, f"fire-perimeters limit=2 HTTP {st_lim}"
        assert len(fc_lim["features"]) <= 2
        if fc_lim["meta"]["totalMatched"] > 2:
            assert fc_lim["meta"]["truncated"] is True, "Expected meta.truncated=True when totalMatched > limit"

        # Out-of-bounds Antarctica bbox returns 0
        qs_empty = urllib.parse.urlencode(
            {"dt1": dt1, "dt2": dt2, "lat1": -85, "lat2": -75, "lon1": 10, "lon2": 20}
        )
        st_em, _, fc_empty = http_json(f"{api_url}/api/data/polygons/fire-perimeters?{qs_empty}")
        assert st_em == 200 and len(fc_empty["features"]) == 0, "Expected 0 fires in Antarctica bbox"

        metrics["api_fire_latest"] = len(fc_latest["features"])
        metrics["api_fire_all"] = len(fc_all["features"])
        metrics["api_fire_min500"] = len(fc_acres["features"])
        return (
            f"latest={len(fc_latest['features'])}, all={len(fc_all['features'])}, "
            f"minAcres>=500={len(fc_acres['features'])}, limit=2 truncated={fc_lim['meta']['truncated']}, "
            f"out-of-bbox=0"
        )

    runner.run("api", "GET /api/data/polygons/fire-perimeters modes/filters/truncation", check_fire_perimeters_endpoint)

    def check_hms_smoke_endpoint() -> str:
        base_params = {
            "dt1": dt1,
            "dt2": dt2,
            "lat1": lat1,
            "lat2": lat2,
            "lon1": lon1,
            "lon2": lon2,
        }
        # mode=day
        qs_day = urllib.parse.urlencode({**base_params, "mode": "day", "day": smoke_day})
        st_d, _, fc_day = http_json(f"{api_url}/api/data/polygons/hms-smoke?{qs_day}")
        assert st_d == 200, f"hms-smoke mode=day HTTP {st_d}"
        assert_geojson_feature_collection(
            fc_day,
            expected_layer="hms-smoke",
            required_props=("plume_id", "density", "satellite", "time"),
        )
        assert fc_day["meta"]["mode"] == "day" and fc_day["meta"]["day"] == smoke_day
        assert len(fc_day["features"]) > 0, f"Expected >0 HMS smoke plumes on {smoke_day}"

        # mode=all
        qs_all = urllib.parse.urlencode({**base_params, "mode": "all"})
        st_a, _, fc_all = http_json(f"{api_url}/api/data/polygons/hms-smoke?{qs_all}")
        assert st_a == 200, f"hms-smoke mode=all HTTP {st_a}"
        assert fc_all["meta"]["mode"] == "all"
        assert fc_all["meta"]["totalMatched"] >= fc_day["meta"]["totalMatched"]

        # densities filter (Heavy only)
        qs_heavy = urllib.parse.urlencode({**base_params, "mode": "day", "day": smoke_day, "densities": "Heavy"})
        st_h, _, fc_heavy = http_json(f"{api_url}/api/data/polygons/hms-smoke?{qs_heavy}")
        assert st_h == 200, f"hms-smoke densities=Heavy HTTP {st_h}"
        assert len(fc_heavy["features"]) > 0, "Expected >0 Heavy smoke plumes"
        assert all(f["properties"]["density"] == "Heavy" for f in fc_heavy["features"]), (
            "densities=Heavy returned non-Heavy plumes"
        )

        # empty densities short-circuit
        qs_none = urllib.parse.urlencode({**base_params, "mode": "day", "day": smoke_day, "densities": ""})
        st_n, _, fc_none = http_json(f"{api_url}/api/data/polygons/hms-smoke?{qs_none}")
        assert st_n == 200 and len(fc_none["features"]) == 0, "Expected 0 plumes when densities=''"

        # out-of-bounds bbox
        qs_oob = urllib.parse.urlencode(
            {"mode": "day", "day": smoke_day, "lat1": -85, "lat2": -75, "lon1": 10, "lon2": 20}
        )
        st_o, _, fc_oob = http_json(f"{api_url}/api/data/polygons/hms-smoke?{qs_oob}")
        assert st_o == 200 and len(fc_oob["features"]) == 0, "Expected 0 smoke plumes in Antarctica bbox"

        metrics["api_smoke_day"] = len(fc_day["features"])
        metrics["api_smoke_all"] = len(fc_all["features"])
        metrics["api_smoke_heavy"] = len(fc_heavy["features"])
        return (
            f"day({smoke_day})={len(fc_day['features'])}, all={len(fc_all['features'])}, "
            f"Heavy={len(fc_heavy['features'])}, empty_densities=0, out-of-bbox=0"
        )

    runner.run("api", "GET /api/data/polygons/hms-smoke day/all/densities/bbox", check_hms_smoke_endpoint)

    def check_frontend_and_nginx_proxy() -> str:
        st_home, _, body = http_request(f"{frontend_url}/")
        assert st_home == 200, f"Frontend GET / returned HTTP {st_home}"
        assert b"<div id=\"root\">" in body or b"CMAP" in body, "Frontend HTML missing expected root markup"

        qs = urllib.parse.urlencode(
            {"dt1": dt1, "dt2": dt2, "lat1": lat1, "lat2": lat2, "lon1": lon1, "lon2": lon2, "limit": 5}
        )
        st_px, _, fc = http_json(f"{frontend_url}/api/data/polygons/fire-perimeters?{qs}")
        assert st_px == 200 and fc.get("type") == "FeatureCollection", f"Nginx /api/ proxy failed: HTTP {st_px}"

        # Verify guest token issuance (used by unauthenticated visualization sessions)
        expires_ms = int((time.time() + 86400) * 1000)
        st_guest, guest_hdrs, _ = http_request(
            f"{frontend_url}/api/user/getguesttoken?expires={expires_ms}",
            headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) CMAP-E2E/1.0"},
        )
        assert st_guest == 200, f"GET /api/user/getguesttoken failed: HTTP {st_guest}"
        assert "guestToken=" in guest_hdrs.get("set-cookie", ""), "getguesttoken missing guestToken cookie"

        return (
            f"frontend HTTP 200 ({len(body):,} bytes); Nginx /api/ proxy returned {len(fc['features'])} fire features; "
            f"guest token issued HTTP 200"
        )

    runner.run("api", "frontend HTTP health & Nginx /api/ reverse proxy", check_frontend_and_nginx_proxy)
    return metrics


def run_mcp_checks(
    runner: E2ERunner,
    *,
    mcp_url: str,
    dt1: str,
    dt2: str,
    lat1: float,
    lat2: float,
    lon1: float,
    lon2: float,
) -> dict[str, Any]:
    metrics: dict[str, Any] = {}

    def check_health_and_protocol() -> str:
        st, hdrs, body = http_json(f"{mcp_url}/health")
        assert st == 200 and body == {"status": "ok"}, f"MCP /health failed: HTTP {st} {body}"
        assert hdrs.get("x-content-type-options") == "nosniff", "Missing helmet nosniff header"
        assert "ratelimit-limit" in hdrs, "Missing rate-limit headers"

        st_init, init_resp = mcp_call(
            mcp_url,
            "initialize",
            {
                "protocolVersion": "2025-11-25",
                "capabilities": {},
                "clientInfo": {"name": "cmap-e2e-verifier", "version": "1.0.0"},
            },
            req_id=1,
        )
        assert st_init == 200, f"MCP initialize failed: HTTP {st_init}"
        server_info = init_resp["result"]["serverInfo"]
        assert server_info["name"] == "airfire-cmap-mcp", f"Unexpected serverInfo: {server_info}"

        st_list, list_resp = mcp_call(mcp_url, "tools/list", req_id=2)
        assert st_list == 200, f"MCP tools/list failed: HTTP {st_list}"
        tools = list_resp["result"]["tools"]
        names = sorted(t["name"] for t in tools)
        expected = [
            "cmap_aggregate_timeseries",
            "cmap_find_exceedances",
            "cmap_get_variable_metadata",
            "cmap_list_datasets",
            "cmap_list_stations",
            "cmap_nearest_stations",
            "cmap_node_health",
            "cmap_query_spatiotemporal",
        ]
        assert names == expected, f"Tool list mismatch: {names}"
        for tool in tools:
            ann = tool.get("annotations") or {}
            assert ann.get("readOnlyHint") is True, f"{tool['name']} missing readOnlyHint=true"
            assert ann.get("destructiveHint") is False, f"{tool['name']} missing destructiveHint=false"

        metrics["mcp_tools"] = len(tools)
        return f"/health OK + helmet/ratelimit; server={server_info['name']} v{server_info['version']}; {len(tools)} read-only tools"

    runner.run("mcp", "HTTP /health, initialize, and 8 read-only tools/list", check_health_and_protocol)

    def call_tool(name: str, arguments: dict[str, Any], req_id: int) -> dict[str, Any]:
        st, resp = mcp_call(mcp_url, "tools/call", {"name": name, "arguments": arguments}, req_id=req_id)
        assert st == 200, f"tools/call {name} returned HTTP {st}: {resp}"
        assert "result" in resp, f"tools/call {name} missing result: {resp}"
        return resp["result"]

    def check_catalog_and_health_tools() -> str:
        ds_res = call_tool("cmap_list_datasets", {"limit": 20}, 10)
        assert not ds_res.get("isError"), f"cmap_list_datasets error: {ds_res}"
        ds_names = {d["datasetName"] for d in ds_res["structuredContent"]["datasets"]}
        assert "tblAirNow" in ds_names, f"tblAirNow missing in cmap_list_datasets: {ds_names}"

        var_res = call_tool(
            "cmap_get_variable_metadata",
            {"datasetName": "tblAirNow", "variableShortName": "pm25"},
            11,
        )
        assert not var_res.get("isError"), f"cmap_get_variable_metadata error: {var_res}"
        assert len(var_res["structuredContent"]["variables"]) == 1

        st_res = call_tool(
            "cmap_list_stations",
            {"datasetName": "tblAirNow", "latMin": lat1, "latMax": lat2, "lonMin": lon1, "lonMax": lon2, "limit": 20},
            12,
        )
        assert not st_res.get("isError"), f"cmap_list_stations error: {st_res}"
        station_total = st_res["structuredContent"]["pagination"]["total"]
        assert station_total > 0, "Expected >0 stations in Western US bbox"

        health_res = call_tool("cmap_node_health", {"datasetName": "tblAirNow"}, 13)
        assert not health_res.get("isError"), f"cmap_node_health error: {health_res}"
        h = health_res["structuredContent"]
        assert h["status"] == "ok" and h["uspCatalogVerified"] is True
        assert h["rowCount"] > 0 and h["distinctStations"] > 0

        metrics["mcp_node_health_rows"] = h["rowCount"]
        metrics["mcp_node_health_stations"] = h["distinctStations"]
        return (
            f"datasets={len(ds_names)}, western_stations={station_total}, "
            f"node_health(rows={h['rowCount']:,}, stations={h['distinctStations']:,}, uspCatalog=True)"
        )

    runner.run("mcp", "catalog & node_health tools against live Opedia", check_catalog_and_health_tools)

    def check_query_and_analytics_tools() -> str:
        q_res = call_tool(
            "cmap_query_spatiotemporal",
            {
                "datasetName": "tblAirNow",
                "variable": "pm25",
                "startTime": dt1,
                "endTime": dt2,
                "latMin": lat1,
                "latMax": lat2,
                "lonMin": lon1,
                "lonMax": lon2,
                "limit": 25,
            },
            20,
        )
        assert not q_res.get("isError"), f"cmap_query_spatiotemporal error: {q_res}"
        q_total = q_res["structuredContent"]["pagination"]["total"]
        assert q_total > 0 and len(q_res["structuredContent"]["rows"]) > 0

        near_res = call_tool(
            "cmap_nearest_stations",
            {"lat": 43.615, "lon": -116.202, "radiusKm": 150, "k": 5, "datasetName": "tblAirNow"},
            21,
        )
        assert not near_res.get("isError"), f"cmap_nearest_stations error: {near_res}"
        near_cnt = len(near_res["structuredContent"]["stations"])
        assert near_cnt > 0, "Expected >=1 station near Boise, ID within 150 km"

        agg_res = call_tool(
            "cmap_aggregate_timeseries",
            {
                "datasetName": "tblAirNow",
                "variable": "pm25",
                "startTime": dt1,
                "endTime": dt2,
                "granularity": "daily",
                "latMin": lat1,
                "latMax": lat2,
                "lonMin": lon1,
                "lonMax": lon2,
            },
            22,
        )
        assert not agg_res.get("isError"), f"cmap_aggregate_timeseries error: {agg_res}"
        buckets = agg_res["structuredContent"]["buckets"]
        assert len(buckets) > 0, "Expected >=1 daily aggregation bucket"

        exc_res = call_tool(
            "cmap_find_exceedances",
            {
                "datasetName": "tblAirNow",
                "variable": "pm25",
                "threshold": 35.5,
                "startTime": dt1,
                "endTime": dt2,
                "latMin": lat1,
                "latMax": lat2,
                "lonMin": lon1,
                "lonMax": lon2,
                "limit": 10,
            },
            23,
        )
        assert not exc_res.get("isError"), f"cmap_find_exceedances error: {exc_res}"
        exc_total = exc_res["structuredContent"]["pagination"]["total"]

        metrics["mcp_query_total"] = q_total
        metrics["mcp_nearest_boise"] = near_cnt
        metrics["mcp_daily_buckets"] = len(buckets)
        metrics["mcp_exceedances_35_5"] = exc_total
        return (
            f"spatiotemporal={q_total:,} matched, nearest(Boise 150km)={near_cnt}, "
            f"daily_buckets={len(buckets)}, exceedances(>=35.5)={exc_total}"
        )

    runner.run("mcp", "query, nearest_stations, aggregate, and exceedances tools", check_query_and_analytics_tools)

    def check_read_only_and_allowlist_enforcement() -> str:
        # 1. SQL injection / unregistered dataset must be rejected by allowlist
        inj_res = call_tool(
            "cmap_query_spatiotemporal",
            {
                "datasetName": "tblAirNow; DROP TABLE tblAirNow--",
                "variable": "pm25",
                "startTime": dt1,
                "endTime": dt2,
            },
            30,
        )
        assert inj_res.get("isError") is True, "Allowlist failed to reject SQL-injection datasetName"

        # 2. Unregistered variable must be rejected
        bad_var = call_tool(
            "cmap_query_spatiotemporal",
            {
                "datasetName": "tblAirNow",
                "variable": "nonexistent_col",
                "startTime": dt1,
                "endTime": dt2,
            },
            31,
        )
        assert bad_var.get("isError") is True, "Allowlist failed to reject unregistered variable"

        # 3. GET /mcp rejected with 405 in stateless HTTP mode
        st_get, _, _ = http_request(f"{mcp_url}/mcp", method="GET")
        assert st_get == 405, f"Expected HTTP 405 on GET /mcp, got {st_get}"

        # 4. Non-JSON POST /mcp rejected with 415
        st_ct, _, _ = http_request(
            f"{mcp_url}/mcp",
            method="POST",
            headers={"Content-Type": "text/plain"},
            body=b"not json",
        )
        assert st_ct == 415, f"Expected HTTP 415 on text/plain POST /mcp, got {st_ct}"

        return "allowlist rejected SQLi/unregistered names; GET /mcp -> 405; text/plain POST /mcp -> 415"

    runner.run("mcp", "read-only, allowlist, and HTTP protocol enforcement", check_read_only_and_allowlist_enforcement)
    return metrics


def main() -> int:
    parser = argparse.ArgumentParser(description="Run programmatic E2E checks against the local CMAP stack.")
    parser.add_argument("--api-url", default=os.environ.get("CMAP_API_URL", "http://localhost:8080"))
    parser.add_argument("--frontend-url", default=os.environ.get("CMAP_FRONTEND_URL", "http://localhost:3000"))
    parser.add_argument("--mcp-url", default=os.environ.get("CMAP_MCP_URL", "http://localhost:3001"))
    parser.add_argument("--db-server", default=os.environ.get("DB_SERVER", "localhost"))
    parser.add_argument("--db-port", type=int, default=int(os.environ.get("DB_PORT", "1433")))
    parser.add_argument("--db-name", default=os.environ.get("DB_NAME", "Opedia"))
    parser.add_argument("--db-user", default=os.environ.get("DB_USER", "sa"))
    parser.add_argument(
        "--db-password",
        default=os.environ.get("DB_PASSWORD") or os.environ.get("MSSQL_SA_PASSWORD") or "StrongPassw0rd",
    )
    parser.add_argument("--tls-verify", action="store_true", default=False)
    parser.add_argument("--dt1", default="2025-08-05T00:00:00Z")
    parser.add_argument("--dt2", default="2025-08-12T23:59:59Z")
    parser.add_argument("--smoke-day", default="2025-08-10")
    parser.add_argument("--lat1", type=float, default=32.0)
    parser.add_argument("--lat2", type=float, default=49.0)
    parser.add_argument("--lon1", type=float, default=-125.0)
    parser.add_argument("--lon2", type=float, default=-104.0)
    parser.add_argument("--json-out", type=Path, default=None)
    args = parser.parse_args()

    runner = E2ERunner()
    print("=== CMAP Local Stack Programmatic E2E Verification ===")
    print(
        f"Window: {args.dt1} .. {args.dt2} (smoke_day={args.smoke_day}) | "
        f"BBox: lat [{args.lat1}, {args.lat2}], lon [{args.lon1}, {args.lon2}]"
    )

    conn = connect_sql_server(
        args.db_server, args.db_port, args.db_name, args.db_user, args.db_password, args.tls_verify
    )
    try:
        db_metrics = run_db_checks(
            runner,
            conn,
            dt1=args.dt1,
            dt2=args.dt2,
            lat1=args.lat1,
            lat2=args.lat2,
            lon1=args.lon1,
            lon2=args.lon2,
        )
    finally:
        conn.close()

    api_metrics = run_api_checks(
        runner,
        api_url=args.api_url.rstrip("/"),
        frontend_url=args.frontend_url.rstrip("/"),
        dt1=args.dt1,
        dt2=args.dt2,
        smoke_day=args.smoke_day,
        lat1=args.lat1,
        lat2=args.lat2,
        lon1=args.lon1,
        lon2=args.lon2,
    )

    mcp_metrics = run_mcp_checks(
        runner,
        mcp_url=args.mcp_url.rstrip("/"),
        dt1=args.dt1,
        dt2=args.dt2,
        lat1=args.lat1,
        lat2=args.lat2,
        lon1=args.lon1,
        lon2=args.lon2,
    )

    passed = sum(1 for r in runner.results if r.passed)
    failed = sum(1 for r in runner.results if not r.passed)
    summary = {
        "total": len(runner.results),
        "passed": passed,
        "failed": failed,
        "window": {"dt1": args.dt1, "dt2": args.dt2, "smoke_day": args.smoke_day},
        "bbox": {"lat1": args.lat1, "lat2": args.lat2, "lon1": args.lon1, "lon2": args.lon2},
        "metrics": {"db": db_metrics, "api": api_metrics, "mcp": mcp_metrics},
        "checks": [asdict(r) for r in runner.results],
    }

    if args.json_out is not None:
        args.json_out.parent.mkdir(parents=True, exist_ok=True)
        args.json_out.write_text(json.dumps(summary, indent=2) + "\n", encoding="utf-8")

    print(f"\nSummary: {passed}/{len(runner.results)} checks passed, {failed} failed.")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
