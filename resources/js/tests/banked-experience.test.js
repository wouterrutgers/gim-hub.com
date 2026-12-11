import { expect, it } from "vite-plus/test";
import { aliases, recipes } from "../../assets/data/banked_experience.json";
import itemData from "../../assets/data/item_data.json";
import { bankedSupplies, calculateSkillExperience } from "../../game/banked-experience";
import {
  applyTrainingOptions,
  configureSkillRecipes,
  detectedOutfit,
  memberTrainingOptions,
} from "../../game/banked-experience-options";

it("estimates separate uses for the same logs and optionally includes the bows made during fletching", function sharedLogs() {
  const stock = new Map([
    [
      1515,
      new Map([
        ["Alice", { Bank: 3, "Log basket": 2, Inventory: 50 }],
        ["@SHARED", { Bank: 1 }],
      ]),
    ],
    [1777, new Map([["Bob", { "Bow string spool": 3 }]])],
  ]);

  const supplies = bankedSupplies(stock);

  expect(calculateSkillExperience(supplies, recipes.Firemaking).total).toBe(11340);
  expect(calculateSkillExperience(supplies, recipes.Fletching).total).toBe(4425);
  expect(calculateSkillExperience(supplies, recipes.Fletching, { includeOutputs: false }).total).toBe(4200);
});

it("counts cleaning herbs and limits potion XP to the available secondary ingredients", function availableSecondaries() {
  const stock = new Map([
    [207, new Map([["Alice", { Bank: 5, "Herb sack": 3 }]])],
    [227, new Map([["Alice", { Bank: 20 }]])],
    [231, new Map([["Bob", { "Reagent pouch": 3 }]])],
  ]);

  const estimate = calculateSkillExperience(bankedSupplies(stock), recipes.Herblore, { level: 38 });

  expect(estimate.rows.find(({ method }) => method.name === "Prayer potion").experience).toBe(262.5);
  expect(estimate.total).toBe(322.5);
});

it("explains why banked seeds are unavailable for a lower tier birdhouse", function sharedBirdhouseSeeds() {
  const stock = new Map([
    [1511, new Map([["Alice", { Bank: 149 }]])],
    [19669, new Map([["Alice", { Bank: 1 }]])],
    [5311, new Map([["Alice", { "Seed Vault": 7 }]])],
    [5318, new Map([["Alice", { Bank: 1 }]])],
  ]);

  const estimate = calculateSkillExperience(bankedSupplies(stock, undefined, aliases), recipes.Hunter);

  expect(estimate.rows.find(({ itemId }) => itemId === 1511)).toMatchObject({
    ready: 0,
    materials: [{ missing: 0 }, { itemId: 5318, required: 1490, missing: 1485, usedElsewhere: 10 }],
  });
});

it("plans a single conversion per log and defaults to the sawmill", function plankPreparation() {
  const supplies = new Map([
    [6333, { quantity: 20 }],
    [995, { quantity: 2499 }],
    [9075, { quantity: 6 }],
    [561, { quantity: 3 }],
    [557, { quantity: 45 }],
  ]);

  const sawmill = calculateSkillExperience(supplies, recipes.Construction);
  const plankMake = calculateSkillExperience(supplies, recipes.Construction, { plankMethod: "plank-make" });

  expect(sawmill.rows.filter(({ itemId }) => itemId === 6333)).toMatchObject([
    { method: { name: "Teak Plank" }, ready: 4 },
  ]);
  expect(plankMake.rows.filter(({ itemId }) => itemId === 6333)).toMatchObject([
    { method: { name: "Teak Plank Make" }, ready: 3 },
  ]);
  expect(sawmill.rows.find(({ itemId }) => itemId === 8780)?.fromPlan).toBe(4);
  expect(plankMake.rows.find(({ itemId }) => itemId === 8780)?.fromPlan).toBe(3);
});

