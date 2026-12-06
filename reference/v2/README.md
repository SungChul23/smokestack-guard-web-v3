# v2 참고 파일 (빌드·시험 대상 아님)

v3는 smokestack-guard-web-v2의 2026-11-28 상태(`d30a6d9`)에서 UI를 새로 만든 것이다.
그 뒤 v2에 들어간 기능(12-01~12-05, v2 `967e179`)을 v3로 옮기기 위해 둔다.

- `src/` 아래에 **그대로 복사한 모듈**(v3에 없던 새 파일): `src/agent/chatStore.ts`, `src/agent/cards/*`,
  `src/agent/starters.ts`, `src/agent/report*.ts`, `src/agent/fonts/*`, `src/data/useStackHistory.ts`,
  `scripts/report-pdf-check/*`. 로직은 고치지 않고 import해서 쓴다.
- 이 폴더(`reference/v2/`)는 v3가 다시 만든 파일의 **v2 버전**이다. 동작만 참고하고 src로 옮기지 않는다.
  - `src/agent/AgentWindow.tsx`(+css): 서버 연결된 에이전트 창. 시험은 `.txt`로 바꿔 두었다(시험 대상 제외).
  - `src/dashboard/DashboardApp.tsx`, `SiteDetailDrawer.tsx`, `src/App.tsx`, `src/preview/mode.ts`,
    `src/vite-env.d.ts`, `src/test/setup.ts`
  - `.github/workflows/deploy.yml.txt`: v2 배포(S3 + CloudFront). v3 배포는 A가 따로 정한다(그대로 켜지 않는다).
- 연결이 끝나면 이 폴더는 지운다.
