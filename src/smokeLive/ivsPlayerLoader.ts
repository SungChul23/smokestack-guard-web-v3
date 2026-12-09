// Amazon IVS 공식 웹 플레이어 CDN 스크립트 로더.
// npm 패키지 없이 실행 중에 <script>를 한 번만 head에 붙이고, 두 번째 호출부터는 같은 Promise를 재사용한다.
import type { IvsPlayerGlobal } from "./ivsPlayer";

export const IVS_PLAYER_SRC = "https://player.live-video.net/1.58.0/amazon-ivs-player.min.js"; // 버전 고정(1.x 같은 범위 주소는 403). 올릴 때 https://player.live-video.net/<버전>/ 200 확인

let pendingLoad: Promise<IvsPlayerGlobal> | null = null;

export function loadIvsPlayer(): Promise<IvsPlayerGlobal> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("브라우저 환경에서만 IVS 플레이어를 불러올 수 있습니다."));
  }
  if (window.IVSPlayer) {
    return Promise.resolve(window.IVSPlayer);
  }
  if (pendingLoad) {
    return pendingLoad;
  }

  pendingLoad = new Promise<IvsPlayerGlobal>((resolve, reject) => {
    const existing = document.head.querySelector<HTMLScriptElement>(`script[src="${IVS_PLAYER_SRC}"]`);
    const script = existing ?? document.createElement("script");

    const onLoad = () => {
      cleanup();
      if (window.IVSPlayer) {
        resolve(window.IVSPlayer);
      } else {
        pendingLoad = null;
        reject(new Error("IVS 플레이어 전역 객체를 찾지 못했습니다."));
      }
    };

    const onError = () => {
      cleanup();
      pendingLoad = null;
      reject(new Error("IVS 플레이어 스크립트를 불러오지 못했습니다."));
    };

    const cleanup = () => {
      script.removeEventListener("load", onLoad);
      script.removeEventListener("error", onError);
    };

    script.addEventListener("load", onLoad);
    script.addEventListener("error", onError);

    if (!existing) {
      script.src = IVS_PLAYER_SRC;
      script.async = true;
      document.head.appendChild(script);
    }
  });

  return pendingLoad;
}

/** 테스트 격리용 로더 캐시 초기화 */
export function resetIvsPlayerLoader(): void {
  pendingLoad = null;
}
