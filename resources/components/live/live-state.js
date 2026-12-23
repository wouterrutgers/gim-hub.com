import { supportedRevision } from "./live-assets";
import { reconstruct } from "./live-reconstruction";

export class ResyncRequired extends Error {}

function requireState(condition) {
  if (!condition) {
    throw new ResyncRequired("Live snapshot required");
  }
}

function sameArray(first, second) {
  if (first === second) {
    return true;
  }

  return (
    Array.isArray(first) &&
    Array.isArray(second) &&
    first.length === second.length &&
    first.every((value, i) => value === second[i] || (Array.isArray(value) && sameArray(value, second[i])))
  );
}

function place(local, source) {
  requireState([source.x, source.y, source.z, source.yaw].every(Number.isFinite));
  const angle = (source.yaw * Math.PI) / 1024;
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  const v = new Array(local.v.length);

  for (let i = 0; i < v.length; i += 3) {
    const x = local.v[i];
    const y = local.v[i + 1];
    v[i] = source.x + Math.round(x * cos + y * sin);
    v[i + 1] = source.y + Math.round(y * cos - x * sin);
    v[i + 2] = source.z + local.v[i + 2];
  }

  return { ...local, v };
}

// Keep the stream authoritative until the pack reproduces the captured mesh.
async function resolveMesh(mesh, source, revision, scenery) {
  if (!mesh || !source || supportedRevision === null || revision !== supportedRevision) {
    return mesh;
  }

  try {
    const local = await reconstruct(source, revision);

    if (!local || !sameArray(local.f, mesh.f) || !sameArray(local.layers ?? [], mesh.layers ?? [])) {
      return mesh;
    }

    if (!scenery) {
      return sameArray(local.v, mesh.v) ? local : mesh;
    }

    const { v } = place(local, source);

    return sameArray(v, mesh.v) ? { ...local, v } : mesh;
  } catch (error) {
    console.error("Unable to reconstruct live object", error);

    return mesh;
  }
}

export function createLiveState() {
  let seq;
  let revision;
  let time;
  let camera;
  let terrain = new Map();
  const actors = new Map();
  const poses = new Map();

  async function updateTerrain(entries) {
    const next = new Map();
    const shapes = new Map();
    let coordinates = 0;
    let faces = 0;
    const meshes = await Promise.all(
      entries.map(async (entry) => {
        const id = typeof entry === "number" ? entry : entry.id;
        requireState(Number.isSafeInteger(id) && !next.has(id));
        let mesh = typeof entry === "number" ? terrain.get(id) : entry;
        requireState(mesh);
        let shape = mesh.shape;

        if (typeof shape === "number") {
          shape = shapes.get(shape);
          requireState(shape);
        } else if (shape) {
          shapes.set(id, shape);
        }

        // Check the expanded size before allocating rotated vertex arrays for repeated placements.
        coordinates += (shape ?? mesh).v.length;
        faces += (shape ?? mesh).f.length;
        requireState(coordinates <= 3 * 524288 && faces <= 4 * 131072);
        next.set(id, mesh);

        if (shape) {
          const local = await resolveMesh(shape, mesh.source, revision, false);
          mesh = place(local, mesh.source);
        } else if (typeof entry !== "number") {
          mesh = await resolveMesh(mesh, mesh.source, revision, true);
        }

        const placed = mesh.id === id ? mesh : { ...mesh, id };
        next.set(id, placed);

        return placed;
      }),
    );
    terrain = next;

    return meshes;
  }

  return async function expand(frame, snapshot) {
    if (frame.version === undefined) {
      return frame;
    }

    if (frame.version !== 2 || !Number.isSafeInteger(frame.seq) || !Number.isFinite(frame.t)) {
      throw new Error("Invalid live frame version or timestamp");
    }

    if (snapshot) {
      actors.clear();
      poses.clear();
      terrain.clear();
      revision = frame.revision;
      time = undefined;
      camera = undefined;
    } else {
      requireState(frame.seq === seq + 1 && frame.t >= time);
    }

    seq = frame.seq;
    const duration = time === undefined ? 0 : frame.t - time;
    time = frame.t;
    camera = frame.camera ?? camera;
    requireState(camera && Array.isArray(frame.actors) && frame.actors.length <= 2048);

    for (const id of frame.removed ?? []) {
      actors.delete(id);
    }

    const ground = frame.terrain ? await updateTerrain(frame.terrain) : undefined;
    const changes = new Map();

    for (const { source, pose, mesh, ...actor } of frame.actors) {
      let shape = await resolveMesh(mesh, source, revision, false);

      if (pose !== undefined) {
        requireState(Number.isInteger(pose) && pose >= 0 && pose < 128);

        if (shape) {
          poses.set(pose, shape);
        } else {
          shape = poses.get(pose);
          requireState(shape);
        }
      }

      requireState(shape || actors.has(actor.id));
      actors.set(actor.id, actor);

      if (shape) {
        changes.set(actor.id, shape);
      }
    }

    requireState(actors.size <= 2048);

    return {
      ...frame,
      camera,
      duration,
      terrain: ground,
      actors: Array.from(actors.values(), (actor) => ({ ...actor, mesh: changes.get(actor.id) })),
    };
  };
}
