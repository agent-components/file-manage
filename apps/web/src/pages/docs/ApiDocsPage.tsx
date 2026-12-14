import { useEffect, useMemo, useState } from "react";
import { Alert, Button, Segmented, Spin, Tag, Typography } from "antd";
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
  title?: string;
  description: string;
  scope: string | null;
  inputSchema: JsonSchema;
};

type McpDocument = {
  endpoint?: string;
  authentication?: string;
  root?: string;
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
      <header className="drive-top">
        <div className="drive-top-copy">
          <div className="drive-top-title">
            <h1>接口文档</h1>
          </div>
          <p className="drive-top-desc">
            OpenAPI 直接收发文件字节。MCP 只签发临时上传和下载地址，文件内容不进工具参数。预览链接签发后不过期。
          </p>
        </div>
        <div className="drive-top-actions">
          <Button href="/api/llm.txt" target="_blank">
            全文文档
          </Button>
        </div>
      </header>
      <div className="drive-panel docs-board">
        <div className="docs-board-bar">
          <Segmented<DocsLane>
            value={lane}
            onChange={setLane}
            options={[
              { label: "OpenAPI", value: "openapi" },
              { label: "MCP", value: "mcp" },
            ]}
          />
        </div>
        {lane === "openapi" ? <OpenApiDocs /> : <McpDocs />}
      </div>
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
        <Typography.Paragraph className="docs-copy">{active.operation.description}</Typography.Paragraph>
        <FieldTable title="参数" parameters={active.operation.parameters ?? []} />
        <RequestBody content={active.operation.requestBody?.content} />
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

function RequestBody({
  content,
}: {
  content?: Record<string, { schema?: JsonSchema }>;
}) {
  const entry = Object.entries(content ?? {})[0];
  if (!entry) return null;
  const [mediaType, body] = entry;
  const schema = body.schema;
  return (
    <>
      <Typography.Title level={5}>请求体</Typography.Title>
      <Typography.Paragraph>
        <Typography.Text code>{mediaType}</Typography.Text>
      </Typography.Paragraph>
      {schema?.format === "binary" ? (
        <Typography.Paragraph className="docs-copy">
          原始字节，必须带 Content-Length。不是 JSON，也不是 base64。
        </Typography.Paragraph>
      ) : schema ? (
        <SchemaTable schema={schema} />
      ) : null}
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

const MCP_OVERVIEW = "overview";

function McpDocs() {
  const [doc, setDoc] = useState<McpDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeName, setActiveName] = useState(MCP_OVERVIEW);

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

  const tools = doc?.tools ?? [];
  const active = tools.find((tool) => tool.name === activeName);
  const steps = (doc?.instructions ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  if (loading) {
    return (
      <div className="docs-loading">
        <Spin />
      </div>
    );
  }
  if (error || !doc) return <Alert type="error" showIcon title={error || "没有 MCP 文档"} />;

  return (
    <div className="docs-split">
      <nav className="docs-nav" aria-label="MCP 工具">
        <button
          type="button"
          className={activeName === MCP_OVERVIEW ? "is-active" : undefined}
          onClick={() => setActiveName(MCP_OVERVIEW)}
        >
          <span>接入说明</span>
        </button>
        {tools.map((tool) => (
          <button
            key={tool.name}
            type="button"
            className={tool.name === activeName ? "is-active" : undefined}
            title={tool.name}
            onClick={() => setActiveName(tool.name)}
          >
            <span>{tool.title || tool.name}</span>
          </button>
        ))}
      </nav>
      <article className="docs-detail">
        {active ? (
          <McpToolDetail tool={active} />
        ) : (
          <>
            <div className="docs-endpoint">
              <span className="docs-method docs-method--post">POST</span>
              <code>{doc.endpoint}</code>
            </div>
            {doc.authentication ? <p className="docs-muted">{doc.authentication}</p> : null}
            {doc.root ? <p className="docs-muted">{doc.root}</p> : null}
            {steps.length > 0 ? (
              <>
                <Typography.Title level={5}>调用顺序</Typography.Title>
                <ol className="docs-steps">
                  {steps.map((step, index) => (
                    <li key={step}>
                      <span className="docs-step-index">{index + 1}</span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </>
            ) : null}
          </>
        )}
      </article>
    </div>
  );
}

function McpToolDetail({ tool }: { tool: McpTool }) {
  const fields = Object.keys(tool.inputSchema.properties ?? {});
  return (
    <>
      <div className="docs-endpoint">
        <code className="docs-tool-id">{tool.name}</code>
        {tool.scope ? <Tag>{tool.scope}</Tag> : null}
      </div>
      <Typography.Title level={4} style={{ marginTop: 16 }}>
        {tool.title || tool.name}
      </Typography.Title>
      <Typography.Paragraph className="docs-copy">{tool.description}</Typography.Paragraph>
      <Typography.Title level={5}>参数</Typography.Title>
      {fields.length > 0 ? (
        <SchemaTable schema={tool.inputSchema} />
      ) : (
        <p className="docs-muted">这个工具没有参数。</p>
      )}
    </>
  );
}
