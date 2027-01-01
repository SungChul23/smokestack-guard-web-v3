// 로그인하고 들어오는 흐름 (009 US3, 013):
// 1) 로그인 전에는 첫 화면(Landing). 버튼을 누르면 Cognito 화면을 건너뛰고 바로 Google로 간다.
// 2) 로그인 뒤 /api/me로 자격(members)을 확인한다. 없으면 초대 코드 화면.
// 3) 코드 통과 → 갱신 토큰으로 새 토큰(그룹 반영)을 받아 바로 대시보드.
// D는 <Dashboard /> 자리에 대시보드를 만든다. 서버 호출은 api.ts의 apiGet(토큰, 경로)을 쓰고,
// ApiError.code === "not_member"면 onNotMember()를 부른다.
import { useCallback, useEffect, useState } from "react";
import { hasAuthParams, useAuth } from "react-oidc-context";
import { clearChatSession } from "./agent/chatStore";
import { apiGet } from "./api";
import { cognitoLogoutUrl, signinArgs } from "./auth";
import DashboardApp from "./dashboard/DashboardApp";
import Invite from "./Invite";
import Landing from "./Landing";
import { isReplayMode } from "./replay/clock";
import { visitorId } from "./replay/visitor";
import { isPreviewMode, PREVIEW_ACCESS_TOKEN, PREVIEW_EMAIL, PREVIEW_USER_NAME, previewLogout } from "./preview/mode"; // PREVIEW-ONLY

type Membership = "checking" | "member" | "not_member" | { error: string };

// 로컬 개발 전용(npm run dev + VITE_DEV_LOGIN=1). 운영 빌드(import.meta.env.DEV === false)에서는 번들에서 빠진다.
const DEV_LOGIN = import.meta.env.DEV && import.meta.env.VITE_DEV_LOGIN === "1";

export default function App() {
  // 기록 재생(포폴용): 로그인 없이 바로 관제 화면. 토큰 자리에는 탭마다 만든 임의 번호를 쓴다
  if (isReplayMode()) return <DashboardApp userName="방문자" accessToken={visitorId()} onLogout={() => undefined} />;
  if (DEV_LOGIN) {
    return (
      <DashboardApp
        email="dev@local"
        accessToken="dev-token"
        onLogout={() => {
          clearChatSession();
          window.location.reload();
        }}
      />
    );
  }
  if (isPreviewMode()) {
    return <PreviewApp />;
  }
  return <AuthenticatedApp />;
}

function isLoginPreviewUrl(): boolean {
  if (typeof window === "undefined") return false;
  const path = window.location.pathname.replace(/\/+$/, "");
  if (path === "/login") return true;
  const view = new URLSearchParams(window.location.search).get("view");
  return view === "login" || view === "landing";
}

function PreviewApp() {
  const [showLanding, setShowLanding] = useState<boolean>(isLoginPreviewUrl);

  if (showLanding) {
    return (
      <Landing
        onLogin={() => {
          if (typeof window !== "undefined" && isLoginPreviewUrl()) {
            window.history.replaceState({}, document.title, "/");
          }
          setShowLanding(false);
        }}
      />
    );
  }

  return (
    <DashboardApp
      email={PREVIEW_EMAIL}
      userName={PREVIEW_USER_NAME}
      accessToken={PREVIEW_ACCESS_TOKEN}
      onLogout={() => {
        clearChatSession();
        previewLogout();
        setShowLanding(true);
      }}
    />
  );
}

function AuthenticatedApp() {
  const auth = useAuth();
  const [membership, setMembership] = useState<Membership>("checking");

  const accessToken = auth.user?.access_token;

  const checkMembership = useCallback(async (token: string) => {
    setMembership("checking");
    try {
      const me = await apiGet<{ sub: string; member: boolean }>(token, "/api/me");
      setMembership(me.member ? "member" : "not_member");
    } catch (e) {
      setMembership({ error: (e as Error).message });
    }
  }, []);

  useEffect(() => {
    if (accessToken) void checkMembership(accessToken);
  }, [accessToken, checkMembership]);

  // 코드 통과 뒤: 그룹이 실린 새 토큰을 받는다. 갱신이 안 되면 다시 로그인(Google 세션이 있어 화면 전환만)
  const onJoined = async () => {
    try {
      const user = await auth.signinSilent();
      if (user) await checkMembership(user.access_token);
    } catch {
      await auth.signinRedirect(signinArgs);
    }
  };

  if (auth.error) {
    return (
      <Shell>
        <p>로그인 중 문제가 생겼습니다: {auth.error.message}</p>
        <button onClick={() => void auth.signinRedirect(signinArgs)}>다시 로그인</button>
      </Shell>
    );
  }

  if (!auth.isAuthenticated || !accessToken) {
    // 로그인에서 막 돌아왔거나(?code=…) 저장된 로그인을 읽는 중이면 잠깐 기다린다
    if (hasAuthParams() || auth.isLoading || auth.activeNavigator) {
      return (
        <Shell>
          <p style={{ textAlign: "center", paddingTop: 96, color: "#666" }}>로그인 중…</p>
        </Shell>
      );
    }
    return <Landing onLogin={() => void auth.signinRedirect(signinArgs)} />;
  }

  const email = (auth.user?.profile.email as string | undefined) ?? auth.user?.profile.sub;

  const logout = async () => {
    clearChatSession();
    await auth.removeUser();
    window.location.href = cognitoLogoutUrl();
  };

  // 회원이면 새 관제 화면(전체 폭, 자체 머리·레일). 이메일·로그아웃은 그 안에 있다.
  if (membership === "member") {
    const userName = auth.user?.profile.name as string | undefined;
    return <DashboardApp email={email} userName={userName} accessToken={accessToken} onLogout={() => void logout()} />;
  }

  return (
    <Shell>
      <header style={{ display: "flex", justifyContent: "flex-end", gap: 12, alignItems: "center" }}>
        <span>{email}</span>
        <button onClick={() => void logout()}>로그아웃</button>
      </header>
      {membership === "checking" && <p style={{ textAlign: "center", paddingTop: 48 }}>확인 중…</p>}
      {membership === "not_member" && <Invite accessToken={accessToken} email={email} onJoined={() => void onJoined()} />}
      {typeof membership === "object" && (
        <section style={{ textAlign: "center", paddingTop: 48 }}>
          <p style={{ color: "#666" }}>서버 연결 안_됨: {membership.error} (서버가 꺼져 있으면 정상)</p>
          <button onClick={() => void checkMembership(accessToken)}>다시 확인</button>
        </section>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return <main style={{ fontFamily: "system-ui, sans-serif", padding: "16px", maxWidth: 960, margin: "0 auto" }}>{children}</main>;
}
