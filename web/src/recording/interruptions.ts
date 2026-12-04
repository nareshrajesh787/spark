/**
 * Keeps the screen from locking, which would cut a long take short. Best
 * effort: unsupported or refused is fine. Returns the function that lets go.
 */
export function keepScreenAwake(): () => void {
  let released = false;
  let pending = false;
  let lock: WakeLockSentinel | undefined;
  const letGo = (sentinel: WakeLockSentinel | undefined) =>
    sentinel?.release().catch(() => {});

  const acquire = async () => {
    if (released || pending || (lock && !lock.released)) return;
    pending = true;
    try {
      const sentinel = await navigator.wakeLock?.request("screen");
      // The recording may have ended while the browser was deciding.
      if (released) await letGo(sentinel);
      else lock = sentinel;
    } catch {
      // E.g. low battery, or the page is hidden.
    } finally {
      pending = false;
    }
  };
  // The browser drops the lock whenever the page is hidden.
  const onVisibilityChange = () => {
    if (document.visibilityState === "visible") void acquire();
  };

  document.addEventListener("visibilitychange", onVisibilityChange);
  void acquire();

  return () => {
    released = true;
    document.removeEventListener("visibilitychange", onVisibilityChange);
    void letGo(lock);
  };
}

/**
 * Reports a microphone that goes quiet (`mute`) or away (`ended`), as during a
 * phone call. Returns the function that stops listening.
 */
export function watchMicrophone(
  stream: MediaStream,
  { onMute, onEnded }: { onMute: () => void; onEnded: () => void },
): () => void {
  const listeners = new AbortController();
  const { signal } = listeners;
  for (const track of stream.getTracks()) {
    track.addEventListener("mute", onMute, { signal });
    track.addEventListener("ended", onEnded, { signal });
  }
  return () => listeners.abort();
}
