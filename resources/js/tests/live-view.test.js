// @vitest-environment jsdom
import { nextTick } from "vue";
import { routeLocationKey } from "vue-router";
import { expect, it, vi } from "vite-plus/test";
import { createTestApplication, createTestPinia } from "./vue-test-helpers";
import PlayerStats from "../../components/player-panel/PlayerStats.vue";
import { watchLive } from "../../components/live/live-stream";
import { useApiStore } from "../../stores/api";
import { useImageStore } from "../../stores/images";

vi.mock("../../components/live/live-stream", () => ({ watchLive: vi.fn() }));

it("cancels a pending live view on close and disconnects an active viewer on Escape", async function liveDemand() {
  const pinia = createTestPinia();
  vi.spyOn(useImageStore(pinia), "getImageUrl").mockImplementation((path) => path);
  const pending = Promise.withResolvers();
  const ticket = { url: "wss://example.test/live", ticket: "token" };
  const requestLiveTicket = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(ticket);
  const disconnect = vi.fn();
  watchLive.mockReturnValue(disconnect);
  useApiStore(pinia).client = {
    fetchGameData: async () => ({ quests: new Map() }),
    fetchGroupCollectionLogs: async () => new Map(),
    fetchGroupData: async () => [{ id: 1, name: "Alice", liveAvailable: true }],
    requestLiveTicket,
  };

  const app = createTestApplication(PlayerStats, { member: "Alice" });
  app.use(pinia);
  app.provide(routeLocationKey, { fullPath: "/group" });
  app.mount(document.body.appendChild(document.createElement("div")));
  const watch = await vi.waitFor(function findWatchButton() {
    const button = document.querySelector('[aria-haspopup="dialog"]');
    expect(button).not.toBeNull();

    return button;
  });
  expect(requestLiveTicket).not.toHaveBeenCalled();
  watch.click();
  await nextTick();
  document.querySelector(".dialog-close").click();
  await nextTick();
  pending.resolve(ticket);
  await vi.dynamicImportSettled();
  expect(watchLive).not.toHaveBeenCalled();

  watch.click();
  await vi.waitFor(() => expect(watchLive).toHaveBeenCalledTimes(1));
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  await nextTick();
  expect(disconnect).toHaveBeenCalledOnce();
});
