import { describe, expect, it } from "vitest";
import { SAMPLE_CAMERAS } from "./sampleData";
import {
  buildEpisodeEvents,
  extractEpisodes,
  formatAreaPct,
  formatEndedBy,
  formatEventSummary,
  formatTimeMMSS,
  formatTimePrecise,
  getStatusAtTime,
  recentAreaHistory,
  summarizeVideo,
  wrapVideoTime,
} from "./smokeLogic";

describe("smokeLogic (3 cameras · N=3 episode pipeline)", () => {
  it("provides exactly 3 cameras (CAM 01 ~ CAM 03)", () => {
    expect(SAMPLE_CAMERAS.map((c) => c.camera_id)).toEqual(["CAM 01", "CAM 02", "CAM 03"]);
  });

  it("CAM 01 extracts 2 confirmed episodes matching N=3 timing, peak, mean, integral, and growth_rate", () => {
    const cam1 = SAMPLE_CAMERAS[0];
    const eps = extractEpisodes(cam1.video);
    expect(eps).toHaveLength(2);

    const [ep1, ep2] = eps;
    expect(ep1.start).toBe(6.0);
    expect(ep1.confirmed_at).toBe(7.0);
    expect(ep1.confirmed_blobs).toBe(4);
    expect(ep1.confirmed_area).toBeCloseTo(1.7, 0);
    expect(ep1.peak_time).toBe(12.0);
    expect(ep1.max_area).toBeCloseTo(9.63, 1);
    expect(ep1.end).toBe(14.0);
    expect(ep1.duration).toBe(8.0);
    expect(ep1.mean_area).toBeCloseTo(4.2, 0);
    expect(ep1.ended_by).toBe("off");
    expect(ep1.area_integral).toBeGreaterThan(30);
    expect(ep1.growth_rate).toBeGreaterThan(1.0);

    expect(ep2.start).toBe(20.0);
    expect(ep2.confirmed_at).toBe(21.0);
    expect(ep2.confirmed_blobs).toBe(5);
    expect(ep2.confirmed_area).toBeCloseTo(4.6, 0);
    expect(ep2.peak_time).toBe(20.5);
    expect(ep2.max_area).toBeCloseTo(8.77, 1);
    expect(ep2.end).toBe(26.0);
    expect(ep2.duration).toBe(6.0);
    expect(ep2.ended_by).toBe("off");
  });

  it("CAM 02 marks ongoing smoke at clip boundary as ended_by='video_end'", () => {
    const cam2 = SAMPLE_CAMERAS[1];
    const eps = extractEpisodes(cam2.video);
    expect(eps).toHaveLength(1);
    expect(eps[0].start).toBe(8.0);
    expect(eps[0].confirmed_at).toBe(9.0);
    expect(eps[0].end).toBe(30.0);
    expect(eps[0].ended_by).toBe("video_end");
    expect(formatEndedBy(eps[0].ended_by)).toBe("영상 끝");
  });

  it("CAM 03 ignores sub-N=3 (2-frame) flicker and confirms only the real plume", () => {
    const cam3 = SAMPLE_CAMERAS[2];
    const eps = extractEpisodes(cam3.video);
    expect(eps).toHaveLength(1);
    expect(eps[0].start).toBe(11.0);
    expect(eps[0].confirmed_at).toBe(12.0);
    expect(eps[0].end).toBe(28.5);
    expect(eps[0].ended_by).toBe("off");
    expect(eps[0].max_area).toBeGreaterThan(14);
  });

  it("builds structured event logs with exact Korean labels", () => {
    const cam1 = SAMPLE_CAMERAS[0];
    const eps = extractEpisodes(cam1.video);
    const events = buildEpisodeEvents(cam1.camera_id, cam1.name, eps);
    expect(events).toHaveLength(8);

    expect(formatTimePrecise(events[0].t)).toBe("00:06.0");
    expect(formatEventSummary(events[0])).toBe("연기 시작 (확정 대기)");

    expect(formatTimePrecise(events[1].t)).toBe("00:07.0");
    expect(formatEventSummary(events[1])).toContain("연기 감지 확정 — 연기 덩어리 4개, 면적 ");

    expect(formatTimePrecise(events[2].t)).toBe("00:12.0");
    expect(formatEventSummary(events[2])).toMatch(/^최대 면적 9\.6\d%$/);

    expect(formatTimePrecise(events[3].t)).toBe("00:14.0");
    expect(formatEventSummary(events[3])).toContain("연기 종료 — 지속 8.0초, 평균 ");
    expect(formatEventSummary(events[3])).toContain("사라짐");
  });

  it("reports pending before confirmed_at and confirmed after confirmed_at", () => {
    const cam1 = SAMPLE_CAMERAS[0];
    const eps = extractEpisodes(cam1.video);

    expect(getStatusAtTime(eps, 6.5, true).status).toBe("pending");
    expect(getStatusAtTime(eps, 7.0, true).status).toBe("confirmed");
    expect(getStatusAtTime(eps, 15.0, false).status).toBe("clear");
  });

  it("summarizes video and formats helper values cleanly", () => {
    const cam1 = SAMPLE_CAMERAS[0];
    const summary = summarizeVideo(cam1.video);
    expect(summary.episodeCount).toBe(2);
    expect(summary.totalSmokeSec).toBe(14.0);
    expect(summary.totalAreaIntegral).toBeGreaterThan(45);

    expect(wrapVideoTime(-5, 30)).toBe(25);
    expect(wrapVideoTime(35, 30)).toBe(5);
    expect(formatTimeMMSS(72)).toBe("01:12");
    expect(formatAreaPct(9.63, 2)).toBe("9.63%");

    const hist = recentAreaHistory(cam1.video, 12.0, undefined, 20, 12);
    expect(hist).toHaveLength(12);
    expect(hist[hist.length - 1]).toBeGreaterThan(8);
  });
});
