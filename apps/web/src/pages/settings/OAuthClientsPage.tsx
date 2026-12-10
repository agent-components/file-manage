import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Checkbox,
  Form,
  Input,
  Modal,
  Popconfirm,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
} from "antd";
import { fetchCurrentUser } from "@/services";
import { trpcClient } from "@/services/trpc";
import "@/styles/oauth.css";

type ClientRow = {
  id: string;
  clientId: string;
  name: string;
  description: string | null;
  logoUrl: string | null;
  redirectUris: string[];
  allowedScopes: string[];
  isPublic: boolean;
  enabled: boolean;
  updatedAt: string;
};

type ScopeGroup = {
  title: string;
  scopes: Array<{ scope: string; label: string }>;
};

type ClientForm = {
  clientId: string;
  name: string;
  description?: string;
  logoUrl?: string;
  redirectText: string;
  allowedScopes: string[];
  isPublic: boolean;
  enabled: boolean;
};

function formatTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("zh-CN", { hour12: false });
}

export function OAuthClientsPage() {
  const [forbidden, setForbidden] = useState(false);
  const [list, setList] = useState<ClientRow[]>([]);
  const [groups, setGroups] = useState<ScopeGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<ClientRow | null | "create">(null);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm<ClientForm>();

  const scopeLabels = useMemo(() => {
    const labels = new Map<string, string>();
    for (const group of groups) {
      for (const item of group.scopes) labels.set(item.scope, item.label);
    }
    return labels;
  }, [groups]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const user = await fetchCurrentUser();
      if (user?.role !== "ADMIN") {
        setForbidden(true);
        setList([]);
        return;
      }
      setForbidden(false);
      const [result, catalog] = await Promise.all([
        trpcClient.oauthClients.list.query(),
        trpcClient.oauthClients.scopes.query(),
      ]);
      setList(result.list);
      setGroups(
        catalog.groups.map((group) => ({
          title: group.title,
          scopes: group.scopes.map((item) => ({ scope: item.scope, label: item.label })),
        }))
      );
    } catch (error) {
      message.error(error instanceof Error ? error.message : "加载应用失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    form.setFieldsValue({
      clientId: "",
      name: "",
      description: "",
      logoUrl: "",
      redirectText: "http://127.0.0.1:53682/callback",
      allowedScopes: groups.flatMap((group) => group.scopes.map((item) => item.scope)),
      isPublic: true,
      enabled: true,
    });
    setEditing("create");
  }

  function openEdit(row: ClientRow) {
    form.setFieldsValue({
      clientId: row.clientId,
      name: row.name,
      description: row.description ?? "",
      logoUrl: row.logoUrl ?? "",
      redirectText: row.redirectUris.join("\n"),
      allowedScopes: row.allowedScopes,
      isPublic: row.isPublic,
      enabled: row.enabled,
    });
    setEditing(row);
  }

  async function submit(values: ClientForm) {
    const redirectUris = values.redirectText
      .split(/\n+/)
      .map((item) => item.trim())
      .filter(Boolean);
    setSaving(true);
    try {
      await trpcClient.oauthClients.upsert.mutate({
        id: editing && editing !== "create" ? editing.id : undefined,
        clientId: values.clientId.trim(),
        name: values.name.trim(),
        description: values.description?.trim() || null,
        logoUrl: values.logoUrl?.trim() || null,
        redirectUris,
        allowedScopes: values.allowedScopes,
        isPublic: values.isPublic,
        enabled: values.enabled,
      });
      message.success(editing === "create" ? "已创建" : "已保存");
      setEditing(null);
      await load();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function remove(row: ClientRow) {
    try {
      await trpcClient.oauthClients.remove.mutate({ id: row.id });
      message.success("已删除");
      await load();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "删除失败");
    }
  }

  if (forbidden) {
    return <Alert type="warning" showIcon title="只有管理员可以管理 OAuth 应用" />;
  }

  return (
    <div className="oauth-clients">
      <header className="drive-top">
        <div className="drive-top-copy">
          <div className="drive-top-title">
            <h1>OAuth 应用</h1>
          </div>
          <p className="drive-top-desc">
            登记第三方应用的回调地址和授权范围。应用使用授权码 + PKCE 换取访问令牌，令牌前缀为
            fmo_。
          </p>
        </div>
        <div className="drive-top-actions">
          <Button type="primary" onClick={openCreate} disabled={groups.length === 0 && loading}>
            新建应用
          </Button>
        </div>
      </header>

      <div className="drive-panel">
      <Table<ClientRow>
        className="oauth-client-table"
        rowKey="id"
        loading={loading}
        dataSource={list}
        tableLayout="fixed"
        pagination={false}
        locale={{ emptyText: "还没有应用" }}
        columns={[
          {
            title: "应用",
            dataIndex: "name",
            width: 128,
            render: (_, row) => (
              <div className="oauth-app-cell">
                <span className="oauth-app-name">{row.name}</span>
                <Typography.Text type="secondary" code>
                  {row.clientId}
                </Typography.Text>
              </div>
            ),
          },
          {
            title: "回调地址",
            dataIndex: "redirectUris",
            width: 148,
            ellipsis: true,
            render: (uris: string[]) => uris[0] ?? "—",
          },
          {
            title: "授权范围",
            dataIndex: "allowedScopes",
            onCell: () => ({ className: "oauth-scope-cell" }),
            render: (scopes: string[]) => {
              if (scopes.length === 0) return <span className="oauth-scope-empty">—</span>;
              const text = scopes.map((scope) => scopeLabels.get(scope) ?? scope).join("、");
              return (
                <Tooltip title={text}>
                  <span className="oauth-scope-text">{text}</span>
                </Tooltip>
              );
            },
          },
          {
            title: "状态",
            dataIndex: "enabled",
            width: 64,
            render: (enabled: boolean) =>
              enabled ? <Tag color="green">启用</Tag> : <Tag>停用</Tag>,
          },
          {
            title: "更新时间",
            dataIndex: "updatedAt",
            width: 156,
            render: (value: string) => formatTime(value),
          },
          {
            title: "操作",
            width: 104,
            render: (_, row) => (
              <div className="token-actions">
                <Button type="link" onClick={() => openEdit(row)}>
                  编辑
                </Button>
                <Popconfirm
                  title={`删除 ${row.name}？已签发的令牌会一并失效。`}
                  onConfirm={() => remove(row)}
                >
                  <Button type="link" danger>
                    删除
                  </Button>
                </Popconfirm>
              </div>
            ),
          },
        ]}
      />
      </div>

      <Modal
        title={editing === "create" ? "新建应用" : "编辑应用"}
        open={editing !== null}
        onCancel={() => setEditing(null)}
        onOk={() => form.submit()}
        confirmLoading={saving}
        destroyOnHidden
        width={640}
      >
        <Form form={form} layout="vertical" onFinish={submit}>
          <Form.Item
            name="clientId"
            label="client_id"
            rules={[{ required: true, message: "请输入 client_id" }]}
          >
            <Input disabled={editing !== "create"} placeholder="例如 desktop-agent" />
          </Form.Item>
          <Form.Item name="name" label="名称" rules={[{ required: true, message: "请输入名称" }]}>
            <Input />
          </Form.Item>
          <Form.Item name="description" label="说明">
            <Input.TextArea rows={2} />
          </Form.Item>
          <Form.Item name="logoUrl" label="图标地址">
            <Input placeholder="https://" />
          </Form.Item>
          <Form.Item
            name="redirectText"
            label="回调地址"
            extra="每行一个 http(s) 地址。本机回调允许换端口。"
            rules={[{ required: true, message: "请填写回调地址" }]}
          >
            <Input.TextArea rows={3} />
          </Form.Item>
          <Form.Item
            name="allowedScopes"
            label="授权范围"
            rules={[{ required: true, message: "请至少选择一个范围" }]}
          >
            <Checkbox.Group style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {groups.flatMap((group) =>
                group.scopes.map((item) => (
                  <Checkbox key={item.scope} value={item.scope}>
                    {item.label}
                    <Typography.Text type="secondary"> {item.scope}</Typography.Text>
                  </Checkbox>
                ))
              )}
            </Checkbox.Group>
          </Form.Item>
          <Form.Item name="isPublic" label="公开客户端" valuePropName="checked">
            <Switch />
          </Form.Item>
          <Form.Item name="enabled" label="启用" valuePropName="checked">
            <Switch />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
