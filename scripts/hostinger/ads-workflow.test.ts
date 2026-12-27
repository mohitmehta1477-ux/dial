import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, it, vi } from "vitest";
import { createSocialTask, changeSocialTask } from "../../deploy/hostinger/mysql/social.mjs";
import { runAdCampaign, saveAdCampaign } from "../../deploy/hostinger/mysql/ads.mjs";
import { campaignProblems } from "../../deploy/hostinger/mysql/ads-rules.mjs";
import { metaCreateCampaign, metaRename } from "../../deploy/hostinger/mysql/ads-platforms.mjs";
vi.mock("../../deploy/hostinger/mysql/social-credentials.mjs", () => ({
  decryptCredentials: () => ({
    userToken: "test",
    pages: [{ id: "321", accessToken: "page-test" }],
  }),
}));
vi.mock("../../deploy/hostinger/mysql/social-media.mjs", () => ({
  socialFileSource: async () => ({ mime: "image/png", size: 4 }),
  socialFileBlob: async () => new Blob(["test"]),
}));
vi.mock("../../deploy/hostinger/mysql/auth.mjs", () => ({
  resolveSession: async (_c: unknown, id: string) => ({ id }),
}));
vi.mock("../../deploy/hostinger/mysql/social-access.mjs", () => ({
  socialAccess: async (_c: unknown, a: { id: string }) => ({
    member: true,
    superAdmin: a.id === admin,
    departmentId: "team",
    head: [admin, head].includes(a.id),
    manager: a.id !== staff,
    reports: new Set(),
  }),
}));
const admin: string = randomUUID(),
  head: string = randomUUID(),
  manager = randomUUID(),
  staff = randomUUID();
