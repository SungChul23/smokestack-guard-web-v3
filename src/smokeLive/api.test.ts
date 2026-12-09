import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../api";
import * as apiModule from "../api";
import * as previewMode from "../preview/mode";
import {
  fetchLiveCameras,
  fetchLiveEvents,
  fetchLiveSeries,
  fetchLiveStatus,
  fetchPlaybackToken,
  sendViewerSignal,
  setSmokeLiveToken,
} from "./api";
import { isNotConfiguredError, isUnknownCameraError } from "./liveLogic";

describe("smokeLive api (multi-camera contract)", () => {
  beforeEach(() => {
    vi.spyOn(previewMode, "isPreviewMode").mockReturnValue(false);
    setSmokeLiveToken("test-access-token");
  });

  afterEach(() => {
    setSmokeLiveToken(undefined);
    vi.restoreAllMocks();
  });

  it("fetchLiveCameras calls /api/smoke-live/cameras and returns cameras array in server order", async () => {
    const getSpy = vi.spyOn(apiModule, "apiGet").mockResolvedValueOnce({
      cameras: [
        { id: "c1", name: "Cam A" },
        { id: "c2", name: "Cam B" },
        { id: "c3", name: "Cam C" },
      ],
    });

    const cams = await fetchLiveCameras();
    expect(getSpy).toHaveBeenCalledWith("test-access-token", "/api/smoke-live/cameras");
    expect(cams.map((c) => c.id)).toEqual(["c1", "c2", "c3"]);
  });

  it("fetchLiveStatus passes camera query param and supports minimal paused response", async () => {
    const getSpy = vi.spyOn(apiModule, "apiGet").mockResolvedValueOnce({
      camera: "cam-alpha",
      paused: true,
    });

    const st = await fetchLiveStatus("cam-alpha");
    expect(getSpy).toHaveBeenCalledWith(
      "test-access-token",
      "/api/smoke-live/status?camera=cam-alpha",
    );
    expect(st).toEqual({ camera: "cam-alpha", paused: true });
  });

  it("fetchLiveEvents passes camera & limit and unwraps { camera, events }", async () => {
    const getSpy = vi.spyOn(apiModule, "apiGet").mockResolvedValueOnce({
      camera: "cam-alpha",
      events: [
        {
          event_id: "ev-1",
          state: "confirmed",
          start_at: "2026-12-08T01:00:00Z",
          confirmed_at: "2026-12-08T01:00:02Z",
          area_at_confirm: 3.4,
          snapshot_url: "https://img.example/1.jpg",
        },
      ],
    });

    const events = await fetchLiveEvents("cam-alpha", 20);
    expect(getSpy).toHaveBeenCalledWith(
      "test-access-token",
      "/api/smoke-live/events?camera=cam-alpha&limit=20",
    );
    expect(events).toHaveLength(1);
    expect(events[0].event_id).toBe("ev-1");
  });

  it("fetchLiveSeries passes camera & minutes and unwraps { camera, run_id, lines }", async () => {
    const getSpy = vi.spyOn(apiModule, "apiGet").mockResolvedValueOnce({
      camera: "cam-beta",
      run_id: "r-1",
      lines: [
        { at: "2026-12-08T01:00:00Z", area: 2.1, active: false, event_id: null },
      ],
    });

    const series = await fetchLiveSeries("cam-beta", 5);
    expect(getSpy).toHaveBeenCalledWith(
      "test-access-token",
      "/api/smoke-live/series?camera=cam-beta&minutes=5",
    );
    expect(series).toHaveLength(1);
    expect(series[0].area).toBe(2.1);
  });

  it("sendViewerSignal sends ONLY view_session_id and camera in POST body (no user PII)", async () => {
    const postSpy = vi.spyOn(apiModule, "apiPost").mockResolvedValueOnce({
      view_session_id: "uuid-123",
      at: "2026-12-08T01:00:00Z",
    });

    await sendViewerSignal("uuid-123", "cam-gamma");
    expect(postSpy).toHaveBeenCalledWith("test-access-token", "/api/smoke-live/viewer", {
      view_session_id: "uuid-123",
      camera: "cam-gamma",
    });
    const sentBody = postSpy.mock.calls[0][2] as Record<string, unknown>;
    expect(Object.keys(sentBody).sort()).toEqual(["camera", "view_session_id"]);
  });

  it("fetchPlaybackToken passes camera query param", async () => {
    const getSpy = vi.spyOn(apiModule, "apiGet").mockResolvedValueOnce({
      camera: "cam-alpha",
      url: "https://ivs.example/play.m3u8?token=secret",
      expires_at: "2026-12-08T01:10:00Z",
    });

    const tok = await fetchPlaybackToken("cam-alpha");
    expect(getSpy).toHaveBeenCalledWith(
      "test-access-token",
      "/api/smoke-live/playback-token?camera=cam-alpha",
    );
    expect(tok.url).toContain("play.m3u8");
  });

  it("propagates 404 unknown_camera and 503 not_configured ApiErrors accurately", async () => {
    vi.spyOn(apiModule, "apiGet")
      .mockRejectedValueOnce(new ApiError(503, "not_configured", "Not configured"))
      .mockRejectedValueOnce(new ApiError(404, "unknown_camera", "Unknown camera"));

    await expect(fetchLiveCameras()).rejects.toSatisfy((err: unknown) => isNotConfiguredError(err));
    await expect(fetchLiveStatus("ghost")).rejects.toSatisfy((err: unknown) =>
      isUnknownCameraError(err),
    );
  });
});
