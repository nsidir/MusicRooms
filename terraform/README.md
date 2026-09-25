# MusicRooms Terraform Deployment (Google Cloud Run + Memorystore)

This directory contains Terraform scripts to deploy the complete MusicRooms stack to Google Cloud:
- **Cloud Run (v2)** with Multi-Container sidecars:
  - `web`: Expo React Native web client served via Nginx (ingress on `:8080`)
  - `server`: Node.js Express + Socket.IO server on `:3000`
  - `search`: Python FastAPI `ytmusicapi` search sidecar on `:8001`
- **GCP Memorystore for Redis**: Managed Redis on a private VPC network
- **VPC Network & Subnet**: Configured with Direct VPC Egress (no connector VM costs)
- **Artifact Registry**: Docker container repository

---

## Prerequisites

1. **Google Cloud SDK (`gcloud`)** installed and authenticated:
   ```bash
   gcloud auth login
   gcloud auth application-default login
   ```
2. **Terraform** (>= 1.5.0) installed.
3. **Docker** installed and running.

---

## Deployment Instructions

### 1. Configure Variables
Copy the example variables file:
```bash
cd terraform
cp terraform.tfvars.example terraform.tfvars
```
Edit `terraform.tfvars` with your actual GCP `project_id` and desired `region`.

### 2. Phase 1: Initialize & Provision Artifact Registry
Before Cloud Run can be deployed, the Docker repository must exist so you can push your container images:

```bash
terraform init
terraform apply -target=google_project_service.apis -target=google_artifact_registry_repository.repo
```

### 3. Phase 2: Build & Push Docker Images
From the **root** of the MusicRooms repository:

```bash
# Variables (match your terraform.tfvars)
PROJECT_ID="your-gcp-project-id"
REGION="us-central1"
REPO="musicrooms"

# Authenticate Docker with Artifact Registry
gcloud auth configure-docker ${REGION}-docker.pkg.dev

# 1. Build & Push Web Client (uses Dockerfile.cloudrun)
docker build -f client/Dockerfile.cloudrun -t ${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/web:latest ./client
docker push ${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/web:latest

# 2. Build & Push Node Server
docker build -t ${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/server:latest ./server
docker push ${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/server:latest

# 3. Build & Push Search Service
docker build -t ${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/search:latest ./search
docker push ${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/search:latest
```

### 4. Phase 3: Provision Infrastructure & Deploy Service
Back in the `terraform/` directory:

```bash
cd terraform
terraform apply
```

When finished, Terraform will output the public URL:
```text
Outputs:

app_url = "https://musicrooms-xxxxxxxx-uc.a.run.app"
redis_private_ip = "10.x.x.x"
```

Open the `app_url` in your browser!

---

## Teardown / Cleanup

To delete all provisioned resources and stop billing:
```bash
terraform destroy
```
