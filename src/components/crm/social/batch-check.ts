import type { SocialQueueInput } from "@/lib/crm/social";
export function batchWarnings(batch: SocialQueueInput[]) {
  const warnings = new Set<string>();
  const slots = new Set<string>(),
    captions = new Set<string>();
  for (const row of batch) {
    const account = row.platform + "/" + (row.account || "default");
    const slot = account + "/" + Math.floor(Date.parse(row.runAt || "") / 60000);
    const caption = row.caption.trim().toLowerCase().replace(/\s+/g, " ");
    const key = account + "/" + caption;
    if (slots.has(slot))
      warnings.add(row.platform + " · Multiple posts on one account in the same minute.");
    if (caption && captions.has(key))
      warnings.add(row.platform + " · Repeated caption on one account.");
    slots.add(slot);
    captions.add(key);
  }
  return [...warnings];
}
