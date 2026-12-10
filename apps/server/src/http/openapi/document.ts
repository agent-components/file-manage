import { HARNESS_TOOLS } from "../../modules/harness/tools.js";
import { scopeForOperation } from "../../modules/oauth/scopes.js";

const fileItemSchema = {
  type: "object",
  required: ["id", "name", "kind", "path", "size", "createdAt", "updatedAt"],
  properties: {
    id: { type: "string", description: "文件或目录 ID" },
    name: { type: "string" },
    kind: { type: "string", enum: ["file", "folder"] },
    path: { type: "string", description: "相对路径，根目录下的项不含前导 /" },
    parentId: { type: ["string", "null"] },
    size: { type: "integer", description: "字节。目录为 0" },
    contentType: { type: ["string", "null"] },
    storageKey: { type: ["string", "null"] },
    createdAt: { type: "string", format: "date-time" },
    updatedAt: { type: "string", format: "date-time" },
  },
} as const;

const errorSchema = {
  type: "object",
  required: ["message"],
  properties: {
    message: { type: "string" },
  },
} as const;

type JsonSchema = {
  type?: string | string[];
  properties?: Record<string, unknown>;
  required?: string[];
  description?: string;
  items?: unknown;
  enum?: unknown[];
  format?: string;
};

function splitInput(path: string, schema: JsonSchema) {
  const pathNames = [...path.matchAll(/\{([^}]+)\}/g)].map((match) => match[1] ?? "");
  const properties = schema.properties ?? {};
  const required = new Set(schema.required ?? []);
  const parameters = pathNames.map((name) => ({
    name,
    in: "path" as const,
    required: true,
    schema: (properties[name] as JsonSchema | undefined) ?? { type: "string" },
  }));
  const restProperties: Record<string, unknown> = {};
  const restRequired: string[] = [];
  for (const [key, value] of Object.entries(properties)) {
    if (pathNames.includes(key)) continue;
    restProperties[key] = value;
    if (required.has(key)) restRequired.push(key);
  }
  return {
    parameters,
    rest: {
      type: "object" as const,
      properties: restProperties,
      ...(restRequired.length > 0 ? { required: restRequired } : {}),
    },
    hasRest: Object.keys(restProperties).length > 0,
  };
}

const summaries: Record<string, string> = {
  list_files: "列出目录",
  list_trash: "列出回收站",
  download_file: "下载文件",
  create_folder: "新建目录",
  upload_file: "上传文件",
  rename_file: "重命名",
  trash_file: "移入回收站",
  restore_file: "从回收站恢复",
  purge_file: "彻底删除",
};

/** 由工具清单生成 OpenAPI 3.1 文档，避免和 REST 路由各写一份。 */
export function openApiDocument(origin: string) {
  const paths: Record<string, Record<string, unknown>> = {};

  for (const tool of HARNESS_TOOLS) {
    const method = tool.method.toLowerCase();
    const split = splitInput(tool.path, tool.inputSchema);
    const scope = scopeForOperation(tool.name);
    const operation: Record<string, unknown> = {
      operationId: tool.name,
      summary: summaries[tool.name] ?? tool.description,
      description: tool.description,
      tags: ["files"],
      security: [{ bearerAuth: [] }],
      "x-oauth-scope": scope,
      responses: {
        "200": {
          description: "成功",
          content: {
            "application/json": {
              schema:
                tool.name === "list_files" || tool.name === "list_trash"
                  ? {
                      type: "object",
                      required: ["list"],
                      properties: { list: { type: "array", items: fileItemSchema } },
                    }
                  : tool.name === "download_file"
                    ? { type: "string", format: "binary" }
                    : tool.name === "purge_file"
                      ? {
                          type: "object",
                          required: ["ok"],
                          properties: { ok: { type: "boolean" } },
                        }
                      : fileItemSchema,
            },
          },
        },
        "401": {
          description: "未登录或令牌无效",
          content: { "application/json": { schema: errorSchema } },
        },
        "403": {
          description: "OAuth 令牌缺少该接口所需的授权范围",
          content: { "application/json": { schema: errorSchema } },
        },
      },
    };

    if (split.parameters.length > 0) operation.parameters = split.parameters;

    if (split.hasRest) {
      if (method === "get" || method === "delete") {
        const query = Object.entries(split.rest.properties).map(([name, schema]) => ({
          name,
          in: "query",
          required: split.rest.required?.includes(name) ?? false,
          schema,
        }));
        operation.parameters = [...((operation.parameters as unknown[]) ?? []), ...query];
      } else {
        operation.requestBody = {
          required: (split.rest.required?.length ?? 0) > 0,
          content: {
            "application/json": { schema: split.rest },
          },
        };
      }
    }

    const bucket = paths[tool.path] ?? {};
    bucket[method] = operation;
    paths[tool.path] = bucket;
  }

  paths["/api/files/{id}/preview-link"] = {
    post: {
      operationId: "create_preview_link",
      summary: "签发嵌入预览链接",
      description: "为单个文件签发限时预览令牌。令牌可公开访问，不需要再带登录态。",
      tags: ["files"],
      security: [{ bearerAuth: [] }],
      "x-oauth-scope": "files:write",
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": {
          description: "预览令牌",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["token", "expiresAt"],
                properties: {
                  token: { type: "string" },
                  expiresAt: { type: "string", format: "date-time" },
                },
              },
            },
          },
        },
      },
    },
  };

  return {
    openapi: "3.1.0",
    info: {
      title: "文件管理 OpenAPI",
      version: "0.1.0",
      description: [
        "当前账号的文件接口。",
        "认证使用 Authorization: Bearer。登录会话可调用全部接口；OAuth 访问令牌（前缀 fmo_）受 scope 约束。",
        "授权范围：files:read 覆盖列出、回收站和下载；files:write 覆盖上传、目录、重命名、删除和预览链接。",
      ].join("\n"),
    },
    servers: [{ url: origin }],
    tags: [{ name: "files", description: "个人文件与回收站" }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          description: "控制台会话令牌，或 OAuth 访问令牌（fmo_）",
        },
      },
      schemas: { FileItem: fileItemSchema, Error: errorSchema },
    },
    paths,
  };
}
