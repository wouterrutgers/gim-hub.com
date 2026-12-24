import { expect, it, vi } from "vite-plus/test";
import { createLiveState, ResyncRequired } from "../../components/live/live-state";

vi.mock("../../components/live/live-reconstruction", () => ({
  playback:
    async ({ id, animation }) =>
    (elapsed) => ({ v: [id, animation, elapsed], f: [] }),
}));

const camera = [100, 100, -500, 0, 0.6, 600, 800, 600];
const actor = { id: "n1", x: 0, y: 1, z: 0, yaw: 0 };
const snapshot = {
  version: 3,
  seq: 4,
  t: 150,
  camera,
  hud: { health: [96, 99], prayer: [95, 99], inventory: [42, 1] },
  actors: [{ ...actor, source: { kind: "npcs", id: 12, animation: 4 } }],
};

it("keeps local animation time across movement, merges action changes and resyncs after missing deltas", async function liveState() {
  const receive = createLiveState();
  await receive(snapshot, true);
  const step = {
    version: 3,
    seq: 5,
    t: 201,
    camera: [38],
    hud: { prayer: [94, 99] },
    actors: [[actor.id, 1, 1, 0, 512]],
  };
  const moved = await receive(step, false);
  expect(moved.camera).toEqual([38, ...camera.slice(1)]);
  expect(moved.hud).toEqual({ ...snapshot.hud, prayer: [94, 99] });
  expect(moved.actors[0]).toMatchObject({ x: 1, yaw: 512 });
  expect(moved.duration).toBe(51);
  expect(moved.actors[0].mesh.v).toEqual([12, 4, 51]);
  expect((await receive.animate(120))[0].mesh.v).toEqual([12, 4, 171]);
  const changed = await receive(
    { version: 3, seq: 6, t: 240, actors: [{ ...actor, source: { animation: 8 } }] },
    false,
  );
  expect(changed.actors[0].mesh.v).toEqual([12, 8, 0]);
  await expect(receive({ ...step, seq: 8, t: 340 }, false)).rejects.toThrow(ResyncRequired);

  const joined = await receive({ ...snapshot, seq: 10, actors: [] }, true);
  expect(joined.actors).toEqual([]);
  await expect(receive({ ...step, seq: 11 }, false)).rejects.toThrow(ResyncRequired);
});

it("keeps independent transforms and animation clocks when one of two identical actors leaves", async function placements() {
  const receive = createLiveState();
  await receive(snapshot, true);
  const second = { ...snapshot.actors[0], id: "n2", x: 50, yaw: 512 };
  const both = await receive({ version: 3, seq: 5, t: 200, actors: [second] }, false);
  expect(both.actors.map(({ x, yaw, mesh }) => [x, yaw, mesh.v[2]])).toEqual([
    [0, 0, 50],
    [50, 512, 0],
  ]);
  const next = await receive({ version: 3, seq: 6, t: 250, removed: ["n1"] }, false);
  expect(next.actors).toEqual([{ ...actor, id: "n2", x: 50, yaw: 512, mesh: { v: [12, 4, 50], f: [] } }]);
});
