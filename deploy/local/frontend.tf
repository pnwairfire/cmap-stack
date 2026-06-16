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
