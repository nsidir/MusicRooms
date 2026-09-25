output "app_url" {
  description = "The public URL to open MusicRooms in your browser"
  value       = google_cloud_run_v2_service.musicrooms.uri
}

output "redis_private_ip" {
  description = "Private IP address of Memorystore Redis"
  value       = google_redis_instance.cache.host
}

output "redis_port" {
  description = "Port number of Memorystore Redis"
  value       = google_redis_instance.cache.port
}

output "artifact_registry_repo" {
  description = "Artifact Registry repository name"
  value       = google_artifact_registry_repository.repo.name
}

output "docker_repository_url" {
  description = "Docker push target base URL"
  value       = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.repo.name}"
}
