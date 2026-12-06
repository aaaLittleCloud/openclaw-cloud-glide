import type { Config } from "./config.ts";
import { sessionKeyFor } from "./config.ts";
import { formatClock } from "./schedule.ts";
import type { PersistedState } from "./state.ts";
import type { HostAgentFacts } from "./agents.ts";

/** Plain JSON Schema: no runtime code generation, so compiled hosts stay happy. */
const EMPTY_PARAMS = {
  type: "object",
  properties: {},
  additionalProperties: false,
} as const;

export type StatusContext = {
  getState?: () => PersistedState;
  persistent?: boolean;
  hostAgents?: HostAgentFacts;
};

/**
 * `cloud_glide_status` — reports configuration, the last known schedule state,
 * and today's counters.
 */
export function createStatusTool(config: Config, context: StatusContext = {}) {
  const { getState, persistent, hostAgents } = context;
  return {
    name: "cloud_glide_status",
    label: "CloudGlide 状态",
    description:
      "Report CloudGlide's schedule (when it browses news/videos and writes your daily memory), the bound agent, the next tick, and today's counters.",
    parameters: EMPTY_PARAMS,
    async execute() {
      const state = getState?.();
      const next = state?.next ?? null;

      const disabledNewsSites = Object.entries(config.news.sites)
        .filter(([, enabled]) => enabled === false)
        .map(([id]) => id);

      // The selected agent, checked against the host roster when it is readable.
      const available = hostAgents?.available ?? [];
      const agentExists = available.length === 0 ? null : available.includes(config.agentId);

      let sessionKey: string;
      let agentWarning: string | null = null;
      try {
        sessionKey = sessionKeyFor(config);
      } catch (error) {
        sessionKey = "（无效）";
        agentWarning = error instanceof Error ? error.message : String(error);
      }
      if (!agentWarning && agentExists === false) {
        agentWarning = `宿主配置中不存在 agent "${config.agentId}"，可用：${available.join("、") || "（未读取到）"}`;
      }

      const details = {
        plugin: "cloud-glide",
        stage: "active",
        agent: {
          agentId: config.agentId,
          accountId: config.accountId,
          sessionKey,
          availableAgents: available,
          configuredOnHost: agentExists,
          warning: agentWarning,
        },
        persistence: persistent === false ? "memory" : persistent === true ? "durable" : "unknown",
        budget: { runMaxMs: config.runMaxMs },
        schedule: {
          video: { enabled: config.video.enabled, times: config.video.times, chainLength: config.video.chainLength },
          news: { enabled: config.news.enabled, times: config.news.times, perSite: config.news.perSite, disabledSites: disabledNewsSites },
        },
        filters: { tags: config.tags },
        state: state
          ? {
              date: state.date,
              counters: state.counters,
              pending: state.buffer.length,
              next: next ? { kind: next.kind, at: formatClock(next.atMs) } : null,
            }
          : null,
        implemented: { scheduler: true, budget: true, browser: true, collection: true, writing: true },
      };

      const lines = [
        "CloudGlide（采集与写入已接入）",
        `绑定 agent：${config.agentId}${config.accountId ? ` / account：${config.accountId}` : ""}`,
        `会话键：${sessionKey}`,
        available.length ? `宿主可用 agent：${available.join("、")}` : "宿主 agent 名单：（未读取到）",
        agentWarning ? `⚠️ ${agentWarning}` : null,
        `持久化：${details.persistence === "durable" ? "宿主 keyed store" : details.persistence === "memory" ? "内存（重启丢失）" : "未知"}`,
        `单次上限：${Math.round(config.runMaxMs / 1000)} 秒（超时即中止）`,
        state
          ? `页面：今日 ${state.counters.pages}/${config.limits.pagesPerDay}（间隔 ${Math.round(config.limits.pageGapMs / 1000)} 秒）`
          : `页面：上限 ${config.limits.pagesPerDay}/天（间隔 ${Math.round(config.limits.pageGapMs / 1000)} 秒）`,
        `视频：${config.video.enabled ? "开" : "关"}｜${config.video.times.join("、")}｜每次 ${config.video.chainLength} 个`,
        `新闻：${config.news.enabled ? "开" : "关"}｜${config.news.times.join("、")}｜每站 ${config.news.perSite} 条${disabledNewsSites.length ? `｜已禁用：${disabledNewsSites.join("、")}` : ""}`,
        `标签：${config.tags.length ? config.tags.join("、") : "（未设置）"}`,
        `起点：主页推荐流`,
        next
          ? `下一次：${next.kind === "browse" ? "采集" : "写入"} ${formatClock(next.atMs)}`
          : "下一次：（未排期）",
        state
          ? `今日：采集 ${state.counters.browse} 次、写入 ${state.counters.write} 次、待写 ${state.buffer.length} 条${state.counters.dropped > 0 ? `（超限丢弃 ${state.counters.dropped} 条）` : ""}`
          : null,
      ].filter(Boolean) as string[];

      return {
        content: [{ type: "text" as const, text: lines.join("\n") }],
        details,
      };
    },
  };
}
