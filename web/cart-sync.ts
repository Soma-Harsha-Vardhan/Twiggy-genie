// Each visible tab listens for committed versions. A stream contains no cart data.
// Keep at most one pending refresh, even while a user action is in flight.
export function cartUpdates(open: () => EventSource, version: () => number, busy: () => boolean, sync: () => void) {
  let source: EventSource | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let pending = -1;
  let stopped = false;
  let retry = 5000;
  let lastFallback = -Infinity;

  function flush() {
    if (stopped || busy()) return;
    const stale = pending > version();
    pending = -1;
    if (stale) sync();
  }

  function connect() {
    if (stopped) return;
    const channel = open();
    let received = false;
    source = channel;
    function disconnected() {
      if (stopped || source !== channel) return;
      channel.close();
      source = undefined;
      clearTimeout(timer);
      // Only poll when notifications are unavailable. Never replay a mutation.
      if (!received && Date.now() - lastFallback >= 60_000 && !busy()) {
        lastFallback = Date.now();
        sync();
      }
      timer = setTimeout(connect, retry);
      retry = Math.min(retry * 2, 60_000);
    }
    timer = setTimeout(disconnected, 10_000);
    channel.onerror = disconnected;
    channel.onmessage = event => {
      if (stopped || source !== channel) return;
      const next = Number(event.data);
      if (!Number.isSafeInteger(next) || next < 0) return;
      clearTimeout(timer);
      received = true;
      retry = 5000;
      pending = Math.max(pending, next);
      flush();
    };
  }
  connect();
  return {
    flush,
    close() {
      stopped = true;
      clearTimeout(timer);
      source?.close();
    },
  };
}
