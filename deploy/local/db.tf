# ==============================================================================
# Service: Database (cmap-db / MSSQL)
# Description: Builds and runs a Microsoft SQL Server container to persist
#              application data.
# Ports: Exposed on host port 1433 (internal container port 1433).
# Volumes: Mounts docker_volume.mssql_data for persistent database storage.
# User Input:
#   - var.mssql_sa_password: The System Administrator (SA) password. Must meet
#     SQL Server complexity requirements.
#     (Configure this in terraform.tfvars)
# ==============================================================================

# Database (MSSQL) Image & Container
resource "docker_image" "db" {
  name = "cmap-db:latest"
  build {
    context    = "../../DB/mssql"
    dockerfile = "Dockerfile"
    target     = "production"
  }
}

resource "docker_container" "db" {
  name    = "cmap_mssql"
  image   = docker_image.db.image_id
  restart = "unless-stopped"

  ports {
    internal = 1433
    external = 1433
  }

  env = [
    "ACCEPT_EULA=Y",
    "MSSQL_SA_PASSWORD=${var.mssql_sa_password}",
    "MSSQL_MEMORY_LIMIT_MB=2048"
  ]

  volumes {
    volume_name    = docker_volume.mssql_data.name
    container_path = "/var/opt/mssql"
  }

  networks_advanced {
    name    = docker_network.cmap_network.name
    aliases = ["db"]
  }
}

# Database Ingestion Image & Container
resource "docker_image" "ingest" {
  name = "cmap-ingest:latest"
  build {
    context    = "../.."
    dockerfile = "DBIngest/Dockerfile"
  }
}

resource "docker_container" "ingest" {
  name    = "cmap_ingest"
  image   = docker_image.ingest.image_id
  restart = "no"

  networks_advanced {
    name = docker_network.cmap_network.name
  }

  env = [
    "DB_SERVER=db",
    "DB_PORT=1433",
    "DB_WRITE_USER=sa",
    "DB_WRITE_PASSWORD=${var.mssql_sa_password}",
    "MSSQL_SA_PASSWORD=${var.mssql_sa_password}"
  ]

  depends_on = [
    docker_container.db
  ]
}