const brief = (actor: string) => ({
  directAd: true,
  assigneeIds: [actor],
  title: "Kitchen Delhi",
  category: "marketing",
  priority: "medium",
  instructions: "Test campaign",
  target: 1,
  workType: "ad_campaign",
  startAt: "2030-01-01T00:00:00Z",
  deadline: "2030-01-02T00:00:00Z",
});
const draft = {
  provider: "meta",
  accountId: "123",
  name: "Kitchen Delhi",
  adName: "First ad",
  adSetName: "Delhi audience",
  dailyBudget: 300,
  startDate: "2030-01-03",
  endDate: "2030-01-10",
  startTime: "09:00",
  endTime: "20:15",
  locations: [{ id: "city:123", name: "Delhi", country: "IN" }],
  landingUrl: "",
  useEnquiryForm: false,
  objective: "leads",
  specialCategory: "none",
  pageId: "321",
  leadFormId: "777",
  leadFormName: "Visit",
  ageMin: 24,
  ageMax: 55,
  gender: "all",
  primaryText: "Book a visit",
  headline: "Kitchen",
  description: "",
  cta: "GET_QUOTE",
  imageFileId: randomUUID(),
};
function store() {
  const db = new DatabaseSync(":memory:");
  db.exec(`
 CREATE TABLE hostinger_social_tasks(id,department_id,manager_id,assignee_id,title,category,priority,instructions,start_at,deadline,target,status,started_at,submitted_at,submissions DEFAULT 0,delivered,approved_at,quality);
 CREATE TABLE hostinger_social_task_extras(task_id,group_id,needs_shoot,videographer_id,shoot_status,shoot_location,blocked_by);
 CREATE TABLE hostinger_social_events(id,task_id,actor_id,action,note);
 CREATE TABLE hostinger_social_task_types(task_id,work_type);
 CREATE TABLE hostinger_social_time_entries(id,task_id,user_id,started_at,ended_at);
 CREATE TABLE hostinger_social_subtasks(id,task_id,done_at);
 CREATE TABLE hostinger_ads_campaigns(id,task_id,code,provider,name,details,created_by,status DEFAULT 'draft',external,launched_at,launched_by,currency,last_error,last_error_detail,updated_at);
 CREATE TABLE notifications(id,user_id,title,body,link,is_read);`);
  return {
    db,
    getConnection() {
      return this;
    },
    beginTransaction() {
      db.exec("BEGIN");
    },
    commit() {
      db.exec("COMMIT");
    },
    rollback() {
      db.exec("ROLLBACK");
    },
    release() {},
    execute(sql: string, args: string[]) {
      if (
        sql.startsWith("UPDATE hostinger_ads_accounts") ||
        sql.startsWith("UPDATE hostinger_ads_more_accounts")
      )
        return [{}];
      if (sql.includes("SELECT d.head_id")) return [[{ head_id: head }]];
      if (sql.includes("FROM hostinger_social_files")) return [[{ mime: "image/png" }]];
      if (sql.includes("FROM hostinger_ads_accounts "))
        return [args[1] === "123" ? [{ account_id: "123", currency: "INR" }] : []];
      if (sql.includes("FROM hostinger_ads_more_accounts ")) return [[]];
      return [
        db
          .prepare(
            sql.replaceAll(" FOR UPDATE", "").replaceAll("UTC_TIMESTAMP(6)", "CURRENT_TIMESTAMP"),
          )
          .all(...args),
      ];
    },
  };
}
afterEach(() => vi.restoreAllMocks());
it("checks direct task ownership, approval, reopening and account binding through the handlers", async () => {
  const pool = store();
  await expect(createSocialTask(pool, staff, brief(staff))).rejects.toThrow("permission-denied");
  await expect(createSocialTask(pool, manager, brief(staff))).rejects.toThrow("permission-denied");
  await expect(
    createSocialTask(pool, manager, { ...brief(manager), workType: "other" }),
  ).rejects.toThrow("permission-denied");
  const { id } = await createSocialTask(pool, manager, brief(manager));
  const task = () => pool.db.prepare("SELECT * FROM hostinger_social_tasks WHERE id=?").get(id);
  expect(task()).toMatchObject({ manager_id: head, assignee_id: manager, status: "in_progress" });
  await expect(
    saveAdCampaign(pool, manager, { taskId: id, draft: { ...draft, accountId: "old" } }),
  ).rejects.toThrow("ads-account-missing");
  expect(await saveAdCampaign(pool, manager, { taskId: id, draft })).toMatchObject({
    problems: [],
  });
  await changeSocialTask(pool, manager, { id, action: "submit" });
  expect(task()).toMatchObject({ status: "submitted" });
  await expect(changeSocialTask(pool, manager, { id, action: "review" })).rejects.toThrow(
    "social-transition-refused",
  );
  const f = vi.fn();
  const run = (op: string) => runAdCampaign(pool, manager, { taskId: id, op }, { fetch: f });
  await expect(run("launch")).rejects.toThrow("ads-run-refused");
  await changeSocialTask(pool, head, { id, action: "review" });
  await changeSocialTask(pool, head, { id, action: "approve", quality: 5 });
  expect(task()).toMatchObject({ status: "approved", quality: 5 });
  await runAdCampaign(pool, manager, { taskId: id, op: "reopen", confirm: true }, { fetch: f });
  expect(task()).toMatchObject({ status: "in_progress", approved_at: null, quality: null });
  await expect(run("launch")).rejects.toThrow("ads-run-refused");
  const direct = await createSocialTask(pool, admin, brief(admin));
  await saveAdCampaign(pool, admin, { taskId: direct.id, draft });
  await changeSocialTask(pool, admin, { id: direct.id, action: "submit" });
  expect(
    pool.db.prepare("SELECT status FROM hostinger_social_tasks WHERE id=?").get(direct.id),
  ).toMatchObject({ status: "approved" });
  expect(f).not.toHaveBeenCalled();
  pool.db.close();
});
it("checks field combinations and scheduling", () => {
  expect(campaignProblems({ ...draft, startDate: "2030-16-01" }, null)).toContain(
    "Choose the start date.",
  );
  expect(
    campaignProblems({ ...draft, endDate: draft.startDate, endTime: "08:00" }, null),
  ).toContain("End time must be after start time.");
  expect(campaignProblems({ ...draft, leadFormId: "" }, null)).toContain("Choose the lead form.");
});
it("creates a paused Meta campaign and passes budget, schedule, form and creative to the intended objects", async () => {
  const calls: URLSearchParams[] = [];
  const f = async (_url: string, init: { body: URLSearchParams }) => {
    calls.push(init.body);
    return Response.json({ id: String(calls.length), images: { test: { hash: "image" } } });
  };
  await metaCreateCampaign(
    f,
    { token: "test", accountId: "123", currency: "INR" },
    { ...draft, instagramId: "555" },
    {},
    async () => {},
    async () => "image",
  );
  expect(calls[0]?.get("status")).toBe("PAUSED");
  expect(calls[1]?.get("name")).toBe("Delhi audience");
  expect(calls[1]?.get("daily_budget")).toBe("30000");
  expect(calls[1]?.get("start_time")).toBe("2030-01-03T09:00:00+0530");
  expect(calls[1]?.get("end_time")).toBe("2030-01-10T20:15:59+0530");
  expect(calls[3]?.get("object_story_spec")).toContain('"lead_gen_form_id":"777"');
  expect(calls[3]?.get("object_story_spec")).toContain('"instagram_user_id":"555"');
  expect(calls[4]?.get("name")).toBe("First ad");
});
it("prevents cross-account and stale remote name changes", async () => {
  const f = vi
    .fn()
    .mockImplementation(async () => Response.json({ account_id: "123", id: "9", name: "Before" }));
  const acc = { accountId: "123", token: "test" };
  await expect(metaRename(f, { ...acc, accountId: "987" }, "9", "Before", "After")).rejects.toThrow(
    "permission",
  );
  await expect(metaRename(f, acc, "9", "Stale name", "After")).rejects.toThrow("refused");
  expect(f).toHaveBeenCalledTimes(2);
  f.mockResolvedValueOnce(
    Response.json({ account_id: "123", id: "9", name: "Before" }),
  ).mockResolvedValueOnce(Response.json({ success: true }));
  await metaRename(f, acc, "9", "Before", "After");
  expect(f).toHaveBeenLastCalledWith(
    expect.stringContaining("/9"),
    expect.objectContaining({ method: "POST", body: expect.any(URLSearchParams) }),
  );
});

