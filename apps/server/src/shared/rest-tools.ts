import { z } from "zod";
import { TOOL_DEFINITIONS } from "./tool-definitions.js";

/** REST / OpenAPI / MCP 共用的工具描述。path 相对本应用域名。 */
export type RestTool = {
  name: string;
  description: string;
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
};

type ObjectJsonSchema = {
  type: "object";
  properties: Record<string, unknown>;
  required?: string[];
};

/** 由共享 zod 定义派生 JSON Schema；输入态保留 default，已选字段不进入 required。 */
export function toolInputSchema(params: z.ZodRawShape): ObjectJsonSchema {
  const schema = z.toJSONSchema(z.object(params), {
    target: "draft-7",
    io: "input",
  }) as ObjectJsonSchema & { $schema?: string };
  return schema.required
    ? { type: schema.type, properties: schema.properties, required: schema.required }
    : { type: schema.type, properties: schema.properties };
}

export const REST_TOOLS: RestTool[] = TOOL_DEFINITIONS.flatMap((tool) =>
  tool.rest
    ? [
        {
          name: tool.name,
          description: tool.description,
          method: tool.rest.method,
          path: tool.rest.path,
          inputSchema: toolInputSchema(tool.params),
        },
      ]
    : []
);
