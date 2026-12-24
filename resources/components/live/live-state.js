import { createWorld } from "./live-world";
import { playback } from "./live-reconstruction";

export class ResyncRequired extends Error {}

function requireState(condition) {
  if (!condition) {
    throw new ResyncRequired("Live snapshot required");
  }
}

export function createLiveState() {
  const world = createWorld();
  const actors = new Map();
  let seq;
  let time;
  let camera;
  let hud;

  async function sample(now, animationOnly) {
    const rendered = await Promise.all(
      Array.from(actors.values(), async (state) => {
        const { actor } = state;
        let mesh;

        try {
          const appearance = state.source.overrides?.useLocalPlayer ? actors.get("self")?.source : null;

          if (!state.play || state.appearance !== appearance) {
            state.appearance = appearance;
            const source = appearance
              ? {
                  ...appearance,
                  animation: state.source.animation,
                  frame: state.source.frame,
                  movement: state.source.movement,
                  movementFrame: state.source.movementFrame,
                  spots: state.source.spots,
                }
              : state.source;
            state.play = (await playback(source, world)) ?? (() => null);
          }

          mesh = await state.play(now - state.start);
        } catch (error) {
          console.warn("Unable to load live actor", actor.id, error);
          state.play = () => null;
        }

        if (mesh === state.mesh) {
          return animationOnly ? null : actor;
        }

        state.mesh = mesh;

        return { ...actor, mesh: mesh ?? null };
      }),
    );

    return rendered.filter(Boolean);
  }

  async function expand(frame, snapshot) {
    if (frame.version !== 3 || !Number.isSafeInteger(frame.seq) || !Number.isFinite(frame.t)) {
      throw new Error("Invalid live frame version or timestamp");
    }

    if (snapshot) {
      actors.clear();
      time = undefined;
      camera = undefined;
      hud = undefined;
    } else {
      requireState(frame.seq === seq + 1 && frame.t >= time);
    }

    seq = frame.seq;
    const duration = time === undefined ? 0 : frame.t - time;
    time = frame.t;

    if (frame.camera) {
      requireState(Array.isArray(frame.camera) && frame.camera.length <= 8);
      camera = frame.camera.concat(camera?.slice(frame.camera.length) ?? []);
    }

    if (frame.hud) {
      hud = { ...hud, ...frame.hud };
    }

    const updates = frame.actors ?? [];
    requireState(camera && Array.isArray(updates) && updates.length <= 2048);

    for (const id of frame.removed ?? []) {
      actors.delete(id);
    }

    for (const update of updates) {
      // Movement tuples retain the previous member, hits and appearance.
      if (Array.isArray(update)) {
        const [id, x, y, z, yaw] = update;
        const state = actors.get(id);
        requireState(state && update.length === 5);
        state.actor = { ...state.actor, x, y, z, yaw };

        continue;
      }

      const { source, ...actor } = update;
      const state = actors.get(actor.id) ?? {};

      if (source) {
        state.source = { ...state.source, ...source };
        state.play = undefined;
        state.start = time;
      }

      requireState(state.source);
      state.actor = actor;
      actors.set(actor.id, state);
    }

    requireState(actors.size <= 2048);

    const ground =
      snapshot || frame.terrain || (frame.camera && world.limited)
        ? world.update(frame.terrain ?? [], snapshot, camera)
        : undefined;
    const [terrain, visible] = await Promise.all([ground, sample(time, false)]);

    return { ...frame, camera, hud: frame.hud && hud, duration, terrain, actors: visible };
  }

  expand.animate = (elapsed) => sample(time + elapsed, true);

  return expand;
}