it("limits Crafting XP from Sandstorm to the buckets each player can collect", function sandstormBuckets() {
  const stock = new Map([
    [1781, new Map([["Alice", { Bank: 20 }]])],
    [1783, new Map([["Alice", { Bank: 2 }]])],
    [1925, new Map([["Alice", { Sandstorm: 3 }]])],
    [
      6958,
      new Map([
        ["Alice", { Sandstorm: 8 }],
        ["Bob", { Sandstorm: 4 }],
      ]),
    ],
  ]);

  const estimate = calculateSkillExperience(bankedSupplies(stock), recipes.Crafting);

  expect(estimate.rows.find(({ method }) => method.name === "Smelt molten glass")).toMatchObject({
    ready: 5,
    experience: 100,
  });
});

it("uses up to 400 shards per jug of banked wine and counts the last partial jug", function wineCapacity() {
  const stock = new Map([
    [29381, new Map([["Alice", { Bank: 425 }]])],
    [29384, new Map([["Alice", { Inventory: 1 }]])],
    [1993, new Map([["@SHARED", { Bank: 1 }]])],
  ]);

  const estimate = calculateSkillExperience(bankedSupplies(stock, undefined, aliases), recipes.Prayer);

  expect(estimate.total).toBe(2525);
  expect(estimate.rows.map(({ ready }) => ready).sort((left, right) => left - right)).toEqual([25, 400]);
});

it("uses the Wilderness altar average only for bones assigned to the altar", function wildernessOfferings() {
  const stock = new Map([
    [536, new Map([["Alice", { Bank: 100 }]])],
    [526, new Map([["Alice", { Bank: 10 }]])],
    [25766, new Map([["Alice", { Bank: 3 }]])],
  ]);
  const supplies = bankedSupplies(stock);
  const trainingCatalogue = applyTrainingOptions(recipes, { altar: "wilderness" });
  const prayer = trainingCatalogue.Prayer;
  const buryDragonBones = prayer.findIndex(([name, , [[itemId]]]) => name === "Bury bones" && itemId === 536);

  const gilded = calculateSkillExperience(supplies, recipes.Prayer);
  const wilderness = calculateSkillExperience(supplies, prayer);
  const withBurial = calculateSkillExperience(supplies, prayer, { choices: new Map([[536, buryDragonBones]]) });

  expect(gilded.total).toBe(25387);
  expect(wilderness.total).toBe(50744);
  expect(withBurial.total).toBe(7544);
});

it("stacks Zealot's robes with the Wilderness altar and limits Ectofuntus to available slime", function prayerOptions() {
  const stock = new Map([
    [536, new Map([["Alice", { Bank: 95 }]])],
    [4286, new Map([["@SHARED", { Bank: 20 }]])],
  ]);
  const supplies = bankedSupplies(stock);
  const wilderness = applyTrainingOptions(recipes, {
    altar: "wilderness",
    outfits: { Prayer: ["Headwear", "Top", "Legwear", "Boots"] },
  });
  const ectofuntus = applyTrainingOptions(recipes, { altar: "ectofuntus" });

  expect(calculateSkillExperience(supplies, wilderness.Prayer).total).toBe(50400);
  const ectofuntusEstimate = calculateSkillExperience(supplies, ectofuntus.Prayer);
  expect(ectofuntusEstimate.total).toBe(5760);
  expect(ectofuntusEstimate.rows[0]).toMatchObject({ ready: 20, materials: [{ missing: 0 }, { missing: 75 }] });
});

it("projects Ectofuntus XP with collected slime for bones and bonemeal available to a player", function collectSlime() {
  const items = new Map([
    [536, new Map([["Alice", { Bank: 1 }]])],
    [4261, new Map([["Alice", { Bank: 2 }]])],
    [4286, new Map([["Bob", { Bank: 3 }]])],
  ]);
  const supplies = bankedSupplies(items, "Alice", aliases, new Map([[536, { tradeable: true }]]));
  const banked = configureSkillRecipes("Prayer", recipes.Prayer, { altar: "ectofuntus" });
  const collected = configureSkillRecipes("Prayer", recipes.Prayer, { altar: "ectofuntus", collectSlime: true });

  expect(calculateSkillExperience(supplies, banked).total).toBe(0);
  expect(calculateSkillExperience(supplies, collected).total).toBe(864);
});

