import { loadAsset } from "./live-assets";
import { assemble } from "./live-appearance";
import { applyClassic } from "./live-classic";
import { applyWeighted } from "./live-weighted";

const appearances = new Map();

function appearance(source, sequence) {
  const key = JSON.stringify([
    source.kind,
    source.id,
    source.npc,
    source.gender,
    source.equipment,
    source.colors,
    source.overrides,
    sequence?.leftHandItem,
    sequence?.rightHandItem,
  ]);
  const cached = appearances.get(key);

  if (cached) {
    appearances.delete(key);
    appearances.set(key, cached);

    return cached;
  }

  if (appearances.size >= 64) {
    appearances.delete(appearances.keys().next().value);
  }

  const building = assemble(source, sequence).catch((error) => {
    appearances.delete(key);

    throw error;
  });
  appearances.set(key, building);

  return building;
}

// The starting frame is supplied by the streamer. Use sender time so slow
// downloads and dropped render ticks cannot slow subsequent animation.
function timeline(sequence, start, movement) {
  const weighted = sequence.skeletalAnimation != null;
  const count = weighted ? sequence.animMayaEnd - sequence.animMayaStart : sequence.frames?.length;

  if (!count || !Number.isInteger(start) || start < 0 || start >= count) {
    return null;
  }

  const ends = [];
  let duration = 0;

  for (let i = 0; i < count; i++) {
    duration += weighted ? 20 : Math.max(20, sequence.durationsMs[i]);
    ends.push(duration);
  }

  const step = sequence.frameStep > 0 && sequence.frameStep <= count ? sequence.frameStep : movement ? count : 0;
  const loopStart = ends[count - step - 1] ?? 0;
  const loop = duration - loopStart;

  return (elapsed) => {
    let time = (ends[start - 1] ?? 0) + elapsed;

    if (time >= duration) {
      if (!loop || (!movement && time - loopStart >= loop * sequence.maxLoops)) {
        return -1;
      }

      time = loopStart + ((time - loopStart) % loop);
    }

    return weighted ? Math.floor(time / 20) : ends.findIndex((end) => time < end);
  };
}

async function pose(sequence, index) {
  if (!sequence || index < 0) {
    return null;
  }

  if (sequence.skeletalAnimation != null) {
    const curves = await loadAsset("skeletal-animations", sequence.skeletalAnimation);
    const skeleton = curves && (await loadAsset("skeletons", curves.skeleton));

    return skeleton && { sequence, frame: index, curves, skeleton };
  }

  const frame = await loadAsset("frames", sequence.frames[index]);
  const skeleton = frame?.indexFrameIds && (await loadAsset("skeletons", frame.skeleton));

  return skeleton && { sequence, frame, skeleton };
}

function transform(mesh, definition, turns = (definition?.rotation ?? 0) / 90) {
  if (!definition && !turns) {
    return;
  }

  const width = definition?.widthScale ?? definition?.resizeX ?? 128;
  const height = definition?.heightScale ?? definition?.resizeY ?? 128;

  for (let i = 0; i < mesh.v.length; i += 3) {
    let x = Math.trunc((mesh.v[i] * width) / 128);
    let y = Math.trunc((mesh.v[i + 1] * width) / 128);

    if (turns & 1) {
      [x, y] = [y, -x];
    }

    mesh.v[i] = turns & 2 ? -x : x;
    mesh.v[i + 1] = turns & 2 ? -y : y;
    mesh.v[i + 2] = Math.trunc((mesh.v[i + 2] * height) / 128);
  }
}

function attach(mesh, effect, height) {
  const vertex = mesh.v.length / 3;
  const face = mesh.f.length / 4;

  for (let i = 0; i < effect.v.length; i += 3) {
    mesh.v.push(effect.v[i], effect.v[i + 1], effect.v[i + 2] - height);
  }

  for (let i = 0; i < effect.f.length; i += 4) {
    mesh.f.push(vertex + effect.f[i], vertex + effect.f[i + 1], vertex + effect.f[i + 2], effect.f[i + 3]);
  }

  for (let i = 0; i < (effect.layers?.length ?? 0); i += 3) {
    mesh.layers ??= [];
    mesh.layers.push(face + effect.layers[i], effect.layers[i + 1], effect.layers[i + 2]);
  }
}

