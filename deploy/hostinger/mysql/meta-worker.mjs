import { createHash, randomUUID } from "node:crypto";
import { GRAPH } from "./social-platforms.mjs";
import { adsAccount } from "./ads-connect.mjs";
import { addAdLead, ownCampaigns } from "./ads-external.mjs";
import { alertAdmins, indianPhone, mapped, numeric, routeFor, routes } from "./meta-intake.mjs";
import { withTransaction } from "./transaction.mjs";
import { requireRole, resolveSession } from "./auth.mjs";

const fingerprint = (n) => createHash("sha256").update(n).digest("hex");
const now = () => Math.floor(Date.now() / 1000);
function ensure(ok, reason) {
  if (!ok) throw Error(reason);
}
const safeReasons = [
  "form-disabled",
  "account-unavailable",
  "form-mismatch",
  "no-assignee",
  "template-settings",
  "capi-settings",
  "invalid-phone",
  "invalid-response",
  "meta-refused",
  "rate-limit",
  "delivery-unknown",
  "expired-event",
  "missing-contact",
  "unconfirmed-consent",
  "unknown-segment",
  "opted-out",
  "stale-lead",
  "source-changed",
];
async function graph(fetch, path, token, payload) {
  const r = await fetch(GRAPH + "/" + path, {
    method: payload ? "POST" : "GET",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(8500),
    redirect: "error",
  });
  ensure(r.status !== 429, "rate-limit");
  ensure(r.ok, r.status >= 500 ? "delivery-unknown" : "meta-refused");
  const result = await r.json();
  ensure(!result.error, "meta-refused");
  return result;
}
export function gating(env, info, time) {
  if (!info.opt) return "unconfirmed-consent";
  if (!info.segment) return "unknown-segment";
  if (!indianPhone(info.person.phone)) return "invalid-phone";
  if (!time || time > now() + 60 || time < now() - 3600) return "stale-lead";
  if (env.META_GREETING !== "on") return "greeting-off";
  return null;
}
async function intake(pool, j, env, f) {
  const [[existing]] = await pool.execute(
    "SELECT lead_id FROM hostinger_ads_leads WHERE provider='meta' AND external_id=?",
    [j.meta_id],
  );
  if (existing) {
    await pool.execute(
      "UPDATE ihe_meta_jobs SET state='done',lead_id=?,reason='existing-lead',lease=NULL,updated_at=UTC_TIMESTAMP(6) WHERE id=? AND lease=?",
      [existing.lead_id, j.id, j.lease],
    );
    return;
  }
  const account = await adsAccount(pool, "meta", f, j.account_id);
  const page = account?.pages.find((p) => p.id === j.page_id);
  ensure(page?.accessToken, "account-unavailable");
  const raw = await graph(
    f,
    j.meta_id +
      "?fields=id,form_id,ad_id,ad_name,campaign_id,campaign_name,field_data,created_time",
    page.accessToken,
  );
  ensure(raw.id === j.meta_id && raw.form_id === j.form_id, "form-mismatch");
  const info = mapped(raw, env);
  ensure(info.person.phone || info.person.email, "missing-contact");
  const time = Math.floor(Date.parse(raw.created_time) / 1000) || 0;
  const campaignId = numeric(raw.campaign_id) ? raw.campaign_id : null;
  let target;
  if (campaignId) {
    target = (await ownCampaigns(pool, "meta", j.account_id)).get(campaignId);
    if (!target)
      [[target]] = await pool.execute(
        "SELECT id,provider,name FROM hostinger_ads_external_campaigns WHERE provider='meta' AND account_id=? AND external_id=?",
        [j.account_id, campaignId],
      );
  }
  // Use the intake id as a temporary attribution key when Meta has not supplied a matching campaign yet.
  const campaign = target ?? {
    id: j.id,
    provider: "meta",
    name: String(raw.campaign_name || "Instant form " + j.form_id).slice(0, 280),
  };
  await addAdLead(
    pool,
    campaign,
    { id: j.meta_id, fields: raw.field_data },
    {
      ...info,
      unlinked: !target,
      complete: async (c, id, fresh) => {
        const skip = fresh ? gating(env, info, time) : "existing-lead";
        const [r] = await c.execute(
          "UPDATE ihe_meta_jobs SET state='done',lead_id=?,campaign_ref=?,ad_ref=?,ad_name=?,timeline=?,segment=?,phone_hash=?,consent=?,event_time=?,reason=?,lease=NULL,updated_at=UTC_TIMESTAMP(6) WHERE id=? AND lease=? AND state='working'",
          [
            id,
            campaignId,
            numeric(raw.ad_id) ? raw.ad_id : null,
            info.ad,
            info.timeline,
            info.segment,
            fingerprint(indianPhone(info.person.phone)),
            Number(info.opt),
            time,
            skip,
            j.id,
            j.lease,
          ],
        );
        ensure(r.affectedRows, "lost-lease");
        if (!skip) await child(c, j, id, "greeting", time, info.segment, 1);
      },
    },
  );
}
async function child(c, j, id, kind, time, segment = null, consent = 0) {
  await c.execute(
    "INSERT INTO ihe_meta_jobs(id,kind,meta_id,page_id,form_id,account_id,lead_id,event_time,segment,consent,due_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP(6),UTC_TIMESTAMP(6),UTC_TIMESTAMP(6)) ON DUPLICATE KEY UPDATE id=id",
    [randomUUID(), kind, j.meta_id, j.page_id, j.form_id, j.account_id, id, time, segment, consent],
  );
}
export function template(env, segment, phone) {
  const name =
    segment === "Residential"
      ? env.META_WA_RESIDENTIAL
      : segment === "Commercial"
        ? env.META_WA_COMMERCIAL
        : null;
  ensure(
    name && /^[a-z0-9_]+$/.test(name) && env.WHATSAPP_TOKEN && numeric(env.WHATSAPP_PHONE_ID),
    "template-settings",
  );
  return {
    messaging_product: "whatsapp",
    to: phone,
    type: "template",
    template: { name, language: { code: env.META_WA_LANGUAGE || "en" } },
  };
}
export function conversion(j, env) {
  const data = [
    {
      event_name: j.kind,
      event_id: "ihe-" + j.meta_id + "-" + j.kind,
      event_time: Number(j.event_time),
      action_source: "system_generated",
      user_data: { lead_id: j.meta_id },
      custom_data: { event_source: "crm", lead_event_source: "Interior Home Expert CRM" },
    },
  ];
  return { data, ...(env.META_CAPI_TEST_CODE ? { test_event_code: env.META_CAPI_TEST_CODE } : {}) };
}
async function outbound(pool, j, env, f) {
  if (j.kind === "greeting") {
    ensure(env.META_GREETING === "on" && Number(j.consent) === 1, "unconfirmed-consent");
    ensure(j.event_time >= now() - 3600, "stale-lead");
    const [[lead]] = await pool.execute(
      "SELECT l.phone,i.phone_hash FROM leads l JOIN ihe_meta_jobs i ON i.lead_id=l.id AND i.kind='lead' JOIN hostinger_ads_leads a ON a.lead_id=l.id AND a.provider='meta' WHERE l.id=? AND a.external_id=?",
      [j.lead_id, j.meta_id],
    );
    const phone = indianPhone(lead?.phone);
    ensure(phone, "invalid-phone");
    ensure(fingerprint(phone) === lead.phone_hash, "source-changed");
    const [[stop]] = await pool.execute("SELECT phone FROM ihe_meta_stop WHERE phone=?", [phone]);
    ensure(!stop, "opted-out");
    const payload = template(env, j.segment, phone);
    // Only this transition authorises a send. Never replay an ambiguous WhatsApp response.
    const [r] = await pool.execute(
      "UPDATE ihe_meta_jobs SET state='sending',due_at=TIMESTAMPADD(MINUTE,2,UTC_TIMESTAMP(6)) WHERE id=? AND lease=? AND state='working'",
      [j.id, j.lease],
    );
    ensure(r.affectedRows, "lost-lease");
    try {
      const res = await graph(f, env.WHATSAPP_PHONE_ID + "/messages", env.WHATSAPP_TOKEN, payload);
      ensure(res.messages?.[0]?.id, "delivery-unknown");
      return res.messages[0].id;
    } catch (e) {
      if (["rate-limit", "meta-refused"].includes(e.message)) throw e;
      throw Error("delivery-unknown", { cause: e });
    }
  }
  ensure(
    env.META_CAPI === "on" &&
      env.META_CAPI_TOKEN &&
      numeric(env.META_DATASET_ID) &&
      j.event_time * 1000 >= Date.parse(env.META_CAPI_FROM),
    "capi-settings",
  );
  ensure(j.event_time > now() - 7 * 86400, "expired-event");
  const res = await graph(
    f,
    env.META_DATASET_ID + "/events",
    env.META_CAPI_TOKEN,
    conversion(j, env),
  );
  ensure(res.events_received === 1, "invalid-response");
  return null;
}
export async function processJob(pool, j, env, f) {
  j.lease = randomUUID();
  const [lock] = await pool.execute(
    "UPDATE ihe_meta_jobs SET lease=?,state='working',attempts=attempts+1,due_at=TIMESTAMPADD(MINUTE,2,UTC_TIMESTAMP(6)),updated_at=UTC_TIMESTAMP(6) WHERE id=? AND state IN ('waiting','working') AND due_at<=UTC_TIMESTAMP(6)",
    [j.lease, j.id],
  );
  if (!lock.affectedRows) return;
  try {
    ensure(routeFor(env, j.page_id, j.form_id) === j.account_id, "form-disabled");
    if (j.kind === "lead") return await intake(pool, j, env, f);
    const receipt = await outbound(pool, j, env, f);
    await pool.execute(
      "UPDATE ihe_meta_jobs SET state=?,receipt=?,reason=NULL,lease=NULL,updated_at=UTC_TIMESTAMP(6) WHERE id=? AND lease=?",
      [receipt ? "accepted" : "done", receipt, j.id, j.lease],
    );
  } catch (err) {
    const reason = safeReasons.includes(err.message) ? err.message : "sync-failed";
    const skip = ["opted-out", "unconfirmed-consent", "stale-lead"].includes(reason);
    const uncertain = j.kind === "greeting" && ["delivery-unknown", "sync-failed"].includes(reason);
    const end = uncertain || j.attempts >= 5 || ["expired-event", "invalid-phone"].includes(reason);
    const state = skip ? "skipped" : uncertain ? "review" : end ? "failed" : "waiting";
    await withTransaction(pool, async (c) => {
      const [r] = await c.execute(
        "UPDATE ihe_meta_jobs SET state=?,reason=?,lease=NULL,due_at=TIMESTAMPADD(SECOND,?,UTC_TIMESTAMP(6)),updated_at=UTC_TIMESTAMP(6) WHERE id=? AND lease=?",
        [state, reason, Math.min(3600, 60 * 2 ** j.attempts), j.id, j.lease],
      );
      if (r.affectedRows && !skip && (end || !j.attempts)) await alertAdmins(c, j.id, reason);
    });
  }
}
async function stages(pool, env) {
  // Read-only projection of existing CRM milestones. Never change a sales status.
  const start = Date.parse(env.META_CAPI_FROM);
  if (env.META_CAPI !== "on" || !Number.isFinite(start)) return;
  const milestones = [
    ["Qualified", "JOIN leads l ON l.id=i.lead_id AND l.status='qualified'", "l.updated_at"],
    [
      "SiteVisitBooked",
      "JOIN projects p ON p.lead_id=i.lead_id JOIN site_visit_requests v ON v.project_id=p.id AND v.status='approved'",
      "v.decided_at",
    ],
    [
      "Converted",
      "JOIN projects p ON p.lead_id=i.lead_id AND p.parent_project_id IS NULL",
      "p.created_at",
    ],
  ];
  for (const [name, join, date] of milestones) {
    const [rows] = await pool.execute(
      "SELECT i.meta_id,i.page_id,i.form_id,i.account_id,i.lead_id,TIMESTAMPDIFF(SECOND,'1970-01-01'," +
        date +
        ") AS seconds FROM ihe_meta_jobs i " +
        join +
        " LEFT JOIN ihe_meta_jobs sent ON sent.meta_id=i.meta_id AND sent.kind=? WHERE i.kind='lead' AND i.state='done' AND sent.id IS NULL AND " +
        date +
        ">=GREATEST(?,TIMESTAMPADD(DAY,-6,UTC_TIMESTAMP(6))) ORDER BY " +
        date +
        " LIMIT 100",
      [name, new Date(start).toISOString().slice(0, 19).replace("T", " ")],
    );
    for (const row of rows) await child(pool, row, row.lead_id, name, row.seconds);
  }
}
export async function drain(pool, env = process.env, f = globalThis.fetch) {
  if (!env.META_LEAD_FORMS) return;
  const [lost] = await pool.execute(
    "UPDATE ihe_meta_jobs SET state='review',lease=NULL,reason='delivery-unknown',updated_at=UTC_TIMESTAMP(6) WHERE state='sending' AND due_at<=UTC_TIMESTAMP(6)",
  );
  if (lost.affectedRows) await alertAdmins(pool, "restart", "delivery-unknown");
  for (let batch = 0; batch < 5; batch++) {
    const [rows] = await pool.execute(
      "SELECT * FROM ihe_meta_jobs WHERE state IN ('waiting','working') AND due_at<=UTC_TIMESTAMP(6) ORDER BY due_at LIMIT 5",
    );
    if (!rows.length) break;
    await Promise.all(rows.map((j) => processJob(pool, j, env, f)));
  }
}
let running;
export function wake(pool, env) {
  if (!running)
    running = drain(pool, env)
      .catch(() => console.error("Meta queue unavailable"))
      .finally(() => {
        running = null;
      });
  return running;
}
export async function metaTick(pool, env, f) {
  if (!env.META_LEAD_FORMS) return;
  await drain(pool, env, f);
  await pool.execute(
    "UPDATE hostinger_ads_leads a JOIN ihe_meta_jobs j ON a.campaign_id=j.id AND j.kind='lead' JOIN hostinger_ads_external_campaigns e ON e.provider='meta' AND e.account_id=j.account_id AND e.external_id=j.campaign_ref SET a.campaign_id=e.id WHERE a.provider='meta'",
  );
  for (const account of new Set(routes(env).map((r) => r[2]))) {
    const [unmatched] = await pool.execute(
      "SELECT id,campaign_ref FROM ihe_meta_jobs j WHERE kind='lead' AND account_id=? AND campaign_ref IS NOT NULL AND EXISTS(SELECT 1 FROM hostinger_ads_leads a WHERE a.lead_id=j.lead_id AND a.campaign_id=j.id) LIMIT 100",
      [account],
    );
    if (unmatched.length) {
      const launched = await ownCampaigns(pool, "meta", account);
      for (const row of unmatched) {
        const found = launched.get(row.campaign_ref);
        if (found)
          await pool.execute(
            "UPDATE hostinger_ads_leads SET campaign_id=? WHERE provider='meta' AND campaign_id=?",
            [found.id, row.id],
          );
      }
    }
  }
  await stages(pool, env);
}
export async function monitorMeta({ pool, token, data }) {
  const actor = await resolveSession(pool, token);
  ensure(actor, "not-signed-in");
  requireRole(actor, ["super_admin"]);
  if (data?.retry) {
    ensure(
      typeof data.retry === "string" && /^[0-9a-f-]{36}$/.test(data.retry),
      "permission-denied",
    );
    await withTransaction(pool, async (c) => {
      const [r] = await c.execute(
        "UPDATE ihe_meta_jobs SET state='waiting',attempts=0,due_at=UTC_TIMESTAMP(6),updated_at=UTC_TIMESTAMP(6) WHERE id=? AND state='failed' AND receipt IS NULL",
        [data.retry],
      );
      if (r.affectedRows)
        await c.execute(
          "INSERT INTO audit_logs(id,actor_id,entity_type,entity_id,action) VALUES(UUID(),?,'meta_job',?,'retry')",
          [actor.id, data.retry],
        );
    });
  }
  const env = process.env;
  const [jobs] = await pool.execute(
    "SELECT id,kind,state,attempts,reason,RIGHT(meta_id,6) AS suffix,updated_at FROM ihe_meta_jobs ORDER BY (state IN ('failed','review')) DESC,updated_at DESC LIMIT 50",
  );
  return {
    forms: routes(env).length,
    signed: !!(env.SOCIAL_WEBHOOK_SECRET && env.SOCIAL_WEBHOOK_VERIFY_TOKEN),
    greeting:
      env.META_GREETING === "on" &&
      !!(
        env.WHATSAPP_TOKEN &&
        env.WHATSAPP_PHONE_ID &&
        env.META_WA_COMMERCIAL &&
        env.META_WA_RESIDENTIAL
      ),
    capi:
      env.META_CAPI === "on" &&
      !!(env.META_CAPI_TOKEN && env.META_DATASET_ID && Date.parse(env.META_CAPI_FROM)),
    test: !!env.META_CAPI_TEST_CODE,
    jobs,
  };
}
