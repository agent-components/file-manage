import { useCallback, useMemo, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { Button, Dropdown } from "antd";
import { ApiOutlined, KeyOutlined, ThunderboltOutlined, UploadOutlined } from "@ant-design/icons";
import { AppProvider, setupZhCNLocale } from "listpage-components";
import { logoutRequest, type ClientUser } from "@/services";
import { usePersistedProTheme } from "@/hooks";
import { FilesLogo, FileMark, McpConnectFloat, TrashMark } from "@/components/ui";
import { AuthGuard } from "@/app";
import { APP_MENUS } from "@file-manage/shared";
import "@/styles/listpage-components.css";

setupZhCNLocale();

const MENU_ICONS: Record<string, React.ReactNode> = {
  files: <FileMark />,
  trash: <TrashMark />,
  docs: <ApiOutlined />,
};

type NavItem = {
  key: string;
  label: string;
  href: string;
  icon: React.ReactNode;
};

function buildMenu(role: string | undefined): NavItem[] {
  const items: NavItem[] = APP_MENUS.filter((item) => item.path).map((item) => ({
    key: item.key,
    label: item.label,
    href: item.path!,
    icon: MENU_ICONS[item.key],
  }));
  if (role === "ADMIN") {
    items.push({
      key: "oauth",
      label: "OAuth 应用",
      href: "/settings/oauth",
      icon: <KeyOutlined />,
    });
  }
  return items;
}

/** 侧栏上传按钮与文件页联动的全局事件名 */
const UPLOAD_EVENT = "file-manage:upload";

function ShellInner({ children, user }: { children: React.ReactNode; user: ClientUser | null }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { appProviderProps, themes, themeId, setThemeId } = usePersistedProTheme();
  const [mcpOpen, setMcpOpen] = useState(false);

  const pathname = location.pathname;
  const menu = useMemo(() => buildMenu(user?.role), [user?.role]);
  const name = user?.displayName || user?.account || "未登录";

  const onUpload = () => {
    if (pathname !== "/files") {
      navigate("/files?upload=1");
      return;
    }
    window.dispatchEvent(new Event(UPLOAD_EVENT));
  };

  const onLogout = async () => {
    try {
      await logoutRequest();
    } finally {
      navigate("/login", { replace: true });
    }
  };

  return (
    <AppProvider {...appProviderProps}>
      <div className="shell">
        <aside className="shell-side">
          <div className="shell-brand">
            <FilesLogo size={28} />
            <span>文件管理</span>
          </div>

          <Button type="primary" block icon={<UploadOutlined />} onClick={onUpload}>
            上传文件
          </Button>

          <nav className="shell-nav" aria-label="主导航">
            {menu.map((item) => (
              <NavLink
                key={item.key}
                to={item.href}
                end
                className={({ isActive }) => (isActive ? "is-active" : undefined)}
              >
                <span className="shell-nav-icon">{item.icon}</span>
                <span>{item.label}</span>
              </NavLink>
            ))}
          </nav>

          <div className="shell-foot">
            <button type="button" className="shell-mcp" onClick={() => setMcpOpen(true)}>
              <ThunderboltOutlined />
              <span>接入 MCP</span>
            </button>
            <Dropdown
              trigger={["click"]}
              placement="topLeft"
              menu={{
                items: [
                  {
                    key: "theme",
                    label: "外观",
                    children: themes.map((theme) => ({
                      key: theme.id,
                      label: theme.id === themeId ? `${theme.label} · 当前` : theme.label,
                      onClick: () => setThemeId(theme.id),
                    })),
                  },
                  { type: "divider" },
                  {
                    key: "logout",
                    label: "退出登录",
                    danger: true,
                    onClick: () => {
                      void onLogout();
                    },
                  },
                ],
              }}
            >
              <button type="button" className="shell-user" aria-label={`${name} 用户菜单`}>
                <span className="shell-avatar">{name.slice(0, 1).toUpperCase()}</span>
                <span className="shell-user-name">{name}</span>
              </button>
            </Dropdown>
          </div>
        </aside>
        <main className="shell-main">{children}</main>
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
