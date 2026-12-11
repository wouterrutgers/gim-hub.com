const bankedContainers = [
  "Bank",
  "Seed Vault",
  "Inventory",
  "Rune Pouch",
  "Looting bag",
  "Fossil storage",
  "Potion Storage",
  "Plank Sack",
  "Coal Bag",
  "Fish Barrel",
  "Herb sack",
  "Seed box",
  "Gem bag",
  "Chugging barrel",
  "Meat pouch",
  "Fur pouch",
  "Log basket",
  "Reagent pouch",
  "Bow string spool",
  "Sandstorm",
  "Cargo holds",
];
const roundingTolerance = 0.000_000_001;
const ingredientUnitsPerItem = 100_000;
const coinsId = 995;
const bucketOfSandId = 1783;
const emptyBucketId = 1925;
const looseSandId = 6958;

export function bankedSupplies(groupItems, memberName, aliases = {}, groupItemData) {
  const supplies = new Map();

  for (const [sourceId, owners] of groupItems) {
    const [aliasedItemId, units] = aliases[sourceId] ?? [sourceId, 1];

    for (const [owner, containers] of owners) {
      if (
        memberName &&
        owner !== memberName &&
        (!groupItemData || (owner !== "@SHARED" && !groupItemData.get(sourceId)?.tradeable))
      ) {
        continue;
      }

      for (const container of bankedContainers) {
        const isSandstormSand = sourceId === looseSandId && container === "Sandstorm";
        const quantity = containers[container] ?? 0;
        const stored = isSandstormSand
          ? Math.min(quantity, groupItems.get(emptyBucketId)?.get(owner)?.Sandstorm ?? 0)
          : quantity;

        if (stored <= 0) {
          continue;
        }

        const itemId = isSandstormSand ? bucketOfSandId : aliasedItemId;
        const supply = supplies.get(itemId) ?? { quantity: 0, locations: [] };
        supply.locations.push({ owner, container, quantity: stored, itemId: sourceId });
        supply.quantity += stored * units;

        if (!memberName && groupItemData && owner !== "@SHARED" && !groupItemData.get(sourceId)?.tradeable) {
          supply.owned ??= new Map();
          supply.owned.set(owner, (supply.owned.get(owner) ?? 0) + stored * units);
        }

        supplies.set(itemId, supply);
      }
    }
  }

  return supplies;
}

function prepareMethods(recipes, { level, levels, boost, includeOutputs }) {
  return recipes.map(function prepareMethod([name, experience, inputs, output, requiredLevel, modifier], index) {
    const requirement = Object.entries(modifier?.requirements ?? {}).find(
      ([name, minimum]) => levels && levels[name] !== undefined && levels[name] < minimum,
    );
    const availableLevel = level + (modifier?.unboostable ? 0 : boost);
    const lock = requiredLevel > availableLevel ? ["", requiredLevel] : requirement;
    const costs = inputs.map(function scaleCost([itemId, quantity], index) {
      const consumption = index === 0 ? (modifier?.primaryConsumption ?? 1) : 1;

      return [itemId, Math.round(quantity * consumption * ingredientUnitsPerItem)];
    });

    return {
      index,
      name,
      experience,
      inputs,
      costs,
      output,
      level: requiredLevel,
      modifier,
      lock,
      primary: inputs[0][0],
      preparationCoinCost:
        !experience && output ? (inputs.find(([itemId]) => itemId === coinsId)?.[1] ?? 0) / inputs[0][1] : 0,
      batches: 0,
      casts: 0,
      wineIngredients:
        includeOutputs === false && modifier?.wineIngredients?.length > 1 ? undefined : modifier?.wineIngredients,
      preparedWine: 0,
    };
  });
}

function availableIngredient(method, index, stock) {
  const [itemId] = method.costs[index];

  const banked = stock.get(itemId) ?? 0;

  if (index !== 1 || !method.wineIngredients) {
    return banked;
  }

  const jugs = Math.min(
    ...method.wineIngredients.map(([ingredient, quantity]) =>
      Math.floor((stock.get(ingredient) ?? 0) / (ingredientUnitsPerItem * quantity)),
    ),
  );

  return banked + jugs * ingredientUnitsPerItem;
}

