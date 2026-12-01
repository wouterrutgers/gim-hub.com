import { expect, it } from "vite-plus/test";
import { buildWrapped } from "../../components/wrapped/wrapped-data";

function sample(time, attack, crafting = 0) {
  return { time: new Date(time), data: [0, attack, 0, 0, crafting, ...new Array(19).fill(0)] };
}

it("recaps observed gains and retained activity without treating account totals as progress", function recapRecordedProgress() {
  const history = {
    start: new Date("2026-01-01T00:00:00Z"),
    end: new Date("2026-10-24T12:00:00Z"),
    members: new Map([
      [
        "Alice",
        [
          sample("2025-12-31T23:00:00Z", 100_000, 13_034_000),
          sample("2026-01-01T00:00:00Z", 100_200, 13_034_100),
          sample("2026-10-24T11:00:00Z", 100_300, 13_034_431),
        ],
      ],
      ["Bob", [sample("2026-07-10T12:00:00Z", 10_000_000), sample("2026-10-24T11:00:00Z", 10_000_200)]],
      ["Carol", []],
    ]),
  };
  const memberStates = new Map([
    ["Alice", { id: 1 }],
    ["Bob", { id: 2 }],
    ["Carol", { id: 3 }],
    ["@SHARED", { id: 4 }],
  ]);
  const memberColors = new Map([
    ["Alice", { hueDegrees: 100 }],
    ["Bob", { hueDegrees: 200 }],
    ["Carol", { hueDegrees: 300 }],
  ]);
  const collections = new Map([
    [
      "Alice",
      new Map([
        [4151, 2],
        [11840, 0],
      ]),
    ],
    [
      "Bob",
      new Map([
        [4151, 1],
        [11840, 1],
      ]),
    ],
  ]);
  const entries = [
    {
      id: 1,
      member_id: 1,
      type: "boss",
      started_at: Date.parse("2026-10-20"),
      occurred_at: Date.parse("2026-10-20"),
      data: { boss: "Vorkath", count_type: "kill", count: 2, total_count: 500 },
    },
    {
      id: 2,
      member_id: 2,
      type: "boss",
      started_at: Date.parse("2026-10-21"),
      occurred_at: Date.parse("2026-10-21"),
      data: { boss: "Vorkath", count_type: "kill", count: 3, total_count: 800 },
    },
    {
      id: 3,
      member_id: 1,
      type: "boss",
      started_at: Date.parse("2026-09-01"),
      occurred_at: Date.parse("2026-09-01"),
      data: { boss: "Vorkath", count_type: "kill", count: 100, total_count: 1000 },
    },
    {
      id: 4,
      member_id: 1,
      type: "loot",
      started_at: Date.parse("2026-10-22"),
      occurred_at: Date.parse("2026-10-22"),
      data: { item_id: 4151, quantity: 1, value: 1_800_000, new_collection_item: true },
    },
  ];

  const recap = buildWrapped({ history, memberStates, memberColors, collections, entries });

  expect(recap.experience).toBe(931);
  expect(recap.levels).toBe(1);
  expect(recap.ninetynines).toBe(1);
  expect(
    recap.members.map(function memberProgress(member) {
      return [member.name, member.experience, member.trackedFrom?.toISOString() ?? null];
    }),
  ).toEqual([
    ["Alice", 731, "2026-01-01T00:00:00.000Z"],
    ["Bob", 200, "2026-07-10T12:00:00.000Z"],
    ["Carol", 0, null],
  ]);
  expect(recap.skills[0]).toEqual({ skill: "Attack", experience: 500 });
  expect(recap.recent.bosses).toEqual([{ name: "Vorkath", type: "kill", count: 5 }]);
  expect(recap.recent.start.toISOString()).toBe("2026-09-24T12:00:00.000Z");
  expect(recap.recent.bestDrop.id).toBe(4);
  expect(recap.recent.unlocks).toBe(1);
  expect(recap.collection.unique).toBe(2);
  expect(
    recap.members.map(function collectionCount(member) {
      return member.collectionCount;
    }),
  ).toEqual([1, 2, 0]);
});
