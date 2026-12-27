import { randomUUID } from "node:crypto";
import { z } from "zod";
import { withTransaction } from "./transaction.mjs";
import {
  socialEvent,
  socialNotify,
  socialPermissions,
  socialScope,
  socialTask,
} from "./social.mjs";
import { adCampaignOf } from "./ads-task.mjs";
import { adsAccount } from "./ads-connect.mjs";
import { canRenameAd, canReopenAd } from "./ads-rules.mjs";
import { AdsError, metaRename } from "./ads-platforms.mjs";

const action = z.discriminatedUnion("op", [
  z
    .object({ op: z.literal("reopen"), taskId: z.string().uuid(), confirm: z.literal(true) })
    .strict(),
  z
    .object({
      op: z.literal("rename"),
      taskId: z.string().uuid(),
      outside: z.boolean(),
      previous: z.string().max(500),
      name: z.string().trim().min(3).max(120),
      confirm: z.literal(true),
    })
    .strict(),
]);

export async function editAd(pool, token, input, f) {
  const d = action.parse(input);
  if (d.op === "reopen")
    return withTransaction(pool, async (c) => {
      const a = await socialScope(c, token);
      const task = await socialTask(c, a, d.taskId, true);
      const row = await adCampaignOf(c, d.taskId, true);
      if (!canReopenAd(socialPermissions(a, task), task, row)) throw new Error("ads-edit-refused");
      await c.execute(
        "UPDATE hostinger_social_tasks SET status='in_progress',approved_at=NULL,submitted_at=NULL,quality=NULL WHERE id=?",
        [task.id],
      );
      await c.execute(
        "UPDATE hostinger_ads_campaigns SET status='draft',last_error=NULL,last_error_detail=NULL WHERE id=?",
        [row.id],
      );
      await c.execute(
        "INSERT INTO hostinger_social_time_entries (id,task_id,user_id,started_at) VALUES (?,?,?,UTC_TIMESTAMP(6))",
        [randomUUID(), task.id, a.id],
      );
      await socialEvent(c, a, task.id, "ad_reopened", "Approval cleared for editing");
      if (task.manager_id !== a.id)
        await socialNotify(c, task.manager_id, "Campaign returned to draft", task.title);
      return { ok: true };
    });

  const a = await socialScope(pool, token);
  if (d.outside && !a.head) throw new Error("permission-denied");
  const task = d.outside ? null : await socialTask(pool, a, d.taskId);
  const row = d.outside
    ? (
        await pool.execute("SELECT * FROM hostinger_ads_external_campaigns WHERE id=?", [d.taskId])
      )[0][0]
    : await adCampaignOf(pool, d.taskId);
  if (!canRenameAd(row, d.outside, task ? socialPermissions(a, task) : a, task))
    throw new Error("permission-denied");
  if (row.name !== d.previous)
    throw new AdsError("refused", "Campaign name changed. Refresh and try again.");
  const live = d.outside
    ? { accountId: row.account_id, campaignId: row.external_id }
    : JSON.parse(row.external);
  if (!live?.accountId || !live.campaignId) throw new Error("ads-account-missing");
  const account = await adsAccount(pool, "meta", f, live.accountId);
  if (!account || account.accountId !== live.accountId) throw new Error("ads-account-missing");
  // Do not replay a platform write if MySQL retries the local transaction.
  await metaRename(f, account, live.campaignId, d.previous, d.name);
  return withTransaction(pool, async (c) => {
    const sql = d.outside
      ? "UPDATE hostinger_ads_external_campaigns SET name=? WHERE id=? AND name=?"
      : "UPDATE hostinger_ads_campaigns SET name=?,details=JSON_SET(details,'$.name',?) WHERE id=? AND name=?";
    const [result] = await c.execute(sql, [
      d.name,
      ...(d.outside ? [] : [d.name]),
      row.id,
      d.previous,
    ]);
    if (!result.affectedRows)
      throw new AdsError(
        "refused",
        "Meta accepted the edit. Refresh and verify the campaign name.",
      );
    await c.execute(
      "INSERT INTO audit_logs(id,actor_id,entity_type,entity_id,action,field_name,new_value) VALUES(UUID(),?,'ad_campaign',?,'update','name',?)",
      [a.id, row.id, d.name],
    );
    if (task) await socialEvent(c, a, task.id, "ad_renamed", d.name);
    return { ok: true };
  });
}
