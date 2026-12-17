import { expect, it } from "vite-plus/test";
import { buildActivityRecap } from "../../game/activity-recap";
import { activityComparisonRows } from "../../game/activity-comparison";

function skills(attack, sailing) {
  return [0, attack, ...new Array(21).fill(0), sailing];
}

it("uses the same measured gains in highlights, timeline and comparison across a running session", function measuredProgress() {
  const members = new Map([
    ["Alice", { id: 1 }],
    ["Bob", { id: 2 }],
  ]);
  const recap = {
    started_at: 100,
    ended_at: 500,
    entries: [
      { member_id: 2, type: "xp", started_at: 50, occurred_at: 400, data: { skills: { Attack: 1000 } } },
      {
        member_id: 2,
        type: "level",
        started_at: 300,
        occurred_at: 300,
        data: { skill: "Attack", before: 98, after: 99 },
      },
      {
        member_id: 2,
        type: "quest",
        started_at: 450,
        occurred_at: 450,
        data: { quest_id: 1, quest_name: "Cook's Assistant" },
      },
    ],
    skills: [{ member_id: 2, before: skills(13_034_400, 14_391_159), after: skills(13_034_431, 14_391_161) }],
  };

  const period = buildActivityRecap(recap, members, 1);

  expect(period).toMatchObject({
    partial: false,
    experience: 33,
    levels: 1,
    players: [{ name: "Bob", entry: { type: "level", started_at: 300, data: { skill: "Attack", after: 99 } } }],
    entries: [
      { type: "quest" },
      { type: "level" },
      { type: "xp", periodTotal: true, data: { skills: { Attack: 31, Sailing: 2 } } },
    ],
  });
  expect(activityComparisonRows(period.entries, {})).toContainEqual(
    expect.objectContaining({ key: "xp:total", value: "33" }),
  );
});

it("ranks new collection items above quests and keeps unknown gains separate from observed progress", function missingBaseline() {
  const members = new Map([
    ["Alice", { id: 1 }],
    ["Bob", { id: 2 }],
    ["Carol", { id: 3 }],
  ]);
  const recap = {
    started_at: 100,
    ended_at: 500,
    entries: [
      { member_id: 2, type: "quest", data: { quest_id: 1 } },
      { member_id: 3, type: "loot", data: { new_collection_item: true, item_id: 4151 } },
      { member_id: 3, type: "loot", data: { value: 5_000_000, item_id: 11286 } },
    ],
    skills: [{ member_id: 2, before: skills(0, 0), after: skills(200, 0) }],
  };

  const period = buildActivityRecap(recap, members, 1);

  expect(period).toMatchObject({
    partial: true,
    experience: 200,
    levels: 2,
    players: [
      { name: "Carol", experience: null, levels: null, entry: { data: { item_id: 4151 } } },
      { name: "Bob", experience: 200, levels: 2, entry: { type: "quest" } },
    ],
  });
});

it("omits a recap when only the viewer, shared storage or former members progressed", function noTeammates() {
  const members = new Map([
    ["Alice", { id: 1 }],
    ["Bob", { id: 2 }],
    ["@SHARED", { id: 3 }],
  ]);
  const recap = {
    started_at: 100,
    ended_at: 500,
    entries: [{ member_id: 4, type: "quest", data: { quest_id: 1 } }],
    skills: [
      { member_id: 1, before: skills(0, 0), after: skills(100, 0) },
      { member_id: 2, before: skills(500, 0), after: skills(500, 0) },
      { member_id: 3, before: skills(0, 0), after: skills(100, 0) },
    ],
  };

  expect(buildActivityRecap(recap, members, 1)).toBeNull();
});
