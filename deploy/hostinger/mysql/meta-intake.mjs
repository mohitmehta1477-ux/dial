import { randomUUID } from "node:crypto";
import { leadFromFields } from "./ads-rules.mjs";
export const numeric = (s) => typeof s === "string" && /^\d{1,80}$/.test(s);
export const routes = (env) =>
  (env.META_LEAD_FORMS || "")
    .split(",")
    .map((x) => x.trim().split(":"))
    .filter((x) => x.length === 3 && x.every(numeric));
export function routeFor(env, page, form) {
  const matches = routes(env).filter(([p, f]) => p === page && f === form);
  return matches.length === 1 ? matches[0][2] : null;
}
export async function enqueue(db, page, form, id, env) {
  const account = routeFor(env, page, form);
  const ids = [...new Set((Array.isArray(id) ? id : [id]).filter(numeric))];
  if (!account || !ids.length) return false;
  for (let offset = 0; offset < ids.length; offset += 100) {
    const chunk = ids.slice(offset, offset + 100);
    await db.execute(
      "INSERT INTO ihe_meta_jobs(id,kind,meta_id,page_id,form_id,account_id,due_at,created_at,updated_at) VALUES " +
        chunk
          .map(() => "(?,'lead',?,?,?,?,UTC_TIMESTAMP(6),UTC_TIMESTAMP(6),UTC_TIMESTAMP(6))")
          .join(",") +
        " ON DUPLICATE KEY UPDATE id=id",
      chunk.flatMap((value) => [randomUUID(), value, page, form, account]),
    );
  }
  return true;
}
export function indianPhone(raw) {
  const n = String(raw ?? "")
    .replace(/[\s()+.-]/g, "")
    .replace(/^(?:0091|91|0)(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(n) ? "91" + n : "";
}
const key = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
const number = (s, max) => {
  const v = s.replace(/[,₹\s]/g, "");
  return /^\d+(\.\d{1,2})?$/.test(v) && Number(v) <= max ? Number(v) : null;
};
export function mapped(raw, env) {
  const fields = Array.isArray(raw.field_data) ? raw.field_data : [];
  const base = leadFromFields(fields);
  const answers = new Map(
    fields.map((x) => [
      key(x.name),
      String(x.values?.[0] ?? "")
        .trim()
        .slice(0, 500),
    ]),
  );
  const get = (...keys) => keys.map((k) => answers.get(k)).find(Boolean) || "";
  const type = get("space_type", "property_type").toLowerCase();
  const segment =
    type === "residential" ? "Residential" : type === "commercial" ? "Commercial" : null;
  const consent = fields.filter(
    (x) => key(x.name) === key(env.META_CONSENT_FIELD || "whatsapp_opt_in"),
  );
  const opt =
    consent.length === 1 &&
    consent[0].values?.length === 1 &&
    /^(yes|true|1)$/i.test(String(consent[0].values[0]).trim());
  const ad = String(raw.ad_name || "").slice(0, 300);
  const phone = indianPhone(base.phone);
  return {
    opt,
    segment,
    ad,
    timeline: get("timeline", "project_timeline"),
    person: {
      ...base,
      phone: phone ? "+" + phone : base.phone.slice(0, 40),
      email: base.email.slice(0, 191),
      city: (base.city || get("location")).slice(0, 150),
      notes: [ad && "Ad: " + ad, base.notes].filter(Boolean).join("\n").slice(0, 3000),
    },
    extra: {
      ...(segment ? { property_type: segment } : {}),
      budget: number(get("budget"), 1e12),
      area_sqft: number(get("sq_ft", "sqft", "area_sqft", "square_feet"), 1e9),
    },
  };
}
export async function alertAdmins(c, id, reason) {
  await c.execute(
    "INSERT INTO notifications(id,user_id,title,body,link,is_read) SELECT UUID(),p.id,'Meta automation needs attention',?,'/social-media',0 FROM profiles p WHERE p.is_active=1 AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=p.id AND r.role='super_admin')",
    ["Ad accounts · " + reason + " · " + id.slice(0, 8)],
  );
}
export async function acceptChanges(pool, body, env) {
  let pending = false;
  for (const entry of body.entry ?? []) {
    if (body.object === "page")
      for (const { field, value: v } of entry.changes ?? []) {
        if (field !== "leadgen" || !v || !routeFor(env, entry.id, v.form_id)) continue;
        if ((v.page_id && v.page_id !== entry.id) || !numeric(v.leadgen_id))
          throw Error("invalid-lead");
        pending = (await enqueue(pool, entry.id, v.form_id, v.leadgen_id, env)) || pending;
      }
    if (body.object === "whatsapp_business_account" && env.META_LEAD_FORMS)
      for (const { value: v } of entry.changes ?? []) {
        if (!env.WHATSAPP_PHONE_ID || v?.metadata?.phone_number_id !== env.WHATSAPP_PHONE_ID)
          continue;
        for (const m of v.messages ?? []) {
          const phone = indianPhone(m.from);
          if (
            phone &&
            /^(stop|unsubscribe|opt out|cancel|बंद)$/i.test(
              String(m.text?.body ?? m.button?.text ?? "").trim(),
            )
          )
            await pool.execute(
              "INSERT INTO ihe_meta_stop(phone,stopped_at) VALUES(?,UTC_TIMESTAMP(6)) ON DUPLICATE KEY UPDATE stopped_at=UTC_TIMESTAMP(6)",
              [phone],
            );
        }
        for (const s of v.statuses ?? []) {
          if (!s.id || !["failed", "delivered", "read"].includes(s.status)) continue;
          const [r] = await pool.execute(
            "UPDATE ihe_meta_jobs SET state=?,reason=?,updated_at=UTC_TIMESTAMP(6) WHERE kind='greeting' AND receipt=? AND state='accepted'",
            [
              s.status === "failed" ? "review" : "delivered",
              s.status === "failed" ? "delivery-failed" : null,
              s.id,
            ],
          );
          if (r.affectedRows && s.status === "failed")
            await alertAdmins(pool, s.id, "delivery-failed");
        }
      }
  }
  return pending;
}
