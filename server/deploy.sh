#!/bin/bash
# Deploy server to Cloud Run
# Usage: cd server && bash deploy.sh

set -e

PROJECT_ID="suprlendemployeeappweb"
REGION="me-west1"  # Israel region
SERVICE_NAME="shift-manager-server"  # Must match firebase.json rewrites
IMAGE="gcr.io/${PROJECT_ID}/${SERVICE_NAME}"

echo "📦 Building Docker image..."
gcloud builds submit --tag "${IMAGE}" --project "${PROJECT_ID}"

echo "🚀 Deploying to Cloud Run..."
gcloud run deploy "${SERVICE_NAME}" \
  --image "${IMAGE}" \
  --project "${PROJECT_ID}" \
  --region "${REGION}" \
  --platform managed \
  --allow-unauthenticated \
  --memory 2Gi \
  --cpu 2 \
  --min-instances 1 \
  --max-instances 1 \
  --timeout 300 \
  --set-env-vars "FIREBASE_PROJECT_ID=${PROJECT_ID},DEFAULT_MANAGER_PHONE=972523243464,ALLOWED_ORIGIN=https://suprlendemployeeappweb.web.app"

echo ""
echo "✅ Deployed! Getting service URL..."
SERVICE_URL=$(gcloud run services describe "${SERVICE_NAME}" --region "${REGION}" --project "${PROJECT_ID}" --format 'value(status.url)')
echo "🌐 Server URL: ${SERVICE_URL}"
echo ""
echo "📋 Next steps:"
echo "1. Set NEXT_PUBLIC_API_URL in .env.local:"
echo "   NEXT_PUBLIC_API_URL=${SERVICE_URL}"
echo ""
echo "2. Rebuild and deploy frontend:"
echo "   npm run build && npm run deploy:web"
echo ""
echo "3. Connect WhatsApp: open the dashboard → WhatsApp tab → scan QR"
