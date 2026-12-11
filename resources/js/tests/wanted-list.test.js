// @vitest-environment jsdom

import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { nextTick } from "vue";
import { createMemoryHistory, createRouter, RouterView } from "vue-router";
import { createTestApplication, createTestPinia } from "./vue-test-helpers";
import ItemsPage from "../../components/items-page/ItemsPage.vue";
import WantedList from "../../components/items-page/WantedList.vue";
import itemData from "../../assets/data/item_data.json";
import recipes from "../../assets/data/wanted_recipes.json";
import { parseGroupData } from "../../api/requests/group-data";
import { useApiStore } from "../../stores/api";
import { useGroupStore } from "../../stores/group";

const items = new Map(
  [
    11889, 20714, 20716, 29801, 29804, 20366, 29799, 33534, 19553, 19541, 19501, 19493, 19496, 6571, 6573, 19529, 2357,
    1759, 564, 565, 566, 30843, 53, 52, 314, 10088, 20997, 577, 581, 1767, 4622, 13237, 13239, 31088, 31091, 31094,
    31111, 31115, 5358, 5364, 5370, 6585, 6581, 4699, 554, 557, 1393, 1395, 26378, 26384, 28256, 22486, 22109,
  ].map(function catalogueItem(itemId) {
    return [itemId, itemData[itemId]];
  }),
);

async function loadGameData() {
  return { items, quests: new Map() };
}

async function mount({
  goals = [],
  categories = [],
  readGroupData,
  fetchGameData = loadGameData,
  reorderWanted,
  history = createMemoryHistory(),
  app = createTestApplication(WantedList, { active: true }),
}) {
  const pinia = createTestPinia();
  useApiStore(pinia).client = {
    fetchGameData,
    async fetchGroupCollectionLogs() {
      return new Map();
    },
    async fetchGroupData() {
      return parseGroupData(readGroupData());
    },
    async fetchWantedItems() {
      return { goals, categories };
    },
    async saveWantedItem(goal) {
      return { ...goal, goals: [...goals.filter((item) => item.item_id !== goal.item_id), goal], categories };
    },
    reorderWanted,
  };
  useGroupStore(pinia);
  await vi.advanceTimersByTimeAsync(0);

  const container = document.createElement("div");
  document.body.append(container);
  const router = createRouter({
    history,
    routes: [{ path: "/group/items", component: ItemsPage }],
  });
  await router.push("/group/items?view=wanted");
  app.use(router);
  app.use(pinia);
  app.mount(container);
  await vi.advanceTimersByTimeAsync(0);
  await nextTick();

  return container;
}

async function expandMaterial(container, name) {
  const summary = [...container.querySelectorAll("summary")].find(function matchesMaterial(summary) {
    const material = summary.querySelector(".wanted-material-info");
    const label = material
      ? `${summary.querySelector(".wanted-material-quantity").textContent.trim()} ${material.firstElementChild.textContent}`
      : summary.textContent.trim();

    return label === name;
  });
  const details = summary.parentElement;
  details.open = true;
  details.dispatchEvent(new Event("toggle"));
  await nextTick();

  return details;
}

beforeEach(function stubAssets() {
  vi.useFakeTimers();
  vi.stubGlobal(
    "fetch",
    vi.fn(async function fetchAssets(url) {
      return { ok: true, json: async () => (url.includes("wanted_recipes") ? recipes : {}) };
    }),
  );
});

