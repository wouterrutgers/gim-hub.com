// @vitest-environment jsdom

import { expect, it, vi } from "vite-plus/test";
import { nextTick, ref } from "vue";
import catalogue from "../../assets/data/banked_experience.json";
import itemData from "../../assets/data/item_data.json";
import BankedExperience from "../../components/items-page/BankedExperience.vue";
import { fetchVersionedData } from "../../api/fetch-versioned-data";
import { useGroupStore, useMemberSkills } from "../../stores/group";
import { useGameDataStore } from "../../stores/game-data";
import { createTestApplication, createTestPinia } from "./vue-test-helpers";

vi.mock("../../api/fetch-versioned-data", () => ({ fetchVersionedData: vi.fn() }));
vi.mock("../../stores/group", () => ({ useGroupStore: vi.fn(), useMemberSkills: vi.fn() }));
vi.mock("../../stores/game-data", () => ({ useGameDataStore: vi.fn() }));
vi.mock("../../components/cached-image/CachedImage.vue", () => ({ default: { template: "<img />" } }));

it.each([
  { aliceXp: 20000, recipient: "Alice", other: "Bob" },
  { aliceXp: 0, recipient: "Bob", other: "Alice" },
])(
  "keeps shared bones and counts only the selected player’s wine when switching from $recipient to $other",
  async ({ aliceXp, recipient, other }) => {
    const names = ["Bob", "Alice"];
    const items = new Map([
      [
        536,
        new Map([
          ["@SHARED", { Bank: 4 }],
          ["Bob", { Bank: 4 }],
        ]),
      ],
      [29386, new Map(names.map((name) => [name, { Bank: 1 }]))],
    ]);
    useGroupStore.mockReturnValue({
      loaded: true,
      memberNames: names,
      items,
      memberStates: new Map(names.map((name) => [name, { skills: { Prayer: name === "Alice" ? aliceXp : 20000 } }])),
    });
    useMemberSkills.mockReturnValue(ref(undefined));
    useGameDataStore.mockReturnValue({
      gameData: { items: new Map([536, 29381, 29386].map((id) => [id, itemData[id]])) },
    });
    const methods = catalogue.recipes.Prayer.filter(
      ([name, , inputs]) =>
        (inputs[0][0] === 536 && name === "Blessed bone shards") || name === "Offer shards with blessed wine",
    );
    fetchVersionedData.mockResolvedValue({ recipes: { Prayer: methods } });
    const container = document.createElement("div");
    const app = createTestApplication(BankedExperience);
    app.use(createTestPinia());
    document.body.append(container);
    app.mount(container);

    await vi.waitFor(() =>
      expect(container.querySelector(".banked-experience-total strong")?.textContent).toBe("2,000"),
    );
    expect(container.querySelector(".banked-supply-select select").selectedOptions[0].textContent).toBe(
      "All group supplies",
    );
    expect(container.querySelector(".banked-training-score-text").textContent).toContain(
      aliceXp === 20000 ? "Each member" : recipient,
    );
    const [bones, shards] = container.querySelectorAll(".banked-training-row");
    expect(bones.textContent).toContain("8 banked");

    for (const row of [bones, shards]) {
      const details = row.querySelector("details");
      details.open = true;
      details.dispatchEvent(new Event("toggle"));
    }

    await nextTick();
    expect(bones.querySelector(".banked-training-locations").textContent).toContain("Shared storage");
    expect(bones.querySelector(".banked-training-locations").textContent).toContain("Bob");
    expect(shards.querySelector(".banked-training-locations").textContent).toContain(recipient);
    expect(shards.querySelector(".banked-training-locations").textContent).not.toContain(other);
    expect(shards.querySelector(".banked-other-owners").textContent).toContain(other);

    container.querySelector(`input[type="radio"][value="${other}"]`).click();
    await nextTick();

    expect(bones.textContent).toContain("8 banked");
    expect(shards.querySelector(".banked-training-locations").textContent).toContain(other);
    expect(shards.querySelector(".banked-other-owners").textContent).toContain(recipient);
    expect(shards.querySelector(".banked-ingredient-missing").textContent).toContain("1 / 2");
    expect(container.querySelector(".banked-experience-total strong").textContent).toBe(aliceXp === 0 ? "0" : "2,000");
  },
);

it("shows the largest individual Smithing gain with the recipient's synced gauntlets", async () => {
  const items = new Map([
    [444, new Map([["@SHARED", { Bank: 10 }]])],
    [776, new Map([["Bob", { Bank: 1 }]])],
  ]);
  useGroupStore.mockReturnValue({
    loaded: true,
    memberNames: ["Alice", "Bob"],
    items,
    memberStates: new Map([
      ["Alice", { skills: { Smithing: 200_000_000 } }],
      ["Bob", { skills: { Smithing: 1_000_000 } }],
    ]),
  });
  useMemberSkills.mockReturnValue(ref(undefined));
  useGameDataStore.mockReturnValue({
    gameData: { items: new Map(Object.entries(itemData).map(([id, item]) => [Number(id), item])) },
  });
  fetchVersionedData.mockResolvedValue({ recipes: { Smithing: catalogue.recipes.Smithing } });
  const container = document.createElement("div");
  const app = createTestApplication(BankedExperience);
  app.use(createTestPinia());
  app.mount(container);

  await vi.waitFor(() => expect(container.querySelector(".banked-training-score-text")?.textContent).toContain("Bob"));
  const gains = [...container.querySelectorAll(".banked-member-gain")].map((cell) => parseInt(cell.textContent, 10));
  expect(gains).toEqual([225, 562]);
  expect(Number(container.querySelector(".banked-experience-total strong").textContent)).toBe(Math.max(...gains));
});
