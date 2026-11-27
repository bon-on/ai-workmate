import test from "node:test";
import assert from "node:assert/strict";
import { ensurePersonalBriefingSchedules, buildMorningBriefPrompt, buildEveningBriefPrompt, buildWeeklyReviewPrompt, buildAiTrendBriefPrompt, buildDailyDiscoveryPrompt } from "../src/briefings.js";

test("ensurePersonalBriefingSchedules creates all personal briefing jobs once", async () => {
  const entries = [];
  const schedules = {
    list() { return entries; },
    async add(input) { const row = { id: String(entries.length + 1), ...input }; entries.push(row); return row; },
    async updatePrompt(id, prompt) { const row = entries.find((entry) => entry.id === id); row.prompt = prompt; return row; },
    async reschedule(id, nextRunAt) { const row = entries.find((entry) => entry.id === id); row.nextRunAt = nextRunAt; return row; },
    async remove({ id }) { const index = entries.findIndex((entry) => entry.id === id); return index < 0 ? null : entries.splice(index, 1)[0]; },
  };
  const config = {
    personalBriefingsEnabled: true,
    defaultTelegramTargetChatId: "100",
    allowedChatIds: ["100"], allowedUserIds: ["200"],
    workspaces: { defaultAlias: "default" },
    morningBriefHour: 8, morningBriefMinute: 0,
    eveningBriefHour: 20, eveningBriefMinute: 0,
    weeklyReviewHour: 20, weeklyReviewMinute: 30,
    aiTrendBriefHour: 12, aiTrendBriefMinute: 0,
    personalLocation: "서울",
  };
  const now = new Date("2026-08-19T07:00:00+09:00");
  assert.equal((await ensurePersonalBriefingSchedules({ schedules, config, now })).length, 4);
  assert.equal((await ensurePersonalBriefingSchedules({ schedules, config, now })).length, 0);
  assert.match(entries[0].prompt, /MORNING_BRIEF/);
  assert.match(entries[1].prompt, /EVENING_BRIEF/);
  assert.match(entries[3].prompt, /AI_TREND_BRIEF/);
  assert.match(entries[1].prompt, /서울/);
  assert.equal(new Date(entries[1].nextRunAt).getHours(), 20);
});

test("PERSONAL_BRIEFINGS_ENABLED=false removes every personal briefing in every chat but keeps user schedules", async () => {
  const entries = [];
  const removed = [];
  const schedules = {
    list(chatId = null) { return entries.filter((entry) => !chatId || entry.chatId === chatId); },
    async add(input) { const row = { id: String(entries.length + 1), ...input }; entries.push(row); return row; },
    async updatePrompt() {}, async reschedule() {},
    async remove({ chatId, id }) {
      removed.push([chatId, id]);
      const index = entries.findIndex((entry) => entry.id === id && entry.chatId === chatId);
      return index < 0 ? null : entries.splice(index, 1)[0];
    },
  };
  const config = {
    personalBriefingsEnabled: true, englishStudyEnabled: true, englishStudyHour: 12, englishStudyMinute: 10,
    defaultTelegramTargetChatId: "100", allowedChatIds: ["100"], allowedUserIds: ["200"],
    workspaces: { defaultAlias: "default" },
    morningBriefHour: 8, morningBriefMinute: 0, eveningBriefHour: 20, eveningBriefMinute: 0,
    weeklyReviewHour: 20, weeklyReviewMinute: 30, aiTrendBriefHour: 12, aiTrendBriefMinute: 0,
    personalLocation: "서울",
  };
  const now = new Date("2026-08-19T07:00:00+09:00");
  await ensurePersonalBriefingSchedules({ schedules, config, now });
  entries.push({ id: "user-1", chatId: "100", prompt: "매일 뉴스 요약해줘" });
  entries.push({ id: "discovery", chatId: "100", prompt: `${buildDailyDiscoveryPrompt()}` });
  entries.push({ id: "other-chat", chatId: "999", prompt: buildMorningBriefPrompt() });
  assert.equal(entries.length, 8);

  assert.deepEqual(await ensurePersonalBriefingSchedules({ schedules, config: { ...config, personalBriefingsEnabled: false }, now }), []);
  assert.deepEqual(entries.map((entry) => entry.id), ["user-1"]);
  assert.ok(removed.some(([chatId, id]) => chatId === "999" && id === "other-chat"));
  assert.equal(removed.length, 7);

  // Turning it back on recreates all five.
  assert.equal((await ensurePersonalBriefingSchedules({ schedules, config, now })).length, 5);
});