it("requires one player to own both bonemeal and slime while sharing ordinary dragon bones only once", function groupOfferings() {
  const items = new Map([
    [4261, new Map([["Alice", { Bank: 2 }]])],
    [
      4286,
      new Map([
        ["Bob", { Bank: 2 }],
        ["Cara", { Bank: 2 }],
      ]),
    ],
    [536, new Map([["Alice", { Bank: 3 }]])],
  ]);
  const groupItemData = new Map([...items.keys()].map((id) => [id, itemData[id]]));
  const methods = configureSkillRecipes("Prayer", recipes.Prayer, { altar: "ectofuntus" });
  const estimate = () =>
    calculateSkillExperience(bankedSupplies(items, undefined, aliases, groupItemData), methods, {
      itemData: groupItemData,
    });

  const split = estimate();
  expect(split.total).toBe(864);
  expect(split.rows.find(({ itemId }) => itemId === 4261)).toMatchObject({ ready: 0, ownershipLimited: true });

  items.get(4286).set("Alice", { Bank: 2 });
  expect(estimate().total).toBe(1440);
});

it("lets the player with blessed wine turn shared dragon bones into untradeable shards", function groupPreparation() {
  const items = new Map([
    [29381, new Map([["Alice", { Bank: 10 }]])],
    [536, new Map([["Alice", { Bank: 1 }]])],
    [29386, new Map([["Bob", { Bank: 1 }]])],
  ]);
  const groupItemData = new Map([...items.keys()].map((id) => [id, itemData[id]]));
  const supplies = bankedSupplies(items, undefined, aliases, groupItemData);

  expect(calculateSkillExperience(supplies, recipes.Prayer, { itemData: groupItemData }).total).toBe(290);
});

it("applies gear to eligible training methods and leaves Construction bone rewards at their base rate", function gearOptions() {
  const supplies = bankedSupplies(
    new Map([
      [960, new Map([["Alice", { Bank: 10 }]])],
      [10976, new Map([["Alice", { Bank: 1 }]])],
      [444, new Map([["Alice", { Bank: 100 }]])],
      [1511, new Map([["Alice", { Bank: 10 }]])],
    ]),
  );
  const catalogue = applyTrainingOptions(recipes, { gear: ["Construction", "Smithing", "Firemaking"] });

  expect(calculateSkillExperience(supplies, catalogue.Construction).total).toBe(4797);
  expect(calculateSkillExperience(supplies, catalogue.Smithing).total).toBe(5620);
  expect(calculateSkillExperience(supplies, catalogue.Firemaking).total).toBe(410);
});

it("uses both potion methods by default and reports shortages for a manual choice", function chosenPotion() {
  const supplies = bankedSupplies(
    new Map([
      [99, new Map([["Alice", { Bank: 100 }]])],
      [231, new Map([["@SHARED", { Bank: 1 }]])],
      [239, new Map([["Bob", { Bank: 99 }]])],
    ]),
  );
  const methods = recipes.Herblore;
  const defencePotion = methods.findIndex(([name]) => name === "Defence potion");

  const automatic = calculateSkillExperience(supplies, methods);
  const defence = calculateSkillExperience(supplies, methods, { choices: new Map([[99, defencePotion]]) });

  expect(automatic.total).toBe(7512.5);
  expect(automatic.rows).toEqual(
    expect.arrayContaining([expect.objectContaining({ ready: 1 }), expect.objectContaining({ ready: 99 })]),
  );
  expect(automatic.rows.reduce((quantity, row) => quantity + row.quantity, 0)).toBe(100);
  expect(defence.total).toBe(7425);
  expect(defence.rows[0]).toMatchObject({ ready: 99, materials: [{ missing: 0 }, { itemId: 239, missing: 1 }] });
});

it("uses a named member’s bank and withholds XP for a method above their level", function memberTraining() {
  const supplies = bankedSupplies(
    new Map([
      [99, new Map([["Alice", { Bank: 100 }]])],
      [
        231,
        new Map([
          ["Alice", { "Reagent pouch": 20 }],
          ["Bob", { Bank: 40 }],
        ]),
      ],
    ]),
    "Alice",
  );
  const methods = recipes.Herblore;
  const prayerPotion = methods.findIndex(([name]) => name === "Prayer potion");
  const choices = new Map([[99, prayerPotion]]);

  const locked = calculateSkillExperience(supplies, methods, { choices, level: 37 });
  const available = calculateSkillExperience(supplies, methods, { choices, level: 38 });

  expect(locked.total).toBe(0);
  expect(locked.rows[0]).toMatchObject({ ready: 0, locked: true });
  expect(available.total).toBe(1750);
  expect(available.rows[0]).toMatchObject({ ready: 20, locked: false });
});

