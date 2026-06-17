# ==============================================================================
# Service: Node API (cmap-api)
# Description: Builds and runs the Node.js API container which exposes endpoints
#              for the React frontend.
# Ports: Exposed on host port 8080 (internal container port 8080).
# User Input:
#   - var.mssql_sa_password: Used for database authentication.
#   - var.jwt_secret: Used for signing/verifying JWT tokens.
#   (Configure these in terraform.tfvars)
# ==============================================================================

# Node API Image & Container
resource "docker_image" "api" {
  name = "cmap-api:latest"
  build {
    context    = "../../cmap-node-api"
    dockerfile = "Dockerfile"
    target     = "production"
  }
}

resource "docker_container" "api" {
  name    = "cmap_node_api"
  image   = docker_image.api.image_id
  restart = "unless-stopped"

  ports {
    internal = 8080
    external = 8080
  }

  env = [
    "NODE_ENV=development",
    "PORT=8080",
    "DB_SERVER=db",
    "DB_PORT=1433",
    "DB_READ_ONLY_USER=sa",
    "DB_READ_ONLY_PASSWORD=${var.mssql_sa_password}",
    "DB_WRITE_USER=sa",
    "DB_WRITE_PASSWORD=${var.mssql_sa_password}",
    "MARIANA_SERVER=db",
    "ROSSBY_SERVER=db",
    "JWT_SECRET=${var.jwt_secret}"
  ]

  networks_advanced {
    name    = docker_network.cmap_network.name
    aliases = ["api"]
  }

  depends_on = [
    docker_container.db
  ]
}

resource "null_resource" "seed_dev_user" {
  triggers = {
    api_container_id = docker_container.api.id
    db_container_id  = docker_container.db.id
  }

  provisioner "local-exec" {
    command = <<EOF
      echo "Waiting for SQL Server schema initialization..."
      until docker exec cmap_mssql /opt/mssql-tools/bin/sqlcmd -S localhost -U sa -P "${var.mssql_sa_password}" -d Opedia -Q "SELECT 1 FROM tblUsers" >/dev/null 2>&1; do
        sleep 2
      done
      echo "SQL Server is ready. Seeding dev user..."
      docker cp ../../cmap-node-api/create_dev_user.js cmap_node_api:/app/create_dev_user.js
      docker exec cmap_node_api node create_dev_user.js
    EOF
  }

  depends_on = [
    docker_container.api,
    docker_container.db
  ]
}

