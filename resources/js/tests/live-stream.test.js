import { gzipSync } from "node:zlib";
import { expect, it, vi } from "vite-plus/test";
import { watchLive } from "../../components/live/live-stream";

it("reports a failed manifest and loads it again on the next snapshot", async function manifestRetry() {
  const worker = { postMessage: vi.fn() };
  vi.stubGlobal("self", worker);
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockRejectedValueOnce(new Error())
      .mockResolvedValueOnce(Response.json({ files: {}, scenes: {}, textures: {}, bundleSize: 256 })),
  );
  await import("../../components/live/live-decoder");
  const frame = { version: 3, seq: 1, t: 0, camera: [0, 0, -500, 0, 1, 600, 800, 600] };
  const data = Uint8Array.of(1, ...gzipSync(JSON.stringify(frame))).buffer;

  await worker.onmessage({ data });
  expect(worker.postMessage).toHaveBeenLastCalledWith(null);

  vi.useFakeTimers();

  await worker.onmessage({ data });
  expect(worker.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ reset: true }), expect.any(Array));
});

it("discards the pending snapshot and deltas when the publisher leaves", function pendingSnapshot() {
  const socket = { close: vi.fn() };
  const worker = { postMessage: vi.fn(), terminate: vi.fn() };
  vi.stubGlobal("location", new URL("https://example.test"));
  vi.stubGlobal("Worker", function Worker() {
    return worker;
  });
  vi.stubGlobal("WebSocket", function WebSocket() {
    return socket;
  });
  const onStatus = vi.fn();
  watchLive(new EventTarget(), { url: "wss://example.test/live" }, { onStatus });

  socket.onmessage({ data: new ArrayBuffer(1) });
  socket.onmessage({ data: new ArrayBuffer(1) });
  socket.onmessage({ data: JSON.stringify({ type: "waiting" }) });
  worker.onmessage({ data: { reset: true } });

  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(worker.postMessage).toHaveBeenCalledOnce();
  expect(onStatus).toHaveBeenLastCalledWith("reconnecting");
});
