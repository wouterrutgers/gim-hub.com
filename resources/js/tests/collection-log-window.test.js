// @vitest-environment jsdom

import { describe, expect, it, vi } from "vite-plus/test";
import { createTestApplication, createTestPinia } from "./vue-test-helpers";
import CollectionLogWindow from "../../components/collection-log/CollectionLogWindow.vue";
import { useApiStore } from "../../stores/api";
import { parseGroupData } from "../../api/requests/group-data";
import { deserializeTooltip } from "../../components/tooltip/tooltip-data";

describe("collection log window", function describeCollectionLogWindow() {
  it("counts only positive quantities as obtained slots", async function testObtainedCount() {
    vi.stubGlobal(
      "fetch",
      vi.fn(async function fetchImageChunk() {
        return {
          ok: true,
          async json() {
            return { "/ui/1731-0.png": "/hashed/ui/1731-0.png" };
          },
        };
      }),
    );

    const pinia = createTestPinia();
    useApiStore(pinia).client = {
      async fetchGameData() {
        return { quests: new Map(), collectionLogInfo: { tabs: new Map(), uniqueSlots: 2 } };
      },
      async fetchGroupCollectionLogs() {
        return new Map([
          [
            "Alice",
            new Map([
              [4151, 0],
              [6739, 3],
            ]),
          ],
          ["Bob", new Map([[4151, 5]])],
        ]);
      },
      async fetchGroupData() {
        return [{ name: "Alice" }, { name: "Bob" }];
      },
      async fetchMemberHiscores() {
        return new Map();
      },
    };

    const container = document.createElement("div");
    document.body.append(container);
    const app = createTestApplication(CollectionLogWindow, { player: "Alice" });
    app.use(pinia);
    app.mount(container);

    await vi.waitFor(function obtainedTotalsRendered() {
      expect(container.querySelector(".collection-log-title").textContent.match(/\d+/g)).toEqual(["1", "2", "2", "2"]);
    });
  });

  it("shows synced personal bests and group kill counts without inventing unknown values", async function testCompletionLines() {
    const pinia = createTestPinia();
    useApiStore(pinia).client = {
      async fetchGameData() {
        return {
          quests: new Map(),
          collectionLogInfo: {
            tabs: new Map([
              [
                "Bosses",
                [
                  { name: "Vorkath", items: [] },
                  { name: "Zulrah", items: [] },
                ],
              ],
            ]),
            uniqueSlots: 0,
          },
        };
      },
      async fetchGroupCollectionLogs() {
        return new Map();
      },
      async fetchGroupData() {
        return parseGroupData([
          { id: 1, name: "Alice", collection_log_stats: [{ key: "vorkath|personal best", value: 6543 }] },
          { id: 2, name: "Bob" },
          { id: 3, name: "Carol" },
        ]);
      },
      async fetchMemberHiscores(name) {
        return new Map(name === "Alice" ? [["Vorkath", 120]] : name === "Bob" ? [["Vorkath", 50]] : []);
      },
    };

    const container = document.createElement("div");
    document.body.append(container);
    const app = createTestApplication(CollectionLogWindow, { player: "Alice" });
    app.use(pinia);
    app.mount(container);

    await vi.waitFor(function verifyCompletionLines() {
      const [kills, personalBest] = container.querySelectorAll(".collection-log-page-top [data-tooltip]");

      expect(kills?.textContent.trim()).toBe("120");
      expect(personalBest?.textContent.trim()).toBe("1:05.43");
      expect(deserializeTooltip(kills.dataset.tooltip).memberQuantities).toEqual([
        { name: "Alice", quantity: "120" },
        { name: "Bob", quantity: "50" },
      ]);
    });

    container.querySelectorAll(".collection-log-page-directory-page")[1].click();
    await vi.waitFor(function verifyUnknownValues() {
      const values = [...container.querySelectorAll(".collection-log-page-completion-quantity-loading")];
      expect(values.map((value) => value.textContent.trim())).toEqual(["-", "-"]);
    });
  });
});
