import { expect, it, vi } from "vite-plus/test";
import { playback } from "../../components/live/live-reconstruction";
import { rgb } from "../../components/live/live-model";
import { createWorld } from "../../components/live/live-world";

vi.mock("../../components/live/live-assets", () => {
  function triangle(group, down) {
    return {
      vertexCount: 3,
      vertexX: [0, 1, 0],
      vertexY: [down, down, down],
      vertexZ: [0, 0, 1],
      vertexNormals: Array(3).fill({ x: 0, y: 0, z: 0, magnitude: 1 }),
      vertexGroups: group === 0 ? [[0, 1, 2]] : [[], [0, 1, 2]],
      faceCount: 1,
      faceIndices1: [0],
      faceIndices2: [1],
      faceIndices3: [2],
      faceColors: [group ? 27 : 90],
      faceTransparencies: [group ? 0 : 40],
    };
  }
  const assets = {
    palettes: { 0: { base: [27], colors: [[27, 38]], secondaryBase: [-1], secondaryColors: [[]] } },
    kits: { 0: { models: [1] } },
    items: { 5: { format: "runelite-item-v1", maleModel0: 93, femaleModel0: 2 } },
    objects: { 3: { objectModels: [2] } },
    models: { 1: triangle(1, 0), 2: triangle(0, 1) },
    skeletons: { 1: { id: 1, types: [2, 1], frameMaps: [[1], [0]] } },
    animations: {
      4: { frames: [6], durationsMs: [180], interleaveLeave: [1] },
      8: { frames: [7, 8], durationsMs: [60, 60] },
    },
    frames: {
      6: { skeleton: 1, indexFrameIds: [0], translator_x: [0], translator_y: [-64], translator_z: [0] },
      7: { skeleton: 1, indexFrameIds: [1], translator_x: [3], translator_y: [0], translator_z: [0] },
      8: { skeleton: 1, indexFrameIds: [1], translator_x: [5], translator_y: [0], translator_z: [0] },
    },
  };

  return { loadAsset: async (kind, id) => assets[kind]?.[id] ?? null };
});

it("assembles a recolored player and keeps worn equipment moving during an action", async function playerPose() {
  const sample = await playback({
    kind: "player",
    equipment: [256, 0, 2053],
    gender: 1,
    colors: [1],
    animation: 4,
    frame: 0,
    movement: 8,
    movementFrame: 0,
  });
  const first = await sample(0);
  expect(first).toEqual({
    v: [0, 0, 0, 0, 1, 0, -1, 0, 0, 3, 0, 1, 4, 0, 1, 3, 1, 1],
    f: [0, 1, 2, rgb(19), 3, 4, 5, rgb(45)],
    layers: [1, 40, 0],
  });
  expect((await sample(60)).v.slice(9)).toEqual([5, 0, 1, 6, 0, 1, 5, 1, 1]);
  expect(await sample(120)).toEqual(first);
  expect((await sample(180)).v.slice(0, 9)).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
});

it("renders an event NPC from its active models when its definition is missing", async function eventNpc() {
  const sample = await playback({ kind: "npcs", id: 17005, overrides: { models: [1] }, movement: 8, movementFrame: 0 });
  const mesh = await sample(0);
  expect(mesh.f).toHaveLength(4);
  expect(mesh.v).toHaveLength(9);
});

it("moves animated scenery along its placed axis without turning the cached model", async function rotatedObject() {
  const world = createWorld();
  const source = { kind: "objects", id: 3, type: 10, rotation: 1, animation: 8, frame: 0 };
  const sample = await playback(source, world);
  expect((await sample(0)).v.slice(3, 6)).toEqual([0, -4, 1]);
  expect((await sample(60)).v.slice(3, 6)).toEqual([0, -6, 1]);
  const stationary = await playback({ ...source, animation: -1 }, world);
  expect((await stationary(0)).v.slice(3, 6)).toEqual([0, -1, 1]);
});
