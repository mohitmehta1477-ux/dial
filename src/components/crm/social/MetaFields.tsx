import { useRef } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { socialFileUrl } from "./shared";
import type { PostFile, PostDraft } from "./post-formats";
import type { Choice } from "./meta-options";
export function MetaFields({
  platform,
  draft: d,
  c,
  files,
  onChange: update,
}: {
  platform: string;
  draft: PostDraft;
  c: Choice;
  files: PostFile[];
  onChange: (v: Partial<PostDraft>) => void;
}) {
  const player = useRef<HTMLVideoElement>(null);
  const ig = platform === "instagram";
  if (platform === "facebook" && c.format === "text")
    return (
      <label className="grid gap-1 text-sm">
        Website link (optional)
        <Input
          type="url"
          maxLength={1800}
          placeholder="https://example.com"
          value={d.link || ""}
          onChange={(e) => update({ link: e.target.value })}
        />
      </label>
    );
  if (
    d.manualAudio ||
    !(
      ig ? ["image", "carousel", "reel"] : platform === "facebook" ? ["image", "multi_image"] : []
    ).includes(c.format)
  )
    return null;
  const ids = [c.fileId, ...c.extraIds].filter(Boolean);
  function move(i: number, j: number) {
    const next = ids.slice();
    next.splice(j, 0, ...next.splice(i, 1));
    update({ fileId: next[0] || "", extraIds: next.slice(1) });
  }
  return (
    <details className="min-w-0 rounded-xl border p-3 text-sm">
      <summary className="cursor-pointer font-semibold">
        {ig ? "Collaboration · " : ""}
        {c.format === "reel" ? "Reel cover & distribution" : "Media order & accessibility"}
      </summary>
      <div className="mt-3 grid min-w-0 gap-3">
        {ig && (
          <div>
            <label>
              Invite collaborators
              <Input
                placeholder="@designer, @studio"
                value={d.collab || ""}
                onChange={(e) => update({ collab: e.target.value })}
              />
            </label>
            <p className="text-xs text-muted-foreground">
              Up to 3 usernames. Invitations go out at publication and require acceptance.
            </p>
          </div>
        )}
        {c.format === "reel" ? (
          <>
            <label>
              Share Reel to Feed
              <select
                className="block w-full rounded-md border bg-background p-2"
                value={d.feed || ""}
                onChange={(e) => update({ feed: e.target.value })}
              >
                <option value="">Instagram default</option>
                <option value="yes">Feed and Reels</option>
                <option value="no">Reels only</option>
              </select>
            </label>
            <label>
              Original audio name (optional)
              <Input
                maxLength={60}
                value={d.audioName || ""}
                onChange={(e) => update({ audioName: e.target.value })}
              />
            </label>
            {c.thumbId ? (
              <p>Selected cover image overrides the video frame.</p>
            ) : (
              c.fileId && (
                <div className="grid gap-2">
                  <video
                    controls
                    playsInline
                    className="max-h-56 w-full rounded-lg bg-black"
                    ref={player}
                    key={c.fileId}
                    preload="none"
                    src={socialFileUrl(c.fileId)}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() =>
                      update({ coverSec: (player.current?.currentTime ?? 0).toFixed(3) })
                    }
                  >
                    Use current frame
                  </Button>
                  <label>
                    Cover time in seconds
                    <Input
                      inputMode="decimal"
                      placeholder="Instagram default"
                      value={d.coverSec || ""}
                      onChange={(e) => update({ coverSec: e.target.value })}
                    />
                  </label>
                </div>
              )
            )}
          </>
        ) : (
          ids.map((id, i) => {
            const f = files.find((x) => x.id === id);
            return (
              <div key={id} className="grid min-w-0 gap-1 border-t pt-2">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">
                    {i + 1}. {f?.name}
                  </span>
                  {ids.length > 1 &&
                    [-1, 1].map((delta) => (
                      <Button
                        key={delta}
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={!ids[i + delta]}
                        aria-label={`Move item ${i + 1} ${delta < 0 ? "up" : "down"}`}
                        onClick={() => move(i, i + delta)}
                      >
                        {delta < 0 ? "↑" : "↓"}
                      </Button>
                    ))}
                </div>
                {f?.mime.startsWith("image/") && (
                  <label>
                    Alt text for photo {i + 1}
                    <Input
                      maxLength={500}
                      placeholder="Describe the photo for screen readers"
                      value={d.descriptions?.[id] || ""}
                      onChange={(e) =>
                        update({ descriptions: { ...d.descriptions, [id]: e.target.value } })
                      }
                    />
                  </label>
                )}
              </div>
            );
          })
        )}
      </div>
    </details>
  );
}
