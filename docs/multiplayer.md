# 멀티플레이어 / 메타버스 확장 아키텍처

Lift Studio를 **세션당 최대 10명 격리 멀티세션**, **PC·모바일 웹 지원**, **자유 채팅 없는 정해진 문장 소통**, **VM 기반 k8s 운영** 요구사항에 맞춰 확장하기 위한 설계 및 단계별 현황 문서입니다.

## 핵심 설계 결정

| 항목 | 결정 |
|---|---|
| 세션 구조 | Node.js + **Colyseus** 기반 격리 방(`maxClients: 10`), 방 간 상태 미공유, 빈 방 자동 종료 |
| 공유 상태 결정 | **서버 권위(Server-authoritative)**: 엘리베이터 3대(`hotel`, `mall`, `mallB`), 에스컬레이터, 월드 문/게이트, NPC, 서빙 로봇 상태를 서버 `WorldSim`에서 20Hz로 계산하고 10~15Hz로 브로드캐스트 |
| 플레이어 이동 | 클라이언트 로컬 이동 + 서버 경계·속도 검증, 타 플레이어 아바타는 보간 렌더링 |
| 조작 명령 | 클라이언트는 직접 상태를 변경하지 않고 `WorldCommands` 인터페이스로 명령 전송 |
| 개인 상태 | `HotelStay`(포인트·VIP·퀘스트·티켓) 및 `GuestRoom`은 플레이어 개인 상태 |
| 소통 | 임의 텍스트 입력 금지 — 사전 정의 문장 ID(`shared/phrases.js`) 및 이모트만 허용, 서버 레이트 리밋/뮤트 적용 |
| 닉네임 | 단어 조합 생성기(예: "상냥한 벨보이") |
| 저장소 | 오프라인은 `localStorage`, 멀티플레이어 단계에서는 SQLite 기반 게스트 프로필 저장 |
| 배포 대상 | 컨테이너화(Docker) + VM 위 k8s(`kimohy/vm2-k8s` 참고) |

## 단계별 로드맵

1. **1단계 — 구조 정리 (완료)**: 결정적 `WorldSim` 추출, `WorldCommands` / `LocalCommands` 명령 경계 도입, 플레이어별 문 센서 source(`player:<id>`), `HotelStay`/`GuestRoom`/`ProfileStore` 직렬화 및 오프라인 저장
2. **2단계 — 서버와 세션 (완료)**: Colyseus `LiftRoom` (`maxClients: 10`), 입장 로비(빠른 입장 / 비공개 방 코드), `NetCommands`, 타 플레이어 아바타 보간 및 30초 재접속
3. **3단계 — 정형 소통 (완료)**: 정해진 문장 목록(`shared/phrases.js`), 이모트 8종, 3D 말풍선, 뮤트/신고
4. **4단계 — 영구 저장 (완료)**: SQLite(`node:sqlite`) 게스트 토큰, 생성형 닉네임, 아바타, 투숙·객실 진행 상황 및 신고 영구 저장
5. **5단계 — 최적화와 k8s 배포 (완료)**: 에셋 압축(meshopt) 및 `.glb` gzip 전송, 모바일 화질 옵션, `/health`·`/ready` 프로브, Dockerfile 및 `vm2-k8s` 매니페스트, 50명 부하 테스트

## 2단계 구현 결과

- [`server/lift-room.mjs`](../server/lift-room.mjs) & [`server/room-registry.mjs`](../server/room-registry.mjs): 방당 최대 10명(`maxClients: 10`) 격리 세션, 20Hz 서버 권위 `WorldSim` + 10Hz 스냅샷 브로드캐스트, 비공개 방 6자리 초대 코드 발급, 포즈 경계/속도 검증, `resetLifts` 차단 및 문 센서 소유권 강제, 30초 자동 재접속(`onDrop`/`onReconnect`)
- [`server/index.mjs`](../server/index.mjs) & [`server.mjs`](../server.mjs): 단일 포트(기본 `4173`)에서 정적 파일, `/health`, `/api/rooms/resolve`, Colyseus WebSocket 통합 제공
- [`src/shared/avatar-presets.js`](../src/shared/avatar-presets.js) & [`src/shared/nicknames.js`](../src/shared/nicknames.js): 8종 아바타 프리셋 및 자유 입력 없는 조합형 한국어 닉네임 생성기
- [`src/net/net-commands.js`](../src/net/net-commands.js) & [`src/net/multiplayer-client.js`](../src/net/multiplayer-client.js): 낙관적 명령 전송 + 서버 스냅샷 정합, 15Hz 포즈 전송, 30초 자동 재연결 루프
- [`src/remote-players-view.js`](../src/remote-players-view.js): 원격 아바타 3D 렌더링, 지수 보간, 엘리베이터 탑승 높이 동기화, 이름표 `Sprite` 및 미니맵 표시
- 1단계 이관 TODO 해소: `HotelNPCSystem` 다중 플레이어 양보·시선 처리 및 `ServiceRobot.orderOwnerId` 추적 추가