function canUseMethod(method, selected, excluded) {
  const selectedIndex = selected.get(method.primary);

  return (
    !method.lock && !excluded?.has(method.primary) && (selectedIndex === undefined || selectedIndex === method.index)
  );
}

function preparationExperience(methods, selected, players, stock, excluded, itemData) {
  const recipesByPrimary = Map.groupBy(methods, ({ primary }) => primary);
  const preparations = new Map();

  for (const method of methods) {
    if (method.experience || !method.output) {
      continue;
    }

    const [product, quantity] = method.output;
    const nextRecipes = recipesByPrimary.get(product) ?? [];
    function followUpRate(availableStock) {
      return Math.max(
        0,
        ...nextRecipes.map(function achievableRate(next) {
          if (!canUseMethod(next, selected, excluded)) {
            return 0;
          }

          const hasSecondaries = next.costs
            .slice(1)
            .every(([, units], index) => availableIngredient(next, index + 1, availableStock) >= units);

          return hasSecondaries ? next.experience / next.inputs[0][1] : 0;
        }),
      );
    }

    const ranked = players
      .map((player) => ({
        player,
        rate: followUpRate(itemData?.get(product)?.tradeable ? stock : player) * quantity,
      }))
      .sort((left, right) => right.rate - left.rate);
    preparations.set(method, {
      players: ranked.map(({ player }) => player),
      experience: ranked.find(({ player }) => availableBatches(method, player) >= 1)?.rate ?? 0,
    });
  }

  return preparations;
}

function allocateCasts(method, batches, stock, castSlots) {
  const [spell, capacity, reagents] = method.modifier.cast;
  const availableSlots = castSlots.get(spell) ?? 0;
  const possibleCasts = Math.min(
    ...reagents.map(([itemId, quantity]) =>
      Math.floor((stock.get(itemId) ?? 0) / (quantity * ingredientUnitsPerItem) + roundingTolerance),
    ),
  );
  const allocatedBatches = Math.min(batches, availableSlots + possibleCasts * capacity);
  const castsUsed = Math.ceil(Math.max(0, allocatedBatches - availableSlots) / capacity);
  castSlots.set(spell, availableSlots + castsUsed * capacity - allocatedBatches);
  method.casts += castsUsed;

  for (const [itemId, quantity] of reagents) {
    stock.spend(itemId, quantity * ingredientUnitsPerItem * castsUsed);
  }

  return allocatedBatches;
}

function trainingStocks(supplies, itemData) {
  const total = new Map();
  const shared = new Map();
  const byOwner = new Map();

  for (const [itemId, { quantity, owned }] of supplies) {
    const units = Math.round(quantity * ingredientUnitsPerItem);
    total.set(itemId, units);
    let sharedUnits = units;

    for (const [owner, ownedQuantity] of owned ?? []) {
      const inventory = byOwner.get(owner) ?? new Map();
      const ownedUnits = Math.round(ownedQuantity * ingredientUnitsPerItem);
      inventory.set(itemId, ownedUnits);
      byOwner.set(owner, inventory);
      sharedUnits -= ownedUnits;
    }

    shared.set(itemId, sharedUnits);
  }

  if (!byOwner.size) {
    byOwner.set(undefined, new Map());
  }

  const players = Array.from(byOwner.values(), (inventory) => ({
    castSlots: new Map(),
    get(itemId) {
      return (inventory.get(itemId) ?? 0) + (shared.get(itemId) ?? 0);
    },
    spend(itemId, units) {
      const owned = inventory.get(itemId) ?? 0;
      const used = Math.min(owned, units);
      inventory.set(itemId, owned - used);
      shared.set(itemId, (shared.get(itemId) ?? 0) - (units - used));
      total.set(itemId, (total.get(itemId) ?? 0) - units);
    },
    add(itemId, units) {
      const destination = itemData?.get(itemId)?.tradeable ? shared : inventory;
      destination.set(itemId, (destination.get(itemId) ?? 0) + units);
      total.set(itemId, (total.get(itemId) ?? 0) + units);
    },
  }));

  return { total, players };
}

