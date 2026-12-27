import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Mix } from "./audio.worker";

function useUrl(file?: File) {
  const [url, set] = useState("");
  useEffect(() => {
    if (!file) {
      set("");
      return;
    }
    const value = URL.createObjectURL(file);
    set(value);
    return () => URL.revokeObjectURL(value);
  }, [file]);
  return url;
}

export function MusicEditor({ attach }: { attach: (file: File) => void }) {
  const [files, setFiles] = useState<File[]>([]),
    [source, select] = useState<File>(),
    [track, choose] = useState<File>(),
    [output, result] = useState<File>();
  const [query, search] = useState(""),
    [start, trim] = useState(0),
    [length, cut] = useState(15),
    [original, voice] = useState(70),
    [music, level] = useState(40);
  const [error, warn] = useState(""),
    [progress, update] = useState<number | null>(null),
    [duration, time] = useState(0);
  const worker = useRef<Worker | null>(null),
    player = useRef<HTMLAudioElement>(null);
  const src = useUrl(track),
    out = useUrl(output);
  const image = source?.type.startsWith("image/");
  function stop() {
    worker.current?.terminate();
    worker.current = null;
    update(null);
  }
  useEffect(() => () => worker.current?.terminate(), []);
  function change() {
    result(undefined);
    warn("");
  }
  function render() {
    if (!source || !track) return;
    if (source.size > 100 * 1024 * 1024 || track.size > 25 * 1024 * 1024)
      return warn("Choose media up to 100 MB and audio up to 25 MB for local editing.");
    if (!(length > 0 && start >= 0 && start + length <= duration + 0.05))
      return warn("Select a section within the track.");
    player.current?.pause();
    change();
    update(0);
    function fail() {
      stop();
      warn("Cannot export this mix. Try a smaller JPG or MP4 and a playable MP3.");
    }
    try {
      const w = new Worker(new URL("./audio.worker.ts", import.meta.url), { type: "module" });
      worker.current = w;
      w.onerror = fail;
      w.onmessage = ({ data }: MessageEvent<Blob | number | null>) => {
        if (typeof data === "number") {
          update(data);
          return;
        }
        if (!data) {
          fail();
          return;
        }
        stop();
        result(
          new File([data], source.name.replace(/\.[^.]+$/, "").slice(0, 160) + "-mix.mp4", {
            type: "video/mp4",
          }),
        );
      };
      const mix: Mix = { source, track, start, length, music, original };
      w.postMessage(mix);
    } catch {
      fail();
    }
  }
  return (
    <details className="min-w-0 rounded-xl border bg-secondary/20 p-3 text-sm">
      <summary className="cursor-pointer font-semibold">Add music · Photo or video</summary>
      <fieldset disabled={progress !== null} onChange={change} className="mt-3 grid min-w-0 gap-3">
        <p>
          For original audio, use the regular uploader above. To mix music, choose a photo or clip
          and audio you have permission to use. Files stay on this device until you upload the mix.
        </p>
        <label>
          Photo or video
          <Input
            type="file"
            accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime"
            onChange={(e) => select(e.target.files?.[0])}
          />
        </label>
        <label>
          Music library · add one or more tracks
          <Input
            type="file"
            accept="audio/mpeg,audio/wav,audio/mp4,.mp3,.m4a,.wav"
            multiple
            onChange={(e) => {
              const next = Array.from(e.target.files ?? []);
              setFiles((old) => Array.from(new Set([...old, ...next])));
              if (next[0]) {
                choose(next[0]);
                trim(0);
                time(0);
              }
              search("");
              e.target.value = "";
            }}
          />
        </label>
        {files.length > 0 && (
          <>
            <Input
              placeholder="Search this session’s tracks"
              aria-label="Search music"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <div className="grid max-h-32 overflow-auto">
              {files.map(
                (f, i) =>
                  f.name.toLowerCase().includes(query.toLowerCase()) && (
                    <button
                      type="button"
                      key={i}
                      aria-pressed={track === f}
                      className="truncate rounded p-2 text-left aria-pressed:bg-primary aria-pressed:text-primary-foreground"
                      onClick={() => {
                        if (track !== f) {
                          choose(f);
                          trim(0);
                          time(0);
                          change();
                        }
                      }}
                    >
                      {f.name}
                    </button>
                  ),
              )}
            </div>
            {src && (
              <audio
                className="w-full"
                ref={player}
                key={src}
                src={src}
                controls
                preload="metadata"
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration;
                  time(d);
                  cut(Math.min(15, Math.floor(d * 100) / 100));
                }}
                onError={() => warn("This audio file cannot be played.")}
              />
            )}
            <div className="grid grid-cols-2 gap-2">
              <label>
                Start (seconds)
                <Input
                  type="number"
                  step="0.01"
                  min="0"
                  value={start}
                  onChange={(e) => trim(Number(e.target.value))}
                />
              </label>
              <label>
                {image ? "Reel" : "Music"} length (seconds)
                <Input
                  type="number"
                  step="0.01"
                  min="0.1"
                  value={length}
                  onChange={(e) => cut(Number(e.target.value))}
                />
              </label>
            </div>
            {!image && (
              <label>
                Original volume · {original}%
                <input
                  className="w-full"
                  type="range"
                  value={original}
                  onChange={(e) => voice(+e.target.value)}
                />
              </label>
            )}
            <label>
              Music volume · {music}%
              <input
                className="w-full"
                type="range"
                value={music}
                onChange={(e) => level(+e.target.value)}
              />
            </label>
            <p className="text-xs">
              {image
                ? "Photo becomes a vertical Reel."
                : "The clip keeps its length. Music starts at the beginning of the video."}{" "}
              The first export loads a 31 MB editor. Keep this window open.
            </p>
            <Button type="button" disabled={!source || !duration || !music} onClick={render}>
              Create MP4 preview
            </Button>
          </>
        )}
      </fieldset>
      {progress !== null && (
        <Button type="button" variant="outline" onClick={stop}>
          Cancel export · {progress}%
        </Button>
      )}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {output && out && (
        <div className="mt-2 grid gap-2">
          <video className="max-h-72 w-full" src={out} controls playsInline />
          <a className="underline" href={out} download={output.name}>
            Save MP4
          </a>
          <Button
            type="button"
            onClick={() => {
              attach(output);
              result(undefined);
            }}
          >
            Upload mix for approval
          </Button>
        </div>
      )}
    </details>
  );
}