test("per-briefing switches remove only the briefings turned off, in every chat", async () => {
  const entries = [];
  const schedules = {
    list(chatId = null) { return entries.filter((entry) => !chatId || entry.chatId === chatId); },
    async add(input) { const row = { id: String(entries.length + 1), ...input }; entries.push(row); return row; },
    async updatePrompt() {}, async reschedule() {},
    async remove({ chatId, id }) {
      const index = entries.findIndex((entry) => entry.id === id && entry.chatId === chatId);
      return index < 0 ? null : entries.splice(index, 1)[0];
    },
  };
  const config = {
    personalBriefingsEnabled: true, englishStudyEnabled: true, englishStudyHour: 12, englishStudyMinute: 10,
    defaultTelegramTargetChatId: "100", allowedChatIds: ["100"], allowedUserIds: ["200"],
    workspaces: { defaultAlias: "default" },
    morningBriefHour: 8, morningBriefMinute: 0, eveningBriefHour: 20, eveningBriefMinute: 0,
    weeklyReviewHour: 20, weeklyReviewMinute: 30, aiTrendBriefHour: 12, aiTrendBriefMinute: 0,
    personalLocation: "서울",
  };
  const now = new Date("2026-08-19T07:00:00+09:00");
  await ensurePersonalBriefingSchedules({ schedules, config, now });
  entries.push({ id: "old-chat", chatId: "999", prompt: buildEveningBriefPrompt() });
  const off = { ...config, morningBriefEnabled: false, eveningBriefEnabled: false, weeklyReviewEnabled: false };
  assert.deepEqual(await ensurePersonalBriefingSchedules({ schedules, config: off, now }), []);
  const kinds = entries.map((entry) => entry.prompt.split("\n")[0]);
  assert.deepEqual(kinds.sort(), ["[AI_WORKMATE_AI_TREND_BRIEF_V1]", "[AI_WORKMATE_ENGLISH_STUDY_V1]"]);
  // Stays off on the next start; turning one back on recreates only that one.
  assert.equal((await ensurePersonalBriefingSchedules({ schedules, config: off, now })).length, 0);
  const created = await ensurePersonalBriefingSchedules({ schedules, config: { ...off, weeklyReviewEnabled: true }, now });
  assert.equal(created.length, 1);
  assert.match(created[0].prompt, /WEEKLY_REVIEW/);
});

test("personal briefing prompts are read-only and situation aware", () => {
  assert.match(buildMorningBriefPrompt("부산"), /부산/);
  assert.match(buildWeeklyReviewPrompt("부산"), /현재 위치 '부산'를 출발점/);
  assert.match(buildMorningBriefPrompt(), /Apple Calendar/);
  assert.match(buildMorningBriefPrompt(), /외부 상태는 변경하지 마세요/);
  assert.match(buildMorningBriefPrompt(), /1,300자 이내/);
  assert.match(buildMorningBriefPrompt(), /오늘의 추천/);
  assert.match(buildMorningBriefPrompt(), /행동 1~2개/);
  assert.match(buildMorningBriefPrompt(), /최근 추천 이력/);
  assert.match(buildMorningBriefPrompt(), /오늘의 초점/);
  assert.match(buildMorningBriefPrompt(), /생활 동선.*10~30분/);
  assert.doesNotMatch(buildMorningBriefPrompt(), /Trading dry-run/);
  assert.match(buildMorningBriefPrompt(), /시스템·서비스 상태.*포함하지 마세요/);
  assert.match(buildEveningBriefPrompt(), /trading dry-run/i);
  assert.match(buildEveningBriefPrompt(), /항상 원화\(KRW\)/);
  assert.match(buildEveningBriefPrompt(), /통화 단위 미제공.*쓰지 마세요/);
  assert.match(buildEveningBriefPrompt(), /1,300자 이내/);
  assert.match(buildEveningBriefPrompt(), /내일과 가까운 시일의 제안/);
  assert.match(buildEveningBriefPrompt(), /행동 2~3개/);
  assert.match(buildEveningBriefPrompt(), /아무 기록도 없으면 이 블록 전체를 생략/);
  assert.match(buildEveningBriefPrompt(), /7일에 한 번 이하/);
  assert.match(buildEveningBriefPrompt("부산"), /부산/);
  assert.match(buildEveningBriefPrompt(), /주말 후보/);
  assert.match(buildWeeklyReviewPrompt(), /1,800자 이내/);
  assert.match(buildWeeklyReviewPrompt(), /다음 주 추천/);
  assert.match(buildWeeklyReviewPrompt(), /평일 추천/);
  assert.doesNotMatch(buildWeeklyReviewPrompt(), /📈 Trading dry-run/);
  assert.match(buildAiTrendBriefPrompt(), /공식 발표, 릴리스 노트, 공식 저장소/);
  assert.match(buildAiTrendBriefPrompt(), /3,500자 이내/);
  // Not only model releases: trending techniques, workflows and a practical tip.
  assert.match(buildAiTrendBriefPrompt(), /출시 소식만 나열하지 말고/);
  for (const section of ["🚀 릴리스·변경", "🔥 지금 뜨는 기술·워크플로", "🛠 실전 개발 팁"]) {
    assert.ok(buildAiTrendBriefPrompt().includes(section), section);
  }
  assert.match(buildAiTrendBriefPrompt(), /최대 5회/);
  assert.match(buildAiTrendBriefPrompt(), /Markdown 링크/);
  assert.match(buildAiTrendBriefPrompt(), /오늘의 15분 실험/);
  assert.match(buildDailyDiscoveryPrompt("부산"), /부산/);
  assert.match(buildDailyDiscoveryPrompt("부산"), /주말 후보/);
});
