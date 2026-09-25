provider "google" {
  project = var.project_id
  region  = var.region
}

# ------------------------------------------------------------------------------
# 1. Enable Required GCP APIs
# ------------------------------------------------------------------------------
resource "google_project_service" "apis" {
  for_each = toset([
    "run.googleapis.com",
    "redis.googleapis.com",
    "artifactregistry.googleapis.com",
    "compute.googleapis.com",
    "servicenetworking.googleapis.com"
  ])
  service            = each.key
  disable_on_destroy = false
}

# ------------------------------------------------------------------------------
# 2. Networking: Custom VPC & Subnet for Direct VPC Egress
# ------------------------------------------------------------------------------
resource "google_compute_network" "vpc" {
  name                    = "${var.app_name}-vpc"
  auto_create_subnetworks = false
  depends_on              = [google_project_service.apis]
}

resource "google_compute_subnetwork" "subnet" {
  name                     = "${var.app_name}-subnet"
  ip_cidr_range            = "10.0.0.0/24"
  region                   = var.region
  network                  = google_compute_network.vpc.id
  private_ip_google_access = true
}

# ------------------------------------------------------------------------------
# 3. Private Service Access for GCP Memorystore for Redis
# ------------------------------------------------------------------------------
resource "google_compute_global_address" "private_ip_range" {
  name          = "${var.app_name}-redis-peering-ip"
  purpose       = "VPC_PEERING"
  address_type  = "INTERNAL"
  prefix_length = 16
  network       = google_compute_network.vpc.id
}

resource "google_service_networking_connection" "private_vpc_connection" {
  network                 = google_compute_network.vpc.id
  service                 = "servicenetworking.googleapis.com"
  reserved_peering_ranges = [google_compute_global_address.private_ip_range.name]
}

# ------------------------------------------------------------------------------
# 4. GCP Memorystore for Redis
# ------------------------------------------------------------------------------
resource "google_redis_instance" "cache" {
  name               = "${var.app_name}-redis"
  tier               = "BASIC"
  memory_size_gb     = var.redis_memory_size_gb
  region             = var.region
  authorized_network = google_compute_network.vpc.id
  connect_mode       = "PRIVATE_SERVICE_ACCESS"
  redis_version      = "REDIS_7_0"

  depends_on = [google_service_networking_connection.private_vpc_connection]
}

# ------------------------------------------------------------------------------
# 5. Artifact Registry Repository
# ------------------------------------------------------------------------------
resource "google_artifact_registry_repository" "repo" {
  repository_id = var.app_name
  format        = "DOCKER"
  location      = var.region
  description   = "Docker container repository for ${var.app_name}"
  depends_on    = [google_project_service.apis]
}

# ------------------------------------------------------------------------------
# 6. Cloud Run v2 Multi-Container Service
# ------------------------------------------------------------------------------
resource "google_cloud_run_v2_service" "musicrooms" {
  name     = var.app_name
  location = var.region
  ingress  = "INGRESS_TRAFFIC_ALL"

  template {
    timeout = "3600s" # 1 hour WebSocket timeout

    scaling {
      min_instance_count = var.min_instances
      max_instance_count = var.max_instances
    }

    # Direct VPC Egress: Routes Redis traffic to Memorystore over internal VPC network
    vpc_access {
      network_interfaces {
        network    = google_compute_network.vpc.name
        subnetwork = google_compute_subnetwork.subnet.name
      }
      # Route internal IPs to VPC; public traffic (YouTube APIs) exits directly
      egress = "PRIVATE_RANGES_ONLY"
    }

    # Container 1: Ingress Web Client (Nginx + Expo)
    containers {
      name  = "web"
      image = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.repo.name}/web:${var.image_tag}"
      ports {
        container_port = 8080
      }
      resources {
        cpu_idle = var.cpu_idle # Set to false to keep CPU always active for WebSockets
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
      }
    }

    # Container 2: Node.js Express + Socket.IO Server
    containers {
      name  = "server"
      image = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.repo.name}/server:${var.image_tag}"
      env {
        name  = "PORT"
        value = "3000"
      }
      env {
        name  = "REDIS_URL"
        value = "redis://${google_redis_instance.cache.host}:${google_redis_instance.cache.port}"
      }
      env {
        name  = "SEARCH_SERVICE_URL"
        value = "http://127.0.0.1:8001"
      }
      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
      }
    }

    # Container 3: Python FastAPI ytmusicapi Search Service
    containers {
      name  = "search"
      image = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.repo.name}/search:${var.image_tag}"
      resources {
        limits = {
          cpu    = "1"
          memory = "512Mi"
        }
      }
    }
  }

  depends_on = [
    google_redis_instance.cache,
    google_compute_subnetwork.subnet
  ]
}

# ------------------------------------------------------------------------------
# 7. IAM: Allow Public Unauthenticated Access
# ------------------------------------------------------------------------------
resource "google_cloud_run_v2_service_iam_member" "public_access" {
  name     = google_cloud_run_v2_service.musicrooms.name
  location = google_cloud_run_v2_service.musicrooms.location
  role     = "roles/run.invoker"
  member   = "allUsers"
}