### 실행 및 접속 방법
```sh
npm run build
npm start
```
- 브라우저에서 `http://localhost:4173` 접속 → 상단 `🌐 멀티세션` 또는 웰컴 화면의 `🌐 멀티세션 입장` 클릭
- 상태 확인: `GET http://localhost:4173/health`

## 3단계 구현 결과

- [`src/shared/phrases.js`](../src/shared/phrases.js): 임의 텍스트 입력 없이 사용하는 4개 카테고리(인사·엘리베이터·안내·감사) 20종 정형 문장, 8종 이모트(`wave`, `clap`, `bow`, `cheer`, `thumbsup`, `coffee`, `camera`, `music`), 4종 신고 사유 카탈로그
- [`server/report-store.mjs`](../server/report-store.mjs) & [`server/lift-room.mjs`](../server/lift-room.mjs): 미등록 ID·임의 텍스트 필드 차단, 대화·이모트 2초 쿨다운, 신고 10초 쿨다운 및 본인 신고 방지, 신고 로그 기록
- [`src/net/multiplayer-client.js`](../src/net/multiplayer-client.js): `sendPhrase`, `sendEmote`, `reportPlayer`, `toggleMute` 및 피드/3D 이벤트 뮤트 필터링
- [`src/remote-players-view.js`](../src/remote-players-view.js): 타 플레이어 머리 위 3D 말풍선 `Sprite` 및 이모트 관절 애니메이션(`wave`, `clap`, `bow`, `cheer` 등), 만료/퇴장 시 텍스처·머티리얼 `dispose`
- [`dist/index.html`](../dist/index.html) & [`src/app.js`](../src/app.js): HUD 대화 드로어(`💬 대화` / 단축키 `T`) 및 로비 모달 내 참여자별 뮤트·신고 UI (임의 텍스트 입력창 없음)

## 4단계 구현 결과

- [`server/db.mjs`](../server/db.mjs): Node.js 내장 `node:sqlite`(`DatabaseSync`) WAL 모드 연결 및 `guest_profiles`, `reports` 테이블 초기화 (`SQLITE_PATH` 환경변수로 경로 지정, 미지정 시 `data/lift-studio.sqlite`)
- [`server/profile-repository.mjs`](../server/profile-repository.mjs): 암호학적 난수 게스트 토큰 발급·조회, `HotelStay`/`GuestRoom` 스키마 정제 및 32KB 크기 제한 저장
- [`server/report-store.mjs`](../server/report-store.mjs): SQLite `reports` 테이블 영구 기록 및 최신순 조회 지원
- [`server/index.mjs`](../server/index.mjs) & [`server/lift-room.mjs`](../server/lift-room.mjs): `POST /api/profile/guest`, `PUT /api/profile/save`, `/health` DB 상태 점검(`db: 'ok'`), WebSocket `saveProfile` 핸들러 및 `welcome` 전용 토큰 전달(타인 브로드캐스트 비노출)
- [`src/profile-store.js`](../src/profile-store.js), [`src/net/multiplayer-client.js`](../src/net/multiplayer-client.js), [`src/app.js`](../src/app.js): `localStorage` 게스트 토큰·아바타 프리셋 보관, 재입장 시 서버 프로필/진행 복원, 10초 주기 및 `pagehide`/`나가기` 시 서버 영구 저장

## 5단계 구현 결과

