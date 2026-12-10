import { useEffect, useMemo, useState } from "react";
import { Alert, Segmented, Spin, Tag, Typography } from "antd";
import "@/styles/docs.css";

type JsonSchema = {
  type?: string | string[];
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: unknown[];
  format?: string;
};

type Parameter = {
  name: string;
  in: string;
  required?: boolean;
  schema?: JsonSchema;
};

type Operation = {
  operationId?: string;
  summary?: string;
  description?: string;
  parameters?: Parameter[];
  requestBody?: {
    required?: boolean;
    content?: Record<string, { schema?: JsonSchema }>;
  };
  "x-oauth-scope"?: string | null;
};

type OpenApiDocument = {
  info?: { title?: string; description?: string; version?: string };
  paths?: Record<string, Record<string, Operation>>;
};

type McpTool = {
  name: string;
  description: string;
  scope: string | null;
  inputSchema: JsonSchema;
};

type McpDocument = {
  endpoint?: string;
  authentication?: string;
  instructions?: string;
  protocolVersions?: string[];
  tools?: McpTool[];
};

type DocsLane = "openapi" | "mcp";

const METHOD_LABEL: Record<string, string> = {
  get: "GET",
  post: "POST",
  put: "PUT",
  patch: "PATCH",
  delete: "DELETE",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function schemaText(schema: JsonSchema | undefined): string {
  if (!schema) return "";
  if (schema.enum) return schema.enum.map(String).join(" | ");
  const type = Array.isArray(schema.type) ? schema.type.join(" | ") : schema.type;
  if (schema.format && type) return `${type} (${schema.format})`;
  return type || "object";
}

export function ApiDocsPage() {
  const [lane, setLane] = useState<DocsLane>("openapi");

  return (
    <div className="docs-page">
      <header className="docs-head">
        <div>
          <Typography.Title level={3} style={{ margin: 0 }}>
            接口文档
          </Typography.Title>
          <Typography.Paragraph type="secondary" style={{ margin: "6px 0 0" }}>
            OpenAPI 与 MCP 使用同一套文件工具。认证可以是登录会话，也可以是 OAuth 访问令牌。
          </Typography.Paragraph>
        </div>
        <div className="docs-links">
          <a href="/api/llm.txt" target="_blank" rel="noreferrer">
            全文文档
          </a>
          <a href="/api/openapi.json" target="_blank" rel="noreferrer">
            openapi.json
          </a>
          <a href="/api/mcp.json" target="_blank" rel="noreferrer">
            mcp.json
          </a>
        </div>
      </header>
      <Segmented<DocsLane>
        value={lane}
        onChange={setLane}
        options={[
          { label: "OpenAPI", value: "openapi" },
          { label: "MCP", value: "mcp" },
        ]}
      />
      {lane === "openapi" ? <OpenApiDocs /> : <McpDocs />}
    </div>
  );
}

function OpenApiDocs() {
  const [doc, setDoc] = useState<OpenApiDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeId, setActiveId] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/openapi.json");
        if (!response.ok) throw new Error("加载接口文档失败");
        const body: unknown = await response.json();
        if (!isRecord(body) || !isRecord(body.paths)) throw new Error("接口文档格式不正确");
        if (cancelled) return;
        const next = body as OpenApiDocument;
        setDoc(next);
        const first = Object.values(next.paths ?? {})
          .flatMap((item) => Object.values(item))
          .find((operation) => operation.operationId);
        setActiveId(first?.operationId ?? "");
      } catch (caught) {
        if (!cancelled) setError(caught instanceof Error ? caught.message : "加载接口文档失败");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const operations = useMemo(() => {
    const rows: Array<{ id: string; method: string; path: string; operation: Operation }> = [];
    for (const [path, methods] of Object.entries(doc?.paths ?? {})) {
      for (const [method, operation] of Object.entries(methods)) {
        rows.push({
          id: operation.operationId || `${method} ${path}`,
          method,
          path,
          operation,
        });
      }
    }
    return rows;
  }, [doc]);

  const active = operations.find((item) => item.id === activeId) ?? operations[0];

  if (loading) {
    return (
      <div className="docs-loading">
        <Spin />
      </div>
    );
  }
  if (error || !active) return <Alert type="error" showIcon title={error || "没有可展示的接口"} />;

  const bodySchema = Object.values(active.operation.requestBody?.content ?? {})[0]?.schema;

  return (
    <div className="docs-split">
      <nav className="docs-nav" aria-label="接口列表">
        {operations.map((item) => (
          <button
            key={item.id}
            type="button"
            className={item.id === active.id ? "is-active" : undefined}
            onClick={() => setActiveId(item.id)}
          >
            <span className={`docs-method docs-method--${item.method}`}>
              {METHOD_LABEL[item.method] ?? item.method.toUpperCase()}
            </span>
            <span>{item.operation.summary || item.path}</span>
          </button>
        ))}
      </nav>
      <article className="docs-detail">
        <div className="docs-endpoint">
          <span className={`docs-method docs-method--${active.method}`}>
            {METHOD_LABEL[active.method] ?? active.method.toUpperCase()}
          </span>
          <code>{active.path}</code>
          {active.operation["x-oauth-scope"] ? (
            <Tag>{active.operation["x-oauth-scope"]}</Tag>
          ) : null}
        </div>
        <Typography.Title level={4} style={{ marginTop: 16 }}>
          {active.operation.summary}
        </Typography.Title>
        <Typography.Paragraph>{active.operation.description}</Typography.Paragraph>
        <FieldTable title="参数" parameters={active.operation.parameters ?? []} />
        {bodySchema ? (
          <>
            <Typography.Title level={5}>请求体</Typography.Title>
            <SchemaTable schema={bodySchema} />
          </>
        ) : null}
      </article>
    </div>
  );
}

