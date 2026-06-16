# Shared custom bridge network for name resolution
resource "docker_network" "cmap_network" {
  name = "cmap_network"
}

# Volume for database persistence
resource "docker_volume" "mssql_data" {
  name = "mssql_data"
}
