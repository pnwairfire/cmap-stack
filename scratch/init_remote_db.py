import os
import glob
import pyodbc

server = "52.10.205.128,1433"
user = "sa"
password = "CmapDevDB2026!Pass"

base_path = "/app" if os.path.exists("/app/DB/mssql") else "."

print(f"Connecting to SQL Server at {server}...")
# Connect to master first to create database
conn_master = pyodbc.connect(
    f"DRIVER={{ODBC Driver 18 for SQL Server}};SERVER={server};DATABASE=master;UID={user};PWD={password};TrustServerCertificate=yes"
)
conn_master.autocommit = True
cursor_master = conn_master.cursor()

db_init_path = os.path.join(base_path, "DB/mssql/db_init.sql")
print(f"Running db_init.sql from {db_init_path}...")
with open(db_init_path, "r") as f:
    sql_content = f.read()
    # Split by GO
    statements = sql_content.split("GO")
    for stmt in statements:
        stmt = stmt.strip()
        if stmt:
            try:
                cursor_master.execute(stmt)
            except Exception as e:
                print(f"Statement failed: {stmt[:100]}...\nError: {e}")

cursor_master.close()
conn_master.close()

# Now connect to Opedia to create tables, UDFs, USPs
print("Connecting to Opedia database...")
conn_opedia = pyodbc.connect(
    f"DRIVER={{ODBC Driver 18 for SQL Server}};SERVER={server};DATABASE=Opedia;UID={user};PWD={password};TrustServerCertificate=yes"
)
conn_opedia.autocommit = True
cursor_opedia = conn_opedia.cursor()

def run_sql_files_in_dir(directory_rel):
    directory = os.path.join(base_path, directory_rel)
    print(f"Running scripts in {directory}...")
    files = glob.glob(os.path.join(directory, "**", "*.sql"), recursive=True)
    files.sort()
    for file_path in files:
        print(f"  Running {file_path}...")
        with open(file_path, "r", encoding="utf-8-sig") as f:
            content = f.read()
            # Split statement by GO
            statements = content.split("GO")
            for stmt in statements:
                stmt = stmt.strip()
                if stmt:
                    try:
                        cursor_opedia.execute(stmt)
                    except Exception as e:
                        # Some errors are expected on pass 1 due to foreign keys
                        pass

# Pass 1: Tables
print("Starting Pass 1 of table scripts...")
run_sql_files_in_dir("DB/mssql/build/tables/core")
run_sql_files_in_dir("DB/mssql/build/tables/api")
run_sql_files_in_dir("DB/mssql/build/tables/model")
run_sql_files_in_dir("DB/mssql/build/tables/observation")
run_sql_files_in_dir("DB/mssql/build/tables/satellite")

# Pass 2: Tables to resolve FK constraints
print("Starting Pass 2 of table scripts...")
run_sql_files_in_dir("DB/mssql/build/tables/core")
run_sql_files_in_dir("DB/mssql/build/tables/api")
run_sql_files_in_dir("DB/mssql/build/tables/model")
run_sql_files_in_dir("DB/mssql/build/tables/observation")
run_sql_files_in_dir("DB/mssql/build/tables/satellite")

# UDFs & USPs
print("Running UDFs...")
run_sql_files_in_dir("DB/mssql/build/udf")

print("Running USPs...")
run_sql_files_in_dir("DB/mssql/build/usp")

cursor_opedia.close()
conn_opedia.close()
print("Remote DB initialization complete!")
