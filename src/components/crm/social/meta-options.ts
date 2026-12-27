import type { MetaOptions } from "@/lib/crm/social";
import type { PostDraft, postChoices } from "./post-formats";
export type Choice = ReturnType<typeof postChoices>;
export function metaOptions(platform: string, d: PostDraft, c: Choice) {
  const meta: MetaOptions = {};
  const error = (problem: string) => ({ meta, problem });
  const ig = platform === "instagram",
    reel = c.format === "reel";
  if (
    !d.manualAudio &&
    (ig
      ? ["image", "story", "reel"].includes(c.format)
      : platform === "facebook" && c.format === "text")
  ) {
    const ids = (v: string) =>
      v
        .trim()
        .split(/[,\s]+/)
        .filter(Boolean);
    const valid = (v: string) => /^[1-9]\d{0,39}$/.test(v);
    if (c.format !== "story" && d.place?.trim()) {
      if (!valid(d.place.trim())) return error("Use the numeric Page ID for the location.");
      meta.place = d.place.trim();
    }
    if (ig && reel && d.trial) {
      if (d.collab?.trim() || d.feed)
        return error("For Trial Reels clear collaborators and select Instagram default for Feed.");
      meta.trial = d.trial;
    }
    if (ig && c.format !== "story" && d.products?.trim()) {
      const products = ids(d.products);
      if (
        !products.length ||
        products.length > 5 ||
        !products.every(valid) ||
        new Set(products).size !== products.length
      )
        return error("Use up to 5 different numeric product IDs.");
      meta.products = products;
    }
    if (ig && d.peopleTags?.trim()) {
      const people = ids(d.peopleTags.toLowerCase());
      if (!people.length || people.length > 10) return error("Tag 1 to 10 public accounts.");
      meta.people = [];
      for (const [i, item] of people.entries()) {
        const [raw, x, y, ...more] = item.split(":");
        const username = raw?.replace(/^@/, "") || "";
        if (
          !/^[a-z0-9_.]{1,30}$/.test(username) ||
          username.endsWith(".") ||
          username.includes("..") ||
          meta.people.some((t) => t.username === username)
        )
          return error("Use different valid public usernames.");
        if (
          more.length ||
          (x !== undefined &&
            (reel || ![x, y].every((v) => v && /^\d{1,3}$/.test(v) && Number(v) <= 100)))
        )
          return error(
            "Use name:x:y with whole percentages from 0 to 100, or just a username for Reels.",
          );
        meta.people.push(
          reel
            ? { username }
            : {
                username,
                x: x === undefined ? 0.5 : Number(x) / 100,
                y: y === undefined ? (i + 1) / (people.length + 1) : Number(y) / 100,
              },
        );
      }
    }
  }
  if (
    platform === "instagram" &&
    !d.manualAudio &&
    ["image", "carousel", "reel"].includes(c.format)
  ) {
    const names = [
      ...new Set(
        (d.collab || "")
          .toLowerCase()
          .split(/[,\s]+/)
          .filter(Boolean)
          .map((x) => x.replace(/^@/, "")),
      ),
    ];
    if (
      names.length > 3 ||
      names.some((x) => !/^[a-z0-9_.]{1,30}$/.test(x) || x.endsWith(".") || x.includes(".."))
    )
      return error("Enter up to 3 Instagram usernames separated by commas.");
    if (names.length) meta.collaborators = names;
    if (c.format === "reel") {
      if (d.feed) meta.shareToFeed = d.feed === "yes";
      if (d.audioName?.trim()) meta.audioName = d.audioName.trim();
      if (!c.thumbId && d.coverSec?.trim()) {
        const ms = Math.round(Number(d.coverSec) * 1000);
        if (!/^\d+(\.\d{1,3})?$/.test(d.coverSec) || ms > 86400000)
          return error("Choose a non-negative cover time in seconds with up to 3 decimal places.");
        meta.offsetMs = ms;
      }
    }
  }
  if (platform === "facebook" && c.format === "text" && d.link?.trim()) {
    try {
      const url = new URL(d.link.trim());
      if (url.protocol !== "https:" || url.username || url.password || url.href.length > 1800)
        throw Error();
      meta.link = url.href;
    } catch {
      return error("Enter a valid HTTPS website link without login details.");
    }
  }
  if (
    ["instagram", "facebook"].includes(platform) &&
    !d.manualAudio &&
    ["image", "multi_image", "carousel"].includes(c.format)
  ) {
    const alt = [c.fileId, ...c.extraIds].map((id) => d.descriptions?.[id]?.trim() || "");
    if (alt.some(Boolean)) meta.alt = alt;
  }
  return error("");
}
