# ==============================================================================
# Service: Frontend (cmap-frontend / React)
# Description: Builds and runs the React frontend application.
# Ports: Exposed on host port 3000 (internal container port 80).
# Environment:
#   - REACT_APP_API_URL: Set to the API host/port (defaults to http://localhost:8080).
# User Input: None directly required (relies on API service running on port 8080).
# ==============================================================================

# Frontend (React) Image & Container
resource "docker_image" "frontend" {
  name = "cmap-frontend:latest"
  build {
    context    = "../../cmap-react"
    dockerfile = "Dockerfile"
    target     = "production"
  }
}

resource "docker_container" "frontend" {
  name    = "cmap_react_app"
  image   = docker_image.frontend.image_id
  restart = "unless-stopped"

  ports {
    internal = 80
    external = 3000
  }

  env = [
    "NODE_ENV=development",
    "REACT_APP_API_URL=http://localhost:8080"
  ]

  networks_advanced {
    name    = docker_network.cmap_network.name
    aliases = ["frontend"]
  }

  depends_on = [
    docker_container.api
  ]
}
