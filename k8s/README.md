# Lift Studio — VM Kubernetes (`vm2-k8s`) 배포 가이드

> 참고: `https://github.com/kimohy/vm2-k8s` 저장소는 비공개(Private) 상태이므로, 표준 VM k8s(k3s / kubeadm + Kustomize) 구성을 기준으로 작성되었습니다. 클러스터의 `ingressClassName`, 도메인(`host`), 이미지 레지스트리, `storageClassName`에 맞게 값을 조정한 뒤 적용하세요.

## 1. 컨테이너 이미지 빌드 및 적재

### 원격 레지스트리(GHCR 등) 푸시 방식
```sh
docker build -t ghcr.io/kimohy/lift-studio-simulator:latest .
docker push ghcr.io/kimohy/lift-studio-simulator:latest
```

### VM 내부 k3s 직접 임포트 방식 (레지스트리 없이 로컬 테스트 시)
```sh
docker build -t ghcr.io/kimohy/lift-studio-simulator:latest .
docker save ghcr.io/kimohy/lift-studio-simulator:latest -o lift-studio.tar
sudo k3s ctr images import lift-studio.tar
```

## 2. 클러스터 배포 (`kubectl apply -k` / `vm2-k8s` 오버레이)

### A. `vm2-k8s` 맞춤 오버레이 사용 (`local-path` 2Gi PVC + `nginx` Ingress)
- [k8s/overlays/vm2-k8s/](overlays/vm2-k8s/kustomization.yaml)에서 `patch-pvc.yaml`, `patch-ingress.yaml`, `patch-deployment.yaml`을 목적에 맞게 수정합니다.
- 배포 및 파드 내 `/health`·`/ready` 검증을 한 번에 실행합니다:

```sh
chmod +x k8s/scripts/deploy-vm2.sh
./k8s/scripts/deploy-vm2.sh
```

- 운영자 대시보드(`/admin`, `/api/admin/*`)에 토큰 인증을 적용하려면 Secret을 먼저 생성하고 `patch-deployment.yaml`의 `ADMIN_TOKEN` 주석을 해제하세요:

```sh
kubectl -n lift-studio create secret generic lift-studio-admin --from-literal=ADMIN_TOKEN='<강력한-임의-토큰>'
```

### B. 기본 매니페스트 직접 적용
1. [ingress.yaml](./ingress.yaml)의 `host`(`lift.vm2.local`)와 `ingressClassName`(`nginx` 또는 `traefik`)을 클러스터 환경에 맞게 수정합니다.
2. 필요 시 [pvc.yaml](./pvc.yaml)에서 `storageClassName`(예: `local-path`)을 지정합니다.
3. Kustomize로 배포합니다:

```sh
kubectl apply -k k8s/
kubectl -n lift-studio rollout status deployment/lift-studio
```

## 3. 배포 상태 및 프로브 확인

```sh
kubectl -n lift-studio get pods,svc,pvc,ingress
kubectl -n lift-studio port-forward svc/lift-studio 4173:80
```

포트 포워딩 또는 Ingress 도메인으로 아래 엔드포인트를 확인합니다.
- `GET /health` → `200 OK`, `{"ok": true, "status": "ok", "db": "ok", "rooms": 0, "clients": 0, ...}`
- `GET /ready` → `200 OK`, `{"ok": true, "ready": true, "db": "ok"}`

## 3-1. Argo CD GitOps 자동 롤아웃 (`vm2-k8s` 연동)

`main` 브랜치에 푸시되면 [.github/workflows/docker-ghcr.yml](../.github/workflows/docker-ghcr.yml)이 `sha-<7자리>` 불변 태그로 이미지를 GHCR에 푸시한 뒤, `update-gitops` 잡이 `kimohy/vm2-k8s` 저장소의 이미지 태그(`newTag:` 또는 `image:`)를 자동으로 갱신·커밋합니다. Argo CD가 이를 감지해 클러스터를 자동 롤아웃합니다.

1. **GitHub Secret 등록** (`lift-studio-simulator` 레포 Settings → Secrets and variables → Actions):
   - `VM2_K8S_PAT`: `kimohy/vm2-k8s` 저장소에 `Contents: Read and write` 권한이 있는 Fine-grained Personal Access Token
   - *(Secret이 미설정된 경우 CI가 실패하지 않고 안내 메시지 후 `update-gitops` 잡만 건너뜁니다.)*
2. **선택적 GitHub Variables** (기본값과 다를 경우만 설정):
   - `VM2_K8S_REPO`: 대상 GitOps 저장소 (기본값: `kimohy/vm2-k8s`)
   - `VM2_K8S_BRANCH`: 대상 브랜치 (기본값: `main`)
   - `VM2_K8S_MANIFEST_PATH`: 특정 파일만 갱신할 경우 상대 경로 지정 (미설정 시 `ghcr.io/kimohy/lift-studio-simulator`를 포함한 `.yaml`/`.yml` 자동 탐색)
3. **Argo CD Application 확인**:
   - `spec.syncPolicy.automated` (`prune` / `selfHeal` 권장)가 활성화되어 있어야 태그 변경 시 즉시 자동 롤아웃됩니다.

## 4. SQLite 데이터 백업 및 주의사항

- `deployment.yaml`은 **SQLite(`ReadWriteOnce` PVC)** 및 **Colyseus 인메모리 방/초대 코드** 무결성을 위해 `replicas: 1`과 `strategy.type: Recreate`로 설정되어 있습니다.
- 다중 Pod 수평 확장을 하려면 Redis 기반 `@colyseus/redis-presence` / `RedisDriver` 및 PostgreSQL로 세션·프로필 저장소를 분리해야 합니다.
- DB 백업 예시 (SQLite 온라인 백업 권장):

```sh
kubectl -n lift-studio exec deploy/lift-studio -- \
  node -e "import { DatabaseSync } from 'node:sqlite'; const db = new DatabaseSync('/data/lift-studio.sqlite'); db.exec(\"VACUUM INTO '/data/backup.sqlite'\");"
kubectl cp lift-studio/<pod-name>:/data/backup.sqlite ./lift-studio-backup.sqlite
```
