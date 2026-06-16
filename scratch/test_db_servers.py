"""
test_db_servers.py

A scratch utility script to test and verify the local MSSQL database connection.
It checks for any tables containing 'Server' in their name and specifically checks
whether the `tblDataset_Servers` table exists in the database.

Usage:
    Ensure the SQL Server container is running on localhost:1433 and run:
    python scratch/test_db_servers.py
"""

import os
import pyodbc

db_password = os.environ.get("MSSQL_SA_PASSWORD", "StrongPassw0rd")
conn = pyodbc.connect(f'DRIVER={{ODBC Driver 18 for SQL Server}};SERVER=localhost,1433;DATABASE=Opedia;UID=sa;PWD={db_password};TrustServerCertificate=yes')
cursor = conn.cursor()

# Find any tables with 'Server' in them
cursor.execute("SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME LIKE '%Server%'")
print("Tables with 'Server':", cursor.fetchall())

# Find all tables
cursor.execute("SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES")
tables = [r[0] for r in cursor.fetchall()]
print("Total tables:", len(tables))

# Check specifically for tblDataset_Servers
if 'tblDataset_Servers' in tables:
    print("tblDataset_Servers EXISTS!")
else:
    print("tblDataset_Servers DOES NOT EXIST!")

conn.close()
