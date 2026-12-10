import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Button,
  Checkbox,
  Form,
  Input,
  Modal,
  Popconfirm,
  Table,
  Tooltip,
  Typography,
  message,
} from "antd";
import { trpcClient } from "@/services/trpc";
import "@/styles/oauth.css";

type TokenRow = {
  id: string;
  name: string;
  prefix: string;
  permissions: string[];
  createdAt: string;
  lastUsedAt: string | null;
};

type PermissionOption = {
  key: string;
  group: string;
  label: string;
  method: string;
  path: string;
};

type TokenForm = {
  name: string;
  permissions: string[];
};

function formatTime(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("zh-CN", { hour12: false });
}

function permissionText(keys: string[], catalog: PermissionOption[], labelMap: Map<string, string>) {
  const selected = new Set(keys);
  const labels = catalog.filter((item) => selected.has(item.key)).map((item) => item.label);
  const known = new Set(catalog.map((item) => item.key));
  for (const key of keys) {
    if (!known.has(key)) labels.push(labelMap.get(key) ?? key);
  }
  return labels.join("、");
}

function PermissionCell({
  keys,
  catalog,
  labelMap,
}: {
  keys: string[];
  catalog: PermissionOption[];
  labelMap: Map<string, string>;
}) {
  if (keys.length === 0) return <span className="token-perm-empty">无权限</span>;
  const text = permissionText(keys, catalog, labelMap);
  return (
    <Tooltip title={text}>
      <span className="token-perm-text">{text}</span>
    </Tooltip>
  );
}

