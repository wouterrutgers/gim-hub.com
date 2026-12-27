import { skillsInBackendOrder } from "../api/requests/group-data";
import { combineActivityEntries } from "./activity-summary";
import { decomposeExperience } from "./skill";

function priority({ type, data }) {
  if (type === "level" && data.after === 99) {
    return 8;
  }

  if (data.new_collection_item) {
    return 7;
  }

  if (type === "quest") {
    return 6;
  }

  if (type === "diary" && data.complete) {
    return 5;
  }

  if (type === "loot" && data.value >= 1_000_000) {
    return 4;
  }

  return { level: 3, boss: 2, diary: 1, xp: 0 }[type] ?? -1;
}

function bestFirst(left, right) {
  return (
    priority(right) - priority(left) ||
    (right.data.value ?? 0) - (left.data.value ?? 0) ||
    right.occurred_at - left.occurred_at
  );
}

function playerActivity(recap, id) {
  const activity = recap.entries.filter(function byPlayer(entry) {
    return entry.member_id === id;
  });
  const snapshot = recap.skills.find(function byPlayer(sample) {
    return sample.member_id === id;
  });

  if (!snapshot) {
    const entries = activity.filter((entry) => entry.type !== "xp" || entry.started_at >= recap.started_at);

    return { entries, experience: null, levels: null };
  }

  const entries = activity.filter(function otherProgress(entry) {
    return entry.type !== "xp" && entry.type !== "level";
  });
  const skills = {};
  let experience = 0;
  let levels = 0;

  function record(type, data) {
    const sessions = activity.filter(function matching(entry) {
      return entry.type === type && entry.data.skill === data.skill;
    });
    const [total] = combineActivityEntries(sessions);

    if (total && sessions.every((entry) => entry.started_at >= recap.started_at)) {
      const matches =
        type === "xp"
          ? Object.keys(total.data.skills).length === Object.keys(skills).length &&
            Object.entries(skills).every(([skill, gain]) => total.data.skills[skill] === gain)
          : total.data.before === data.before && total.data.after === data.after;

      if (matches) {
        entries.push(...sessions);

        return;
      }
    }

    entries.push({
      id: `recap:${id}:${data.skill ?? type}`,
      member_id: id,
      type,
      data,
      started_at: recap.started_at,
      occurred_at: recap.ended_at,
      periodTotal: true,
      is_weekly: false,
    });
  }

  for (const [index, skill] of skillsInBackendOrder.entries()) {
    const gain = snapshot.after[index] - snapshot.before[index];

    if (gain <= 0) {
      continue;
    }

    skills[skill] = gain;
    experience += gain;
    const before = decomposeExperience(snapshot.before[index]).levelReal;
    const after = decomposeExperience(snapshot.after[index]).levelReal;

    if (after > before) {
      levels += after - before;
      record("level", { skill, before, after });
    }
  }

  if (experience > 0) {
    record("xp", { skills });
  }

  return { entries, experience, levels };
}

export function buildActivityRecap(recap, memberStates, memberId) {
  if (!recap) {
    return null;
  }

  const players = [];
  const entries = [];
  let experience = 0;
  let levels = 0;
  let partial = false;

  for (const [name, { id }] of memberStates) {
    if (name === "@SHARED") {
      continue;
    }

    const progress = playerActivity(recap, id);

    entries.push(...progress.entries);

    if (id === memberId || !progress.entries.length) {
      continue;
    }

    const [entry, ...remaining] = combineActivityEntries(progress.entries).sort(bestFirst);

    if (entry.type === "xp" && Object.keys(entry.data.skills).length > 1) {
      remaining.unshift(entry);
    }

    players.push({ id, name, entry, remaining, experience: progress.experience, levels: progress.levels });
    experience += progress.experience ?? 0;
    levels += progress.levels ?? 0;
    partial ||= progress.experience === null;
  }

  if (!players.length) {
    return null;
  }

  players.sort(function milestonesFirst(left, right) {
    return bestFirst(left.entry, right.entry);
  });
  entries.sort(function newestFirst(left, right) {
    return Number(Boolean(left.periodTotal)) - Number(Boolean(right.periodTotal)) || right.started_at - left.started_at;
  });

  return {
    started_at: recap.started_at,
    ended_at: recap.ended_at,
    entries,
    players,
    experience,
    levels,
    partial,
  };
}

export function recapRange(period) {
  const start = new Date(period.started_at);
  const end = new Date(period.ended_at);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const clock = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

  function day(date, first) {
    if (date.toDateString() === today.toDateString()) {
      return first ? "Today" : "today";
    }

    if (date.toDateString() === yesterday.toDateString()) {
      return first ? "Yesterday" : "yesterday";
    }

    return date.toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: date.getFullYear() === today.getFullYear() ? undefined : "numeric",
    });
  }

  const endDay = start.toDateString() === end.toDateString() ? "" : `${day(end, false)} `;

  return `${day(start, true)} ${clock.format(start)} to ${endDay}${clock.format(end)}`;
}
