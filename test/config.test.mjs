import assert from "node:assert/strict";
import test from "node:test";

import { DEFAULTS, normalizeTimes, resolveConfig, sessionKeyFor } from "../src/config.ts";
import { minutesOf } from "../src/schedule.ts";

test("resolveConfig returns defaults for empty input", () => {
  assert.deepEqual(resolveConfig(undefined), DEFAULTS);
  assert.deepEqual(resolveConfig({}), DEFAULTS);
});

test("resolveConfig keeps valid overrides", () => {
  const config = resolveConfig({
    agentId: "  work  ",
    accountId: "ops",
    video: { enabled: false, times: ["15:00"], chainLength: 3, candidates: 20 },
    news: { perSite: 10, keep: 5 },
    tags: ["AI", " AI ", ""],
  });

  assert.equal(config.agentId, "work");
  assert.equal(config.accountId, "ops");
  assert.equal(config.video.enabled, false);
  assert.deepEqual(config.video.times, ["15:00"]);
  assert.equal(config.video.chainLength, 3);
  assert.equal(config.news.perSite, 10);
  assert.equal(config.news.keep, 5);
  assert.deepEqual(config.tags, ["AI"]);
});

test("normalizeTimes drops invalid values, sorts and de-duplicates", () => {
  assert.deepEqual(normalizeTimes(["15:00", "03:00", "15:00", "25:00", "abc"], []), ["03:00", "15:00"]);
  assert.deepEqual(normalizeTimes([], ["08:00"]), ["08:00"]);
  assert.deepEqual(normalizeTimes("03:00", ["08:00"]), ["08:00"]);
});

test("resolveConfig clamps numeric fields into range", () => {
  const low = resolveConfig({ video: { chainLength: 0, candidates: 1 }, news: { perSite: 9999 }, runMaxMs: 1 });
  assert.equal(low.video.chainLength, 1);
  assert.equal(low.video.candidates, 5);
  assert.equal(low.news.perSite, 100);
  assert.equal(low.runMaxMs, 30_000);

  const high = resolveConfig({ runMaxMs: 9_999_999 });
  assert.equal(high.runMaxMs, 600_000);
});

test("resolveConfig normalizes agentId to lowercase and trims", () => {
  assert.equal(resolveConfig({ agentId: " Main " }).agentId, "main");
  assert.equal(resolveConfig({ agentId: "Work" }).agentId, "work");
  assert.equal(resolveConfig({}).agentId, "main");
});

test("resolveConfig falls back to the default agentId for invalid ids", () => {
  assert.equal(resolveConfig({ agentId: "has space" }).agentId, "main");
  assert.equal(resolveConfig({ agentId: "Bad/Id" }).agentId, "main");
  assert.equal(resolveConfig({ agentId: "-lead" }).agentId, "main");
});

test("resolveConfig enforces the fetching limits", () => {
  assert.deepEqual(resolveConfig({}).limits, { pageGapMs: 3_000, pagesPerDay: 30 });
  assert.deepEqual(resolveConfig({ limits: { pageGapMs: 100, pagesPerDay: 999 } }).limits, { pageGapMs: 1_000, pagesPerDay: 100 });
  assert.equal(resolveConfig({}).runMaxMs, 480_000, "default budget covers a full 6-page video chain");
});

test("resolveConfig ignores wrong types instead of throwing", () => {
  const config = resolveConfig({ agentId: 42, tags: "AI", video: null });
  assert.equal(config.agentId, DEFAULTS.agentId);
  assert.deepEqual(config.tags, []);
  assert.deepEqual(config.video.times, DEFAULTS.video.times);
});

test("resolveConfig parses per-site news toggles (booleans only)", () => {
  const config = resolveConfig({ news: { sites: { people: false, qqnews: false, xinhua: "no", cnr: true } } });
  assert.equal(config.news.sites.people, false);
  assert.equal(config.news.sites.qqnews, false);
  assert.equal(config.news.sites.cnr, true);
  assert.equal("xinhua" in config.news.sites, false, "non-boolean values are dropped");
  assert.deepEqual(resolveConfig({}).news.sites, {}, "defaults to no explicit toggles (all enabled)");
});

test("sessionKeyFor binds the configured agent", () => {
  assert.equal(sessionKeyFor({ agentId: "main" }), "agent:main:subagent:cloud-glide");
  assert.equal(sessionKeyFor({ agentId: "work" }), "agent:work:subagent:cloud-glide");
  assert.equal(sessionKeyFor({ agentId: "" }), "agent:main:subagent:cloud-glide");
});

test("sessionKeyFor rejects invalid agent ids", () => {
  assert.throws(() => sessionKeyFor({ agentId: "has space" }), /invalid agentId/);
  assert.throws(() => sessionKeyFor({ agentId: "Bad/Id" }), /invalid agentId/);
  assert.throws(() => sessionKeyFor({ agentId: "-lead" }), /invalid agentId/);
});

test("minutesOf converts HH:MM to minutes", () => {
  assert.equal(minutesOf("00:00"), 0);
  assert.equal(minutesOf("08:10"), 490);
  assert.equal(minutesOf("23:59"), 1439);
});
