import { useCallback, useMemo, useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { Dropdown } from "antd";
import {
  ApiOutlined,
  KeyOutlined,
  LogoutOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import { AppProvider, setupZhCNLocale, useProTheme } from "listpage-components";
import { logoutRequest, type ClientUser } from "@/services";
import { FilesLogo, FileMark, McpConnectFloat, TrashMark } from "@/components/ui";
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

function ShellInner({ children, user }: { children: React.ReactNode; user: ClientUser | null }) {
  const navigate = useNavigate();
  const { appProviderProps } = useProTheme({ defaultThemeId: "macos" });
  const [mcpOpen, setMcpOpen] = useState(false);

  const name = user?.displayName || user?.account || "未登录";

  const primaryNav = useMemo<NavItem[]>(
    () => [
      { key: "files", label: "全部文件", href: "/files", icon: <FileMark /> },
      { key: "trash", label: "回收站", href: "/trash", icon: <TrashMark /> },
    ],
    []
  );

  const moreNav = useMemo<NavItem[]>(() => {
    const items: NavItem[] = [
      { key: "docs", label: "接口文档", href: "/docs", icon: <ApiOutlined /> },
      {
        key: "tokens",
        label: "访问令牌",
        href: "/settings/tokens",
        icon: <SafetyCertificateOutlined />,
      },
    ];
    if (user?.role === "ADMIN") {
      items.push({
        key: "oauth",
        label: "OAuth 应用",
        href: "/settings/oauth",
        icon: <KeyOutlined />,
      });
    }
    return items;
  }, [user?.role]);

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
            <FilesLogo size={28} />
            <span>{PRODUCT_NAME}</span>
            <span className="drive-brand-version" title={`版本 ${PRODUCT_VERSION}`}>
              {PRODUCT_VERSION}
            </span>
          </div>

          <nav className="drive-nav drive-nav--flush" aria-label="文件导航">
            {primaryNav.map((item) => (
              <NavLink
                key={item.key}
                to={item.href}
                end={item.href === "/files"}
                className={({ isActive }) => (isActive ? "is-active" : undefined)}
              >
                <span className="drive-nav-icon">{item.icon}</span>
                {item.label}
              </NavLink>
            ))}
          </nav>

          {moreNav.length > 0 ? (
            <>
              <div className="drive-nav-label">更多</div>
              <nav className="drive-nav drive-nav--muted" aria-label="更多">
                {moreNav.map((item) => (
                  <NavLink
                    key={item.key}
                    to={item.href}
                    className={({ isActive }) => (isActive ? "is-active" : undefined)}
                  >
                    <span className="drive-nav-icon">{item.icon}</span>
                    {item.label}
                  </NavLink>
                ))}
              </nav>
            </>
          ) : null}

          <Dropdown
            trigger={["click"]}
            placement="topLeft"
            menu={{
              items: [
                {
                  key: "mcp",
                  label: "接入 MCP",
                  icon: <ThunderboltOutlined />,
                  onClick: () => setMcpOpen(true),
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
            <button type="button" className="drive-user" aria-label={`${name} 用户菜单`}>
              <span className="drive-avatar">{name.slice(0, 1).toUpperCase()}</span>
              <span className="drive-user-name">{name}</span>
            </button>
          </Dropdown>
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
