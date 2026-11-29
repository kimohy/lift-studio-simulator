# Lift Studio (Grand Hotel & Grand Atrium Mall Experience)

B5부터 10층까지 이동할 수 있는 브라우저 기반 3D 호텔 엘리베이터 및 통합 복합몰 체험 시뮬레이터입니다. Three.js로 구성한 B5–10F 호텔 건물과 그랜드 아트리움 몰(M1F–M5F), 듀얼 전망 엘리베이터 및 고속 에스컬레이터, 1층 로비·카페·아트 갤러리, 2~9층 테마 객실 및 프레지덴셜 펜트하우스, 10층 루프탑 인피니티 풀 & 스카이 라운지, B5~B1 통합 지하 주차장, 자율주행 투숙객 NPC 및 룸서비스 배달 로봇(G-BOT), 주/야간 시간대 조명·날씨 전환 및 VIP 컨시어지 가이드를 포함합니다.

## 주요 기능

- **호텔 & 아트리움 몰 듀얼 엘리베이터 시뮬레이션**: B5~10F(호텔) / B5~M5F(몰 A·B호기) 집단 제어(SCAN), 10키 조작반, 장애인용 가로형 조작반, 실시간 탑승 인원/하중(kg/%) 센서, VIP 직통 운행, 광전센서 및 비상 경보
- **1층 그랜드 로비·카페·아트 갤러리**: 리셉션 체크인(키카드 발급), 그랜드 카페 스페셜티 커피·베이커리 주문, VIP 아트 갤러리 관람 및 몰 아트리움 직통 연결 베스티뷸
- **2~9층 테마 객실 & 301호 스마트 룸**: 키카드 도어락, 스마트 TV, 3단계 무드 조명, 전동 커튼, 레인 샤워기, 9층 로열 프레지덴셜 펜트하우스, 룸서비스 로봇 배달 주문
- **그랜드 아트리움 몰 (M1F–M5F)**: 워터폴 가든 & 아트리움 그랜드 피아노, M2F 별마당 도서관·LP DJ 부스·4컷 포토부스, M3F teamLab 파빌리온·미니 볼링·리듬 플로어, M4F 사운즈 포레스트·다이닝·스카이슬라이드, M5F 그랜드 시네마 IMAX
- **10층 루프탑 인피니티 풀 & B5~B1 통합 지하주차장**: 인피니티 풀·온수 자쿠지 스파·천체 망원경, 경사로 보행 이동 및 스마트키 차량 웰컴 라이트
- **컨시어지 가이드 & 환경 전환**: 투어 퀘스트/체크리스트, 층별 안내도, 원클릭 빠른 이동(`G` / `Tab`), 시간대·날씨 실시간 전환

## 실행

Node.js 20 이상에서 다음 명령을 실행하세요.

```sh
npm ci
npm run build
npm start
```

브라우저에서 `http://localhost:4173`을 여세요. Windows에서는 `Start_Simulator.cmd`로 실행할 수 있습니다.

## Blender 모델 소스

`blender/`에는 엘리베이터 장면을 만드는 Blender Python 스크립트가 있습니다. Blender를 설치한 뒤 저장소 루트에서 실행하세요.

```sh
blender --background --python blender/build_elevator.py
blender --background --python blender/export_simulator.py
blender --background --python blender/verify_elevator.py
```

생성된 편집 가능한 `.blend` 파일은 `blender-output/`에 저장되고, 웹 시뮬레이터용 GLB 모델은 `dist/assets/elevator.glb`에 기록됩니다. `blender-output/`은 Git에서 제외됩니다.

## 검사

```sh
npm test
```

`dist/`에는 바로 실행할 수 있는 웹 산출물과 모델·음성 자산이 포함되어 있습니다. `src/`에는 번들링 전 애플리케이션 코드가, `tests/`에는 Node 기반 단위 검사가 들어 있습니다.

## 산출물

`outputs/`에는 최종 Blender 프로젝트 파일과 GLB 패키지, 렌더 이미지, 시뮬레이터 화면 캡처, 사용 안내 및 작업 중 생성한 버전 패키지를 모았습니다. 원본 결과물을 그대로 보존하기 위해 산출물 파일명과 폴더 구조를 유지했습니다.
