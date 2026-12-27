import { createHash, randomUUID } from "node:crypto";
import { indianPhone } from "./meta-intake.mjs";
import { enquiryOwner } from "./public-enquiry.mjs";
import { socialNotify } from "./social.mjs";
import { socialDepartment } from "./social-access.mjs";
import { GRAPH, platformCall, metaCategory } from "./social-platforms.mjs";
import { decryptCredentials } from "./social-credentials.mjs";
import { withTransaction } from "./transaction.mjs";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const clean = (s) =>
  String(s || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();
export function matches(text, words) {
  const input = " " + clean(text) + " ";
  return (
    !/(?:^| )(stop|unsubscribe|cancel|no|not|nahi|नहीं) /.test(input) &&
    words.some((w) => clean(w) && input.includes(" " + clean(w) + " "))
  );
}
export function contact(text) {
  const m = /^CALL ME\s*\|\s*([^|\n]{2,80})\|\s*([^|\n]{10,20})\|\s*([^|\n]{2,80})$/iu.exec(
    text.trim(),
  );
  if (!m || !m[1].trim() || !m[3].trim() || !indianPhone(m[2])) return null;
  return { phone: indianPhone(m[2]).slice(-10), name: m[1].trim(), city: m[3].trim() };
}
export async function capture(c, network, destination, peer, text, env) {
  if (
    !["instagram", "facebook"].includes(network) ||
    !String(env.META_DM_LEAD_ACCOUNTS || "")
      .split(",")
      .map((x) => x.trim())
      .includes(destination)
  )
    return;
  const person = contact(text);
  if (!person) return;
  const ref = hash([network, destination, peer, person.phone].join(":"));
  const id = randomUUID();
  const [insert] = await c.execute(
    "INSERT IGNORE INTO ihe_growth_log(kind,ref,detail) VALUES (?,?,?)",
    ["lead-" + network, ref, id],
  );
  if (!insert.affectedRows) {
    const [[lead]] = await c.execute(
      `SELECT l.id,l.lead_code,l.assigned_to FROM ihe_growth_log g
       JOIN leads l ON l.id=g.detail JOIN profiles p ON p.id=l.assigned_to AND p.is_active=1
       WHERE g.kind=? AND g.ref=? AND g.stamp<=TIMESTAMPADD(MINUTE,-30,NOW())`,
      ["lead-" + network, ref],
    );
    if (!lead) return;
    const [claim] = await c.execute(
      `INSERT IGNORE INTO ihe_growth_log(kind,ref,detail)
       VALUES('callback-repeat',CONCAT(?,DATE(TIMESTAMPADD(MINUTE,330,UTC_TIMESTAMP()))),?)`,
      [ref, lead.id],
    );
    if (claim.affectedRows)
      await c.execute(
        "INSERT INTO notifications(id,user_id,title,body,link,is_read) VALUES(UUID(),?,?,?,'/leads',0)",
        [lead.assigned_to, "Repeat callback requested", network + " · " + lead.lead_code],
      );
    return;
  }
  const owner = await enquiryOwner(c, person.phone, null);
  if (!owner) {
    await c.execute("DELETE FROM ihe_growth_log WHERE kind=? AND ref=?", ["lead-" + network, ref]);
    const team = await socialDepartment(c);
    if (team?.head_id)
      await socialNotify(
        c,
        team.head_id,
        "DM lead needs assignment",
        "No sales owner available. Review the team inbox.",
      );
    return;
  }
  await c.execute(
    "INSERT INTO leads(id,lead_code,user_id,assigned_to,name,phone,city,project_type,status,source,notes,next_follow_up) VALUES (?,?,?,?,?,?,?,'other','follow_up',?,?,UTC_TIMESTAMP())",
    [
      id,
      "IHE-" + id.slice(0, 8).toUpperCase(),
      owner,
      owner,
      person.name,
      person.phone,
      person.city,
      network + " DM",
      "Requested callback via private message",
    ],
  );
  await c.execute(
    "INSERT INTO audit_logs(id,actor_id,entity_type,entity_id,entity_label,action) VALUES(UUID(),NULL,'lead',?,?,'dm_lead')",
    [id, person.name],
  );
  await c.execute(
    "INSERT INTO notifications(id,user_id,title,body,link,is_read) VALUES(UUID(),?,?,?,'/leads',0)",
    [owner, "Callback requested", network + " · " + person.name],
  );
}
export function commentEvent(network, entry, change) {
  const v = change.value,
    ig = network === "instagram";
  if (
    !v ||
    (ig
      ? change.field !== "comments"
      : network !== "facebook" ||
        change.field !== "feed" ||
        v.item !== "comment" ||
        v.verb !== "add")
  )
    return null;
  const post = ig ? v.media?.id : v.post_id,
    comment = ig ? v.id : v.comment_id;
  const text = ig ? v.text : v.message;
  if (
    ![post, comment, entry.id, v.from?.id].every(
      (id) => typeof id === "string" && /^\d{1,40}(_\d{1,40})?$/.test(id),
    ) ||
    v.from.id === entry.id ||
    !text ||
    (!ig && v.parent_id && v.parent_id !== post) ||
    (ig && v.parent_id)
  )
    return null;
  return { post, comment, text };
}
export async function collect(pool, body, network, env) {
  if (env.META_COMMENT_AUTOMATION !== "on") return;
  for (const entry of body.entry ?? [])
    for (const change of entry.changes ?? []) {
      const ev = commentEvent(network, entry, change);
      if (!ev) continue;
      const [[j]] = await pool.execute(
        "SELECT j.id,s.settings FROM hostinger_social_publish_jobs j JOIN ihe_post_settings s ON s.job_id=j.id WHERE j.platform=? AND j.external_id=? AND j.status='published' LIMIT 1",
        [network, ev.post],
      );
      if (!j) continue;
      const config = JSON.parse(j.settings);
      if (config.account !== entry.id || !config.rule || !matches(ev.text, config.rule.words))
        continue;
      const ref = hash([network, entry.id, ev.comment].join(":"));
      const [r] = await pool.execute(
        "INSERT IGNORE INTO ihe_growth_log(kind,ref,detail) VALUES ('comment',?,?)",
        [ref, JSON.stringify({ job: j.id, comment: ev.comment, rule: config.rule.id })],
      );
      if (r.affectedRows) {
        const team = await socialDepartment(pool);
        if (team?.head_id)
          await socialNotify(
            pool,
            team.head_id,
            "New " + network + " enquiry",
            "Review the matching comment in Content & Publishing.",
          );
      }
    }
}
export async function sendPrivate(pool, f, platform, account, comment, text, token) {
  const ref = hash([platform, account, comment].join(":"));
  const [r] = await pool.execute(
    "INSERT IGNORE INTO ihe_growth_log(kind,ref,detail) VALUES ('private',?,'Check delivery before contacting again')",
    [ref],
  );
  if (!r.affectedRows)
    return { problem: "Already attempted. Check the platform before contacting again." };
  const body = await platformCall(
    f,
    GRAPH + "/" + encodeURIComponent(account) + "/messages",
    {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({ recipient: { comment_id: comment }, message: { text } }),
    },
    metaCategory,
    true,
  );
  if (!body.message_id) return { problem: "Delivery uncertain. Check the platform." };
  await pool.execute("UPDATE ihe_growth_log SET detail='Accepted' WHERE kind='private' AND ref=?", [
    ref,
  ]);
  return { ok: true };
}
export async function dispatch(pool, f) {
  if (process.env.META_COMMENT_AUTOMATION !== "on") return;
  const [rows] = await pool.execute(
    "SELECT ref,detail FROM ihe_growth_log WHERE kind='comment' AND detail LIKE '{%' AND stamp>=UTC_TIMESTAMP()-INTERVAL 1 DAY ORDER BY stamp LIMIT 10",
  );
  for (const row of rows) {
    const [lock] = await pool.execute(
      "UPDATE ihe_growth_log SET detail='Check delivery' WHERE kind='comment' AND ref=? AND detail=?",
      [row.ref, row.detail],
    );
    if (!lock.affectedRows) continue;
    let status = "Skipped · rule changed";
    try {
      const item = JSON.parse(row.detail);
      const [[job]] = await pool.execute(
        "SELECT j.platform,j.created_by,s.settings FROM hostinger_social_publish_jobs j JOIN ihe_post_settings s ON s.job_id=j.id WHERE j.id=? AND j.status='published'",
        [item.job],
      );
      if (job) {
        const cfg = JSON.parse(job.settings);
        if (cfg.rule?.id === item.rule) {
          const [[channel]] = await pool.execute(
            "SELECT encrypted_credentials FROM hostinger_social_accounts WHERE platform=? AND account_id=? UNION ALL SELECT encrypted_credentials FROM ihe_channels WHERE platform=? AND account_id=?",
            [job.platform, cfg.account, job.platform, cfg.account],
          );
          const token = decryptCredentials(channel.encrypted_credentials).accessToken;
          const result = await sendPrivate(
            pool,
            f,
            job.platform,
            cfg.account,
            item.comment,
            cfg.rule.text,
            token,
          );
          status = result.ok ? "Accepted" : result.problem;
        }
      }
    } catch {
      status = "Check private reply in Meta";
    }
    await pool.execute("UPDATE ihe_growth_log SET detail=? WHERE kind='comment' AND ref=?", [
      status,
      row.ref,
    ]);
    if (status.startsWith("Check")) {
      const team = await socialDepartment(pool);
      if (team?.head_id)
        await socialNotify(pool, team.head_id, "Private reply needs review", status);
    }
  }
}