afterEach(function restoreEnvironment() {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("adds an unowned item from the catalogue and updates its goal when shared storage syncs", async function sharedGoal() {
  let groupData = [{ id: 1, name: "Alice", bank: [] }];
  const container = await mount({ readGroupData: () => groupData });

  [...container.querySelectorAll(".wanted-heading button")]
    .find((button) => button.textContent.trim() === "Add item")
    .click();
  await nextTick();
  const search = container.querySelector("#wanted-search");
  search.value = "tome of fire";
  search.dispatchEvent(new Event("input"));
  await nextTick();
  container.querySelector(".wanted-search-results button").click();
  await nextTick();
  container.querySelector("button[type=submit]").click();
  await nextTick();
  await nextTick();

  expect(container.querySelector(".wanted-goals").textContent).toContain("0 owned / 1 wanted");
  expect(container.querySelector(".wanted-shortfall").textContent).toContain("1 needed");

  groupData = [...groupData, { id: 2, name: "@SHARED", bank: [20716, 1] }];
  await vi.advanceTimersByTimeAsync(1000);

  expect(container.querySelector(".wanted-section").textContent).toContain("Completed");
  expect(container.querySelector(".wanted-goals").textContent).toContain("1 owned / 1 wanted");
});

it("shows owned variants in a dialog and keeps the draft across item views", async function keepDraft() {
  vi.stubGlobal(
    "ResizeObserver",
    class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const history = createMemoryHistory();
  const container = await mount({
    app: createTestApplication(RouterView),
    history,
    goals: [{ item_id: 29801, target_quantity: 5 }],
    readGroupData: () => [{ id: 1, name: "Alice", bank: [29804, 2] }],
  });
  container.querySelector(".wanted-edit").click();
  await nextTick();
  const quantity = container.querySelector("#wanted-quantity");
  quantity.value = "12";
  quantity.dispatchEvent(new Event("input"));
  const owned = container.querySelector(".wanted-owned");
  owned.focus();
  owned.click();
  await vi.advanceTimersByTimeAsync(0);
  const dialog = document.querySelector('[role="dialog"]');
  expect(dialog.querySelector(".items-page-panel-name").textContent.trim()).toBe("Amulet of rancour (s)");
  expect(dialog.querySelector(".item-owner-name").textContent.trim()).toBe("Alice");
  expect(dialog.querySelector(".item-owner-quantity").textContent.trim()).toBe("2");
  expect(history.location).toBe("/group/items?view=wanted");

  dialog.querySelector(".dialog-close").click();
  await vi.advanceTimersByTimeAsync(0);
  expect(document.activeElement).toBe(owned);
  container.querySelector('a[href="/group/items"]').click();
  await vi.advanceTimersByTimeAsync(0);
  history.go(-1);
  await vi.advanceTimersByTimeAsync(0);
  expect(container.querySelector("#wanted-quantity").value).toBe("12");
  container.querySelector(".wanted-editor button[type=submit]").click();
  await vi.advanceTimersByTimeAsync(0);
  expect(container.querySelector(".wanted-goals").textContent).toContain("2 owned / 12 wanted");
});

it("finds one existing goal and counts all owned Bowfa colours and charge states", async function bowfaVariants() {
  const container = await mount({
    goals: [{ item_id: 25886, target_quantity: 5 }],
    async fetchGameData() {
      return {
        items: new Map([25862, 25865, 25884, 25886, 25890].map((itemId) => [itemId, itemData[itemId]])),
        quests: new Map(),
      };
    },
    readGroupData() {
      return [
        { id: 1, name: "Alice", bank: [25884, 3, 25859, 1] },
        { id: 2, name: "Bob", bank: [25865, 1] },
        { id: 3, name: "@SHARED", bank: [25890, 1] },
      ];
    },
  });

  [...container.querySelectorAll(".wanted-heading button")]
    .find((button) => button.textContent.trim() === "Add item")
    .click();
  await nextTick();
  const search = container.querySelector("#wanted-search");
  search.value = "bow of faerdhinen";
  search.dispatchEvent(new Event("input"));
  await nextTick();

  const matches = container.querySelectorAll(".wanted-search-results button");
  expect(matches).toHaveLength(1);
  matches[0].click();
  await nextTick();

  expect(container.querySelector("#wanted-quantity").value).toBe("5");
  expect(container.querySelector("#wanted-quantity-preview").textContent.trim()).toBe(
    "5 already owned, 0 still needed.",
  );
  expect(container.querySelector(".wanted-section h3").textContent).toBe("Completed");
});

it("counts cosmetic Torva platebodies towards the goal and excludes damaged platebodies", async function torvaVariants() {
  const container = await mount({
    goals: [{ item_id: 26384, target_quantity: 5 }],
    readGroupData() {
      return [
        { id: 1, name: "Alice", bank: [26384, 3, 26378, 1] },
        { id: 2, name: "Bob", bank: [28256, 2] },
      ];
    },
  });

  expect(container.querySelector(".wanted-goal").textContent).toContain("5 owned / 5 wanted");
  expect(container.querySelector(".wanted-section h3").textContent).toBe("Completed");
});

it("counts uncharged ornamented scythes towards a Scythe of Vitur goal", async function ornamentedScythes() {
  const container = await mount({
    goals: [{ item_id: 22486, target_quantity: 3 }],
    readGroupData() {
      return [{ id: 1, name: "Alice", bank: [25736, 1, 25738, 1, 25741, 1, 25742, 1] }];
    },
  });

  expect(container.querySelector(".wanted-goal").textContent).toContain("3 owned / 3 wanted");
  expect(container.querySelector(".wanted-section h3").textContent).toBe("Completed");
});

it("counts regular and protected Masori assemblers towards an Ava's assembler goal", async function masoriAssemblers() {
  const container = await mount({
    goals: [{ item_id: 22109, target_quantity: 2 }],
    readGroupData() {
      return [{ id: 1, name: "Alice", bank: [27374, 1, 27376, 1, 27372, 1] }];
    },
  });

  expect(container.querySelector(".wanted-goal").textContent).toContain("2 owned / 2 wanted");
  expect(container.querySelector(".wanted-section h3").textContent).toBe("Completed");
});

it("expands Rancour intermediates and uses shared substitutes only once", async function rancourInputs() {
  const container = await mount({
    goals: [{ item_id: 29801, target_quantity: 5 }],
    readGroupData() {
      return [
        { id: 1, name: "Alice", bank: [29804, 2, 20366, 1, 19553, 1, 29799, 1, 19541, 1, 2357, 1, 1759, 1] },
        { id: 2, name: "@SHARED", bank: [33534, 1, 6571, 1, 564, 1, 565, 40, 566, 39, 30843, 1] },
      ];
    },
  });

  expect(container.querySelector(".wanted-goal").textContent).toContain("2 owned / 5 wanted");
  expect(container.querySelector(".wanted-shortfall").textContent).toContain("3 needed");
  const ingredients = await expandMaterial(container, "Materials still needed");
  const fang = await expandMaterial(ingredients, "2 × Etched araxyte fang");
  expect(fang.textContent).toContain("1 × Araxyte fang");

  const torture = await expandMaterial(ingredients, "2 × Amulet of torture");
  const runeRows = [...torture.querySelectorAll(".wanted-material-row")];
  expect(runeRows.find((row) => row.textContent.includes("Soul rune")).textContent).toContain("40 / 40 available");
  expect(runeRows.find((row) => row.textContent.includes("Cosmic rune")).textContent).toContain("2 / 2 available");

  const strungAmulet = await expandMaterial(torture, "1 × Zenyte amulet");
  const unstrungAmulet = await expandMaterial(strungAmulet, "1 × Zenyte amulet (u)");
  const zenyte = await expandMaterial(unstrungAmulet, "1 × Zenyte");
  const uncutZenyte = await expandMaterial(zenyte, "1 × Uncut zenyte");
  const onyx = await expandMaterial(uncutZenyte, "1 × Onyx");
  expect(uncutZenyte.textContent).toContain("1 × Zenyte shard");
  expect(onyx.textContent).toContain("Materials ready");
});

it("switches headless arrow methods in whole batches and keeps goals without recipes", async function headlessArrows() {
  let arrowQuantity = 10;
  const container = await mount({
    goals: [
      { item_id: 53, target_quantity: 37 },
      { item_id: 20997, target_quantity: 1 },
    ],
    readGroupData() {
      return [{ id: 1, name: "Alice", bank: [53, arrowQuantity, 52, 29, 314, 28, 10088, 12] }];
    },
  });

  const arrows = container.querySelector('[data-item-id="53"]');
  const materials = await expandMaterial(arrows, "Materials still needed");
  expect(materials.textContent).toContain("2 batches of 15");
  const inputs = materials.querySelector(".wanted-recipe > ul");
  expect(inputs.textContent).toContain("1 × Arrow shaft");
  expect(inputs.textContent).toContain("2 × Feather");

  const method = materials.querySelector("select");
  const redFeathers = [...method.options].find((option) => option.textContent.includes("Red feather"));
  method.value = redFeathers.value;
  method.dispatchEvent(new Event("change"));
  await nextTick();

  expect(inputs.textContent).toContain("18 × Red feather");
  expect(inputs.textContent).not.toContain("2 × Feather");
  arrowQuantity = 37;
  await vi.advanceTimersByTimeAsync(1000);
  expect(container.querySelector('[data-item-id="53"] details')).toBeNull();
  arrowQuantity = 10;
  await vi.advanceTimersByTimeAsync(1000);
  const reopened = container.querySelector('[data-item-id="53"] details');
  expect(reopened.open).toBe(true);
  expect(reopened.querySelector(".wanted-recipe > ul").textContent).toContain("18 × Red feather");

  const noRecipe = container.querySelector('[data-item-id="20997"]');
  expect(noRecipe.textContent).toContain("1 needed");
  expect(noRecipe.querySelector("details")).toBeNull();
});

it("stops expanding when a recipe would lead back to its target", async function robeCycle() {
  const container = await mount({
    goals: [{ item_id: 577, target_quantity: 2 }],
    readGroupData() {
      return [{ id: 1, name: "Alice", bank: [577, 1] }];
    },
  });

  const materials = await expandMaterial(container, "Materials still needed");
  expect(materials.textContent).toContain("1 × Black robe");
  expect(materials.textContent).toContain("Recipe requires an item already missing above.");
  expect([...materials.querySelectorAll("summary")].some((summary) => summary.textContent.includes("Black robe"))).toBe(
    false,
  );
});

it("shares demon tears made in one batch across both tread upgrades", async function treadUpgrades() {
  const container = await mount({
    goals: [{ item_id: 31094, target_quantity: 1 }],
    readGroupData() {
      return [{ id: 1, name: "Alice", bank: [31088, 1, 13237, 1, 13239, 1, 31115, 1] }];
    },
  });

  const materials = await expandMaterial(container, "Materials still needed");
  const upgrade = await expandMaterial(materials, "1 × Avernic treads (pr)");
  const tears = await expandMaterial(upgrade, "4,000 × Demon tear");

  expect(tears.textContent).toContain("1 batch of 10,000");
  expect(tears.textContent).toContain("Materials ready");
  expect(
    [...materials.querySelectorAll(".wanted-material-row")].filter((row) => row.textContent.includes("Eye of Ayak")),
  ).toHaveLength(1);
  expect(materials.textContent).toContain("4,000 from another batch");
});

it("plans the watering step for a sapling from an unwatered seedling", async function oakSapling() {
  const container = await mount({
    goals: [{ item_id: 5370, target_quantity: 1 }],
    readGroupData() {
      return [{ id: 1, name: "Alice", bank: [5358, 1] }];
    },
  });

  const materials = await expandMaterial(container, "Materials still needed");
  const watering = await expandMaterial(materials, "1 × Oak seedling (w)");

  expect(watering.textContent).toContain("Materials ready");
  expect(watering.querySelector(":scope > .wanted-recipe .wanted-material-name").textContent).toBe("Oak seedling");
  expect(watering.textContent).toContain("1 / 1 available");
});

it("uses lava runes for both enchantment elements and requires fire runes for a staff conversion", async function combinationRunes() {
  const container = await mount({
    goals: [
      { item_id: 6585, target_quantity: 1 },
      { item_id: 1393, target_quantity: 1 },
    ],
    readGroupData() {
      return [{ id: 1, name: "Alice", bank: [6581, 1, 564, 1, 4699, 20, 1395, 1] }];
    },
  });

  const fury = container.querySelector('[data-item-id="6585"]');
  const enchantment = await expandMaterial(fury, "Materials still needed");
  const method = enchantment.querySelector("select");
  method.value = [...method.options].find((option) => option.textContent.includes("Cosmic rune")).value;
  method.dispatchEvent(new Event("change"));
  await nextTick();

  expect(enchantment.querySelector("summary").textContent).toBe("Materials ready");

  const staff = container.querySelector('[data-item-id="1393"]');
  const conversion = await expandMaterial(staff, "Materials still needed");
  expect(conversion.textContent).toContain("100 × Fire rune");
});

it("keeps saved goals editable when the initial sync failed before Wanted opened", async function failedInitialSync() {
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal(
    "fetch",
    vi.fn(async function fetchAssets(url) {
      return { ok: true, json: async () => (url.includes("item_data") ? { 11889: itemData[11889] } : {}) };
    }),
  );
  const container = await mount({
    goals: [{ item_id: 11889, target_quantity: 5 }],
    async fetchGameData() {
      throw new Error("Prices unavailable");
    },
  });

  expect(container.querySelector(".wanted-goal-item").textContent).toContain("Zamorakian hasta");
  expect(container.querySelector(".wanted-shortfall")).toBeNull();
  container.querySelector(".wanted-edit").click();
  await nextTick();

  expect(container.querySelector("#wanted-quantity").value).toBe("5");
});

it("reveals matches inside collapsed groups and restores the original group view when search is cleared", async function searchGroups() {
  const container = await mount({
    categories: [
      { id: 1, name: "Group content", parent_id: null, position: 1 },
      { id: 2, name: "Raids", parent_id: 1, position: 1 },
      { id: 3, name: "Solo content", parent_id: null, position: 2 },
    ],
    goals: [
      { item_id: 11889, target_quantity: 2, category_id: 2, priority: 1 },
      { item_id: 29801, target_quantity: 5, category_id: 3, priority: 1 },
    ],
    readGroupData() {
      return [{ id: 1, name: "Alice", bank: [11889, 2] }];
    },
  });

  const group = container.querySelector('[aria-controls="wanted-group-1"]');
  group.click();
  await nextTick();
  expect(group.getAttribute("aria-expanded")).toBe("false");
  expect(container.querySelector('[data-item-id="11889"]')).toBeNull();

  const searchInput = container.querySelector("#wanted-list-search input");
  searchInput.value = "hasta";
  searchInput.dispatchEvent(new Event("input"));
  await nextTick();
  expect(group.getAttribute("aria-expanded")).toBe("true");
  expect(container.querySelector('[data-item-id="11889"]')).not.toBeNull();
  expect(container.querySelector('[data-item-id="29801"]')).toBeNull();

  searchInput.value = "Raids";
  searchInput.dispatchEvent(new Event("input"));
  await nextTick();
  expect(container.querySelector('[data-item-id="11889"]')).not.toBeNull();

  container.querySelector("#wanted-list-search button").click();
  await nextTick();
  expect(group.getAttribute("aria-expanded")).toBe("false");
  expect(container.querySelector('[data-item-id="11889"]')).toBeNull();
  expect(container.querySelector('[data-item-id="29801"]')).not.toBeNull();
});

it("reorders ungrouped goals across completion states and retains their priorities when bank counts change", async function reorderUngrouped() {
  const goals = [
    { item_id: 11889, target_quantity: 2, priority: 1 },
    { item_id: 29801, target_quantity: 1, priority: 2 },
    { item_id: 20714, target_quantity: 1, priority: 3 },
  ];
  let groupData = [{ id: 1, name: "Alice", bank: [29801, 1] }];
  const reorderWanted = vi.fn(async (order) => ({
    goals: goals.map((goal) => ({ ...goal, priority: order.indexOf(goal.item_id) + 1 })),
    categories: [],
  }));
  const container = await mount({ goals, readGroupData: () => groupData, reorderWanted });
  const listOrder = () => [...container.querySelectorAll(".wanted-goal")].map((row) => Number(row.dataset.itemId));
  const reorderButton = [...container.querySelectorAll(".wanted-heading button")].find(
    (button) => button.textContent.trim() === "Reorder",
  );

  reorderButton.click();
  await nextTick();
  expect(listOrder()).toEqual([11889, 29801, 20714]);
  expect(container.querySelector(".wanted-section-title").textContent).toBe("Ungrouped");

  container.querySelector('[data-item-id="29801"] .wanted-order-controls button').click();
  await nextTick();
  await nextTick();
  expect(reorderWanted).toHaveBeenCalledWith([29801, 11889, 20714], [11889, 29801, 20714], { category_id: null });

  reorderButton.click();
  await nextTick();
  expect(listOrder()).toEqual([11889, 20714, 29801]);
  groupData = [{ id: 1, name: "Alice", bank: [] }];
  await vi.advanceTimersByTimeAsync(1000);
  expect(listOrder()).toEqual([29801, 11889, 20714]);
});
