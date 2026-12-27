import create from "@ffmpeg/core";
import wasm from "@ffmpeg/core/wasm?url";

export interface Mix {
  source: File;
  track: File;
  start: number;
  length: number;
  music: number;
  original: number;
}

self.onmessage = async ({ data: m }: MessageEvent<Mix>) => {
  try {
    const res = await fetch(wasm);
    if (!res.ok) throw Error();
    const core = await create({ wasmBinary: await res.arrayBuffer() });
    const image = m.source.type.startsWith("image/");
    for (const [name, file] of [
      ["source", m.source],
      ["music", m.track],
    ] as const)
      core.FS.writeFile(name, new Uint8Array(await file.arrayBuffer()));
    let mix = false;
    if (!image && m.original > 0) {
      core.setLogger(({ message }) => {
        if (/Stream #0:\d+.*Audio:/.test(message)) mix = true;
      });
      core.exec("-hide_banner", "-i", "source");
      core.setLogger(() => {});
      core.reset();
    }
    const music =
      "[1:a:0]atrim=start=" +
      m.start +
      ":duration=" +
      m.length +
      ",asetpts=PTS-STARTPTS,volume=" +
      m.music / 100 +
      ",apad[bed]";
    const filter = mix
      ? music +
        ";[0:a:0]volume=" +
        m.original / 100 +
        "[voice];[voice][bed]amix=inputs=2:duration=longest:normalize=0[out]"
      : music;
    const vf = image
      ? "scale=720:1280:force_original_aspect_ratio=decrease,pad=720:1280:(ow-iw)/2:(oh-ih)/2,setsar=1"
      : "scale=trunc(iw*min(1\\,min(1080/iw\\,1920/ih))/2)*2:trunc(ih*min(1\\,min(1080/iw\\,1920/ih))/2)*2,setsar=1";
    core.setProgress(({ progress }) => {
      if (progress > 0 && progress <= 1) self.postMessage(Math.floor(progress * 99));
    });
    const code = core.exec(
      "-v",
      "error",
      ...(image ? ["-loop", "1", "-framerate", "24"] : []),
      "-i",
      "source",
      "-i",
      "music",
      "-filter_complex",
      filter,
      "-map",
      "0:v:0",
      "-map",
      mix ? "[out]" : "[bed]",
      "-vf",
      vf,
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-crf",
      "22",
      "-pix_fmt",
      "yuv420p",
      "-threads",
      "1",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-ar",
      "48000",
      "-ac",
      "2",
      ...(image ? ["-t", String(m.length)] : ["-shortest"]),
      "-movflags",
      "+faststart",
      "mix.mp4",
    );
    if (code !== 0) throw Error();
    const bytes = core.FS.readFile("mix.mp4");
    if (!bytes.length) throw Error();
    self.postMessage(new Blob([bytes], { type: "video/mp4" }));
  } catch {
    self.postMessage(null);
  }
};
