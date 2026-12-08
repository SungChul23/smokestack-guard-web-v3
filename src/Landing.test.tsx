import { fireEvent, render, screen } from "@testing-library/react";
import { AuthProvider } from "react-oidc-context";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { oidcConfig } from "./auth";
import Landing from "./Landing";
import { ThemeProvider } from "./theme/theme";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  window.history.replaceState({}, document.title, "/");
});

describe("Landing 로그인 화면 이름·테마 통일", () => {
  it("화면에 'smokestack-guard'가 노출되지 않고 '굴뚝 통합관제'가 표시된다", () => {
    render(
      <ThemeProvider>
        <Landing onLogin={vi.fn()} />
      </ThemeProvider>,
    );

    expect(screen.getByText("굴뚝 통합관제")).toBeInTheDocument();
    expect(screen.queryByText(/smokestack-guard/i)).not.toBeInTheDocument();
    expect(screen.getByText(/굴뚝 TMS 모니터링 · AI 사전 예측/)).toBeInTheDocument();
    expect(screen.queryByText(/AI 사전 경고/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Google 계정으로 로그인/ })).toBeInTheDocument();
  });

  it("미리보기 모드에서 /login 주소로 열면 로그인 화면이 보이고, 로그인 버튼을 누르면 관제 화면으로 들어간다", async () => {
    vi.stubEnv("VITE_COGNITO_CLIENT_ID", "");
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    window.history.replaceState({}, document.title, "/login");

    render(
      <ThemeProvider>
        <AuthProvider {...oidcConfig}>
          <App />
        </AuthProvider>
      </ThemeProvider>,
    );

    const loginBtn = screen.getByRole("button", { name: /Google 계정으로 로그인/ });
    expect(loginBtn).toBeInTheDocument();
    expect(screen.queryByText(/smokestack-guard/i)).not.toBeInTheDocument();

    fireEvent.click(loginBtn);
    expect(await screen.findByRole("button", { name: /사용자 메뉴 \(미리보기님\)/ })).toBeInTheDocument();
  });
});
