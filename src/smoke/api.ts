// 영상 연기 탐지 데이터 로더.
// 현재는 샘플 3대 데이터를 반환하며, 추후 실 추론 서버 API(/api/smoke/cameras 등)로 여기만 교체하면 된다.
import { SAMPLE_CAMERAS } from "./sampleData";
import type { Camera } from "./types";

export async function fetchSmokeCameras(): Promise<Camera[]> {
  return SAMPLE_CAMERAS.map((cam) => ({ ...cam }));
}
