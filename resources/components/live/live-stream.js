import { createLiveScene } from "./live-scene";

export function watchLive(canvas, { url, ticket }, { onStatus, onHud, onLabels }) {
  const endpoint = new URL(url, location.href);

  if (endpoint.host !== location.host || endpoint.protocol !== (location.protocol === "https:" ? "wss:" : "ws:")) {
    throw new Error("Invalid live server");
  }

  let socket;
  let decoder;
  let scene;
  let closed = false;
  let playing = false;
  let decoding = false;
  let timer;
  const queue = [];

  function stop(status) {
    if (closed) {
      return;
    }

    closed = true;
    clearTimeout(timer);
    socket?.close();
    decoder?.terminate();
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
        if (playing) {
          stop("reconnecting");
        } else {
          onStatus("waiting");
        }
      }

      return;
    }

    if (queue.length >= 8) {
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

  try {
    socket = new WebSocket(endpoint);
    socket.binaryType = "arraybuffer";
    socket.onopen = () => {
      if (!closed) {
        socket.send(JSON.stringify({ ticket }));
      }
    };
    socket.onmessage = receive;
    socket.onclose = () => stop("reconnecting");
    decoder = new Worker(new URL("./live-decoder.js", import.meta.url), { type: "module" });
    decoder.onerror = fail;
    decoder.onmessage = ({ data }) => {
      if (closed) {
        return;
      }

      if (data?.resync) {
        stop("reconnecting");

        return;
      }

      if (!data || (!playing && !data.reset)) {
        fail();

        return;
      }

      try {
        scene ??= createLiveScene(canvas, onLabels, data.layerCount);
        scene.render(data);

        if (data.hud) {
          onHud(data.hud);
        }

        if (!playing) {
          playing = true;
          onStatus("playing");
        }

        decoding = false;
        next();
      } catch {
        fail();
      }
    };
    canvas.addEventListener("webglcontextlost", fail);
  } catch {
    fail();
  }

  return () => stop();
}