function availableBatches(method, stock) {
  return Math.min(
    ...method.costs.map(([, units], index) => {
      const available = availableIngredient(method, index, stock) / units;

      return index === 0 && method.modifier?.primaryConsumption ? available : Math.floor(available + roundingTolerance);
    }),
  );
}

function prepareWine(method, batches, player, produced) {
  const [wineId, units] = method.costs[1];
  const banked = player.get(wineId) ?? 0;
  const jugs = Math.max(0, Math.ceil((units * batches - banked) / ingredientUnitsPerItem - roundingTolerance));

  for (const [itemId, quantity] of method.wineIngredients) {
    player.spend(itemId, jugs * quantity * ingredientUnitsPerItem);
  }

  method.preparedWine += jugs;
  player.add(wineId, jugs * ingredientUnitsPerItem);
  produced.set(wineId, (produced.get(wineId) ?? 0) + jugs);
}

function allocate(supplies, methods, { choices, excluded, includeOutputs = true, itemData }) {
  const { total: stock, players } = trainingStocks(supplies, itemData);
  const produced = new Map();
  const preferred = new Map(
    methods.filter((method) => method.modifier?.preferred).map((method) => [method.primary, method.index]),
  );
  const selected = new Map([...preferred, ...choices]);
  const ingredientIds = new Set(methods.flatMap(({ inputs }) => inputs.map(([itemId]) => itemId)));
  const preparationValues = includeOutputs
    ? preparationExperience(methods, selected, players, stock, excluded, itemData)
    : new Map();

  methods.sort(function rankMethods(left, right) {
    const chosenLeft = choices.get(left.primary) === left.index;
    const chosenRight = choices.get(right.primary) === right.index;
    const leftRate = (preparationValues.get(left)?.experience ?? left.experience) / left.inputs[0][1];
    const rightRate = (preparationValues.get(right)?.experience ?? right.experience) / right.inputs[0][1];

    return (
      Number(chosenRight) - Number(chosenLeft) ||
      rightRate - leftRate ||
      Number(Boolean(supplies.get(right.primary)?.owned)) - Number(Boolean(supplies.get(left.primary)?.owned)) ||
      left.preparationCoinCost - right.preparationCoinCost
    );
  });

  let producedIngredients;

  do {
    producedIngredients = false;

    for (const method of methods) {
      if (
        !canUseMethod(method, selected, excluded) ||
        (!includeOutputs && !method.experience) ||
        !stock.get(method.primary)
      ) {
        continue;
      }

      for (const player of preparationValues.get(method)?.players ?? players) {
        let batches = availableBatches(method, player);

        if (method.modifier?.cast && batches > 0) {
          batches = allocateCasts(method, batches, player, player.castSlots);
        }

        if (batches < roundingTolerance) {
          continue;
        }

        if (method.wineIngredients) {
          prepareWine(method, batches, player, produced);
        }

        for (const [itemId, units] of method.costs) {
          player.spend(itemId, Math.min(player.get(itemId), units * batches));
        }

        method.batches += batches;

        if (includeOutputs && method.output && ingredientIds.has(method.output[0])) {
          const [itemId, quantity] = method.output;
          player.add(itemId, Math.round(quantity * ingredientUnitsPerItem * batches));
          produced.set(itemId, (produced.get(itemId) ?? 0) + quantity * batches);
          producedIngredients = true;

          break;
        }
      }

      if (producedIngredients) {
        break;
      }
    }
  } while (producedIngredients);

  return { stock, produced, selected, players };
}

function earnedExperience(method) {
  const [batchesPerBonus, bonus] = method.modifier?.experienceBonus ?? [1, 0];
  const experience = method.experience * method.batches + Math.floor(method.batches / batchesPerBonus) * bonus;

  return Math.round(experience * 1000);
}

