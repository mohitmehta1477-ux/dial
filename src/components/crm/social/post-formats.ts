import type { SocialPublishing } from "@/lib/crm/social";

export interface PostFile {
  id: string;
  name: string;
  mime: string;
}
/** What a manager has picked for one platform. Anything that no longer fits the format is dropped by `postChoices`. */
export interface PostDraft {
 trial?:string; place?:string; peopleTags?:string; products?:string;
  collab?:string; feed?:string; coverSec?:string; audioName?:string; link?:string; descriptions?:Record<string,string>;
  manualAudio?: boolean;
  account?: string;
  category?: string;
  playlist?: string;
  kids?: boolean;
  format: string;
  fileId: string;
  extraIds: string[];
  thumbId: string;
  title: string;
  visibility: string;
  caption: string;
  tags: string;
  later: boolean;
  runAt: string;
}
export const EMPTY_DRAFT: PostDraft = {
  format: "",
  fileId: "",
  extraIds: [],
  thumbId: "",
  title: "",
  visibility: "public",
  caption: "",
  tags: "",
  later: false,
  runAt: "",
};

export const ALL_PLATFORMS = ["youtube", "facebook", "instagram"];

/** Where one platform stands for a new post: its connection line, and the reason it cannot be sent to right now, if any. */
export function platformState(
  data: SocialPublishing,
  platform: string,
): { status: string; blocked: string | null } {
  const account = data.accounts.find((item) => item.platform === platform);
  const connected = account?.connected ?? data.platforms.includes(platform);
  const status = !connected
    ? "Not connected"
    : account?.needsReconnect
      ? `Connected${account.name ? ` · ${account.name}` : ""} · needs Reconnect`
      : `Connected${account?.name ? ` · ${account.name}` : ""}`;
  if (
    data.jobs.some(
      (job) =>
        job.platform === platform && ((job.status==="pending"&&!!job.externalId)||!["pending", "failed", "cancelled"].includes(job.status)),
    )
  )
    return { status, blocked: "This platform already has a post for this task." };
  if (!connected)
    return {
      status,
      blocked:
        "This account is not connected. The Super Admin connects it in Social Media → API settings.",
    };
  if (!data.enabled)
    return {
      status,
      blocked:
        "Automatic publishing is switched off. The Super Admin switches it on in Social Media → API settings.",
    };
  return { status, blocked: null };
}

/** Hashtags as typed ("#a, b") turned into clean tags. */
export function tagList(text: string) {
  const unique = new Map<string, string>();
  for (const item of text.split(/[,，;\n#]+/u)) {
    const tag = item.trim().replace(/\s+/gu, " ");
    if (tag && !unique.has(tag.toLowerCase())) unique.set(tag.toLowerCase(), tag);
  }
  return Array.from(unique.values());
}

export function publicCaption(caption: string, tags: string[]) {
  const seen = new Set(
    Array.from(caption.matchAll(/#[\p{L}\p{M}\p{N}_]+/gu), (m) => m[0].toLowerCase()),
  );
  const extra: string[] = [];
  for (const tag of tags) {
    const word = "#" + tag.replace(/[^\p{L}\p{M}\p{N}_]/gu, "");
    if (word.length > 1 && !seen.has(word.toLowerCase())) extra.push(word);
    seen.add(word.toLowerCase());
  }
  return [caption.trim(), extra.join(" ")].filter(Boolean).join("\n\n");
}

export function postProblem(name: string, draft: PostDraft, c: ReturnType<typeof postChoices>) {
  if (!c.ready)
    return c.many && c.fileId
      ? "Select at least one more file for this carousel."
      : "Choose a file that matches the selected format.";
  if (
    draft.later &&
    (!Number.isFinite(Date.parse(draft.runAt)) || Date.parse(draft.runAt) <= Date.now())
  )
    return "Select a future date and time on this device.";
  if (c.format === "story") return "";
  if (c.format === "text" && !draft.caption.trim()) return "Enter the post text.";
  const tags = tagList(draft.tags);
  if (tags.length > 30 || tags.some((t) => t.length > 60) || tags.join(",").length > 480)
    return "Use up to 30 tags, 60 characters each and 480 in total. Separate keywords with commas.";
  if (publicCaption(draft.caption, tags).length > 2200)
    return "Shorten the caption and hashtags to 2,200 characters combined.";
  if (name === "youtube" && /[<>]/.test(draft.title + draft.caption))
    return "Remove angle brackets from the YouTube title and description.";
  if (
    name === "youtube" &&
    tags.join(",").length + 2 * tags.filter((t) => t.includes(" ")).length > 500
  )
    return "Shorten the YouTube keywords.";
  return "";
}

const VIDEO = "video/mp4";
const MANY = ["multi_image", "carousel"];

/** The files, thumbnail and fields one platform's chosen format allows, with the draft's picks narrowed to them. */
export function postChoices(
  data: SocialPublishing,
  files: PostFile[],
  platform: string,
  draft: PostDraft,
) {
  const formats = data.formats[platform] ?? [];
  const format = formats.includes(draft.format) ? draft.format : (formats[0] ?? "");
  const accepted = data.media[platform] ?? [];
  const many = MANY.includes(format);
  const mainTypes =
    format === "story"
      ? accepted
      : format === "text"
        ? []
        : many
          ? (data.carousel[platform] ?? [])
          : ["video", "short", "reel"].includes(format)
            ? [VIDEO]
            : accepted.filter((mime) => mime.startsWith("image/"));
  const mainChoices = files.filter((file) => mainTypes.includes(file.mime));
  const fileId = mainChoices.some((file) => file.id === draft.fileId)
    ? draft.fileId
    : (mainChoices.at(-1)?.id ?? "");
  const extraChoices =
    many && fileId
      ? files.filter((file) => file.id !== fileId && mainTypes.includes(file.mime))
      : [];
  const extraIds = draft.extraIds
    .filter((id) => extraChoices.some((file) => file.id === id))
    .slice(0, 9);
  // A thumbnail (cover) goes with a single video; a Facebook Reel takes none.
  const thumbTypes =
    ["video", "short", "reel"].includes(format) && !(platform === "facebook" && format === "reel")
      ? (data.thumbnails[platform] ?? [])
      : [];
  const thumbChoices = fileId ? files.filter((file) => thumbTypes.includes(file.mime)) : [];
  const thumbId = thumbChoices.some((file) => file.id === draft.thumbId) ? draft.thumbId : "";
  const ready =
    format === "text" ? true : many ? Boolean(fileId) && extraIds.length > 0 : Boolean(fileId);
  return {
    formats,
    format,
    mainTypes,
    mainChoices,
    fileId,
    extraChoices,
    extraIds,
    thumbChoices,
    thumbId,
    many,
    ready,
  };
}
