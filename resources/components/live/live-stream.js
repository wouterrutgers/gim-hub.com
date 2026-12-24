import decoderUrl from "./live-decoder.js?worker&url";
import { createLiveScene } from "./live-scene";

export function watchLive(canvas, { url, ticket, subscribe }, { onStatus, onHud, onLabels }) {
  const endpoint = subscribe ? null : new URL(url, location.href);

  if (
    endpoint &&
    (endpoint.host !== location.host || endpoint.protocol !== (location.protocol === "https:" ? "wss:" : "ws:"))
  ) {
    throw new Error("Invalid live server");
  }

  let socket;
  let unsubscribe;
  let decoder;
  let bootstrapUrl;
  let scene;
  let closed = false;
  let playing = false;
  let decoding = false;
  let timer;
  let terrainTimer;
  let loadingTerrain = false;
  const queue = [];
  let queuedBytes = 0;

  function stop(status) {
    if (closed) {
      return;
    }

    closed = true;
    clearTimeout(timer);
    clearTimeout(terrainTimer);
    unsubscribe?.();
    socket?.close();
    decoder?.terminate();

    if (bootstrapUrl) {
      URL.revokeObjectURL(bootstrapUrl);
    }

    scene?.dispose();
    queue.length = 0;
    canvas.removeEventListener("webglcontextlost", fail);

    if (status) {
      onStatus(status);
    }
  }

  function fail() {
    stop("error");
  }

  function next() {
    if (!decoding && queue.length) {
      decoding = true;
      const frame = queue.shift();
      queuedBytes -= frame.byteLength;
      decoder.postMessage(frame, [frame]);
    }
  }

  function receive({ data }) {
    if (closed) {
      return;
    }

    if (typeof data === "string") {
      const { type } = JSON.parse(data);

      if (type === "ended") {
        stop("ended");
      } else if (type === "waiting") {
        if (playing || decoding) {
          stop("reconnecting");
        } else {
          onStatus("waiting");
        }
      }

      return;
    }

    // Keep ordered state deltas while the worker fetches a newly visible region.
    queuedBytes += data.byteLength;

    if (queue.length >= 300 || queuedBytes > 8 * 1024 * 1024) {
      stop("reconnecting");

      return;
    }

    clearTimeout(timer);
    timer = setTimeout(() => stop("reconnecting"), 10000);

    if (!playing && !decoding) {
      onStatus("loading");
    }

    queue.push(data);
    next();
  }

  function receiveDecoded({ data }) {
    if (closed) {
      return;
    }

    if (data?.resync) {
      stop("reconnecting");

      return;
    }

    if (data?.loadingTerrain) {
      if (playing) {
        // Avoid flashing the overlay for cached chunks and small scenery changes.
        terrainTimer = setTimeout(() => {
          loadingTerrain = true;
          onStatus("region");
        }, 200);
      }

      return;
    }

    if (!data || (!playing && !data.reset)) {
      fail();

      return;
    }

    try {
      scene ??= createLiveScene(canvas, onLabels, data.layerCount);
      scene.render(data);

      if (data.animation) {
        return;
      }

      if (data.hud) {
        onHud(data.hud);
      }

      clearTimeout(terrainTimer);

      if (!playing || loadingTerrain) {
        loadingTerrain = false;
        playing = true;
        onStatus("playing");
      }

      decoding = false;
      next();
    } catch {
      fail();
    }
  }

  try {
    // The worker entry must share the page origin, even when Vite serves its modules elsewhere.
    if (import.meta.env.DEV && new URL(decoderUrl, location.href).origin !== location.origin) {
      const bootstrap = new Blob([`import ${JSON.stringify(decoderUrl)};`], { type: "text/javascript" });
      bootstrapUrl = URL.createObjectURL(bootstrap);
    }

    decoder = new Worker(bootstrapUrl ?? decoderUrl, { type: "module" });
    decoder.onerror = fail;
    decoder.onmessage = receiveDecoded;
    canvas.addEventListener("webglcontextlost", fail);

    if (subscribe) {
      unsubscribe = subscribe(receive, fail);

      return () => stop();
    }

    socket = new WebSocket(endpoint);
    socket.binaryType = "arraybuffer";
    socket.onopen = () => {
      if (!closed) {
        socket.send(JSON.stringify({ ticket }));
      }
    };
    socket.onmessage = receive;
    socket.onclose = () => stop("reconnecting");
  } catch {
    fail();
  }

  return () => stop();
}
