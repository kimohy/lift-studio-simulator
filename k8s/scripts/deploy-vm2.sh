#!/usr/bin/env bash
set -euo pipefail

OVERLAY_DIR="${1:-k8s/overlays/vm2-k8s}"
NAMESPACE="lift-studio"

echo "[1/3] Applying Kustomize overlay: ${OVERLAY_DIR}"
kubectl apply -k "${OVERLAY_DIR}"

echo "[2/3] Waiting for deployment rollout..."
kubectl -n "${NAMESPACE}" rollout status deployment/lift-studio --timeout=120s

echo "[3/3] Verifying /health and /ready inside running pod..."
kubectl -n "${NAMESPACE}" exec deploy/lift-studio -- node -e "
Promise.all([
  fetch('http://127.0.0.1:4173/health').then(r => r.json()),
  fetch('http://127.0.0.1:4173/ready').then(r => r.json())
]).then(([h, r]) => {
  console.log(JSON.stringify({ health: h, ready: r }));
  if (!h.ok || !r.ready) process.exit(1);
}).catch(err => {
  console.error(err);
  process.exit(1);
});
"
