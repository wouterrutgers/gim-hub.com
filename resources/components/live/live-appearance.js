import { loadAsset } from "./live-assets";
import { nativeModel } from "./live-model";

const KIT_OFFSET = 256;
const ITEM_OFFSET = 2048;

function wornItems(equipment, sequence) {
  const slots = equipment.slice();

  // Sequences still encode items from 512. Zero hides the held item for this action.
  for (const [slot, item] of [
    [3, sequence?.rightHandItem],
    [5, sequence?.leftHandItem],
  ]) {
    if (item >= 0) {
      slots[slot] = item === 0 ? 0 : item - 512 + ITEM_OFFSET;
    }
  }

  return slots.map((id, slot) => ({ id, slot })).filter(({ id }) => id >= KIT_OFFSET);
}

function customize(definition, override) {
  if (!override) {
    return definition;
  }

  const result = { ...definition };

  if (override.models?.length) {
    result.models = override.models.filter((id) => id >= 0 && id !== 65535);
  }

  for (const [field, values] of [
    ["recolorToReplace", override.colors],
    ["retextureToReplace", override.textures],
  ]) {
    const original = definition[field] ?? definition[field === "recolorToReplace" ? "colorReplace" : "textureReplace"];

    if (values?.length && values.length === original?.length) {
      result[field] = values.map((value) => (value << 16) >> 16);
    }
  }

  return result;
}

function playerPart(definition, gender, colors, palette) {
  const item = definition.format === "runelite-item-v1";
  const body = gender === 1 ? "female" : "male";
  const ids = item
    ? [0, 1, 2].map((index) => definition[body + "Model" + index]).filter((id) => id >= 0)
    : definition.models;
  const find = definition.colorFind ?? definition.recolorToFind ?? [];
  const replace = definition.recolorToReplace ?? definition.colorReplace;
  const recolors = new Map(find.map((color, i) => [color, replace[i]]));

  // Apply body colors after equipment recolors, before lighting converts HSL to RGB.
  function dye(from, to) {
    if (to == null) {
      return;
    }

    for (const [color, value] of recolors) {
      if (value === from) {
        recolors.set(color, to);
      }
    }

    if (!recolors.has(from)) {
      recolors.set(from, to);
    }
  }

  palette.base.forEach((base, i) => {
    dye(base, palette.colors[i][colors[i]]);
    dye(palette.secondaryBase[i], palette.secondaryColors[i][colors[i]]);
  });

  return {
    ids,
    definition: {
      offsetHeight: item ? definition[body + "Offset"] : 0,
      recolorToFind: [...recolors.keys()],
      recolorToReplace: [...recolors.values()],
      retextureToFind: definition.textureFind ?? definition.retextureToFind,
      retextureToReplace: definition.retextureToReplace ?? definition.textureReplace,
    },
  };
}

async function playerParts(source, sequence) {
  if (!Array.isArray(source.equipment) || source.equipment.length > 12 || !Array.isArray(source.colors)) {
    return null;
  }

  const worn = wornItems(source.equipment, sequence);
  const [palette, ...parts] = await Promise.all([
    loadAsset("palettes", 0),
    ...worn.map(({ id }) =>
      id >= ITEM_OFFSET ? loadAsset("items", id - ITEM_OFFSET) : loadAsset("kits", id - KIT_OFFSET),
    ),
  ]);

  if (!palette || parts.includes(null)) {
    return null;
  }

  return parts.map((part, i) => {
    const { id, slot } = worn[i];
    const override = source.equipment[slot] === id ? source.overrides?.[slot] : null;

    return playerPart(customize(part, override), source.gender, source.colors, palette);
  });
}

export function combine(meshes) {
  if (meshes.length === 1) {
    return meshes[0];
  }

  const output = { v: [], f: [] };
  const vertices = new Map();

  for (const mesh of meshes) {
    const face = output.f.length / 4;
    const indices = [];

    // Shared vertices at part seams should contribute only once to animation pivots.
    for (let i = 0; i < mesh.v.length; i += 3) {
      const key = `${mesh.v[i]},${mesh.v[i + 1]},${mesh.v[i + 2]}`;

      if (!vertices.has(key)) {
        const index = vertices.size;
        vertices.set(key, index);
        output.v.push(mesh.v[i], mesh.v[i + 1], mesh.v[i + 2]);

        for (const group of ["groups", "animayaGroups", "animayaScales"]) {
          if (mesh[group]) {
            output[group] ??= [];
            output[group][index] = mesh[group][i / 3];
          }
        }
      }

      indices.push(vertices.get(key));
    }

    for (let i = 0; i < mesh.f.length; i += 4) {
      output.f.push(indices[mesh.f[i]], indices[mesh.f[i + 1]], indices[mesh.f[i + 2]], mesh.f[i + 3]);
    }

    if (mesh.faceGroups) {
      output.faceGroups ??= [];
      mesh.faceGroups.forEach((group, i) => {
        output.faceGroups[face + i] = group;
      });
    }

    for (let i = 0; i < (mesh.layers?.length ?? 0); i += 3) {
      output.layers ??= [];
      output.layers.push(face + mesh.layers[i], mesh.layers[i + 1], mesh.layers[i + 2]);
    }
  }

  return output;
}

export async function assemble(source, sequence) {
  const transformed = source.kind === "player" && source.npc >= 0;
  const kind = transformed ? "npcs" : source.kind;
  let parts;
  let definition;

  if (kind === "player") {
    parts = await playerParts(source, sequence);
  } else if (kind === "npcs" || kind === "effects") {
    definition = await loadAsset(kind, transformed ? source.npc : source.id);

    // A seasonal NPC can use supplied models even when its definition is new.
    if (kind === "npcs" && !transformed && source.overrides) {
      definition = customize(definition ?? { format: "runelite-npc-v1" }, source.overrides);
    }

    if (!definition) {
      return null;
    }

    parts = [{ ids: kind === "effects" ? [definition.modelId] : definition.models, definition }];
  }

  if (!parts || parts.some((part) => !part.ids)) {
    return null;
  }

  const models = (
    await Promise.all(
      parts.flatMap((part) =>
        part.ids.map(async (id) => ({ model: await loadAsset("models", id), definition: part.definition })),
      ),
    )
  ).filter((part) => kind !== "npcs" || part.model);

  if (!models.length || models.some((part) => !part.model)) {
    return null;
  }

  const textures = new Set();

  for (const part of models) {
    const { retextureToFind, retextureToReplace, textureToFind, textureToReplace } = part.definition;
    const find = retextureToFind ?? textureToFind;
    const replace = retextureToReplace ?? textureToReplace;

    for (const id of part.model.faceTextures ?? []) {
      if (id >= 0) {
        textures.add(replace?.[find.indexOf(id)] ?? id);
      }
    }
  }

  const materials = Object.fromEntries(
    await Promise.all([...textures].map(async (id) => [id, await loadAsset("materials", id)])),
  );
  const mesh = combine(models.map((part) => nativeModel(part.model, part.definition, 0, 10, materials)));

  if (definition) {
    mesh.definition = definition;
  }

  return mesh.f.length ? mesh : null;
}
