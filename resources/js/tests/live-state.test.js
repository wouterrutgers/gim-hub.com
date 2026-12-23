import { expect, it } from "vite-plus/test";
import { createLiveState, ResyncRequired } from "../../components/live/live-state";

it("replays movement and terrain changes and requires a fresh snapshot after a missing delta", async function liveState() {
  const receive = createLiveState();
  const camera = [100, 100, -500, 0, 0.6, 600, 800, 600];
  const mesh = { v: [0, 0, 0, 0, 1, 0, 1, 0, 0], f: [0, 1, 2, 0x123456] };
  const floor = { id: 8, ...mesh };
  const actor = { id: "self", x: 0, y: 1, z: 0, yaw: 0 };
  const snapshot = {
    version: 2,
    seq: 4,
    t: 150,
    camera,
    terrain: [floor],
    actors: [{ ...actor, pose: 0, mesh }],
  };
  await receive(snapshot, true);
  const step = { version: 2, seq: 5, t: 201, terrain: [8, { ...mesh, id: 9 }], actors: [{ ...actor, x: 1 }] };
  const moved = await receive(step, false);
  expect(moved.camera).toEqual(camera);
  expect(moved.duration).toBe(51);
  expect(moved.terrain).toEqual([floor, { ...mesh, id: 9 }]);
  expect(moved.actors).toEqual([{ ...actor, x: 1 }]);

  const repeated = await receive({ version: 2, seq: 6, t: 240, actors: [{ ...actor, pose: 0 }] }, false);
  expect(repeated.actors[0].mesh).toEqual(mesh);
  await expect(receive({ ...step, seq: 8, t: 340 }, false)).rejects.toThrow(ResyncRequired);

  const joined = await receive({ ...snapshot, seq: 10, actors: [], terrain: [] }, true);
  expect(joined.actors).toEqual([]);
  await expect(receive({ ...step, seq: 11 }, false)).rejects.toThrow(ResyncRequired);
});

it("places repeated scenery independently and retains it after the first placement leaves", async function placements() {
  const receive = createLiveState();
  const shape = { v: [0, 0, 0, 10, 0, 0, 0, 10, 0], f: [0, 1, 2, 0] };
  const source = { kind: "objects", id: 25, x: 0, y: 0, z: 0, yaw: 0 };
  const frame = {
    version: 2,
    seq: 1,
    t: 0,
    camera: [100, 100, -500, 0, 0.6, 600, 800, 600],
    actors: [],
    terrain: [
      { id: 1, shape, source },
      { id: 2, shape: 1, source: { ...source, x: 50, yaw: 512 } },
    ],
  };
  const first = await receive(frame, true);
  expect(first.terrain[0].v).toEqual(shape.v);
  expect(first.terrain[1].v).toEqual([50, 0, 0, 50, -10, 0, 60, 0, 0]);
  const next = await receive({ version: 2, seq: 2, t: 50, actors: [], terrain: [2] }, false);
  expect(next.terrain).toEqual([first.terrain[1]]);
});
