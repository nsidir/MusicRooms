variable "project_id" {
  description = "The Google Cloud Project ID"
  type        = string
}

variable "region" {
  description = "The GCP region to deploy resources into"
  type        = string
  default     = "us-central1"
}

variable "app_name" {
  description = "Name prefix for application resources"
  type        = string
  default     = "musicrooms"
}

variable "redis_memory_size_gb" {
  description = "Memory size in GB for GCP Memorystore Redis"
  type        = number
  default     = 1
}

variable "min_instances" {
  description = "Minimum number of Cloud Run instances to keep warm (1 recommended to avoid cold starts)"
  type        = number
  default     = 1
}

variable "max_instances" {
  description = "Maximum number of Cloud Run instances (keep at 1 unless using @socket.io/redis-adapter)"
  type        = number
  default     = 1
}

variable "cpu_idle" {
  description = "Whether CPU is throttled when not handling requests. Set to false for persistent WebSocket handling"
  type        = bool
  default     = false
}

variable "image_tag" {
  description = "Tag for container images pushed to Artifact Registry"
  type        = string
  default     = "latest"
}