it("pools potion doses from inventory and potion storage without counting vials as doses", function staminaDoses() {
  const supplies = bankedSupplies(
    new Map([
      [3016, new Map([["Alice", { "Potion Storage": 1 }]])],
      [3018, new Map([["Alice", { Inventory: 1 }]])],
      [12640, new Map([["Alice", { Bank: 10 }]])],
    ]),
    undefined,
    aliases,
  );

  const result = calculateSkillExperience(supplies, recipes.Herblore, { excluded: new Set([3022]) });

  expect(result.rows.find(({ method }) => method.name === "Stamina potion")).toMatchObject({
    ready: 7,
    materials: [{ missing: 0 }, { itemId: 3022, required: 10, missing: 3 }],
  });
  expect(result.total).toBe(178.5);
});

it("shares unused slots between bones in the same offering cast without sharing them with Demonic Offering", function offeringCasts() {
  const stock = new Map([
    [536, new Map([["Alice", { Bank: 1 }]])],
    [6812, new Map([["Alice", { Bank: 1 }]])],
    [25766, new Map([["Alice", { Bank: 1 }]])],
    [565, new Map([["Alice", { "Rune Pouch": 1 }]])],
    [566, new Map([["Alice", { Bank: 1 }]])],
    [21880, new Map([["Alice", { Bank: 1 }]])],
  ]);
  const { Prayer } = applyTrainingOptions(recipes, { altar: "sinister", demonicOffering: true });
  const supplies = bankedSupplies(stock);

  expect(calculateSkillExperience(supplies, Prayer, { levels: { Magic: 92 } }).total).toBe(432);
  expect(calculateSkillExperience(supplies, Prayer, { levels: { Magic: 91 } }).total).toBe(30);
});

it("limits the Zealot average to the number of offerings supported by banked wine", function zealotWineCapacity() {
  const supplies = bankedSupplies(
    new Map([
      [29381, new Map([["Alice", { Bank: 400 }]])],
      [29382, new Map([["Alice", { Bank: 1 }]])],
    ]),
  );
  const { Prayer } = applyTrainingOptions(recipes, { outfits: { Prayer: ["Headwear", "Top", "Legwear", "Boots"] } });

  expect(calculateSkillExperience(supplies, Prayer).total).toBe(2400);
});

it("requires unboosted Herblore for Mixology and awards potion XP for a complete batch of paste", function mixology() {
  const oneHerb = new Map([[249, { quantity: 1 }]]);
  const threeHerbs = new Map([[249, { quantity: 3 }]]);

  expect(calculateSkillExperience(threeHerbs, recipes.Herblore, { level: 59, boost: 5 }).total).toBe(0);
  expect(calculateSkillExperience(oneHerb, recipes.Herblore, { level: 60 }).total).toBe(6);
  expect(calculateSkillExperience(threeHerbs, recipes.Herblore, { level: 60 }).total).toBe(208);
});

it("counts the lamp bonus only at fifty repairs and requires the Firemaking level", function lampRepairs() {
  const oneOrb = new Map([[10973, { quantity: 1 }]]);
  const fiftyOrbs = new Map([[10973, { quantity: 50 }]]);

  expect(calculateSkillExperience(fiftyOrbs, recipes.Crafting, { level: 52, levels: { Firemaking: 51 } }).total).toBe(
    0,
  );
  expect(calculateSkillExperience(oneOrb, recipes.Crafting, { level: 52, levels: { Firemaking: 52 } }).total).toBe(500);
  expect(calculateSkillExperience(fiftyOrbs, recipes.Crafting, { level: 52, levels: { Firemaking: 52 } }).total).toBe(
    27500,
  );
});

