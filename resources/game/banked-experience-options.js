export const trainingGear = {
  Construction: {
    label: "Carpenter's outfit",
    help: "Full set gives 2.5% bonus XP. Long and curved bones are excluded.",
    outfit: true,
  },
  Farming: { label: "Farmer's outfit", help: "Full set gives 2.5% bonus Farming XP.", outfit: true },
  Firemaking: { label: "Pyromancer outfit", help: "Full set gives 2.5% bonus Firemaking XP.", outfit: true },
  Sailing: { label: "Horizon's lure", help: "A keg on your boat gives 2.5% bonus XP when sorting salvage." },
  Smithing: { label: "Goldsmith gauntlets", help: "Smelting gold gives 56.2 XP per ore." },
};
export const outfitPieces = [
  { name: "Headwear", bonus: 4 },
  { name: "Top", bonus: 8 },
  { name: "Legwear", bonus: 6 },
  { name: "Boots", bonus: 2 },
];

export function applyTrainingOptions(
  catalogue,
  { altar = "gilded", zealotPieces = 0, gear = [], outfits = {}, demonicOffering = false },
) {
  const trainingCatalogue = { ...catalogue };

  if (altar !== "gilded" || zealotPieces > 0 || demonicOffering) {
    trainingCatalogue.Prayer = catalogue.Prayer.map(function configurePrayer(recipe) {
      const [name, experience, inputs, output, level, modifier] = recipe;
      const robeConsumption = 1 - zealotPieces / 80;

      if (modifier?.type === "ashes" && demonicOffering) {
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

      if (zealotPieces && ["ensouled-head", "bone-shards"].includes(modifier?.type)) {
        return [
          name,
          experience,
          inputs,
          output,
          level,
          {
            ...modifier,
            estimated: true,
            primaryConsumption: robeConsumption,
          },
        ];
      }

      if (["bury-bones", "bonemeal"].includes(modifier?.type)) {
        return [
          name,
          experience / robeConsumption,
          inputs,
          output,
          level,
          { ...modifier, estimated: zealotPieces > 0 },
        ];
      }

      if (modifier?.type !== "gilded-altar") {
        return recipe;
      }

      if (altar === "wilderness") {
        return [
          "Offer at the Wilderness altar",
          experience / (robeConsumption * 0.5),
          inputs,
          output,
          level,
          {
            ...modifier,
            estimated: true,
          },
        ];
      }

      if (altar === "sinister") {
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

      if (altar === "ectofuntus") {
        return [
          "Offer at the Ectofuntus",
          modifier.ectofuntusExperience / robeConsumption,
          [...inputs, [4286, 1]],
          output,
          level,
          { ...modifier, preferred: true, estimated: zealotPieces > 0 },
        ];
      }

      return [name, experience / robeConsumption, inputs, output, level, { ...modifier, estimated: zealotPieces > 0 }];
    });
  }

  for (const [skill, option] of Object.entries(trainingGear)) {
    const pieces = outfits[skill];
    const enabled = gear.includes(skill);
    const bonus =
      option.outfit && pieces
        ? pieces.length === outfitPieces.length
          ? 25
          : outfitPieces.reduce((total, piece) => total + (pieces.includes(piece.name) ? piece.bonus : 0), 0)
        : enabled
          ? 25
          : 0;

    if (!bonus) {
      continue;
    }

    trainingCatalogue[skill] = catalogue[skill].map(function applyGear(recipe) {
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

  return trainingCatalogue;
}
