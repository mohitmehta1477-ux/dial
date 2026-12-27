import { z } from "zod";
import { randomUUID } from "node:crypto";
import { socialEvent, socialTask, socialPermissions, socialVisible, socialIso } from "./social.mjs";
import { GRAPH, platformCall, metaCategory } from "./social-platforms.mjs";
import { captionWithTags, publishingOn } from "./social-rules.mjs";
import { withTransaction } from "./transaction.mjs";
const base = z.object({ id: z.string().uuid(), platform: z.enum(["facebook", "instagram"]) });
export const extraOps = [
  ...["reelStats", "quotas", "dmStats"].map((op) => z.object({ op: z.literal(op) }).strict()),
  base
    .extend({
      op: z.literal("private"),
      parent: z.string().regex(/^\d+(_\d+)?$/),
      text: z.string().trim().min(1).max(1000),
    })
    .strict(),
  base
    .extend({
      op: z.literal("rule"),
      words: z.array(z.string().trim().min(2).max(35)).max(12),
      text: z.string().trim().max(1000),
    })
    .strict(),
  base
    .extend({
      op: z.literal("fbPost"),
      action: z.enum(["edit", "delete", "handoff", "cancel"]),
      confirm: z.string(),
      post: z.string().max(200),
      message: z.string().trim().max(2200),
    })
    .strict(),
];
const headers = (token) => ({ authorization: "Bearer " + token });
const read = (f, token, path) =>
  platformCall(f, GRAPH + "/" + path, { headers: headers(token) }, metaCategory);
