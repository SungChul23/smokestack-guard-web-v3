# smokestack-guard-web-v3

굴뚝 통합관제 화면(React + Vite + TypeScript). 서버(`dashboard-api`·`dashboard-agent`)는 본 저장소 `SungChul23/smokestack-guard`의 `services/`에 있다.

- 주소: https://smokestack-guard.store (CloudFront + 비공개 S3)
- 배포: main에 머지되면 배포 워크플로가 빌드해 S3에 올리고 `index.html` 캐시를 비운다. PR에서는 빌드만 한다.
- 캐시: 해시가 붙은 파일은 1년, `index.html`은 캐시하지 않는다. 화면 안 경로(예: `/stacks/123`)는 CloudFront가 `index.html`로 돌려준다.
- 서버 주소: `https://api.smokestack-guard.store` (`/api/*`, `/agent/*`). 로그인은 Cognito 관리형 로그인(값은 `infra/stacks/tms-serving` 출력). `VITE_COGNITO_CLIENT_ID`가 비어 있으면 로그인 없이 샘플 데이터로 뜬다(미리보기).

## 화면 구성

메뉴 하나가 질문 하나에 답한다. 측정 사실(경고)과 모델 추정(AI 사전 예측)은 메뉴부터 나눈다(12-08).

| 메뉴 | 답하는 질문 | 내용 |
|---|---|---|
| 관제 | 지금 전체가 어떤가 | 단계별 사업장 수(누르면 지도와 같이 거름), 관제 지도, 우선 확인 5곳, AI 사전 예측 요약, AI 브리핑, 즐겨찾기 |
| 지도 | 어디서 | 전국 → 시도 → 시군 → 사업장. 위쪽 `주의·경고·위험·초과` 단추는 관제 화면 단계 칸과 같은 선택을 쓴다 |
| 경고 | 측정이 말하는 지금 | 측정값이 기준의 70% 이상인 곳만. 단계 칸은 늘 측정 단계. AI 예측이 함께 있으면 이름 옆에 작은 파란 `AI` 표시만 |
| AI 사전 예측 | 모델이 본 60분 뒤 | 60분 안 90% 진입 확률 순 목록(진입 예상 · 가능성 높음·보통. 전체 굴뚝 목록은 두지 않는다), 60분 뒤 예상 비율(회귀, 참고값), 판단 근거 1위, 60분 전 예측 채점(맞춤·놓침·헛경보) |
| 추세 분석 | 이 굴뚝이 어떻게 변해 왔나 | 전체 사업장 가나다순 + 검색, 6시간~30일 NOx·SOx 추이, 시각별 측정값 전체(안쪽 스크롤 없음), 즐겨찾기 별 |
| CCTV | 연기가 보이나 | 실시간 굴뚝 영상(가운데 크게), 연기 면적 그래프와 경보 목록 |

- **상세 팝업**은 가볍게: 지금 단계 + 최근 24시간 그래프 + AI 예측 카드. 더 길게 보려면 맨 아래 `추세 분석에서 더 보기`로 같은 사업장·같은 굴뚝의 추세 분석으로 간다.
- AI 예측은 늘 파란색, 측정 단계는 단계 색(주의 노랑 · 경고 주황 · 위험 빨강 · 초과 자홍)이다. 한 칸에 둘을 섞지 않는다.
- 튜토리얼(`src/tour/steps.ts`)은 위 메뉴 순서대로 안내한다. 프로필 메뉴 → 튜토리얼 보기로 다시 연다.
- AI 예측 데이터는 `GET /api/forecasts/latest`(spec `specs/a-platform/021-forecast-api`). 계산이 70분 넘게 밀리면 `AI 예측 지연`을 표시한다.

## 네이버 지도

- 기본 지도는 네이버 `일반`이다. 지도 윗줄의 `관제 | 일반 | 위성`으로 바꾼다. 코드는 `src/map/naver/`.
- 네이버 SDK를 읽지 못하거나 인증에 실패하면 자동으로 `관제` 지도로 바꾸고 안내를 띄운다.
- 네이버 Client ID는 **브라우저 공개용 앱 ID**(Client Secret 아님)라 `src/map/naver/config.ts`에 기본값으로 둔다. 환경 변수 `VITE_NAVER_MAP_KEY_ID`가 있으면 그 값을 쓴다(덮어쓰기용, 배포 설정에 추가할 필요 없음).
- 보호는 키가 아니라 **네이버 클라우드 콘솔의 Web 서비스 URL**이 한다. `http://localhost:5173`과 운영 도메인(`https://smokestack-guard.store`)이 등록돼 있어야 한다.

## 로컬

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # dist/
npx vitest run   # 시험
```
