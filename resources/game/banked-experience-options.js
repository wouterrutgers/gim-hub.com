export const trainingGear = {
  Construction: {
    label: "Carpenter's outfit",
    help: "Full set gives 2.5% bonus XP. Long and curved bones are excluded.",
    outfit: true,
  },
  Farming: { label: "Farmer's outfit", help: "Full set gives 2.5% bonus Farming XP.", outfit: true },
  Firemaking: { label: "Pyromancer outfit", help: "Full set gives 2.5% bonus Firemaking XP.", outfit: true },
  Prayer: {
    label: "Zealot's robes",
    help: "Each piece gives a 1.25% chance to save an eligible offering, up to 5% with the full set.",
    outfit: true,
    saveChancePerPiece: 1.25,
  },
  Sailing: { label: "Horizon's lure", help: "A keg on your boat gives 2.5% bonus XP when sorting salvage." },
  Smithing: { label: "Goldsmith gauntlets", help: "Smelting gold gives 56.2 XP per ore." },
};
export const outfitPieces = [
  { name: "Headwear", bonus: 4 },
  { name: "Top", bonus: 8 },
  { name: "Legwear", bonus: 6 },
  { name: "Boots", bonus: 2 },
];

function configurePrayerRecipe(recipe, { altar, zealotPieces, demonicOffering, collectSlime }) {
  const [name, experience, inputs, output, level, modifier] = recipe;
  const type = modifier?.type;
  const robeConsumption = 1 - (zealotPieces * trainingGear.Prayer.saveChancePerPiece) / 100;

  if (type === "ashes" && demonicOffering) {
    return [
      "Demonic Offering",
      experience * 3,
      inputs,
      output,
      level,
      {
        ...modifier,
        requirements: { Magic: 84 },
        cast: modifier.offeringCast,
      },
    ];
  }

  if (zealotPieces && ["ensouled-head", "bone-shards"].includes(type)) {
    return [
      name,
      experience,
      inputs,
      output,
      level,
      { ...modifier, estimated: true, primaryConsumption: robeConsumption },
    ];
  }

  if (type === "gilded-altar" && altar === "wilderness") {
    return [
      "Offer at the Wilderness altar",
      experience / (robeConsumption * 0.5),
      inputs,
      output,
      level,
      { ...modifier, estimated: true },
    ];
  }

  if (type === "gilded-altar" && altar === "sinister") {
    return [
      "Sinister Offering",
      modifier.burialExperience * 3,
      inputs,
      output,
      level,
      {
        ...modifier,
        preferred: true,
        requirements: { Magic: 92 },
        cast: [
          "Sinister Offering",
          3,
          [
            [565, 1],
            [21880, 1],
          ],
        ],
      },
    ];
  }

  if (type === "gilded-altar" && altar === "ectofuntus") {
    return [
      "Offer at the Ectofuntus",
      modifier.ectofuntusExperience / robeConsumption,
      collectSlime ? inputs : [...inputs, [4286, 1]],
      output,
      level,
      { ...modifier, preferred: true, estimated: zealotPieces > 0 },
    ];
  }

  if (["bury-bones", "bonemeal", "gilded-altar"].includes(type)) {
    const materials = type === "bonemeal" && collectSlime ? inputs.filter(([itemId]) => itemId !== 4286) : inputs;

    return [name, experience / robeConsumption, materials, output, level, { ...modifier, estimated: zealotPieces > 0 }];
  }

  return recipe;
}

const memberGearIds = {
  Construction: [[24872], [24874], [24876], [24878]],
  Farming: [
    [13646, 13647, 21253, 21254],
    [13642, 13643],
    [13640, 13641],
    [13644, 13645],
  ],
  Firemaking: [[20708], [20704], [20706], [20710]],
  Prayer: [[25438], [25434], [25436], [25440]],
  Smithing: [[776]],
};

function confirmedGearSlots(skill, items, members) {
  return memberGearIds[skill].map(
    (ids) =>
      members.length > 0 &&
      members.every((member) =>
        ids.some((id) => Object.values(items.get(id)?.get(member) ?? {}).some((quantity) => quantity > 0)),
      ),
  );
}

export function detectedOutfit(skill, items, members) {
  const slots = confirmedGearSlots(skill, items, members);

  return outfitPieces.filter((piece, index) => slots[index]).map(({ name }) => name);
}

export function memberTrainingOptions(skill, items, member, options) {
  if (trainingGear[skill]?.outfit) {
    return { ...options, outfits: { [skill]: detectedOutfit(skill, items, [member]) } };
  }

  if (skill === "Smithing") {
    return { ...options, gear: confirmedGearSlots(skill, items, [member])[0] ? [skill] : [] };
  }

  return options;
}

export function applyTrainingOptions(catalogue, options) {
  return Object.fromEntries(
    Object.entries(catalogue).map(([skill, recipes]) => [skill, configureSkillRecipes(skill, recipes, options)]),
  );
}

export function configureSkillRecipes(
  skill,
  recipes,
  { altar = "gilded", gear = [], outfits = {}, demonicOffering = false, collectSlime = false },
) {
  const pieces = outfits[skill];

  if (skill === "Prayer") {
    const zealotPieces = pieces?.length ?? 0;

    if (altar === "gilded" && !zealotPieces && !demonicOffering && !collectSlime) {
      return recipes;
    }

    return recipes.map((recipe) =>
      configurePrayerRecipe(recipe, { altar, zealotPieces, demonicOffering, collectSlime }),
    );
  }

  let bonus = gear.includes(skill) ? 25 : 0;

  if (trainingGear[skill]?.outfit && pieces) {
    bonus =
      pieces.length === outfitPieces.length
        ? 25
        : outfitPieces.reduce((total, piece) => total + (pieces.includes(piece.name) ? piece.bonus : 0), 0);
  }

  if (!bonus) {
    return recipes;
  }

  return recipes.map(function applyGear(recipe) {
    const [name, experience, inputs, output, level, modifier] = recipe;

    if (skill === "Smithing") {
      return modifier?.type === "gold-ore"
        ? ["Smelt gold with goldsmith gauntlets", 56.2, inputs, output, level]
        : recipe;
    }

    if (modifier?.type === "construction-bone") {
      return recipe;
    }

    return [
      name,
      Math.floor((Math.round(experience * 1000) * (1000 + bonus)) / 100_000) / 10,
      inputs,
      output,
      level,
      modifier,
    ];
  });
}
