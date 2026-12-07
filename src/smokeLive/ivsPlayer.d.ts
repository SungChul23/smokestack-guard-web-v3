// Amazon IVS 공식 웹 플레이어(CDN 스크립트 로드) 최소 타입 선언.

export interface IvsPlayerInstance {
  attachHTMLVideoElement(videoElement: HTMLVideoElement): void;
  load(path: string): void;
  play(): void;
  pause(): void;
  setMuted(muted: boolean): void;
  addEventListener(event: string, listener: (payload?: unknown) => void): void;
  removeEventListener(event: string, listener: (payload?: unknown) => void): void;
  delete(): void;
}

export interface IvsPlayerGlobal {
  isPlayerSupported: boolean;
  create(): IvsPlayerInstance;
  PlayerEventType: {
    ERROR: string;
    [key: string]: string;
  };
  PlayerState: {
    ENDED: string;
    PLAYING?: string;
    BUFFERING?: string;
    IDLE?: string;
    READY?: string;
    [key: string]: string | undefined;
  };
}

declare global {
  interface Window {
    IVSPlayer?: IvsPlayerGlobal;
  }
}

export {};
