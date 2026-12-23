import { expect, it, vi } from "vite-plus/test";
import { reconstruct } from "../../components/live/live-reconstruction";

vi.mock("../../components/live/live-assets", () => {
  const assets = {
    kits: { 0: { models: [1], palette: { 27: [0, [27, 38]] } } },
    items: { 5: { byGender: [[93], [2]] } },
    models: {
      1: { v: [0, 0, 0, 1, 0, 0, 0, 1, 0], f: [0, 1, 2, 27], groups: [1, 1, 1] },
      2: { v: [0, 0, 1, 1, 0, 1, 0, 1, 1], f: [0, 1, 2, 90], groups: [0, 0, 0], layers: [0, 40, 0] },
    },
    skeletons: { 1: { bones: [1, 0] } },
    animations: { 4: { skeleton: 1, poses: [6], movementBones: [1] }, 8: { skeleton: 1, poses: [7] } },
    poses: {
      6: { transforms: [[0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]] },
      7: { transforms: [null, [1, 0, 0, 3, 0, 1, 0, 0, 0, 0, 1, 0]] },
    },
  };

  return { supportedRevision: 42, loadAsset: async (kind, id) => assets[kind]?.[id] ?? null };
});

it("assembles a recolored player and keeps worn equipment moving during an action", async function playerPose() {
  const player = {
    kind: "player",
    equipment: [256, 0, 2053],
    gender: 1,
    colors: [1],
    animation: 4,
    frame: 0,
    movement: 8,
    movementFrame: 0,
  };

  const mesh = await reconstruct(player, 42);

  expect(mesh).toEqual({
    v: [0, 0, 0, 0, 1, 0, -1, 0, 0, 3, 0, 1, 4, 0, 1, 3, 1, 1],
    f: [0, 1, 2, 38, 3, 4, 5, 90],
    layers: [1, 40, 0],
  });
});
