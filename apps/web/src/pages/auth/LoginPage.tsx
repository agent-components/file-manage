import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Alert, Button, Form, Input, Spin } from "antd";
import { LockOutlined, UserOutlined } from "@ant-design/icons";
import { AppProvider, setupZhCNLocale } from "listpage-components";
import { exchangeHarnessSso, getClientToken, loginRequest } from "@/services";
import { usePersistedProTheme } from "@/hooks";
import { FileTypeGlyph, FilesLogo, HarnessOpenNotice } from "@/components/ui";
import { isEmbeddedFrame } from "@/utils";
import "@/styles/listpage-components.css";

setupZhCNLocale();

type LoginForm = {
  account: string;
  password: string;
};

function LoginFormCard() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    const from = searchParams.get("from");
    const next = from && from.startsWith("/") ? from : "/files";
    const code = searchParams.get("harness_sso")?.trim() || "";

    if (code) {
      let cancelled = false;
      void exchangeHarnessSso(code)
        .then(() => {
          if (!cancelled) navigate(next, { replace: true });
        })
        .catch(() => {
          if (!cancelled) setBlocked(true);
        });
      return () => {
        cancelled = true;
      };
    }

    if (isEmbeddedFrame()) {
      setBlocked(true);
      return;
    }

    if (getClientToken()) {
      navigate(next, { replace: true });
    }
  }, [navigate, searchParams]);

  if (blocked) return <HarnessOpenNotice />;

  if (searchParams.get("harness_sso")?.trim()) {
    return (
      <div className="login-page login-page--loading">
        <Spin size="large" />
      </div>
    );
  }

  const onFinish = async (values: LoginForm) => {
    setLoading(true);
    setError(null);
    try {
      await loginRequest(values.account, values.password);
      const from = searchParams.get("from");
      navigate(from && from.startsWith("/") ? from : "/files", { replace: true });
    } catch (e) {
      setError(e instanceof Error ? e.message : "登录失败");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-aurora" aria-hidden>
        <span className="login-blob login-blob--a" />
        <span className="login-blob login-blob--b" />
        <span className="login-blob login-blob--c" />
      </div>

      <div className="login-floating" aria-hidden>
        <div className="login-tile login-tile--folder">
          <FileTypeGlyph name="项目资料" kind="folder" size={46} />
        </div>
        <div className="login-tile login-tile--image">
          <FileTypeGlyph name="首页截图.png" kind="file" size={42} />
        </div>
        <div className="login-tile login-tile--pdf">
          <FileTypeGlyph name="季度汇报.pdf" kind="file" size={42} />
        </div>
        <div className="login-tile login-tile--zip">
          <FileTypeGlyph name="资料包.zip" kind="file" size={42} />
        </div>
      </div>

      <header className="login-topbar">
        <div className="login-brand">
          <FilesLogo size={26} />
          <span className="login-brand-text">文件管理</span>
        </div>
        <span className="login-topbar-note">私有部署 · 安全存储</span>
      </header>

      <main className="login-main">
        <section className="login-intro">
          <span className="login-eyebrow">FILE MANAGE · 云盘</span>
          <h1>
            把文件放好
            <br />
            <em>随时都能找到</em>
          </h1>
          <p>上传、整理、预览与分享，一个空间全部搞定。</p>
          <div className="login-chips">
            <span className="login-chip">拖拽上传</span>
            <span className="login-chip">在线预览</span>
            <span className="login-chip">Agent 接入</span>
          </div>
        </section>

        <section className="login-card">
          <div className="login-card-head">
            <FilesLogo size={46} />
            <div className="login-card-titles">
              <h2>欢迎回来</h2>
              <p>登录后继续管理你的文件</p>
            </div>
          </div>

          {error ? (
            <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />
          ) : null}

          <Form<LoginForm>
            className="login-form"
            layout="vertical"
            requiredMark={false}
            onFinish={onFinish}
            initialValues={{ account: "", password: "" }}
          >
            <Form.Item name="account" rules={[{ required: true, message: "请输入账号" }]}>
              <Input
                size="large"
                prefix={<UserOutlined />}
                placeholder="账号"
                aria-label="账号"
                autoComplete="username"
              />
            </Form.Item>
            <Form.Item name="password" rules={[{ required: true, message: "请输入密码" }]}>
              <Input.Password
                size="large"
                prefix={<LockOutlined />}
                placeholder="密码"
                aria-label="密码"
                autoComplete="current-password"
              />
            </Form.Item>
            <Button type="primary" htmlType="submit" size="large" block loading={loading}>
              登录
            </Button>
          </Form>

          <p className="login-card-tip">使用管理员分配的账号登录</p>
        </section>
      </main>

      <footer className="login-footer">File Manage · 文件管理</footer>
    </div>
  );
}

export function LoginPage() {
  const { appProviderProps } = usePersistedProTheme();

  return (
    <AppProvider {...appProviderProps}>
      <LoginFormCard />
    </AppProvider>
  );
}
