/**
 * 受限写记忆工具：cloud_glide_write_memory。
 *
 * 这是 CloudGlide 交给 subagent 的唯一工具。它只能做一件事：把清洗后的
 * 记忆 markdown 追加到 agent 工作区的 memory/YYYY-MM-DD.md。路径由
 * resolveAgentDir 解析，date 严格校验为 YYYY-MM-DD，最终路径强制落在
 * memory/ 目录内（防路径穿越）。它没有任何 shell、网络或任意文件读写能力，
 * 所以即使 subagent 被提示注入，攻击者最多也只能让它往这个固定文件写文本。
 */

import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { resolveAgentDir } from "openclaw/plugin-sdk/agent-scope-runtime";
import type { Config } from "./config.ts";
import { sanitizeMemoryBody } from "./sanitize.ts";
import { localDate } from "./state.ts";
import type { Logger } from "./types.ts";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 严格校验 YYYY-MM-DD 且是真实存在的日期。 */
export function isValidMemoryDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

type PluginApiLike = {
  config?: unknown;
  runtime?: { config?: { current?: () => unknown } };
};

/** 解析 agent 工作区；失败返回 undefined 而不是抛错。 */
function resolveWorkspace(api: PluginApiLike, agentId: string): string | undefined {
  try {
    const runtimeSnapshot = api.runtime?.config?.current?.();
    const cfg = (runtimeSnapshot ?? api.config) as Parameters<typeof resolveAgentDir>[0];
    return resolveAgentDir(cfg, agentId);
  } catch {
    return undefined;
  }
}

export type MemoryWriterContext = {
  api: PluginApiLike;
  config: Pick<Config, "agentId">;
  logger: Logger;
};

export function createMemoryWriterTool(context: MemoryWriterContext) {
  const { api, config, logger } = context;

  return {
    name: "cloud_glide_write_memory",
    label: "写入当日记忆",
    description:
      "把一段 markdown 记忆追加到 agent 工作区的 memory/YYYY-MM-DD.md。只能写这一个文件，不能读、删除或修改任何其它文件，也不能执行命令或访问网络。",
    parameters: {
      type: "object",
      properties: {
        date: { type: "string", description: "记忆日期，格式 YYYY-MM-DD（按当天）" },
        content: { type: "string", description: "要追加的记忆 markdown 内容" },
      },
      required: ["date", "content"],
      additionalProperties: false,
    },
    async execute(_toolCallId: string, params: unknown) {
      const raw = (params ?? {}) as { date?: unknown; content?: unknown };
      const date = typeof raw.date === "string" ? raw.date : "";
      const content = typeof raw.content === "string" ? raw.content : "";

      if (!isValidMemoryDate(date)) {
        return {
          content: [{ type: "text" as const, text: "拒绝：date 必须是合法的 YYYY-MM-DD。" }],
          details: { ok: false, reason: "invalid date" },
        };
      }
      // Defense in depth: a prompt-injected subagent must not be able to mint
      // future-dated memory files. Past dates stay allowed (catch-up writes).
      if (date > localDate(Date.now())) {
        return {
          content: [{ type: "text" as const, text: "拒绝：date 不能是未来日期。" }],
          details: { ok: false, reason: "future date" },
        };
      }

      const workspace = resolveWorkspace(api, config.agentId);
      if (!workspace) {
        logger.warn("cloud-glide: memory write skipped — agent workspace unresolved");
        return {
          content: [{ type: "text" as const, text: "无法解析 agent 工作区，未写入。" }],
          details: { ok: false, reason: "workspace unresolved" },
        };
      }

      const memoryDir = path.resolve(workspace, "memory");
      const target = path.resolve(memoryDir, `${date}.md`);
      // 防路径穿越：目标必须精确等于 memory/ 下直接以 date.md 命名的文件。
      if (target !== path.join(memoryDir, `${date}.md`)) {
        return {
          content: [{ type: "text" as const, text: "拒绝：非法路径。" }],
          details: { ok: false, reason: "path traversal" },
        };
      }

      const body = sanitizeMemoryBody(content, 8000);
      if (!body) {
        return {
          content: [{ type: "text" as const, text: "拒绝：内容为空。" }],
          details: { ok: false, reason: "empty content" },
        };
      }

      const entry = `\n${body}\n`;
      try {
        await mkdir(memoryDir, { recursive: true });
        await appendFile(target, entry, "utf8");
        logger.info(`cloud-glide: memory appended to memory/${date}.md`);
        return {
          content: [{ type: "text" as const, text: `已写入 memory/${date}.md` }],
          details: { ok: true, date, bytes: Buffer.byteLength(entry, "utf8") },
        };
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        logger.warn(`cloud-glide: memory write failed — ${reason}`);
        return {
          content: [{ type: "text" as const, text: `写入失败：${reason}` }],
          details: { ok: false, reason },
        };
      }
    },
  };
}