export function calculateSkillExperience(
  supplies,
  recipes,
  {
    choices = new Map(),
    level = Infinity,
    levels,
    boost = 0,
    plankMethod = "sawmill",
    excluded,
    includeOutputs,
    itemData,
  } = {},
) {
  const methods = prepareMethods(recipes, { level, levels, boost, includeOutputs }).filter(
    ({ modifier }) => !modifier?.plankMethod || modifier.plankMethod === plankMethod,
  );
  const methodsByItem = Map.groupBy(methods, ({ primary }) => primary);
  const { stock, produced, selected, players } = allocate(supplies, methods, {
    choices,
    excluded,
    includeOutputs,
    itemData,
  });
  const rows = [];
  let experience = 0;

  for (const [itemId, options] of methodsByItem) {
    const quantity = supplies.get(itemId)?.quantity ?? 0;
    const fromPlan = produced.get(itemId) ?? 0;

    if (quantity + fromPlan === 0) {
      continue;
    }

    const applied = options.filter(({ batches }) => batches > 0);

    if (applied.length === 0) {
      applied.push(
        options.find(({ index }) => index === selected.get(itemId)) ??
          options.find((option) => !option.lock) ??
          options[0],
      );
    }

    for (const [position, method] of applied.entries()) {
      const primaryPerBatch = method.costs[0][1];
      const remainingPrimary = position === 0 ? (stock.get(itemId) ?? 0) : 0;
      const targetBatches = Math.max(
        1,
        method.batches + Math.floor(remainingPrimary / primaryPerBatch + roundingTolerance),
      );
      const rowExperience = earnedExperience(method);
      experience += rowExperience;
      rows.push({
        itemId,
        quantity: position === 0 ? quantity : 0,
        fromPlan: position === 0 ? fromPlan : 0,
        followUp: position > 0,
        options: position === 0 ? options : [],
        selection: choices.get(itemId),
        method,
        ready: method.batches * (method.output?.[1] ?? primaryPerBatch / ingredientUnitsPerItem),
        experience: rowExperience / 1000,
        ownershipLimited:
          players.length > 1 &&
          availableBatches(method, stock) >= 1 &&
          players.every((player) => availableBatches(method, player) < 1),
        materials: describeMaterials(method, targetBatches, { supplies, stock, produced, players }),
        locked: Boolean(method.lock),
        excluded: excluded?.has(itemId),
        usedElsewhere: remainingPrimary === 0 && method.batches === 0,
      });
    }
  }

  rows.sort((left, right) => Number(supplies.has(right.itemId)) - Number(supplies.has(left.itemId)));

  return { total: experience / 1000, rows };
}

function describeMaterials(method, targetBatches, { supplies, stock, produced, players }) {
  function describeIngredient(itemId, requiredUnits, usedUnits) {
    const remainingUnits = stock.get(itemId) ?? 0;
    const initialQuantity = (supplies.get(itemId)?.quantity ?? 0) + (produced.get(itemId) ?? 0);
    const usedElsewhere = Math.max(
      0,
      Math.round(initialQuantity - (remainingUnits + usedUnits) / ingredientUnitsPerItem),
    );
    const availableUnits = remainingUnits + usedUnits;
    const required = Math.ceil(requiredUnits / ingredientUnitsPerItem - roundingTolerance);
    const missing = Math.max(
      0,
      Math.ceil((requiredUnits - availableUnits) / ingredientUnitsPerItem - roundingTolerance),
    );

    return { itemId, required, missing, usedElsewhere };
  }

  const materials = method.costs.map(function describeInput([itemId, perBatch]) {
    return describeIngredient(itemId, targetBatches * perBatch, method.batches * perBatch);
  });

  if (method.preparedWine) {
    for (const [itemId, quantity] of method.wineIngredients) {
      const used = method.preparedWine * quantity * ingredientUnitsPerItem;
      materials.push(describeIngredient(itemId, used, used));
    }
  }

  if (method.modifier?.cast) {
    const [spell, capacity, reagents] = method.modifier.cast;
    const remaining = Math.max(
      0,
      targetBatches - method.batches - players.reduce((sum, player) => sum + (player.castSlots.get(spell) ?? 0), 0),
    );
    const casts = Math.ceil(remaining / capacity);

    for (const [itemId, quantity] of reagents) {
      if (method.casts + casts > 0) {
        const unitsPerCast = quantity * ingredientUnitsPerItem;
        materials.push(describeIngredient(itemId, (method.casts + casts) * unitsPerCast, method.casts * unitsPerCast));
      }
    }
  }

  return materials;
}
