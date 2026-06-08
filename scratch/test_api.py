"""
test_api.py

A scratch utility script to test and verify that the local CMAP Backend API is running
and responding correctly. Specifically, it tests the `/api/data/check-query-size` 
endpoint with a sample SQL query.

Usage:
    Ensure the API is running locally (e.g., via Docker on http://localhost:8080) and run:
    python scratch/test_api.py
"""

import urllib.request
import urllib.parse
import json

url = "http://localhost:8080/api/data/check-query-size"
query = "SELECT TOP 100000 time, lat, lon, pm25 FROM tblAirNow_2025 WHERE pm25 IS NOT NULL"
params = urllib.parse.urlencode({'query': query})
full_url = f"{url}?{params}"

print("Sending request to:", full_url)
try:
    with urllib.request.urlopen(full_url) as response:
        status_code = response.getcode()
        html = response.read().decode('utf-8')
        print(f"Status Code: {status_code}")
        print("Response JSON:")
        print(json.dumps(json.loads(html), indent=2))
except Exception as e:
    print("Error occurred:", e)
