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
    "MSSQL_SA_PASSWORD=${var.mssql_sa_password}"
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