it("launches once after Head approval, rejects a missing Instant Form and supports pause and resume", async () => {
  const pool = store();
  const { id } = await createSocialTask(pool, manager, brief(manager));
  await saveAdCampaign(pool, manager, { taskId: id, draft });
  await changeSocialTask(pool, manager, { id, action: "submit" });
  await changeSocialTask(pool, head, { id, action: "review" });
  await changeSocialTask(pool, head, { id, action: "approve", quality: 5 });
  const f = vi.fn().mockResolvedValueOnce(Response.json({ data: [] }));
  const run = (op: string) =>
    runAdCampaign(
      pool,
      manager,
      { taskId: id, op, accountId: "123", dailyBudget: 300 },
      { fetch: f },
    );
  expect(await run("launch")).toMatchObject({ ok: false, reason: "refused" });
  expect(f).toHaveBeenCalledTimes(1);
  for (const body of [
    { data: [{ id: "777", status: "ACTIVE" }] },
    { id: "12" },
    { id: "13" },
    { images: { item: { hash: "h" } } },
    { id: "14" },
    { id: "15" },
    { success: true },
    { success: true },
    { success: true },
  ])
    f.mockResolvedValueOnce(Response.json(body));
  expect(await run("launch")).toEqual({ ok: true, status: "active" });
  await expect(run("launch")).rejects.toThrow("ads-run-refused");
  expect(await run("pause")).toEqual({ ok: true, status: "paused" });
  expect(await run("resume")).toEqual({ ok: true, status: "active" });
  expect(f).toHaveBeenCalledTimes(10);
  pool.db.close();
});