export function measures(data) {
  const value = (name) => {
    const n = data?.find((x) => x.name === name)?.values?.[0]?.value;
    return typeof n === "number" && Number.isFinite(n) ? n : null;
  };
  const ms = value("ig_reels_avg_watch_time");
  return {
    views: value("views"),
    avgSeconds: ms === null ? null : Math.round(ms / 10) / 100,
    skipPercent: value("reels_skip_rate"),
  };
}
export async function reports(pool, a, d, f, credentials) {
  if (d.op === "dmStats") {
    if (!a.head) throw Error("permission-denied");
    const [items] = await pool.execute(
      "SELECT l.source,l.status,COUNT(*) enquiries,SUM((SELECT COALESCE(SUM(p.amount),0) FROM payment_requests p WHERE p.lead_id=l.id AND p.status='confirmed')) confirmedINR FROM ihe_growth_log g JOIN leads l ON l.id=g.detail WHERE g.kind IN ('lead-instagram','lead-facebook') GROUP BY l.source,l.status",
    );
    return { items };
  }
  const quota = d.op === "quotas";
  if (quota && !a.superAdmin) throw Error("permission-denied");
  const s = socialVisible(a);
  const [rows] = quota
    ? await pool.execute(
        "SELECT account_id account FROM hostinger_social_accounts WHERE platform='instagram' UNION SELECT account_id FROM ihe_channels WHERE platform='instagram' LIMIT 12",
      )
    : await pool.execute(
        "SELECT j.title,j.external_id post,p.full_name employee,x.settings FROM hostinger_social_publish_jobs j JOIN hostinger_social_tasks t ON t.id=j.task_id JOIN profiles p ON p.id=t.assignee_id JOIN ihe_post_settings x ON x.job_id=j.id JOIN hostinger_social_publish_formats fm ON fm.job_id=j.id AND fm.format='reel' WHERE j.platform='instagram' AND j.status='published' AND j.external_id IS NOT NULL AND " +
          s.where +
          " ORDER BY j.finished_at DESC LIMIT 12",
        s.values,
      );
  const items = [];
  for (let i = 0; i < rows.length; i += 3)
    items.push(
      ...(await Promise.all(
        rows.slice(i, i + 3).map(async (row) => {
          const account = row.account || JSON.parse(row.settings).account;
          const info = quota ? { account } : { reel: row.title, employee: row.employee, account };
          try {
            const token = (await credentials(pool, "instagram", account)).accessToken;
            if (quota) {
              const endpoint =
                encodeURIComponent(account) + "/content_publishing_limit?fields=quota_usage,";
              let q;
              try {
                q = (await read(f, token, endpoint + "config")).data?.[0];
              } catch (e) {
                if (e.category !== "refused") throw e;
                q = (await read(f, token, endpoint + "rate_limit_settings")).data?.[0];
              }
              return {
                ...info,
                used: q?.quota_usage ?? null,
                limit: q?.config?.quota_total ?? q?.rate_limit_settings?.quota_total ?? null,
                windowSeconds:
                  q?.config?.quota_duration ?? q?.rate_limit_settings?.quota_duration ?? null,
              };
            }
            const path = encodeURIComponent(row.post) + "/insights?metric=";
            let data;
            try {
              data = (await read(f, token, path + "views,ig_reels_avg_watch_time,reels_skip_rate"))
                .data;
            } catch (err) {
              if (err.category !== "refused") throw err;
              data = (await read(f, token, path + "views,ig_reels_avg_watch_time")).data;
            }
            return { ...info, ...measures(data) };
          } catch {
            return { ...info, problem: "Unavailable · check access and API version" };
          }
        }),
      )),
    );
  if (!quota) items.sort((a, b) => (b.views ?? -1) - (a.views ?? -1));
  return { items };
}
export async function rule(pool, a, d) {
  if (!a.head) throw Error("permission-denied");
  if (
    d.words.length &&
    (!d.words.every((w) => /[\p{L}\p{N}]/u.test(w)) ||
      !d.text ||
      process.env.META_COMMENT_AUTOMATION !== "on")
  )
    return { problem: "Enable META_COMMENT_AUTOMATION and provide a message first." };
  return withTransaction(pool, async (c) => {
    const t = await socialTask(c, a, d.id, true);
    if (!socialPermissions(a, t).publisher) throw Error("permission-denied");
    const [[j]] = await c.execute(
      "SELECT s.settings,j.id FROM hostinger_social_publish_jobs j JOIN ihe_post_settings s ON s.job_id=j.id WHERE j.task_id=? AND j.platform=? AND j.status='published' FOR UPDATE",
      [d.id, d.platform],
    );
    if (!j) return { problem: "Refresh the post first." };
    const config = JSON.parse(j.settings);
    if (d.words.length) config.rule = { words: d.words, text: d.text, id: randomUUID() };
    else delete config.rule;
    await c.execute("UPDATE ihe_post_settings SET settings=? WHERE job_id=?", [
      JSON.stringify(config),
      j.id,
    ]);
    await socialEvent(
      c,
      a,
      t.id,
      "private_rule",
      d.platform + (config.rule ? " enabled" : " disabled"),
    );
    return { ok: true };
  });
}
export async function checkFacebook(f, j, token) {
  const result = await read(
    f,
    token,
    encodeURIComponent(j.external_id) + "?fields=id,is_published,permalink_url",
  );
  if (result.id !== j.external_id || result.is_published !== true) throw Error("Check Facebook");
  return {
    externalId: j.external_id,
    url: result.permalink_url || "https://www.facebook.com/" + encodeURIComponent(j.external_id),
  };
}
export async function facebook(pool, a, d, f, credentials) {
  const hand = d.action === "handoff",
    cancel = d.action === "cancel",
    remove = d.action === "delete" || cancel;
  if (!a.head || d.platform !== "facebook" || d.confirm !== (remove ? "DELETE" : "CONFIRM"))
    throw Error("permission-denied");
  const j = await withTransaction(pool, async (c) => {
    const task = await socialTask(c, a, d.id, true);
    if (
      !socialPermissions(a, task).publisher ||
      !["approved", "scheduled", "published"].includes(task.status)
    )
      throw Error("permission-denied");
    const [[row]] = await c.execute(
      "SELECT j.*,s.settings,o.tags FROM hostinger_social_publish_jobs j JOIN ihe_post_settings s ON s.job_id=j.id JOIN hostinger_social_publish_formats fm ON fm.job_id=j.id LEFT JOIN hostinger_social_publish_options o ON o.job_id=j.id WHERE j.platform='facebook' AND j.task_id=? AND fm.format='text' FOR UPDATE",
      [d.id],
    );
    if (
      !row ||
      row.status !== (hand || cancel ? "pending" : "published") ||
      (row.external_id || "") !== d.post ||
      Boolean(row.external_id) === hand
    )
      return {
        problem: "Refresh the queue. This action is for CRM Facebook text and link posts only.",
      };
    const cfg = JSON.parse(row.settings);
    row.auth = await credentials(c, "facebook", cfg.account);
    if (hand) {
      const [[enabled]] = await c.execute(
        "SELECT value FROM app_settings WHERE `key`='social_publishing'",
      );
      if (!publishingOn(enabled?.value)) return { problem: "Automatic publishing is off." };
      row.at = Math.floor(Date.parse(socialIso(row.run_at)) / 1000);
      const diff = row.at - Date.now() / 1000;
      if (diff < 660 || diff > 2592000)
        return { problem: "Choose between 11 minutes and 30 days from now." };
    } else if (!remove && !d.message) return { problem: "Enter a message." };
    if (hand)
      await c.execute(
        "UPDATE hostinger_social_publish_jobs SET status='sending',claimed_at=UTC_TIMESTAMP(),attempts=attempts+1 WHERE id=?",
        [row.id],
      );
    await socialEvent(c, a, d.id, "fb_request", d.action + " " + (d.post || row.id));
    return row;
  });
  if (j.problem) return j;
  if (cancel) {
    if (Date.parse(socialIso(j.run_at)) <= Date.now() + 120000)
      return { problem: "Too close to publication. Check Facebook." };
    const current = await read(
      f,
      j.auth.accessToken,
      encodeURIComponent(j.external_id) + "?fields=id,is_published",
    );
    if (current.is_published !== false || current.id !== j.external_id)
      return { problem: "Cannot confirm this is still scheduled." };
  }
  const cfg = JSON.parse(j.settings);
  const path = hand ? encodeURIComponent(cfg.account) + "/feed" : encodeURIComponent(j.external_id);
  const payload = hand
    ? {
        message: captionWithTags("facebook", j.caption, JSON.parse(j.tags || "[]")),
        published: "false",
        scheduled_publish_time: String(j.at),
        ...(cfg.meta?.link ? { link: cfg.meta.link } : {}),
        ...(cfg.meta?.place ? { place: cfg.meta.place } : {}),
      }
    : { message: d.message };
  let result;
  try {
    result = await platformCall(
      f,
      GRAPH + "/" + path,
      {
        method: remove ? "DELETE" : "POST",
        headers: headers(j.auth.accessToken),
        ...(!remove ? { body: new URLSearchParams(payload) } : {}),
      },
      metaCategory,
      true,
    );
    if (
      hand
        ? typeof result.id !== "string" || !/^\d+(_\d+)?$/.test(result.id)
        : result.success !== true
    )
      throw Error("unconfirmed");
  } catch (err) {
    if (hand) {
      await pool.execute(
        "UPDATE hostinger_social_publish_jobs SET status='needs_check',failure='outcome-unknown' WHERE id=? AND status='sending'",
        [j.id],
      );
      await pool.execute(
        "INSERT INTO hostinger_social_publish_log(id,task_id,platform,attempt,outcome,detail) VALUES(UUID(),?,'facebook',?,'needs_check','Check Facebook scheduled posts')",
        [d.id, Number(j.attempts) + 1],
      );
    }
    return {
      problem: err.detail || "Check Facebook before retrying. The change could not be verified.",
    };
  }
  return withTransaction(pool, async (c) => {
    const [[r]] = await c.execute(
      "SELECT status,external_id FROM hostinger_social_publish_jobs WHERE id=? FOR UPDATE",
      [j.id],
    );
    if (!r || r.status !== (hand ? "sending" : j.status) || r.external_id !== j.external_id)
      return { problem: "Facebook accepted the action but CRM changed. Review both." };
    if (hand) {
      await c.execute(
        "UPDATE hostinger_social_publish_jobs SET status='pending',external_id=?,claimed_at=NULL WHERE id=?",
        [result.id, j.id],
      );
      await c.execute(
        "INSERT INTO hostinger_social_publish_log(id,task_id,platform,attempt,outcome,detail) VALUES(UUID(),?,'facebook',?,'scheduled','Scheduled by Facebook')",
        [d.id, Number(j.attempts) + 1],
      );
    } else if (remove) {
      await c.execute(
        "UPDATE hostinger_social_publish_jobs SET status='cancelled',external_id=NULL,url=NULL WHERE id=?",
        [j.id],
      );
      await c.execute(
        "DELETE FROM hostinger_social_publications WHERE task_id=? AND platform='facebook'",
        [d.id],
      );
      await c.execute(
        "UPDATE hostinger_social_tasks SET status=CASE WHEN EXISTS(SELECT 1 FROM hostinger_social_publications WHERE task_id=? AND status='published') THEN 'published' WHEN EXISTS(SELECT 1 FROM hostinger_social_publications WHERE task_id=? AND status='scheduled') THEN 'scheduled' ELSE 'approved' END WHERE id=?",
        [d.id, d.id, d.id],
      );
    } else {
      await c.execute("UPDATE hostinger_social_publish_jobs SET caption=? WHERE id=?", [
        d.message,
        j.id,
      ]);
      await c.execute(
        "UPDATE hostinger_social_publication_text SET caption=?,keywords='' WHERE platform='facebook' AND task_id=?",
        [d.message, d.id],
      );
      await c.execute("UPDATE hostinger_social_publish_options SET tags='[]' WHERE job_id=?", [
        j.id,
      ]);
    }
    await socialEvent(c, a, d.id, "fb_confirmed", d.action + " " + (result.id || j.external_id));
    return { ok: true };
  });
}
