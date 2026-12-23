import { loadAsset, supportedRevision } from "./live-assets";

// PlayerComposition.getEquipmentIds() encodes kits and worn items in separate ranges.
const KIT_OFFSET = 256;
const ITEM_OFFSET = 2048;

async function loadPose(animation, frame, revision) {
  const sequence = await loadAsset("animations", animation, revision);

  if (sequence?.poses?.[frame] == null) {
    return null;
  }

  const [skeleton, pose] = await Promise.all([
    loadAsset("skeletons", sequence.skeleton, revision),
    loadAsset("poses", sequence.poses[frame], revision),
  ]);

  if (!skeleton?.bones || !pose?.transforms) {
    return null;
  }

  return { sequence, bones: skeleton.bones, transforms: pose.transforms };
}

async function skinTransforms(source, revision) {
  const action = source.animation >= 0;
  const moving = source.movement >= 0;

  if (!action && !moving) {
    return [];
  }

  const [primary, movement] = await Promise.all([
    action && loadPose(source.animation, source.frame, revision),
    moving && loadPose(source.movement, source.movementFrame, revision),
  ]);

  if ((action && !primary) || (moving && !movement)) {
    return null;
  }

  if (action && moving && primary.sequence.skeleton !== movement.sequence.skeleton) {
    return null;
  }

  // The skeleton maps model skin groups to bones. The action can delegate some bones to movement.
  const pose = primary || movement;

  return pose.bones.map((bone) =>
    movement && pose.sequence.movementBones?.includes(bone) ? movement.transforms[bone] : pose.transforms[bone],
  );
}

function appendModel(output, model, transforms, palette, colors, height) {
  const vertexOffset = output.v.length / 3;
  const faceOffset = output.f.length / 4;

  for (let i = 0; i < model.v.length; i += 3) {
    const x = model.v[i];
    const y = model.v[i + 1];
    const z = model.v[i + 2];
    const matrix = transforms[model.groups?.[i / 3]];

    if (!matrix) {
      output.v.push(x, y, z - height);

      continue;
    }

    // Row major 3 by 4 skin matrices in local east, north, down coordinates.
    for (let row = 0; row < 12; row += 4) {
      const value = matrix[row] * x + matrix[row + 1] * y + matrix[row + 2] * z + matrix[row + 3];
      output.v.push(Math.round(value) - (row === 8 ? height : 0));
    }
  }

  function recolor(color) {
    const rule = palette[color];

    return rule?.[1][colors?.[rule[0]]] ?? color;
  }

  for (let i = 0; i < model.f.length; i += 4) {
    let color = model.f[i + 3];

    if (palette) {
      if (Number.isInteger(color)) {
        color = recolor(color);
      } else if (color.length === 3) {
        color = color.map(recolor);
      }
    }

    output.f.push(model.f[i] + vertexOffset, model.f[i + 1] + vertexOffset, model.f[i + 2] + vertexOffset, color);
  }

  if (model.layers) {
    output.layers ??= [];

    for (let i = 0; i < model.layers.length; i += 3) {
      output.layers.push(model.layers[i] + faceOffset, model.layers[i + 1], model.layers[i + 2]);
    }
  }
}

async function parts(kind, id, source, revision) {
  const definition = await loadAsset(kind, id, revision);

  if (!definition) {
    return null;
  }

  let ids = definition.models;

  if (definition.byGender) {
    ids = definition.byGender[source.gender];
  } else if (definition.parts) {
    ids = definition.parts[source.part ?? 0];
  }

  if (!Array.isArray(ids)) {
    return null;
  }

  const models = await Promise.all(ids.map((model) => loadAsset("models", model, revision)));

  if (models.some((model) => !model?.v || !model?.f)) {
    return null;
  }

  return { models, definition };
}

async function appearance(source, revision) {
  if (source.kind !== "player") {
    return [await parts(source.kind, source.id, source, revision)];
  }

  if (Number.isInteger(source.npc) && source.npc >= 0) {
    return [await parts("npcs", source.npc, source, revision)];
  }

  if (!Array.isArray(source.equipment) || source.equipment.length > 12) {
    return [];
  }

  const worn = source.equipment.filter((id) => id >= KIT_OFFSET);

  return Promise.all(
    worn.map((id) =>
      id >= ITEM_OFFSET
        ? parts("items", id - ITEM_OFFSET, source, revision)
        : parts("kits", id - KIT_OFFSET, source, revision),
    ),
  );
}

export async function reconstruct(source, revision) {
  if (!source || supportedRevision === null || revision !== supportedRevision || source.projectile) {
    return null;
  }

  if (source.kind === "terrain") {
    return loadAsset("terrain", source.id, revision);
  }

  if (!["player", "npcs", "objects", "effects"].includes(source.kind)) {
    return null;
  }

  const pieces = await appearance(source, revision);

  if (!pieces.length || pieces.includes(null)) {
    return null;
  }

  const transforms = await skinTransforms(source, revision);

  if (!transforms) {
    return null;
  }

  const output = { v: [], f: [] };

  for (const { models, definition } of pieces) {
    for (const model of models) {
      appendModel(output, model, transforms, definition.palette, source.colors, 0);
    }
  }

  for (const [id, frame, height] of source.spots ?? []) {
    const effect = await parts("effects", id, source, revision);

    if (!effect) {
      return null;
    }

    const pose = await skinTransforms({ animation: effect.definition.animation, frame }, revision);

    if (!pose) {
      return null;
    }

    for (const model of effect.models) {
      appendModel(output, model, pose, null, null, height);
    }
  }

  return output.f.length ? output : null;
}
