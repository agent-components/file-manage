import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Spin } from "antd";
import {
  clearClientToken,
  fetchCurrentUser,
  getClientToken,
  type ClientUser,
} from "@/services";

export function AuthGuard({
  children,
  onUser,
}: {
  children: React.ReactNode;
  onUser?: (user: ClientUser | null) => void;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function run() {
      const token = getClientToken();
      if (!token) {
        onUser?.(null);
        navigate(`/login?from=${encodeURIComponent(location.pathname || "/files")}`, {
          replace: true,
        });
        return;
      }

      try {
        const user = await fetchCurrentUser();
        if (cancelled) return;
        if (!user) {
          clearClientToken();
          onUser?.(null);
          navigate(`/login?from=${encodeURIComponent(location.pathname || "/files")}`, {
            replace: true,
          });
          return;
        }
        onUser?.(user);
        setReady(true);
      } catch {
        if (cancelled) return;
        clearClientToken();
        onUser?.(null);
        navigate(`/login?from=${encodeURIComponent(location.pathname || "/files")}`, {
          replace: true,
        });
      }
    }

    void run();
    return () => {
      cancelled = true;
    };
    // 故意不把 onUser 放进依赖，避免父组件重渲染导致鉴权重跑闪烁
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, navigate]);

  if (!ready) {
    return (
      <div
        style={{
          height: "100%",
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#f5f5f5",
        }}
      >
        <Spin size="large" />
      </div>
    );
  }

  return <>{children}</>;
}
