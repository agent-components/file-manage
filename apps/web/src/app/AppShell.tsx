import { useCallback, useState, useSyncExternalStore } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Button } from "antd";
import { ThunderboltOutlined, UploadOutlined } from "@ant-design/icons";
import {
  AppProvider,
  Layout,
  findMenuLeafByPath,
  setupZhCNLocale,
  type LayoutMenuNode,
  type LayoutMenuSection,
} from "listpage-components";
import { logoutRequest, type ClientUser } from "@/services";
import { usePersistedProTheme } from "@/hooks";
import { FilesLogo, FileMark, McpConnectFloat, TrashMark } from "@/components/ui";
import { isEmbeddedFrame } from "@/utils";
import { AuthGuard } from "@/app";
import { HARNESS_MENUS } from "@file-manage/shared";
import "@/styles/listpage-components.css";

setupZhCNLocale();

const MENU_ICONS: Record<string, React.ReactNode> = {
  files: <FileMark />,
  trash: <TrashMark />,
};

const MENU: LayoutMenuNode[] = HARNESS_MENUS.filter((item) => item.path).map((item) => ({
  key: item.key,
  label: item.label,
  icon: MENU_ICONS[item.key],
  href: item.path,
}));

/** 合并为单一 section，侧栏展示为「我的空间」 */
const MENU_SECTIONS: LayoutMenuSection[] = [
  {
    key: "workspace",
    title: "我的空间",
    collapsible: false,
    items: MENU.map((node) => ({
      key: node.key,
      label: node.label,
      icon: node.icon,
      href: node.href,
    })),
  },
];

const APP_LOGO = <FilesLogo size={30} />;

/** 侧栏上传按钮与文件页联动的全局事件名 */
const UPLOAD_EVENT = "file-manage:upload";

function ShellInner({ children, user }: { children: React.ReactNode; user: ClientUser | null }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { appProviderProps, sidebarTheme, themeUserProfileItem } = usePersistedProTheme();
  const [mcpOpen, setMcpOpen] = useState(false);

  const pathname = location.pathname;
  const selected = findMenuLeafByPath(MENU, pathname);

  const onMenuChange = useCallback(
    (key: string) => {
      const target = MENU.find((item) => item.key === key);
      if (target?.href) navigate(target.href);
    },
    [navigate]
  );

  const onUpload = () => {
    // 文件页监听事件唤起选择框；其他页面先回到文件页再触发
    if (pathname !== "/files") {
      navigate("/files?upload=1");
      return;
    }
    window.dispatchEvent(new Event(UPLOAD_EVENT));
  };

  const sidebarActions = (
    <div className="app-sidebar-actions">
      <Button type="primary" block icon={<UploadOutlined />} onClick={onUpload}>
        上传文件
      </Button>
      <button type="button" className="app-sidebar-mcp" onClick={() => setMcpOpen(true)}>
        <span className="app-sidebar-mcp-icon">
          <ThunderboltOutlined />
        </span>
        <span className="app-sidebar-mcp-text">
          <strong>接入 MCP</strong>
          <small>让 Agent 管理文件</small>
        </span>
        <span className="app-sidebar-mcp-arrow">→</span>
      </button>
    </div>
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
      <Layout
        title="文件管理"
        logo={APP_LOGO}
        menuSections={MENU_SECTIONS}
        selectedMenuKey={selected?.key}
        onMenuChange={onMenuChange}
        sidebarTheme={sidebarTheme}
        sideNavCollapsible
        contentPadding={24}
        height="fill"
        actions={sidebarActions}
        userProfile={{
          name: user?.displayName || user?.account || "未登录",
          items: [
            {
              key: "mcp-connect",
              label: "接入 MCP",
              onClick: () => setMcpOpen(true),
            },
            themeUserProfileItem,
          ],
          logout: {
            key: "logout",
            label: "退出登录",
            onClick: () => {
              void onLogout();
            },
          },
        }}
      >
        {children}
      </Layout>
      <McpConnectFloat open={mcpOpen} onClose={() => setMcpOpen(false)} />
    </AppProvider>
  );
}

function subscribeEmbedded() {
  return () => {};
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const embedded = useSyncExternalStore(subscribeEmbedded, isEmbeddedFrame, () => false);
  const [user, setUser] = useState<ClientUser | null>(null);
  const onUser = useCallback((u: ClientUser | null) => setUser(u), []);

  return (
    <div className="app-frame">
      <AuthGuard onUser={onUser}>
        {embedded ? (
          <div className="app-embed">{children}</div>
        ) : (
          <ShellInner user={user}>{children}</ShellInner>
        )}
      </AuthGuard>
    </div>
  );
}