function PermissionPicker({
  groups,
  value,
  onChange,
}: {
  groups: { name: string; items: PermissionOption[] }[];
  value?: string[];
  onChange?: (value: string[]) => void;
}) {
  const selected = new Set(value ?? []);

  function emit(next: Set<string>) {
    onChange?.(
      groups.flatMap((group) => group.items.map((item) => item.key)).filter((key) => next.has(key))
    );
  }

  function toggle(key: string, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(key);
    else next.delete(key);
    emit(next);
  }

  function toggleGroup(items: PermissionOption[], checked: boolean) {
    const next = new Set(selected);
    for (const item of items) {
      if (checked) next.add(item.key);
      else next.delete(item.key);
    }
    emit(next);
  }

  return (
    <div className="token-perm-picker">
      {groups.map((group) => {
        const picked = group.items.filter((item) => selected.has(item.key)).length;
        const all = picked === group.items.length && group.items.length > 0;
        return (
          <section key={group.name} className="token-perm-group">
            <header>
              <span>{group.name}</span>
              <Checkbox
                checked={all}
                indeterminate={picked > 0 && !all}
                onChange={(event) => toggleGroup(group.items, event.target.checked)}
              >
                全选
              </Checkbox>
            </header>
            <div className="token-perm-grid">
              {group.items.map((item) => {
                const on = selected.has(item.key);
                return (
                  <div
                    key={item.key}
                    className={on ? "token-perm-item is-on" : "token-perm-item"}
                    onClick={() => toggle(item.key, !on)}
                  >
                    <Checkbox
                      checked={on}
                      onClick={(event) => event.stopPropagation()}
                      onChange={(event) => toggle(item.key, event.target.checked)}
                    />
                    <span className="token-perm-copy">
                      <span className="token-perm-label">{item.label}</span>
                      <span className="token-perm-route">
                        <span className={`token-perm-method token-perm-method--${item.method.toLowerCase()}`}>
                          {item.method}
                        </span>
                        <span title={item.path}>{item.path}</span>
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function groupPermissions(catalog: PermissionOption[]) {
  const groups: { name: string; items: PermissionOption[] }[] = [];
  for (const item of catalog) {
    const last = groups[groups.length - 1];
    if (!last || last.name !== item.group) {
      groups.push({ name: item.group, items: [item] });
    } else {
      last.items.push(item);
    }
  }
  return groups;
}

export function TokensPage() {
  const [catalog, setCatalog] = useState<PermissionOption[]>([]);
  const [list, setList] = useState<TokenRow[]>([]);
  const [total, setTotal] = useState(0);
  const [current, setCurrent] = useState(1);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<TokenRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [form] = Form.useForm<TokenForm>();

  const pageSize = 10;
  const labelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of catalog) map.set(item.key, item.label);
    return map;
  }, [catalog]);

  const groups = useMemo(() => groupPermissions(catalog), [catalog]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [result, nextCatalog] = await Promise.all([
        trpcClient.tokens.list.query({ current, pageSize }),
        trpcClient.tokens.catalog.query(),
      ]);
      setList(result.list);
      setTotal(result.total);
      setCatalog(nextCatalog);
    } catch (error) {
      message.error(error instanceof Error ? error.message : "加载令牌失败");
      setList([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [current]);

  useEffect(() => {
    void load();
  }, [load]);

  function openCreate() {
    form.setFieldsValue({
      name: "",
      permissions: catalog.map((item) => item.key),
    });
    setCreating(true);
  }

  function openEdit(row: TokenRow) {
    form.setFieldsValue({
      name: row.name,
      permissions: row.permissions,
    });
    setEditing(row);
  }

  async function submitCreate(values: TokenForm) {
    setSaving(true);
    try {
      const created = await trpcClient.tokens.create.mutate({
        name: values.name.trim(),
        permissions: values.permissions,
      });
      setCreating(false);
      setCreatedSecret(created.token);
      if (current !== 1) setCurrent(1);
      else await load();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "创建失败");
    } finally {
      setSaving(false);
    }
  }

  async function submitEdit(values: TokenForm) {
    if (!editing) return;
    setSaving(true);
    try {
      await trpcClient.tokens.updatePermissions.mutate({
        id: editing.id,
        permissions: values.permissions,
      });
      message.success("已保存");
      setEditing(null);
      await load();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function copyToken(id: string) {
    setCopyingId(id);
    try {
      const result = await trpcClient.tokens.copy.mutate({ id });
      await navigator.clipboard.writeText(result.token);
      message.success("已复制");
    } catch (error) {
      message.error(error instanceof Error ? error.message : "复制失败");
    } finally {
      setCopyingId(null);
    }
  }

  async function remove(row: TokenRow) {
    try {
      await trpcClient.tokens.delete.mutate({ id: row.id });
      message.success("已删除");
      await load();
    } catch (error) {
      message.error(error instanceof Error ? error.message : "删除失败");
    }
  }

  return (
    <div className="oauth-clients token-page">
      <header className="drive-top">
        <div className="drive-top-copy">
          <div className="drive-top-title">
            <h1>访问令牌</h1>
          </div>
          <p className="drive-top-desc">
            为 OpenAPI 与 MCP 创建个人访问令牌，并按操作授予权限。令牌仅本人可见，可随时撤销。
          </p>
        </div>
        <div className="drive-top-actions">
          <Button type="primary" onClick={openCreate} disabled={catalog.length === 0 && loading}>
            创建令牌
          </Button>
        </div>
      </header>

      <div className="drive-panel">
        <Table<TokenRow>
          className="token-table"
          rowKey="id"
          loading={loading}
          dataSource={list}
          tableLayout="fixed"
          pagination={{
            current,
            pageSize,
            total,
            onChange: setCurrent,
            showSizeChanger: false,
          }}
          locale={{ emptyText: "还没有访问令牌" }}
          columns={[
            {
              title: "名称",
              dataIndex: "name",
              width: 108,
              render: (name: string) => <span className="token-name">{name}</span>,
            },
            {
              title: "令牌",
              dataIndex: "prefix",
              width: 112,
              render: (prefix: string) => <span className="token-prefix">{prefix}…</span>,
            },
            {
              title: "权限",
              dataIndex: "permissions",
              onCell: () => ({ className: "token-perm-cell" }),
              render: (keys: string[]) => (
                <PermissionCell keys={keys} catalog={catalog} labelMap={labelMap} />
              ),
            },
            {
              title: "创建时间",
              dataIndex: "createdAt",
              width: 156,
              render: (value: string) => formatTime(value),
            },
            {
              title: "最近使用",
              dataIndex: "lastUsedAt",
              width: 156,
              render: (value: string | null) => formatTime(value),
            },
            {
              title: "操作",
              width: 112,
              onCell: () => ({ className: "token-actions-cell" }),
              onHeaderCell: () => ({ className: "token-actions-cell" }),
              render: (_, row) => (
                <div className="token-actions">
                  <Button
                    type="link"
                    loading={copyingId === row.id}
                    onClick={() => void copyToken(row.id)}
                  >
                    复制
                  </Button>
                  <Button type="link" onClick={() => openEdit(row)}>
                    编辑
                  </Button>
                  <Popconfirm title={`删除「${row.name}」？`} onConfirm={() => remove(row)}>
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
        title="创建令牌"
        open={creating}
        onCancel={() => setCreating(false)}
        onOk={() => form.submit()}
        confirmLoading={saving}
        destroyOnHidden
        width={720}
        className="token-modal"
      >
        <Form form={form} layout="vertical" onFinish={submitCreate}>
          <Form.Item name="name" label="名称" rules={[{ required: true, message: "请输入名称" }]}>
            <Input maxLength={64} placeholder="例如 CI 部署" />
          </Form.Item>
          <Form.Item
            name="permissions"
            label="权限"
            rules={[{ required: true, message: "请至少选择一个权限" }]}
          >
            <PermissionPicker groups={groups} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={editing ? `编辑「${editing.name}」` : "编辑令牌"}
        open={editing !== null}
        onCancel={() => setEditing(null)}
        onOk={() => form.submit()}
        confirmLoading={saving}
        destroyOnHidden
        width={720}
        className="token-modal"
      >
        <Form form={form} layout="vertical" onFinish={submitEdit}>
          <Form.Item
            name="permissions"
            label="权限"
            rules={[{ required: true, message: "请至少选择一个权限" }]}
          >
            <PermissionPicker groups={groups} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="令牌已创建"
        open={createdSecret !== null}
        onCancel={() => setCreatedSecret(null)}
        footer={[
          <Button
            key="copy"
            type="primary"
            onClick={async () => {
              if (!createdSecret) return;
              try {
                await navigator.clipboard.writeText(createdSecret);
                message.success("已复制");
              } catch {
                message.error("复制失败");
              }
            }}
          >
            复制令牌
          </Button>,
          <Button key="close" onClick={() => setCreatedSecret(null)}>
            关闭
          </Button>,
        ]}
      >
        <Typography.Paragraph type="secondary">
          请立即复制保存。之后仍可在列表中再次复制明文令牌。
        </Typography.Paragraph>
        <Input.TextArea value={createdSecret ?? ""} readOnly autoSize={{ minRows: 3, maxRows: 6 }} />
      </Modal>
    </div>
  );
}