function FieldTable({ title, parameters }: { title: string; parameters: Parameter[] }) {
  if (parameters.length === 0) return null;
  return (
    <>
      <Typography.Title level={5}>{title}</Typography.Title>
      <table className="docs-table">
        <thead>
          <tr>
            <th>名称</th>
            <th>位置</th>
            <th>类型</th>
            <th>说明</th>
          </tr>
        </thead>
        <tbody>
          {parameters.map((item) => (
            <tr key={`${item.in}-${item.name}`}>
              <td>
                <code>{item.name}</code>
                {item.required ? <span className="docs-required">必填</span> : null}
              </td>
              <td>{item.in}</td>
              <td>{schemaText(item.schema)}</td>
              <td>{item.schema?.description || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function SchemaTable({ schema }: { schema: JsonSchema }) {
  const properties = Object.entries(schema.properties ?? {});
  if (properties.length === 0) return null;
  const required = new Set(schema.required ?? []);
  return (
    <table className="docs-table">
      <thead>
        <tr>
          <th>字段</th>
          <th>类型</th>
          <th>说明</th>
        </tr>
      </thead>
      <tbody>
        {properties.map(([name, field]) => (
          <tr key={name}>
            <td>
              <code>{name}</code>
              {required.has(name) ? <span className="docs-required">必填</span> : null}
            </td>
            <td>{schemaText(field)}</td>
            <td>{field.description || "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function McpDocs() {
  const [doc, setDoc] = useState<McpDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch("/api/mcp.json");
        if (!response.ok) throw new Error("加载 MCP 文档失败");
        const body: unknown = await response.json();
        if (!isRecord(body)) throw new Error("MCP 文档格式不正确");
        if (!cancelled) setDoc(body as McpDocument);
      } catch (caught) {
        if (!cancelled) setError(caught instanceof Error ? caught.message : "加载 MCP 文档失败");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) {
    return (
      <div className="docs-loading">
        <Spin />
      </div>
    );
  }
  if (error || !doc) return <Alert type="error" showIcon title={error || "没有 MCP 文档"} />;

  return (
    <div className="docs-mcp">
      <Typography.Paragraph>
        端点 <Typography.Text code>{doc.endpoint}</Typography.Text>
      </Typography.Paragraph>
      <Typography.Paragraph type="secondary">{doc.authentication}</Typography.Paragraph>
      <Typography.Paragraph>{doc.instructions}</Typography.Paragraph>
      {(doc.tools ?? []).map((tool) => (
        <section key={tool.name} className="docs-tool">
          <div className="docs-endpoint">
            <Typography.Text strong>{tool.name}</Typography.Text>
            {tool.scope ? <Tag>{tool.scope}</Tag> : null}
          </div>
          <Typography.Paragraph>{tool.description}</Typography.Paragraph>
          <SchemaTable schema={tool.inputSchema} />
        </section>
      ))}
    </div>
  );
}
