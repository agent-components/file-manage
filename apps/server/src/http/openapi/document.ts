import { TRANSFER_TOKEN_TTL_MINUTES } from "../../modules/files/transfer-token.js";
import { REST_TOOLS } from "../../shared/rest-tools.js";
import { scopeForOperation } from "../../modules/oauth/scopes.js";
import { createPreviewLinkTool } from "../../shared/tool-definitions.js";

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
  download_file: "下载文件",
  create_folder: "新建目录",
  upload_file: "上传文件",
  rename_file: "重命名",
  delete_file: "删除文件",
};

/** 由工具清单生成 OpenAPI 3.1 文档，避免和 REST 路由各写一份。 */
export function openApiDocument(origin: string) {
  const paths: Record<string, Record<string, unknown>> = {};

  for (const tool of REST_TOOLS) {
    // 上传是原始字节流，预览链接的响应不是文件对象，下面单独写。
    if (tool.name === "upload_file" || tool.name === "create_preview_link") continue;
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
          description: tool.name === "download_file" ? "文件字节" : "成功",
          content:
            tool.name === "download_file"
              ? {
                  "application/octet-stream": {
                    schema: { type: "string", format: "binary" },
                  },
                }
              : {
                  "application/json": {
                    schema:
                      tool.name === "list_files"
                        ? {
                            type: "object",
                            required: ["list"],
                            properties: { list: { type: "array", items: fileItemSchema } },
                          }
                        : tool.name === "delete_file"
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

  paths["/api/files/content"] = {
    put: {
      operationId: "upload_file",
      summary: "上传文件",
      description: [
        "把请求体原样写入对象存储，不把整个文件读进内存。同名时覆盖。网页上传走同一条接口。",
        "Content-Type 必须是 application/octet-stream，并且带 Content-Length。文件的 MIME 用查询参数 contentType，不写则按扩展名推断。不要用 JSON 或 base64。",
        "OpenAPI 调用带 Authorization: Bearer。filename 必填，path 省略表示根目录。",
        'curl -f -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/octet-stream" --data-binary @LOCAL_FILE "$ORIGIN/api/files/content?path=docs&filename=report.bin"',
        `带 token 时改走 MCP 临时链接，不需要 Bearer，路径和文件名以令牌为准。链接 ${TRANSFER_TOKEN_TTL_MINUTES} 分钟内有效。`,
      ].join("\n"),
      tags: ["files"],
      security: [{ bearerAuth: [] }, {}],
      "x-oauth-scope": "files:write",
      parameters: [
        {
          name: "path",
          in: "query",
          required: false,
          schema: { type: "string", description: "目录路径，空或省略表示根目录。token 模式下忽略" },
        },
        {
          name: "filename",
          in: "query",
          required: false,
          schema: {
            type: "string",
            description: "文件名，可带相对路径。Bearer 模式下必填；token 模式下忽略",
          },
        },
        {
          name: "contentType",
          in: "query",
          required: false,
          schema: { type: "string", description: "MIME 类型，可省略。token 模式下忽略" },
        },
        {
          name: "token",
          in: "query",
          required: false,
          schema: {
            type: "string",
            description: `begin_upload 签发的临时 token，${TRANSFER_TOKEN_TTL_MINUTES} 分钟内有效。存在时优先于 Bearer`,
          },
        },
      ],
      requestBody: {
        required: true,
        content: {
          "application/octet-stream": { schema: { type: "string", format: "binary" } },
        },
      },
      responses: {
        "201": {
          description: "已写入",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["item", "action"],
                properties: {
                  item: fileItemSchema,
                  action: { type: "string", enum: ["create", "overwrite"] },
                },
              },
            },
          },
        },
        "401": {
          description: "未登录，或 token 无效、已过期",
          content: { "application/json": { schema: errorSchema } },
        },
        "403": {
          description: "OAuth 令牌或个人访问令牌缺少上传权限",
          content: { "application/json": { schema: errorSchema } },
        },
        "411": {
          description: "缺少 Content-Length",
          content: { "application/json": { schema: errorSchema } },
        },
      },
    },
    get: {
      operationId: "get_file_content",
      summary: "凭临时链接下载",
      description: "使用 download_file 签发的 token 流式下载文件。",
      tags: ["files"],
      security: [],
      parameters: [
        {
          name: "token",
          in: "query",
          required: true,
          schema: { type: "string", description: "download_file 返回的临时 token" },
        },
      ],
      responses: {
        "200": {
          description: "文件内容",
          content: {
            "application/octet-stream": { schema: { type: "string", format: "binary" } },
          },
        },
        "401": {
          description: "token 无效或已过期",
          content: { "application/json": { schema: errorSchema } },
        },
        "404": {
          description: "文件不存在",
          content: { "application/json": { schema: errorSchema } },
        },
      },
    },
  };

  paths["/api/files/{id}/preview-link"] = {
    post: {
      operationId: "create_preview_link",
      summary: createPreviewLinkTool.title,
      description: createPreviewLinkTool.description,
      tags: ["files"],
      security: [{ bearerAuth: [] }],
      "x-oauth-scope": "files:write",
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      responses: {
        "200": {
          description: "永久预览令牌",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["token"],
                properties: {
                  token: {
                    type: "string",
                    description:
                      "永久预览令牌。页面地址是 /embed/{token}，文件内容是 /api/embed/{token}/content",
                  },
                },
              },
            },
          },
        },
        "400": {
          description: "文件夹不支持嵌入预览",
          content: { "application/json": { schema: errorSchema } },
        },
        "401": {
          description: "未登录或令牌无效",
          content: { "application/json": { schema: errorSchema } },
        },
        "403": {
          description: "缺少 files:write，或个人访问令牌没有 create_preview_link",
          content: { "application/json": { schema: errorSchema } },
        },
        "404": {
          description: "文件不存在",
          content: { "application/json": { schema: errorSchema } },
        },
      },
    },
  };

  paths["/api/embed/{token}"] = {
    get: {
      operationId: "get_embed_meta",
      summary: "读取嵌入预览信息",
      description:
        "用永久预览令牌读取文件名、大小和预览类型。无需登录。令牌不过期；签名无效，或文件已删除时失败。",
      tags: ["files"],
      security: [],
      parameters: [
        {
          name: "token",
          in: "path",
          required: true,
          schema: { type: "string", description: "create_preview_link 返回的永久令牌" },
        },
      ],
      responses: {
        "200": {
          description: "预览信息",
          content: {
            "application/json": {
              schema: {
                type: "object",
                required: ["name", "size", "contentType", "kind"],
                properties: {
                  name: { type: "string" },
                  size: { type: "integer" },
                  contentType: { type: ["string", "null"] },
                  kind: {
                    type: ["string", "null"],
                    enum: [
                      "markdown",
                      "html",
                      "text",
                      "spreadsheet",
                      "docx",
                      "image",
                      "pdf",
                      "video",
                      null,
                    ],
                  },
                },
              },
            },
          },
        },
        "401": {
          description: "预览令牌无效",
          content: { "application/json": { schema: errorSchema } },
        },
        "404": {
          description: "文件不存在或已删除",
          content: { "application/json": { schema: errorSchema } },
        },
      },
    },
  };

  paths["/api/embed/{token}/content"] = {
    get: {
      operationId: "get_embed_content",
      summary: "读取嵌入预览内容",
      description:
        "用永久预览令牌流式读取文件内容，可直接作为 iframe、img 或 video 的地址。无需登录，令牌不过期。默认内联展示；download=1 时作为附件下载。",
      tags: ["files"],
      security: [],
      parameters: [
        {
          name: "token",
          in: "path",
          required: true,
          schema: { type: "string", description: "create_preview_link 返回的永久令牌" },
        },
        {
          name: "download",
          in: "query",
          required: false,
          schema: { type: "string", enum: ["1"], description: "传 1 时按附件下载" },
        },
      ],
      responses: {
        "200": {
          description: "文件内容",
          content: {
            "application/octet-stream": { schema: { type: "string", format: "binary" } },
          },
        },
        "401": {
          description: "预览令牌无效",
          content: { "application/json": { schema: errorSchema } },
        },
        "404": {
          description: "文件不存在或已删除",
          content: { "application/json": { schema: errorSchema } },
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
        "授权范围：files:read 覆盖列出和下载；files:write 覆盖上传、目录、重命名、删除和永久预览链接。",
        "上传不使用 JSON。OpenAPI 与网页都是 PUT /api/files/content，正文为原始字节，Content-Type 为 application/octet-stream，并带 Content-Length。",
        "下载 GET /api/files/{id}/download 的响应体是文件字节。MCP 的下载不走这个接口，而是 GET /api/files/content?token= 的临时链接。",
        "嵌入预览：POST /api/files/{id}/preview-link 签发后不过期。页面是 /embed/{token}，内容是 GET /api/embed/{token}/content，打开时不需要授权。",
      ].join("\n"),
    },
    servers: [{ url: origin }],
    tags: [{ name: "files", description: "个人文件" }],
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
