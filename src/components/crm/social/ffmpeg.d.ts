declare module "@ffmpeg/core" {
  export default function create(opts: { wasmBinary: ArrayBuffer }): Promise<{
    FS: {
      writeFile: (name: string, data: Uint8Array) => void;
      readFile: (name: string) => Uint8Array<ArrayBuffer>;
    };
    exec: (...args: string[]) => number;
    setLogger: (fn: (event: { message: string }) => void) => void;
    reset: () => void;
    setProgress: (fn: (event: { progress: number }) => void) => void;
  }>;
}
