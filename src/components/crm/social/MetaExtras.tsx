import type { PostDraft } from "./post-formats";
import { Input } from "@/components/ui/input";
export function MetaExtras({
  platform,
  format,
  draft: d,
  change,
}: {
  platform: string;
  format: string;
  draft: PostDraft;
  change: (v: Partial<PostDraft>) => void;
}) {
  const ig = platform === "instagram",
    story = format === "story",
    reel = format === "reel";
  if (
    d.manualAudio ||
    !(ig ? ["image", "story", "reel"] : platform === "facebook" ? ["text"] : []).includes(format)
  )
    return null;
  return (
    <details className="min-w-0 rounded-xl border p-3 text-sm">
      <summary className="cursor-pointer font-semibold">
        {story
          ? "Story mentions"
          : ig
            ? reel
              ? "Trial Reel, location & tags"
              : "Location, people & products"
            : "Check in at a place"}
      </summary>
      <div className="mt-3 grid gap-3">
        {reel && (
          <label>
            Trial Reel
            <select
              className="w-full rounded border bg-background p-2"
              value={d.trial || ""}
              onChange={(e) => change({ trial: e.target.value, feed: "", collab: "" })}
            >
              <option value="">Off · regular Reel</option>
              <option value="MANUAL">Trial · share later in Instagram</option>
              <option value="SS_PERFORMANCE">
                Trial · let Instagram share if it performs well
              </option>
            </select>
          </label>
        )}
        {!story && (
          <label>
            Location Page ID
            <Input
              inputMode="numeric"
              placeholder="Numeric ID of a Page with a location"
              value={d.place || ""}
              onChange={(e) => change({ place: e.target.value })}
            />
          </label>
        )}
        {ig && (
          <label>
            {story ? "Mention public accounts" : "Tag public accounts"}
            <Input
              placeholder="@studio, @architect"
              value={d.peopleTags || ""}
              onChange={(e) => change({ peopleTags: e.target.value })}
            />
            {!reel && (
              <span className="text-xs">
                For precise placement use @studio:30:60 (30% from left, 60% from top).
              </span>
            )}
          </label>
        )}
        {ig && !story && (
          <label>
            Catalogue product IDs
            <Input
              placeholder="Up to 5 IDs separated by commas"
              value={d.products || ""}
              onChange={(e) => change({ products: e.target.value })}
            />
            <span className="text-xs">
              Requires an eligible shop and product tagging permission.
            </span>
          </label>
        )}
      </div>
    </details>
  );
}
