import { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, Form, Input, Spin } from "antd";
import { LockOutlined, UserOutlined } from "@ant-design/icons";
import { AppProvider } from "listpage-components";
import { fetchCurrentUser, getClientToken, loginRequest, type ClientUser } from "@/services";
import { usePersistedProTheme } from "@/hooks";
import { FilesLogo } from "@/components/ui";
import "@/styles/listpage-components.css";
import "@/styles/oauth.css";

type ScopeGroup = {
  title: string;
  scopes: Array<{ scope: string; label: string }>;
};

type AuthorizationInfo = {
  clientId: string;
  name: string;
  description: string | null;
  logoUrl: string | null;
  scopes: string[];
};

type LoginForm = {
  account: string;
  password: string;
};

function readErrorMessage(payload: unknown): string {
  if (payload && typeof payload === "object" && "error_description" in payload) {
    const value = (payload as { error_description?: unknown }).error_description;
    if (typeof value === "string" && value.trim()) return value;
  }
  return "授权请求无效";
}

function AuthorizeCard() {
  const search = useMemo(() => new URLSearchParams(window.location.search), []);
  const [user, setUser] = useState<ClientUser | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [info, setInfo] = useState<AuthorizationInfo | null>(null);
  const [groups, setGroups] = useState<ScopeGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState<"approve" | "deny" | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadSession() {
      if (!getClientToken()) {
        if (!cancelled) setSessionReady(true);
        return;
      }
      const current = await fetchCurrentUser();
      if (cancelled) return;
      setUser(current);
      setSessionReady(true);
    }
    void loadSession();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setErrorText(null);
      try {
        const [infoResponse, scopesResponse] = await Promise.all([
          fetch(`/api/oauth/authorize-info?${search.toString()}`),
          fetch("/api/oauth/scopes"),
        ]);
        const infoBody = (await infoResponse.json().catch(() => null)) as unknown;
        if (!infoResponse.ok) {
          if (!cancelled) setErrorText(readErrorMessage(infoBody));
          return;
        }
        const scopesBody = (await scopesResponse.json().catch(() => null)) as {
          groups?: ScopeGroup[];
        } | null;
        if (cancelled) return;
        setInfo(infoBody as AuthorizationInfo);
        setGroups(scopesBody?.groups ?? []);
      } catch {
        if (!cancelled) setErrorText("无法连接服务器，请稍后重试");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [search]);

  const submit = useCallback(
    async (decision: "approve" | "deny") => {
      if (!info) return;
      const token = getClientToken();
      if (!token) {
        setUser(null);
        setErrorText("登录状态已失效，请重新登录");
        return;
      }
      setSubmitting(decision);
      try {
        const response = await fetch("/api/oauth/consent", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            clientId: info.clientId,
            redirectUri: search.get("redirect_uri") ?? "",
            scope: info.scopes,
            state: search.get("state") ?? "",
            codeChallenge: search.get("code_challenge") ?? "",
            codeChallengeMethod: search.get("code_challenge_method") ?? "S256",
            decision,
          }),
        });
        const body = (await response.json().catch(() => null)) as {
          redirectUrl?: string;
          error_description?: string;
        } | null;
        if (response.status === 401) {
          setUser(null);
          setErrorText("登录状态已失效，请重新登录");
          return;
        }
        if (!response.ok || !body?.redirectUrl) {
          setErrorText(body?.error_description || "授权失败，请稍后重试");
          return;
        }
        window.location.replace(body.redirectUrl);
      } catch {
        setErrorText("网络异常，请重试");
      } finally {
        setSubmitting(null);
      }
    },
    [info, search]
  );

  const onLogin = async (values: LoginForm) => {
    setLoginLoading(true);
    setErrorText(null);
    try {
      const result = await loginRequest(values.account, values.password);
      setUser(result.user);
    } catch (error) {
      setErrorText(error instanceof Error ? error.message : "登录失败");
    } finally {
      setLoginLoading(false);
    }
  };

  const requested = new Set(info?.scopes ?? []);
  const visibleGroups = groups
    .map((group) => ({
      title: group.title,
      scopes: group.scopes.filter((item) => requested.has(item.scope)),
    }))
    .filter((group) => group.scopes.length > 0);

  return (
    <div className="login-page">
      <div className="login-aurora" aria-hidden>
        <span className="login-blob login-blob--a" />
        <span className="login-blob login-blob--b" />
        <span className="login-blob login-blob--c" />
      </div>
      <header className="login-topbar">
        <div className="login-brand">
          <FilesLogo size={26} />
          <span className="login-brand-text">文件管理</span>
        </div>
        <span className="login-topbar-note">OAuth 授权</span>
      </header>
      <main className="login-main login-main--solo">
        <section className="login-card">
          {!sessionReady || loading ? (
            <div className="oauth-loading">
              <Spin />
            </div>
          ) : errorText && !info ? (
            <>
              <div className="login-card-head">
                <div className="login-card-titles">
                  <h2>无法完成授权</h2>
                  <p>{errorText}</p>
                </div>
              </div>
              <Button block onClick={() => window.close()}>
                关闭页面
              </Button>
            </>
          ) : !user ? (
            <>
              <div className="login-card-head">
                <FilesLogo size={46} />
                <div className="login-card-titles">
                  <h2>登录后授权</h2>
                  <p>{info ? `${info.name} 正在请求访问你的文件` : "请先登录"}</p>
                </div>
              </div>
              {errorText ? (
                <Alert type="error" showIcon title={errorText} style={{ marginBottom: 16 }} />
              ) : null}
              <Form<LoginForm> layout="vertical" requiredMark={false} onFinish={onLogin}>
                <Form.Item name="account" rules={[{ required: true, message: "请输入账号" }]}>
                  <Input
                    size="large"
                    prefix={<UserOutlined />}
                    placeholder="账号"
                    autoComplete="username"
                  />
                </Form.Item>
                <Form.Item name="password" rules={[{ required: true, message: "请输入密码" }]}>
                  <Input.Password
                    size="large"
                    prefix={<LockOutlined />}
                    placeholder="密码"
                    autoComplete="current-password"
                  />
                </Form.Item>
                <Button type="primary" htmlType="submit" size="large" block loading={loginLoading}>
                  登录
                </Button>
              </Form>
            </>
          ) : info ? (
            <>
              <div className="login-card-head">
                <div className="oauth-mark" aria-hidden>
                  {info.logoUrl ? (
                    <img src={info.logoUrl} alt="" />
                  ) : (
                    info.name.slice(0, 1).toUpperCase()
                  )}
                </div>
                <div className="login-card-titles">
                  <h2>{info.name} 请求访问</h2>
                  <p>{info.description || "授权后，该应用将以你的身份调用文件接口"}</p>
                </div>
              </div>
              <p className="oauth-account">
                当前账号：<strong>{user.displayName || user.account}</strong>
              </p>
              {errorText ? (
                <Alert type="error" showIcon title={errorText} style={{ marginBottom: 16 }} />
              ) : null}
              <div className="oauth-scopes">
                {visibleGroups.map((group) => (
                  <section key={group.title}>
                    <h3>{group.title}</h3>
                    <ul>
                      {group.scopes.map((item) => (
                        <li key={item.scope}>{item.label}</li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
              <div className="oauth-actions">
                <Button
                  block
                  disabled={submitting !== null}
                  loading={submitting === "deny"}
                  onClick={() => void submit("deny")}
                >
                  拒绝
                </Button>
                <Button
                  type="primary"
                  block
                  disabled={submitting !== null}
                  loading={submitting === "approve"}
                  onClick={() => void submit("approve")}
                >
                  同意授权
                </Button>
              </div>
            </>
          ) : null}
        </section>
      </main>
    </div>
  );
}

export function AuthorizePage() {
  const { appProviderProps } = usePersistedProTheme();
  return (
    <AppProvider {...appProviderProps}>
      <AuthorizeCard />
    </AppProvider>
  );
}
