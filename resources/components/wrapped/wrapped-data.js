import { skillsInBackendOrder } from "../../api/requests/group-data";
import { decomposeExperience } from "../../game/skill";
import { samplesForRange } from "../skill-graph/skill-graph-data";

export function wrappedActivityStart({ start, end }) {
  return new Date(Math.max(start.getTime(), end.getTime() - 30 * 86_400_000));
}

export function buildWrapped({ history, memberStates, memberColors, collections, entries }) {
  const members = [];
  const collectionItems = new Map();

  for (const [name, state] of memberStates) {
    if (name === "@SHARED") {
      continue;
    }

    const samples = samplesForRange(history.members.get(name) ?? [], history);
    const first = samples[0];
    const last = samples.at(-1);
    const gains = skillsInBackendOrder.map(function skillGain(skill, index) {
      const before = first?.data[index] ?? 0;
      const after = last?.data[index] ?? 0;

      return {
        skill,
        experience: Math.max(0, after - before),
        levels: decomposeExperience(after).levelReal - decomposeExperience(before).levelReal,
        maxed: before < 13_034_431 && after >= 13_034_431,
      };
    });
    const obtained = [...(collections.get(name) ?? [])].filter(function hasItem([, quantity]) {
      return quantity > 0;
    });

    for (const [identifier, quantity] of obtained) {
      collectionItems.set(identifier, (collectionItems.get(identifier) ?? 0) + quantity);
    }

    members.push({
      id: state.id,
      name,
      hue: memberColors.get(name).hueDegrees,
      trackedFrom: first ? new Date(Math.max(history.start, first.time)) : null,
      experience: gains.reduce(function sum(total, gain) {
        return total + gain.experience;
      }, 0),
      levels: gains.reduce(function sum(total, gain) {
        return total + Math.max(0, gain.levels);
      }, 0),
      ninetynines: gains.filter(function reachedNinetyNine(gain) {
        return gain.maxed;
      }).length,
      skills: gains
        .filter(function gainedExperience(gain) {
          return gain.experience > 0;
        })
        .sort(function biggestGain(left, right) {
          return right.experience - left.experience;
        }),
      collectionCount: obtained.length,
    });
  }

  const skills = skillsInBackendOrder.map(function groupSkill(skill) {
    return {
      skill,
      experience: members.reduce(function sum(total, member) {
        return (
          total +
          (member.skills.find(function matches(gain) {
            return gain.skill === skill;
          })?.experience ?? 0)
        );
      }, 0),
    };
  });
  skills.sort(function biggestGain(left, right) {
    return right.experience - left.experience;
  });
  members.sort(function biggestGain(left, right) {
    return right.experience - left.experience;
  });

  const recentStart = wrappedActivityStart(history);
  const activity = entries.filter(function inPeriod(entry) {
    return !entry.is_weekly && entry.started_at >= recentStart && entry.occurred_at <= history.end;
  });
  const bosses = new Map();
  const quests = new Set();
  const diaries = new Set();
  const unlocks = new Set();
  let bestDrop = null;

  for (const entry of activity) {
    const { data } = entry;

    if (entry.type === "boss") {
      const key = `${data.boss}:${data.count_type}`;
      const boss = bosses.get(key) ?? { name: data.boss, type: data.count_type, count: 0 };
      boss.count += data.count;
      bosses.set(key, boss);
    }

    if (entry.type === "quest") {
      quests.add(`${entry.member_id}:${data.quest_id}`);
    }

    if (entry.type === "diary" && data.complete) {
      diaries.add(`${entry.member_id}:${data.region}:${data.tier}`);
    }

    if (entry.type === "loot" && data.new_collection_item) {
      unlocks.add(`${entry.member_id}:${data.item_id}`);
    }

    if (entry.type === "loot" && data.value > (bestDrop?.data.value ?? 0)) {
      bestDrop = entry;
    }
  }

  return {
    members,
    skills: skills.filter(function gainedExperience(skill) {
      return skill.experience > 0;
    }),
    experience: members.reduce(function sum(total, member) {
      return total + member.experience;
    }, 0),
    levels: members.reduce(function sum(total, member) {
      return total + member.levels;
    }, 0),
    ninetynines: members.reduce(function sum(total, member) {
      return total + member.ninetynines;
    }, 0),
    recent: {
      start: recentStart,
      hasHighlights: Boolean(bestDrop || bosses.size || quests.size || diaries.size || unlocks.size),
      bosses: [...bosses.values()].sort(function mostCompletions(left, right) {
        return right.count - left.count;
      }),
      bestDrop,
      quests: quests.size,
      diaries: diaries.size,
      unlocks: unlocks.size,
    },
    collection: {
      unique: collectionItems.size,
      items: [...collectionItems]
        .sort(function mostCollected(left, right) {
          return right[1] - left[1];
        })
        .slice(0, 9),
    },
  };
}