function posedMesh(base, action, movement) {
  const mesh = { ...base, v: base.v.slice(), layers: base.layers?.slice() };
  const active = action ?? movement;

  if (!active) {
    return mesh;
  }

  const apply = active.curves ? applyWeighted : applyClassic;
  const blend = action && movement && Boolean(action.curves) === Boolean(movement.curves);

  if (apply(mesh, active, blend ? movement : null)) {
    return mesh;
  }

  mesh.v = base.v.slice();

  if (blend && !apply(mesh, active)) {
    mesh.v = base.v.slice();
  }

  return mesh;
}

function pitchProjectile(mesh, pitch) {
  // Projectile tips face local south. Positive pitch points the tip down.
  const angle = (-pitch * Math.PI) / 1024;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  for (let i = 0; i < mesh.v.length; i += 3) {
    const north = mesh.v[i + 1];
    const down = mesh.v[i + 2];
    mesh.v[i + 1] = Math.round(north * cos - down * sin);
    mesh.v[i + 2] = Math.round(north * sin + down * cos);
  }
}

async function track(source, world) {
  const effect = source.kind === "effects";
  let object = source.kind === "objects" ? await world.object(source) : null;

  if (source.kind === "objects" && !object) {
    return null;
  }

  const id =
    effect && source.animation == null ? (await loadAsset("effects", source.id))?.animationId : source.animation;
  const [action, movement] = await Promise.all([
    id >= 0 ? loadAsset("animations", id) : null,
    source.movement >= 0 ? loadAsset("animations", source.movement) : null,
  ]);

  // Scenery is cached in its placed orientation, but animation axes are local to the model.
  const turns = action ? object?.turns : undefined;

  if (turns) {
    object = { ...object, v: object.v.slice() };
    transform(object, null, -turns);
  }

  const primary = action && timeline(action, source.frame, !!object || source.projectile);
  const secondary = movement && timeline(movement, source.movementFrame, true);

  // Missing sequences leave the underlying actor visible. Hold on to the
  // active base even if other actors cycle through the shared appearance cache.
  let currentBase;
  let usingAction;
  let previous;
  let result;

  return async (elapsed) => {
    const actionFrame = primary?.(elapsed) ?? -1;
    const movementFrame = secondary?.(elapsed) ?? -1;

    if (effect && primary && actionFrame < 0) {
      return null;
    }

    const key = `${actionFrame}/${movementFrame}`;

    if (previous === key) {
      return result;
    }

    const hasAction = actionFrame >= 0;

    if (!currentBase || usingAction !== hasAction) {
      usingAction = hasAction;
      currentBase = object ?? appearance(source, usingAction ? action : null);
    }

    const [base, actionPose, movementPose] = await Promise.all([
      currentBase,
      pose(action, actionFrame),
      pose(movement, movementFrame),
    ]);

    if (!base) {
      return null;
    }

    const mesh = posedMesh(base, actionPose, movementPose);
    transform(mesh, base.definition, turns);

    if (source.projectile && source.pitch) {
      pitchProjectile(mesh, source.pitch);
    }

    previous = key;
    result = { v: mesh.v, f: mesh.f, layers: mesh.layers };

    return result;
  };
}

export async function playback(source, world) {
  if (!source || !["player", "npcs", "effects", "objects"].includes(source.kind) || source.spots?.length > 32) {
    return null;
  }

  const spots = source.spots?.filter(([, frame]) => frame >= 0) ?? [];
  const [body, ...effects] = await Promise.all([
    track(source, world),
    ...spots.map(([id, frame]) => track({ kind: "effects", id, frame })),
  ]);

  if (!body) {
    return null;
  }

  if (!spots.length) {
    return body;
  }

  let previous = [];
  let combined;

  return async (elapsed) => {
    const parts = await Promise.all([body(elapsed), ...effects.map((sample) => sample?.(elapsed))]);

    if (!parts[0]) {
      return null;
    }

    if (parts.every((part, i) => part === previous[i])) {
      return combined;
    }

    previous = parts;
    const { v, f, layers } = parts[0];
    combined = { v: v.slice(), f: f.slice(), layers: layers?.slice() };

    for (let i = 1; i < parts.length; i++) {
      if (parts[i]) {
        attach(combined, parts[i], spots[i - 1][2]);
      }
    }

    return combined;
  };
}
