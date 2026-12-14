async (page) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("http://localhost:3000", { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);

  // Dismiss welcome dialog if present
  const laterBtn = page.getByRole("button", { name: "다음에" });
  if (await laterBtn.isVisible().catch(() => false)) {
    await laterBtn.click();
    await page.waitForTimeout(300);
  }

  // Pre-warm lazy-loaded tabs BEFORE recording so every transition is instant!
  await page.getByRole("button", { name: "지도", exact: true }).click();
  await page.getByRole("button", { name: "타임라인 재생" }).waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(600);

  await page.getByRole("button", { name: "AI 사전 예측", exact: true }).click();
  await page.getByRole("heading", { name: "AI 사전 예측" }).waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(400);

  await page.getByRole("button", { name: "관제", exact: true }).click();
  await page.getByRole("heading", { name: "전국 굴뚝 관제 현황" }).waitFor({ state: "visible", timeout: 10000 });
  await page.waitForTimeout(500);

  const smoothScroll = async (targetY) => {
    await page.evaluate((y) => {
      const scroller = Array.from(document.querySelectorAll("div")).find(
        (el) => el.scrollHeight > el.clientHeight + 100 && getComputedStyle(el).overflowY !== "visible" && el.clientHeight > 400
      );
      if (scroller) {
        scroller.scrollTo({ top: y, behavior: "smooth" });
      } else {
        window.scrollTo({ top: y, behavior: "smooth" });
      }
    }, targetY);
  };

  const makeCaption = (step, title, desc, pos = "bottom") => {
    const posCss =
      pos === "top-right"
        ? "top: 84px; right: 28px;"
        : "left: 50%; bottom: 24px; transform: translateX(-50%);";
    return `
    <div style="
      position: fixed;
      ${posCss}
      display: flex;
      align-items: center;
      gap: 14px;
      padding: 12px 20px;
      border-radius: 18px;
      background: rgba(12, 18, 28, 0.88);
      border: 1px solid rgba(255, 255, 255, 0.22);
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.42), inset 0 1px 0 rgba(255, 255, 255, 0.24);
      color: #ffffff;
      font-family: 'Pretendard', -apple-system, BlinkMacSystemFont, 'Noto Sans KR', sans-serif;
      z-index: 999999;
      white-space: nowrap;
    ">
      <span style="
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 4px 10px;
        border-radius: 999px;
        background: linear-gradient(135deg, #10b981, #06b6d4);
        color: #062118;
        font-size: 12px;
        font-weight: 800;
        letter-spacing: 0.04em;
      ">${step}</span>
      <div style="display: flex; flex-direction: column; gap: 2px;">
        <div style="font-size: 15px; font-weight: 700; letter-spacing: -0.02em; color: #f8fafc;">${title}</div>
        <div style="font-size: 12.5px; font-weight: 400; color: rgba(226, 232, 240, 0.88);">${desc}</div>
      </div>
    </div>
  `;
  };

  const makeCard = (eyebrow, title, subtitle, badges = []) => `
    <div style="
      position: fixed;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      background: radial-gradient(circle at 25% 20%, rgba(16, 185, 129, 0.26), transparent 50%),
                  radial-gradient(circle at 78% 80%, rgba(14, 165, 233, 0.26), transparent 50%),
                  rgba(10, 15, 24, 0.86);
      font-family: 'Pretendard', -apple-system, BlinkMacSystemFont, 'Noto Sans KR', sans-serif;
      z-index: 999999;
    ">
      <div style="
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        padding: 46px 60px;
        border-radius: 30px;
        background: rgba(255, 255, 255, 0.10);
        border: 1px solid rgba(255, 255, 255, 0.24);
        box-shadow: 0 28px 70px rgba(0, 0, 0, 0.48), inset 0 1px 0 rgba(255, 255, 255, 0.35);
        max-width: 780px;
      ">
        <div style="
          font-size: 13px;
          font-weight: 700;
          letter-spacing: 0.16em;
          text-transform: uppercase;
          color: #34d399;
          margin-bottom: 14px;
        ">${eyebrow}</div>
        <div style="
          font-size: 50px;
          font-weight: 800;
          letter-spacing: -0.03em;
          color: #ffffff;
          line-height: 1.15;
          margin-bottom: 14px;
        ">${title}</div>
        <div style="
          font-size: 19px;
          font-weight: 400;
          color: rgba(241, 245, 249, 0.9);
          line-height: 1.5;
        ">${subtitle}</div>
        ${
          badges.length
            ? `<div style="display:flex; gap:10px; margin-top:24px; flex-wrap:wrap; justify-content:center;">
                ${badges
                  .map(
                    (b) => `<span style="
                      padding: 7px 14px;
                      border-radius: 999px;
                      background: rgba(255,255,255,0.12);
                      border: 1px solid rgba(255,255,255,0.22);
                      color: #e2e8f0;
                      font-size: 13px;
                      font-weight: 600;
                    ">${b}</span>`
                  )
                  .join("")}
              </div>`
            : ""
        }
      </div>
    </div>
  `;

  await page.screencast.start({
    path: ".aistudio/artifacts/computer_use/promo_teaser.webm",
    size: { width: 1280, height: 800 },
    fps: 20,
  });

  // 1) Intro Card (2.0s)
  await page.screencast.showOverlay(
    makeCard(
      "AI-POWERED MONITORING PLATFORM",
      "굴뚝 통합관제",
      "전국 대기배출 실시간 모니터링과 60분 AI 선제 예측 대시보드",
      ["실시간 관제 지도", "60분 AI 사전 예측", "AI 관제 에이전트", "Liquid Glass UI"]
    ),
    { duration: 2000 }
  );

  // 2) Scene 1: Overview Dashboard + Scroll to 4-card Bento Row
  let cap = await page.screencast.showOverlay(
    makeCaption("01 OVERVIEW", "통합 관제 대시보드", "전국 굴뚝 실시간 상태 · 우선 확인 상위 5곳 · AI 브리핑을 한눈에")
  );
  await page.waitForTimeout(1300);
  await smoothScroll(540);
  await page.waitForTimeout(2100);
  await smoothScroll(0);
  await page.waitForTimeout(350);
  await cap.dispose();

  // 3) Scene 2: Live Map & Timeline Playback
  await page.getByRole("button", { name: "지도", exact: true }).click();
  await page.waitForTimeout(500);
  cap = await page.screencast.showOverlay(
    makeCaption("02 LIVE MAP", "전국 관제 지도 & 타임라인", "실시간 위험·초과 위치 파악과 30분 시계열 재생", "top-right")
  );
  const playBtn = page.getByRole("button", { name: "타임라인 재생" });
  if (await playBtn.isVisible().catch(() => false)) {
    await playBtn.click();
    await page.waitForTimeout(2400);
    const stopBtn = page.getByRole("button", { name: "재생 멈춤" });
    if (await stopBtn.isVisible().catch(() => false)) {
      await stopBtn.click();
    }
  } else {
    await page.waitForTimeout(1800);
  }
  await cap.dispose();

  // 4) Scene 3: AI Forecast
  await page.getByRole("button", { name: "AI 사전 예측", exact: true }).click();
  await page.waitForTimeout(450);
  cap = await page.screencast.showOverlay(
    makeCaption("03 AI FORECAST", "60분 AI 사전 예측", "위험 구간 진입 가능성을 미리 분석해 선제 점검 지원")
  );
  await page.waitForTimeout(2000);
  await cap.dispose();

  // 5) Scene 4: AI Agent Assistant
  await page.getByRole("button", { name: "관제", exact: true }).click();
  await page.waitForTimeout(450);
  await page.getByRole("button", { name: "AI에게 묻기" }).click();
  await page.waitForTimeout(600);
  cap = await page.screencast.showOverlay(
    makeCaption("04 AI AGENT", "대화형 AI 관제 에이전트", "질문 한 줄로 현황 브리핑 · 예측 근거 · 법령 조회까지", "top-right")
  );
  const input = page.locator("textarea").last();
  if (await input.isVisible().catch(() => false)) {
    await input.click();
    await input.pressSequentially("지금 초과 굴뚝 현황 요약해줘", { delay: 35 });
    await page.waitForTimeout(900);
  } else {
    await page.waitForTimeout(1400);
  }
  await cap.dispose();

  // 6) Outro Card (2.2s)
  await page.screencast.showOverlay(
    makeCard(
      "PORTFOLIO SHOWCASE · TEASER",
      "굴뚝 통합관제",
      "데이터 시각화부터 AI 예측·대화형 관제까지 하나의 경험으로",
      ["React + TypeScript", "Real-Time Map & Charts", "AI Forecast & RAG Agent"]
    ),
    { duration: 2200 }
  );

  await page.screencast.stop();
}
