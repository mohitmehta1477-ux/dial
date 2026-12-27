import { it, expect, vi, afterEach } from "vitest";
import { createHmac, createHash } from "node:crypto";
import {
  acceptChanges,
  mapped,
  indianPhone,
  routeFor,
} from "../../deploy/hostinger/mysql/meta-intake.mjs";
import {
  gating,
  template,
  conversion,
  processJob,
  monitorMeta,
  metaTick,
} from "../../deploy/hostinger/mysql/meta-worker.mjs";
import { receive } from "../../deploy/hostinger/mysql/studio-inbox.mjs";
import { encryptCredentials } from "../../deploy/hostinger/mysql/social-credentials.mjs";
const env = {
  META_LEAD_FORMS: "11:22:33",
  SOCIAL_WEBHOOK_VERIFY_TOKEN: "verify",
  SOCIAL_WEBHOOK_SECRET: "test",
  META_GREETING: "on",
  WHATSAPP_TOKEN: "test",
  WHATSAPP_PHONE_ID: "55",
  META_WA_RESIDENTIAL: "home",
  META_WA_COMMERCIAL: "office",
};
const raw = {
  id: "44",
  form_id: "22",
  created_time: new Date().toISOString(),
  ad_name: "Design",
  field_data: Object.entries({
    full_name: "Test User",
    phone_number: "9876543210",
    location: "Delhi",
    timeline: "May",
    space_type: "Residential",
    whatsapp_opt_in: "Yes",
    budget: "2,50,000",
    sq_ft: "1200",
  }).map(([name, s]) => ({ name, values: [s] })),
};
const body = {
  object: "page",
  entry: [
    { id: "11", changes: [{ field: "leadgen", value: { leadgen_id: "44", form_id: "22" } }] },
  ],
};
const url = "https://example.com/api/public/social-webhook";
const job = {
  id: "job",
  kind: "lead",
  meta_id: "44",
  page_id: "11",
  form_id: "22",
  account_id: "33",
  attempts: 0,
};
const greeting = {
  ...job,
  lead_id: "l",
  kind: "greeting",
  event_time: Math.floor(Date.now() / 1000),
  consent: 1,
  segment: "Residential",
};
function fixture() {
  vi.stubEnv("SOCIAL_CREDENTIALS_KEY", "a".repeat(64));
  const secret = encryptCredentials({ pages: [{ id: "11", accessToken: "page" }] });
  const log: { sql: string; args: unknown[] }[] = [];
  const db = {
    async getConnection() {
      return db;
    },
    async beginTransaction() {},
    async commit() {},
    async rollback() {},
    release() {},
    async execute(sql: string, args: unknown[] = []) {
      log.push({ sql, args });
      expect(sql.match(/\?/g)?.length ?? 0).toBe(args.length);
      if (sql.includes("FROM hostinger_ads_accounts"))
        return [[{ account_id: "33", encrypted_credentials: secret }]];
      if (sql.startsWith("SELECT l.phone"))
        return [
          [
            {
              phone: "+919876543210",
              phone_hash: createHash("sha256").update("919876543210").digest("hex"),
            },
          ],
        ];
      if (sql.startsWith("SELECT p.id")) return [[{ id: "employee" }]];
      if (sql.startsWith("SELECT value")) return [[{ value: "{}" }]];
      if (sql.startsWith("SELECT")) return [[]];
      return [{ affectedRows: 1 }];
    },
  };
  return { db, log };
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
it("rejects wrong signature and verifies challenge", async () => {
  const { db, log } = fixture();
  expect(
    (
      await receive(
        db,
        new Request(url + "?hub.mode=subscribe&hub.verify_token=verify&hub.challenge=123"),
        env,
      )
    ).status,
  ).toBe(200);
  expect(
    (await receive(db, new Request(url, { method: "POST", body: JSON.stringify(body) }), env))
      .status,
  ).toBe(403);
  expect(log).toHaveLength(0);
});
it("accepts signed leadgen event without ad id and writes only references", async () => {
  const { db, log } = fixture(),
    text = JSON.stringify(body);
  const result = await receive(
    db,
    new Request(url, {
      method: "POST",
      body: text,
      headers: {
        "x-hub-signature-256": "sha256=" + createHmac("sha256", "test").update(text).digest("hex"),
      },
    }),
    env,
  );
  expect(result.status).toBe(200);
  expect(log[0].args.slice(1)).toEqual(["44", "11", "22", "33"]);
  expect(log[0].sql).toContain("ON DUPLICATE KEY");
});
it("refuses unknown or ambiguous routes", async () => {
  expect(routeFor({ ...env, META_LEAD_FORMS: "11:22:33,11:22:34" }, "11", "22")).toBeNull();
  const { db, log } = fixture();
  expect(await acceptChanges(db, body, { ...env, META_LEAD_FORMS: "11:23:33" })).toBe(false);
  expect(log).toHaveLength(0);
});
it("maps fields and retains range answers without guessing numeric values", () => {
  expect(mapped(raw, env)).toMatchObject({
    person: { name: "Test User", phone: "+919876543210", city: "Delhi" },
    extra: { property_type: "Residential", budget: 250000, area_sqft: 1200 },
    timeline: "May",
    ad: "Design",
  });
  expect(
    mapped({ field_data: [{ name: "budget", values: ["10-15 lakh"] }] }, env).extra.budget,
  ).toBeNull();
  expect(indianPhone("123")).toBe("");
});
it("requires explicit opt-in, known segment and fresh form", () => {
  const info = mapped(raw, env);
  expect(gating(env, info, greeting.event_time)).toBeNull();
  expect(gating(env, { ...info, opt: false }, greeting.event_time)).toBe("unconfirmed-consent");
  expect(gating(env, { ...info, segment: null }, greeting.event_time)).toBe("unknown-segment");
  expect(gating(env, info, 1)).toBe("stale-lead");
  expect(template(env, "Commercial", "919876543210").template.name).toBe("office");
});
it("creates one attributed enquiry and its greeting in the same transaction", async () => {
  const { db, log } = fixture();
  await processJob(db, { ...job }, env, async () => Response.json(raw));
  expect(log.find((x) => x.sql.startsWith("INSERT INTO leads"))?.args).toContain("employee");
  expect(log.find((x) => x.sql.startsWith("INSERT INTO hostinger_ads_leads"))?.args).toContain(
    "44",
  );
  expect(log.find((x) => x.sql.startsWith("INSERT INTO ihe_meta_jobs"))?.args).toContain(
    "greeting",
  );
});
it("duplicate intake never sends a second greeting", async () => {
  const { db, log } = fixture();
  const run = db.execute.bind(db);
  db.execute = async (sql, args) =>
    sql.includes("SELECT lead_id FROM hostinger_ads_leads")
      ? [[{ lead_id: "old" }]]
      : run(sql, args);
  const fetch = vi.fn();
  await processJob(db, { ...job }, env, fetch);
  expect(fetch).not.toHaveBeenCalled();
  expect(log.some((x) => x.sql.startsWith("INSERT"))).toBe(false);
});
it("sends approved residential template and stores WhatsApp receipt", async () => {
  const { db, log } = fixture(),
    send = vi.fn(async () => Response.json({ messages: [{ id: "wamid" }] }));
  await processJob(db, { ...greeting }, env, send);
  expect(send).toHaveBeenCalledTimes(1);
  expect(log.at(-1)?.args.slice(0, 2)).toEqual(["accepted", "wamid"]);
});
it("uncertain sends are blocked for review and alert admin", async () => {
  const { db, log } = fixture();
  await processJob(db, { ...greeting }, env, async () => {
    throw Error("timeout");
  });
  expect(log.find((x) => x.sql.includes("SET state=?,reason=?"))?.args[0]).toBe("review");
  expect(log.at(-1)?.sql).toContain("notifications");
});
it("persists opt-out and delivery failure", async () => {
  const { db, log } = fixture();
  await acceptChanges(
    db,
    {
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: "55" },
                messages: [{ from: "919876543210", text: { body: "STOP" } }],
                statuses: [{ status: "failed", id: "wamid" }],
              },
            },
          ],
        },
      ],
    },
    env,
  );
  expect(log[0].sql).toContain("ihe_meta_stop");
  expect(log[1].args[0]).toBe("review");
});
it("rate limits retry, exhausted retries need intervention", async () => {
  for (const attempts of [0, 5]) {
    const { db, log } = fixture();
    await processJob(
      db,
      { ...job, attempts },
      env,
      async () => new Response(null, { status: 429 }),
    );
    expect(log.find((x) => x.sql.includes("SET state=?,reason=?"))?.args[0]).toBe(
      attempts ? "failed" : "waiting",
    );
  }
});
it("CAPI sends stable event id, no raw phone or email, and supports test mode", async () => {
  const j = { ...greeting, kind: "Qualified" };
  const payload = conversion(j, { META_CAPI_TEST_CODE: "TEST" });
  expect(payload.data[0].user_data).toEqual({ lead_id: "44" });
  expect(payload.data[0].event_id).toBe(conversion(j, {}).data[0].event_id);
  expect(payload.test_event_code).toBe("TEST");
  const { db, log } = fixture();
  const cfg = {
    ...env,
    META_CAPI: "on",
    META_DATASET_ID: "88",
    META_CAPI_TOKEN: "example",
    META_CAPI_FROM: "2020-01-01T00:00:00Z",
  };
  await metaTick(db, cfg, vi.fn());
  expect(log.filter((x) => x.sql.includes("TIMESTAMPDIFF")).map((x) => x.args[0])).toEqual([
    "Qualified",
    "SiteVisitBooked",
    "Converted",
  ]);
  await processJob(db, j, cfg, async () => Response.json({ events_received: 1 }));
  expect(log.at(-1)?.args[0]).toBe("done");
});
it("admin monitor refuses unauthenticated requests", async () => {
  await expect(monitorMeta({ pool: fixture().db, token: "bad" })).rejects.toThrow("not-signed-in");
});
it("returns 503 for a verified lead that could not be persisted", async () => {
  const text = JSON.stringify(body);
  const result = await receive(
    {
      execute: async () => {
        throw Error("offline");
      },
    },
    new Request(url, {
      method: "POST",
      body: text,
      headers: {
        "x-hub-signature-256": "sha256=" + createHmac("sha256", "test").update(text).digest("hex"),
      },
    }),
    env,
  );
  expect(result.status).toBe(503);
});
it("skips outbound requests when phone has opted out", async () => {
  const { db, log } = fixture();
  const run = db.execute.bind(db);
  db.execute = async (sql, args) =>
    sql.includes("FROM ihe_meta_stop") ? [[{ phone: "919876543210" }]] : run(sql, args);
  const send = vi.fn();
  await processJob(db, { ...greeting }, env, send);
  expect(send).not.toHaveBeenCalled();
  expect(log.at(-1)?.args.slice(0, 2)).toEqual(["skipped", "opted-out"]);
});
it("rejects the second worker when another process owns the job", async () => {
  const send = vi.fn();
  await processJob({ execute: async () => [{ affectedRows: 0 }] }, { ...greeting }, env, send);
  expect(send).not.toHaveBeenCalled();
});
it("non-admin cannot read or retry lead automation jobs", async () => {
  const { db } = fixture();
  db.execute = async (sql) =>
    sql.includes("hostinger_sessions") ? [[{ id: "user" }]] : [[{ role: "sales_executive" }]];
  await expect(
    monitorMeta({ pool: db, token: "a".repeat(43), data: { retry: "1".repeat(36) } }),
  ).rejects.toThrow("permission-denied");
});
