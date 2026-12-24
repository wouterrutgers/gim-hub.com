import { gzipSync } from "node:zlib";
import { expect, it, vi } from "vite-plus/test";
import { rgb } from "../../components/live/live-model";
import { nativeGround } from "../../components/live/live-ground";
import { createLiveState } from "../../components/live/live-state";

it("rebuilds a rotated upper floor and its scenery from one region without reviving removed objects", async function world() {
  const tiles = Array(256).fill(0);
  const scene = {
    region: { regionId: 7, chunks: Array(64).fill(448), placements: [[9, 1, 0, 1, 10, 0]] },
    terrain: {
      448: {
        heights: Array.from({ length: 324 }, (_, i) => -240 * Math.floor(i / 81)),
        flags: tiles,
        overlays: tiles,
        underlays: tiles.with(65, 1),
      },
    },
    underlays: { 0: { hue: 3, hueMultiplier: 10, saturation: 150, lightness: 100 } },
    overlays: {},
    objects: {
      9: { configChangeDest: [10, 11, -1] },
      10: { id: 10, objectModels: [12] },
      11: { id: 11, objectModels: [12] },
    },
    models: {
      12: {
        vertexCount: 3,
        vertexX: [0, 10, 0],
        vertexY: [0, 0, -20],
        vertexZ: [0, 0, 5],
        vertexNormals: Array(3).fill({ x: 0, y: -256, z: 0, magnitude: 1 }),
        vertexGroups: [[0, 2], [1]],
        faceCount: 1,
        faceIndices1: [0],
        faceIndices2: [1],
        faceIndices3: [2],
        faceColors: [1000],
        faceTransparencies: [32],
        faceRenderPriorities: [3],
      },
    },
  };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ scenes: { 7: "scenes/7.json.gz" } }))
    .mockResolvedValueOnce(new Response(gzipSync(JSON.stringify(scene))));
  vi.stubGlobal("fetch", fetch);

  try {
    const receive = createLiveState();
    const source = { kind: "terrain", id: 7 * 256 + 64, x: 0, y: 1024, z: 0, yaw: 512, height: -300 };
    const first = [9, 192, 960, -300, 0, 0, 10, 1];
    const second = [9, 448, 960, -300, 0, 0, 10, 0];
    const frame = {
      version: 3,
      camera: [0, 0, -500, 0, 1, 600, 800, 600],
      actors: [],
      seq: 1,
      t: 0,
      terrain: [{ id: 1, source: { ...source, paint: [15, [13, 27, 44, 58], 16, -1], objects: [first, second] } }],
    };
    const { terrain } = await receive(frame, true);
    expect(terrain).toHaveLength(3);
    expect(terrain).toContainEqual(
      expect.objectContaining({
        v: [192, 960, -300, 192, 950, -300, 197, 960, -320],
        layers: [0, 32, 3],
        groups: [0, 1, 0],
      }),
    );
    const retained = terrain.find((mesh) => mesh.v[0] === 448);
    expect(retained.v).toEqual([448, 960, -300, 458, 960, -300, 448, 965, -320]);
    const floor = terrain.find((mesh) => mesh.f.length === 8);
    expect(floor.v).toEqual([128, 1024, -300, 128, 896, -300, 256, 896, -300, 256, 1024, -300]);
    expect(floor.f).toHaveLength(8);
    expect(floor.f).toEqual([3, 0, 2, [rgb(44), rgb(58), rgb(27)], 1, 2, 0, [rgb(13), rgb(27), rgb(58)]]);

    const update = await receive(
      { ...frame, seq: 2, t: 50, terrain: [{ id: 1, source: { ...source, objects: [second] } }] },
      false,
    );
    expect(update.terrain).toEqual([floor, retained]);
    const empty = await receive({ ...frame, seq: 3, t: 100, terrain: [{ id: 1, source }] }, false);
    expect(empty.terrain).toEqual([floor]);
    const removed = await receive({ ...frame, seq: 4, t: 150, terrain: [-1] }, false);
    expect(removed.terrain).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1][0].pathname).toBe("/scenes/7.json.gz");
  } finally {
    vi.unstubAllGlobals();
  }
});

it("fills a missing hill surface from above while keeping unrelated house floors separate", function floors() {
  const tiles = Array(256).fill(0);
  const scene = {
    region: { chunks: Array(64).fill(0) },
    terrain: {
      0: {
        heights: Array.from({ length: 324 }, (_, i) => -80 * Math.floor(i / 81)),
        flags: tiles.with(64, 8),
        overlays: tiles.with(64, 1),
        overlayPaths: tiles,
        underlays: tiles,
      },
    },
    overlays: { 0: { texture: -1, hsl: [0, 0, 50] }, 1: { texture: -1, hsl: [40, 120, 75] } },
    underlays: {},
  };
  const above = nativeGround(scene, 0, 0, 0, () => null);
  expect(above.f).toHaveLength(8);
  expect(above.v[2]).toBe(-80);
  expect(nativeGround(scene, 1, 0, 0, () => null).f).toHaveLength(0);
  expect(nativeGround(scene, 0, 0, 0, () => null, { height: 0 }).f).toHaveLength(0);
  const room = nativeGround(scene, 0, 0, 0, () => null, { height: 0, floor: 2 });
  expect(room.f).toHaveLength(64 * 8);
  expect(room.v[2]).toBe(0);
});