it("uses banked cores and reserves enough sunstone for each golem", function golemSupplies() {
  const furs = new Map([[29174, { quantity: 3 }]]);
  const supplies = new Map([...furs, [34020, { quantity: 9 }], [34022, { quantity: 1 }]]);

  expect(calculateSkillExperience(furs, recipes.Crafting).total).toBe(0);
  expect(calculateSkillExperience(supplies, recipes.Crafting).total).toBe(5530);
});

it("projects the same shared logs with each member's own levels and outfit", function memberFiremaking() {
  const items = new Map([
    [1513, new Map([["@SHARED", { Bank: 10 }]])],
    [
      20704,
      new Map([
        ["Alice", { "Costume Room": 1 }],
        ["Bob", { Bank: 0 }],
      ]),
    ],
  ]);
  const supplies = bankedSupplies(items);
  const options = { gear: ["Firemaking"] };

  function projectedGain(name, level) {
    const memberOptions = memberTrainingOptions("Firemaking", items, name, options);
    const methods = configureSkillRecipes("Firemaking", recipes.Firemaking, memberOptions);

    return calculateSkillExperience(supplies, methods, { level }).total;
  }

  expect(projectedGain("Alice", 75)).toBe(3062);
  expect(projectedGain("Bob", 75)).toBe(3038);
  expect(projectedGain("Alice", 74)).toBe(0);
});

it("counts a group outfit slot only when every member has a detected variant", function groupOutfit() {
  const items = new Map([
    [13646, new Map([["Alice", { Equipment: 1 }]])],
    [21254, new Map([["Bob", { "Costume Room": 1 }]])],
    [
      13644,
      new Map([
        ["Alice", { Bank: 1 }],
        ["Bob", { Bank: 0 }],
      ]),
    ],
    [13642, new Map([["@SHARED", { Bank: 1 }]])],
  ]);

  expect(detectedOutfit("Farming", items, ["Alice", "Bob"])).toEqual(["Headwear"]);
  expect(detectedOutfit("Farming", items, ["Alice"])).toEqual(["Headwear", "Boots"]);
  expect(detectedOutfit("Farming", items, ["Alice", "Bob", "Cara"])).toEqual([]);
});

it("projects only transferable inputs before making shards or using another member's bones", function memberSupplies() {
  const items = new Map([
    [
      10977,
      new Map([
        ["Alice", { Bank: 1 }],
        ["Bob", { Bank: 2 }],
      ]),
    ],
    [29378, new Map([["Alice", { Bank: 1 }]])],
    [29381, new Map([["Bob", { Bank: 10 }]])],
    [536, new Map([["Bob", { Bank: 1 }]])],
    [1993, new Map([["@SHARED", { Bank: 1 }]])],
  ]);
  const groupItemData = new Map([...items.keys()].map((id) => [id, itemData[id]]));
  const projection = (name, skill) =>
    calculateSkillExperience(bankedSupplies(items, name, aliases, groupItemData), recipes[skill]).total;

  expect(["Alice", "Bob", "Cara"].map((name) => projection(name, "Construction"))).toEqual([6750, 13500, 0]);
  expect(["Alice", "Bob", "Cara"].map((name) => projection(name, "Prayer"))).toEqual([515, 340, 290]);
});

it("upgrades only whole ordinary jugs with two splinters and reserves each jug once", function prepareWine() {
  const supplies = new Map([
    [29381, { quantity: 1500 }],
    [29386, { quantity: 1 }],
    [1993, { quantity: 2 }],
    [28924, { quantity: 3 }],
  ]);
  expect(calculateSkillExperience(supplies, recipes.Prayer).total).toBe(6400);
  expect(calculateSkillExperience(supplies, recipes.Prayer, { includeOutputs: false }).total).toBe(6000);

  supplies.set(29381, { quantity: 380 });
  const { Prayer } = applyTrainingOptions(recipes, { outfits: { Prayer: ["Headwear", "Top", "Legwear", "Boots"] } });
  expect(calculateSkillExperience(supplies, recipes.Prayer).total).toBe(2280);
  expect(calculateSkillExperience(supplies, Prayer).total).toBe(2400);
});