- [`dist/assets/elevator.glb`](../dist/assets/elevator.glb), [`scripts/optimize-glb.mjs`](../scripts/optimize-glb.mjs), [`src/scene.js`](../src/scene.js), [`server.mjs`](../server.mjs): `@gltf-transform/cli meshopt`로 노드/속성(`simRole`, `action`, 32개 도어, 로프) 손실 없이 `5,833,664` bytes → `816,864` bytes(`86%` 절감)로 압축하고 `MeshoptDecoder` 및 `.glb` gzip 전송 적용
- [`src/graphics-quality.js`](../src/graphics-quality.js), [`src/profile-store.js`](../src/profile-store.js), [`dist/index.html`](../dist/index.html), [`src/app.js`](../src/app.js): PC/모바일 자동 감지(`low`/`medium`/`high`), DPR·픽셀 예산·후처리·날씨 파티클 제어, HUD 화질 전환 버튼(`#game-quality`) 및 `localStorage` 저장
- [`server/index.mjs`](../server/index.mjs), [`Dockerfile`](../Dockerfile), [`.dockerignore`](../.dockerignore), [`.github/workflows/deploy-pages.yml`](../.github/workflows/deploy-pages.yml): `/health`(`uptimeSec`, `memoryMb`), `/ready`(`503` graceful shutdown 응답) 프로브 추가, Node 22 멀티스테이지 Dockerfile 및 CI Node 22 전환
- [`k8s/`](../k8s/README.md): 비공개 `kimohy/vm2-k8s` 클러스터에 맞춰 Kustomize로 오버라이드 가능한 `namespace`, `configmap`, `pvc`, `deployment`(`replicas: 1`, `Recreate`), `service`, `ingress`(WebSocket 타임아웃) 매니페스트 구성
- [`scripts/load-test.mjs`](../scripts/load-test.mjs) & [`tests/phase5-readiness.test.mjs`](../tests/phase5-readiness.test.mjs): 5방×10명(50명) 10Hz 포즈 스트리밍 기준 평균 입장 지연 `27.68ms` (`p95 55.56ms`), 이벤트 루프 p95 지연 `36.47ms`, 스냅샷 `2,710`건, 오류 `0`건, 종료 후 방 `0`개 정리 검증

## 운영 · 확장 기능

- **GHCR CI 및 `vm2-k8s` 오버레이**: [`.github/workflows/docker-ghcr.yml`](../.github/workflows/docker-ghcr.yml) 자동 빌드·푸시 워크플로, [`k8s/overlays/vm2-k8s/`](../k8s/overlays/vm2-k8s/kustomization.yaml) 오버레이 및 [`k8s/scripts/deploy-vm2.sh`](../k8s/scripts/deploy-vm2.sh) 배포 검증 스크립트 추가
- **운영자 대시보드 (`/admin`)**: [`server/index.mjs`](../server/index.mjs) (`/api/admin/overview`, `/api/admin/reports`, `/admin`) 및 [`dist/admin.html`](../dist/admin.html)에서 활성 방·접속자·누적 프로필 수·신고 내역을 실시간 조회(`ADMIN_TOKEN` 설정 시 토큰 인증, 미설정 시 로컬 루프백 전용)
- **투어 호스트 소집 및 아바타 12종**: [`src/shared/avatar-presets.js`](../src/shared/avatar-presets.js) 12종 프리셋 확장, [`server/lift-room.mjs`](../server/lift-room.mjs) 호스트 자동 배정·인계 및 허용된 명소 8종 소집(`tourRally`, 5초 쿨다운), `#mp-rally-banner` 빠른 이동 UI 연동
- **3인칭 캐릭터 시점 (기본)**: [`src/local-player-view.js`](../src/local-player-view.js), [`src/game-mode.js`](../src/game-mode.js), [`src/scene.js`](../src/scene.js), [`src/profile-store.js`](../src/profile-store.js)에서 내 3D 아바타 렌더링, 마우스 휠 거리 조절(`1.4m~5.0m`), 벽 충돌 카메라 당김, 본인 정형 대화 말풍선·이모트 재생 및 `V` 키/`#game-camera-mode` 버튼 1·3인칭 전환 지원

## 1단계 구현 결과

- [`src/shared/world-sim.js`](../src/shared/world-sim.js): 엘리베이터 3대, `Escalators`, `HotelWorld`, `HotelNPCSystem`, `ServiceRobot`, 몰 B 순찰 타이머를 통합한 결정적 시뮬레이션(`step`, `snapshot`, `applySnapshot`)
- [`src/shared/world-commands.js`](../src/shared/world-commands.js): `applyWorldCommand` 인자 검증 및 `LocalCommands` 동기 어댑터
- 직렬화 확장: `LiftController.serialize/restore`, `HotelNPCSystem.serialize/restore`, `ServiceRobot.serialize/restore`, `HotelStay.toJSON/loadJSON`, `GuestRoom.toJSON/loadJSON`
- [`src/profile-store.js`](../src/profile-store.js): `localStorage`(`liftStudio.profile.v1`) 기반 오프라인 자동 저장(10초 주기 및 `pagehide`) 및 안전 예외 처리
- 문 센서 분리: `GameMode`가 `player:${playerId}`(`player:local`) source를 사용해 다중 플레이어 센서 확장에 대비

### 2단계 이관 시 남은 TODO
- `HotelNPCSystem.update(dt, controller, player)`의 단일 `player` 파라미터를 접속자 목록(`players`) 전체 양보·시선 처리로 확장
- `ServiceRobot.orderRoomService()` 주문 소유자 및 301호 배달 대상 플레이어/세션 구분
