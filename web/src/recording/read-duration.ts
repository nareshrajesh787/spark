const TIMEOUT_MS = 10_000;
/** Far past any real file, so the browser has to find the true end. */
const PAST_THE_END_SEC = 1e7;

/**
 * Length of an audio file in milliseconds, read with an `<audio>` element.
 * Rejects if the browser can't tell, or when `signal` aborts.
 */
export function readDurationMs(
  file: Blob,
  signal: AbortSignal,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const audio = document.createElement("audio");
    const url = URL.createObjectURL(file);

    const settle = (durationMs: number | null) => {
      clearTimeout(timeout);
      signal.removeEventListener("abort", fail);
      audio.onloadedmetadata = audio.ondurationchange = audio.onerror = null;
      audio.removeAttribute("src");
      audio.load();
      URL.revokeObjectURL(url);
      if (durationMs && durationMs > 0) resolve(durationMs);
      else reject(new Error("Unreadable audio duration"));
    };
    const fail = () => settle(null);
    const read = () => settle(Math.round(audio.duration * 1000));

    const timeout = setTimeout(fail, TIMEOUT_MS);
    signal.addEventListener("abort", fail);
    audio.onerror = fail;
    audio.onloadedmetadata = () => {
      if (audio.duration !== Infinity) return read();
      // Some files (notably recorded WebM) omit their length. Seeking past
      // the end makes the browser work it out.
      audio.ondurationchange = () => {
        if (Number.isFinite(audio.duration)) read();
      };
      audio.currentTime = PAST_THE_END_SEC;
    };
    audio.preload = "metadata";
    audio.src = url;
    audio.load();
  });
}
