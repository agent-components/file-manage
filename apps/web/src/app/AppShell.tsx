import { useCallback, useMemo, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Dropdown } from "antd";
import {
  ApiOutlined,
  KeyOutlined,
  LogoutOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import { formatFileSize } from "@file-manage/shared";
import { AppProvider, setupZhCNLocale, useProTheme } from "listpage-components";
import { logoutRequest, type ClientUser } from "@/services";
import { useTRPC } from "@/services/trpc";
import { FileMark, McpConnectFloat } from "@/components/ui";
import { AuthGuard } from "@/app";
import { PRODUCT_NAME, PRODUCT_VERSION } from "@/domains/product";
import "@/styles/listpage-components.css";

setupZhCNLocale();

type NavItem = {
  key: string;
  label: string;
  href: string;
  icon: React.ReactNode;
};

function CloudMark() {
  return (
    <svg className="drive-logo" width="30" height="30" viewBox="0 0 30 30" aria-hidden>
      <rect width="30" height="30" rx="9" fill="#3370FF" />
      <path
        d="M19.13 20.25h-6.38c-2.7 0-4.96-2.05-5.22-4.74-.26-2.7 1.56-5.14 4.21-5.66 2.66-.52 5.27 1.06 6.04 3.65h1.35c1.86 0 3.37 1.51 3.37 3.38s-1.51 3.37-3.37 3.37Z"
        fill="none"
        stroke="#fff"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function StorageMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
      <path
        d="M1.38 7.24C1.3 7.41 1.25 7.6 1.25 7.8v3.45c0 .33.13.65.37.88.23.24.55.37.88.37h10c.69 0 1.25-.56 1.25-1.25V7.8c0-.2-.05-.39-.13-.56L11.59 3.19A1.5 1.5 0 0 0 10.48 2.5H4.53c-.48 0-.91.27-1.12.69L1.38 7.24Z"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M6.25 10h.01M13.72 7.51H1.28M3.75 10h.01"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function GearMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
      <path
        d="M6.45 2.76A1.6 1.6 0 0 1 8 1.34c.8 0 1.48.62 1.55 1.42.05.5.34.96.78 1.21.44.26.97.28 1.44.06.73-.33 1.59-.05 1.99.64.4.7.21 1.59-.44 2.05-.42.29-.66.77-.66 1.28s.24.98.66 1.28c.65.46.84 1.35.44 2.05-.4.69-1.26.97-1.99.64-.47-.22-1-.2-1.44.06-.44.25-.73.71-.78 1.21A1.6 1.6 0 0 1 8 14.65c-.8 0-1.48-.61-1.55-1.41-.05-.5-.34-.96-.78-1.21-.44-.26-.97-.28-1.44-.06-.73.33-1.59.05-1.99-.64-.4-.7-.21-1.59.44-2.05.42-.3.66-.77.66-1.28s-.24-.99-.66-1.28c-.65-.46-.84-1.35-.44-2.04.4-.7 1.26-.98 1.99-.65.46.22.99.2 1.44-.06.44-.25.73-.71.78-1.21Z"
        stroke="currentColor"
        strokeWidth="1.33"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="8" cy="8" r="2" stroke="currentColor" strokeWidth="1.33" />
    </svg>
  );
}

function ShellInner({ children, user }: { children: React.ReactNode; user: ClientUser | null }) {
  const navigate = useNavigate();
  const trpc = useTRPC();
  const { appProviderProps } = useProTheme({ defaultThemeId: "macos" });
  const [mcpOpen, setMcpOpen] = useState(false);
  const usage = useQuery(trpc.file.usage.queryOptions());

  const name = user?.displayName || user?.account || "未登录";
  const usedLabel = usage.data ? `已用 ${formatFileSize(usage.data.bytes)}` : "已用 —";

  const primaryNav = useMemo<NavItem[]>(
    () => [
      { key: "files", label: "文件列表", href: "/files", icon: <FileMark /> },
    ],
    []
  );

  const onLogout = async () => {
    try {
      await logoutRequest();
    } finally {
      navigate("/login", { replace: true });
    }
  };

  return (
    <AppProvider {...appProviderProps}>
      <div className="drive">
        <aside className="drive-side">
          <div className="drive-brand">
            <CloudMark />
            <span>{PRODUCT_NAME}</span>
          </div>

          <nav className="drive-nav" aria-label="文件导航">
            {primaryNav.map((item) => (
              <NavLink
                key={item.key}
                to={item.href}
                end={item.href === "/files"}
                className={({ isActive }) => (isActive ? "is-active" : undefined)}
              >
                <span className="drive-nav-icon">{item.icon}</span>
                <span className="drive-nav-label">{item.label}</span>
              </NavLink>
            ))}
          </nav>

          <div className="drive-side-foot">
            <div className="drive-storage" title={usedLabel}>
              <StorageMark />
              <span className="drive-storage-label">存储空间</span>
              <span className="drive-storage-used">{usedLabel}</span>
            </div>

            <div className="drive-user">
              <span className="drive-avatar">{name.slice(0, 1)}</span>
              <span className="drive-user-name">{name}</span>
              <Dropdown
                trigger={["click"]}
                placement="topRight"
                overlayClassName="drive-user-menu"
                menu={{
                  items: [
                    {
                      key: "docs",
                      label: "接口文档",
                      icon: <ApiOutlined />,
                      onClick: () => navigate("/docs"),
                    },
                    {
                      key: "tokens",
                      label: "访问令牌",
                      icon: <SafetyCertificateOutlined />,
                      onClick: () => navigate("/settings/tokens"),
                    },
                    ...(user?.role === "ADMIN"
                      ? [
                        {
                          key: "oauth",
                          label: "OAuth 应用",
                          icon: <KeyOutlined />,
                          onClick: () => navigate("/settings/oauth"),
                        },
                      ]
                      : []),
                    {
                      key: "mcp",
                      label: "接入 MCP",
                      icon: <ThunderboltOutlined />,
                      onClick: () => setMcpOpen(true),
                    },
                    { type: "divider" },
                    {
                      key: "version",
                      label: `版本 ${PRODUCT_VERSION}`,
                      disabled: true,
                    },
                    { type: "divider" },
                    {
                      key: "logout",
                      label: "退出登录",
                      icon: <LogoutOutlined />,
                      danger: true,
                      onClick: () => {
                        void onLogout();
                      },
                    },
                  ],
                }}
              >
                <button type="button" className="drive-gear" aria-label="设置与账号">
                  <GearMark />
                </button>
              </Dropdown>
            </div>
          </div>
        </aside>

        <main className="drive-main">{children}</main>
      </div>
      <McpConnectFloat open={mcpOpen} onClose={() => setMcpOpen(false)} />
    </AppProvider>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<ClientUser | null>(null);
  const onUser = useCallback((u: ClientUser | null) => setUser(u), []);

  return (
    <div className="app-frame">
      <AuthGuard onUser={onUser}>
        <ShellInner user={user}>{children}</ShellInner>
      </AuthGuard>
    </div>
  );
}
