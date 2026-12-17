import demoData from "./demo-data.json";
import { memberColorHues } from "../game/member-colors";
import { skills } from "../game/skill";
import { fetchGameData } from "./game-data";
import { EXPERIENCE_99, createInitialState } from "./demo/fixtures";
import { mockGroupDataResponse } from "./demo/group-simulation";
import { getDemoSkillHistory, populateSkillDataFromRoster } from "./demo/skill-history";
import { populateActivity, advanceActivity, demoActivityRecap } from "./demo/activity";

export default class DemoClient {
  baseURL = __API_URL__;
  credentials = {
    name: "Demo Group",
    token: "00000000-0000-0000-0000-000000000000",
  };
  state = createInitialState();
  startMS = performance.now();
  demoData;
  gameData;
  gameDataPromise;
  storageLogStartedAt = Date.now();
  wantedItems = new Map([
    [11889, { item_id: 11889, target_quantity: 5, priority: 2 }],
    [25862, { item_id: 25862, target_quantity: 1, category_id: 2, priority: 1 }],
    [26219, { item_id: 26219, target_quantity: 2, category_id: 2, priority: 2 }],
    [29580, { item_id: 29580, target_quantity: 3, category_id: 4, priority: 1 }],
    [29801, { item_id: 29801, target_quantity: 5, priority: 1 }],
  ]);
  wantedCategories = new Map([
    [1, { id: 1, name: "Group content", parent_id: null, position: 1 }],
    [2, { id: 2, name: "Raids", parent_id: 1, position: 1 }],
    [3, { id: 3, name: "Solo content", parent_id: null, position: 2 }],
    [4, { id: 4, name: "Tormented demons", parent_id: 3, position: 1 }],
  ]);
  nextCategoryId = 5;

  constructor() {
    populateSkillDataFromRoster(this.state);
  }

  async fetchGameData() {
    if (!this.gameDataPromise) {
      this.gameDataPromise = this.initialize();
    }

    try {
      return await this.gameDataPromise;
    } catch (reason) {
      this.gameDataPromise = undefined;

      throw reason;
    }
  }

  async initialize() {
    const [gameData] = await Promise.all([
      fetchGameData(this.baseURL),
      new Promise(function waitForDemo(resolve) {
        setTimeout(resolve, 100);
      }),
    ]);

    this.demoData = demoData;
    this.gameData = gameData;

    const TALENTED_PLAYERS = ["Cow31337Killer", "xXgamerXx"];
    const hiscoreCategories = demoData.hiscore_categories;

    for (const member of TALENTED_PLAYERS) {
      this.state.hiscores.set(
        member,
        new Map(hiscoreCategories.map((category) => [category, Math.floor(Math.random() * 100)])),
      );
    }

    const sharedBank = new Map();

    for (const name of TALENTED_PLAYERS) {
      const bank = new Map();
      const collection = new Map();

      for (const [, pages] of this.gameData.collectionLogInfo?.tabs ?? []) {
        for (const { items } of pages) {
          for (const item of items) {
            const totalCount = Math.floor(Math.max(0, (Math.random() - 0.5) * 8));
            collection.set(item, totalCount);
            bank.set(item, {
              itemID: item,
              quantity: totalCount,
            });
          }
        }
      }

      for (const [itemID, { quantity: totalCount }] of bank) {
        const depositedCount = Math.floor(Math.random() * totalCount);
        const keptCount = totalCount - depositedCount;

        if (depositedCount > 0) {
          const existing = sharedBank.get(itemID);
          sharedBank.set(itemID, {
            itemID,
            quantity: (existing?.quantity ?? 0) + depositedCount,
          });
        }

        if (keptCount > 0) {
          bank.set(itemID, {
            itemID,
            quantity: keptCount,
          });
        } else {
          bank.delete(itemID);
        }
      }

      this.state.collections.set(name, collection);
      this.state.banks.set(name, bank);
    }

    for (const skill of skills) {
      this.state.cowKiller.skills[skill] = Math.ceil(EXPERIENCE_99 * Math.random());
    }

    const QUEST_STATUSES = ["IN_PROGRESS", "NOT_STARTED", "FINISHED"];

    for (let i = 0; i < this.state.cowKiller.quests.length; i++) {
      this.state.cowKiller.quests[i] = QUEST_STATUSES[Math.floor(Math.random() * QUEST_STATUSES.length)];
    }

    for (const diaryRegion of Object.values(this.state.cowKiller.diaries)) {
      diaryRegion.Easy = diaryRegion.Easy.map(() => Math.random() < 0.9);
      diaryRegion.Medium = diaryRegion.Medium.map(() => Math.random() < 0.7);
      diaryRegion.Hard = diaryRegion.Hard.map(() => Math.random() < 0.5);
      diaryRegion.Elite = diaryRegion.Elite.map(() => Math.random() < 0.3);
    }

    this.state.sharedBank = sharedBank;

    for (const [itemID, quantity] of [
      [11889, 3],
      [20714, 0],
      [20716, 1],
      [29801, 1],
      [29804, 0],
      [19553, 1],
      [29799, 0],
      [33534, 2],
      [6571, 1],
    ]) {
      for (const bank of this.state.banks.values()) {
        bank.delete(itemID);
      }

      if (quantity > 0) {
        sharedBank.set(itemID, { itemID, quantity });

        continue;
      }

      sharedBank.delete(itemID);
    }

    for (const member of this.state.roster) {
      if (member.id === 3) {
        continue;
      }

      member.combatAchievements = new Set(
        this.gameData.combatAchievements
          .filter(function completedTask(task) {
            return member.id === 4 || (member.id === 2 && task.id % (task.tier + 1) !== 0);
          })
          .map(function taskIdentifier(task) {
            return task.id;
          }),
      );
    }

    populateActivity(this.state);

    return gameData;
  }

  async fetchGroupData() {
    await this.fetchGameData();

    const members = mockGroupDataResponse(this.state, this.startMS, this.demoData);

    advanceActivity(this.state, members);

    return members;
  }

  async fetchStorageLog({ after } = {}) {
    const changesBySnapshot = [
      [
        [560, 750],
        [565, 300],
        [385, -84],
        [3024, -12],
      ],
      [
        [1513, 240],
        [536, 120],
      ],
      [
        [11802, -1],
        [7946, -150],
      ],
      [
        [995, 1250000],
        [4151, 1],
        [12934, -250],
      ],
      [
        [385, 180],
        [3024, 24],
      ],
    ];
    const hoursAgo = [1, 3, 8, 24, 31];
    const syncedBy = ["Cow31337Killer", "Thurgo", "xXgamerXx", "Gary", "Thurgo"];

    return {
      entries: changesBySnapshot
        .map((changes, index) => ({
          id: changesBySnapshot.length - index,
          recorded_at: new Date(this.storageLogStartedAt - hoursAgo[index] * 3600000),
          synced_by: syncedBy[index],
          changes: changes.map(([item_id, quantity]) => ({ item_id, quantity })),
        }))
        .filter(function isNewer(entry) {
          return after === undefined || entry.id > after;
        }),
      older_cursor: null,
    };
  }

  async fetchWantedItems() {
    return structuredClone({
      goals: [...this.wantedItems.values()],
      categories: [...this.wantedCategories.values()],
    });
  }

  categoryPosition(parentId) {
    return (
      Math.max(
        0,
        ...[...this.wantedCategories.values()]
          .filter((category) => category.parent_id === parentId)
          .map((category) => category.position),
      ) + 1
    );
  }

  addWantedCategory(name, parentId) {
    const id = this.nextCategoryId++;
    this.wantedCategories.set(id, { id, name, parent_id: parentId, position: this.categoryPosition(parentId) });

    return id;
  }

  async saveWantedItem({ item_id, target_quantity, placement }) {
    const existingGoal = this.wantedItems.get(item_id);
    const goal = { ...existingGoal, item_id, target_quantity };

    if (placement) {
      delete goal.category_id;

      const categoryId = placement.new_category
        ? this.addWantedCategory(placement.new_category.name, placement.new_category.parent_id)
        : placement.category_id;

      if (categoryId !== null) {
        goal.category_id = categoryId;
      }

      const destination = [...this.wantedItems.values()]
        .filter((item) => (item.category_id ?? null) === categoryId && item.item_id !== item_id)
        .sort((left, right) => left.priority - right.priority);
      const position = destination.findIndex((item) => item.item_id === placement.before_item_id);
      destination.splice(position === -1 ? destination.length : position, 0, goal);
      destination.forEach(function setPriority(item, index) {
        item.priority = index + 1;
      });
    } else if (!existingGoal) {
      goal.priority =
        Math.max(
          0,
          ...[...this.wantedItems.values()]
            .filter((item) => item.category_id === undefined)
            .map((item) => item.priority),
        ) + 1;
    }

    this.wantedItems.set(item_id, goal);

    return { ...goal, ...(await this.fetchWantedItems()) };
  }

  async removeWantedItem(itemId) {
    this.wantedItems.delete(itemId);
  }

  async saveWantedCategory(categoryId, { name, parent_id }) {
    const categories = [...this.wantedCategories.values()];

    for (
      let ancestorId = parent_id;
      ancestorId !== null;
      ancestorId = this.wantedCategories.get(ancestorId).parent_id
    ) {
      if (!this.wantedCategories.has(ancestorId)) {
        return { ...(await this.fetchWantedItems()), error: "Choose an existing parent group." };
      }

      if (ancestorId === categoryId) {
        return {
          ...(await this.fetchWantedItems()),
          error: "A group cannot be moved into itself or one of its subgroups.",
        };
      }
    }

    if (
      categories.some(
        (category) =>
          category.id !== categoryId &&
          category.parent_id === parent_id &&
          category.name.toLowerCase() === name.toLowerCase(),
      )
    ) {
      return { ...(await this.fetchWantedItems()), error: "A group with this name already exists here." };
    }

    if (categoryId === null) {
      categoryId = this.addWantedCategory(name, parent_id);
    } else {
      const category = this.wantedCategories.get(categoryId);

      if (category.parent_id !== parent_id) {
        category.position = this.categoryPosition(parent_id);
      }

      category.name = name;
      category.parent_id = parent_id;
    }

    return { ...(await this.fetchWantedItems()), category_id: categoryId };
  }

  async removeWantedCategory(categoryId) {
    this.wantedCategories.delete(categoryId);

    return this.fetchWantedItems();
  }

  async reorderWanted(order, _expectedOrder, { category_id, parent_id }) {
    const positions = new Map(order.map((id, index) => [id, index + 1]));

    if (category_id === undefined) {
      for (const category of this.wantedCategories.values()) {
        if (category.parent_id === parent_id && positions.has(category.id)) {
          category.position = positions.get(category.id);
        }
      }
    } else {
      for (const goal of this.wantedItems.values()) {
        if ((goal.category_id ?? null) === category_id && positions.has(goal.item_id)) {
          goal.priority = positions.get(goal.item_id);
        }
      }
    }

    return this.fetchWantedItems();
  }

  async fetchSkillData(range) {
    return getDemoSkillHistory(this.state, range);
  }

  async addGroupMember(member) {
    if (this.state.roster.length >= 5) {
      return {
        status: "error",
        text: "Group is full (5 members).",
      };
    }

    const memberInRoster = this.state.roster.find(({ displayName }) => displayName === member);

    if (memberInRoster) {
      return {
        status: "error",
        text: "A member of that name already exists.",
      };
    }

    const takenHues = new Set(this.state.roster.map(({ colorHueDegrees }) => colorHueDegrees));
    const colorHueDegrees = memberColorHues.find((h) => !takenHues.has(h)) ?? memberColorHues[0];
    this.state.roster.push({
      id: this.state.nextMemberIdentifier++,
      displayName: member,
      colorHueDegrees,
    });
    populateSkillDataFromRoster(this.state);

    return {
      status: "ok",
    };
  }

  async reorderGroupMembers(memberNames) {
    this.state.roster.sort(function sortMembers(left, right) {
      return memberNames.indexOf(left.displayName) - memberNames.indexOf(right.displayName);
    });

    return { status: "ok" };
  }

  async renameGroupMember({ oldName, newName }) {
    const oldMember = this.state.roster.find(({ displayName }) => displayName === oldName);

    if (!oldMember) {
      return {
        status: "error",
        text: "No member has that name.",
      };
    }

    const newMember = this.state.roster.find(({ displayName }) => displayName === newName);

    if (newMember) {
      return {
        status: "error",
        text: "A member of that name already exists.",
      };
    }

    oldMember.displayName = newName;
    populateSkillDataFromRoster(this.state);

    return {
      status: "ok",
    };
  }

  async deleteGroupMember(member) {
    const memberInRoster = this.state.roster.findIndex(({ displayName }) => displayName === member);

    if (memberInRoster === -1) {
      return {
        status: "error",
        text: "No member has that name.",
      };
    }

    const memberIdentifier = this.state.roster[memberInRoster].id;
    this.state.roster = [...this.state.roster.slice(0, memberInRoster), ...this.state.roster.slice(memberInRoster + 1)];

    for (const [identifier, entry] of this.state.activities) {
      if (entry.member_id === memberIdentifier) {
        this.state.activities.delete(identifier);
      }
    }

    this.state.activitySkills.delete(memberIdentifier);
    populateSkillDataFromRoster(this.state);

    return {
      status: "ok",
    };
  }

  async fetchGroupCollectionLogs() {
    await this.fetchGameData();

    return structuredClone(this.state.collections);
  }

  activityRecap(memberStates) {
    return demoActivityRecap(this.state, memberStates);
  }

  async fetchActivity({ fromTime, cursor } = {}) {
    await this.fetchGameData();
    const entries = [...this.state.activities.values()].sort(function newest(left, right) {
      return right.started_at - left.started_at || right.id - left.id;
    });
    const filtered = fromTime
      ? entries.filter(function changed(entry) {
          return entry.updated_at >= new Date(fromTime).getTime();
        })
      : entries.slice(Number(cursor ?? 0), Number(cursor ?? 0) + 50);

    return structuredClone({
      entries: filtered,
      older_cursor: !fromTime && entries.length > Number(cursor ?? 0) + 50 ? String(Number(cursor ?? 0) + 50) : null,
      from_time: new Date().toISOString(),
    });
  }

  async fetchPlayerActivity({ memberIdentifier, fromTime, cursor } = {}) {
    await this.fetchGameData();
    const periods = new Map();

    for (const entry of this.state.activities.values()) {
      if (entry.member_id !== memberIdentifier) {
        continue;
      }

      const start = new Date(entry.started_at);

      if (!entry.is_weekly) {
        start.setHours(0, 0, 0, 0);
      }

      const end = new Date(start);

      if (entry.is_weekly) {
        end.setUTCDate(end.getUTCDate() + 7);
      } else {
        end.setDate(end.getDate() + 1);
      }

      const kind = entry.is_weekly ? "week" : "day";
      const key = `${kind}:${start.getTime()}`;

      if (!periods.has(key)) {
        periods.set(key, { key, kind, started_at: start.getTime(), ended_at: end.getTime(), entries: [] });
      }

      periods.get(key).entries.push(entry);
    }

    const sorted = [...periods.values()]
      .sort(function newestFirst(left, right) {
        return right.started_at - left.started_at || right.kind.localeCompare(left.kind);
      })
      .filter(function requestedPeriod(period) {
        if (fromTime) {
          return period.entries.some(function changed(entry) {
            return entry.updated_at >= Date.parse(fromTime) - 60_000;
          });
        }

        if (cursor) {
          const [kind, start] = cursor.split(":");

          return period.started_at < Number(start) || (period.started_at === Number(start) && period.kind < kind);
        }

        return true;
      });

    for (const period of sorted) {
      period.entries.sort(function newestEntry(left, right) {
        return right.started_at - left.started_at || right.id - left.id;
      });
    }

    return structuredClone({
      periods: fromTime ? sorted : sorted.slice(0, 7),
      ...(!fromTime ? { older_cursor: sorted.length > 7 ? sorted[6].key : null } : {}),
      from_time: new Date().toISOString(),
    });
  }

  async fetchMemberHiscores(memberName) {
    await this.fetchGameData();

    return structuredClone(this.state.hiscores.get(memberName) ?? new Map());
  }

  async updateMemberColor({ memberName, colorHueDegrees }) {
    const SHARED_NAME = "@SHARED";
    const member = this.state.roster.find(({ displayName }) => displayName === memberName);

    if (!member) {
      return {
        status: "error",
        text: "Member not found.",
      };
    }

    let swapped;
    const occupant = this.state.roster.find(
      ({ displayName, colorHueDegrees: h }) =>
        h === colorHueDegrees && displayName !== memberName && displayName !== SHARED_NAME,
    );

    if (occupant) {
      const oldMemberHue = member.colorHueDegrees;
      occupant.colorHueDegrees = oldMemberHue;
      swapped = {
        name: occupant.displayName,
        color_hue_degrees: oldMemberHue,
      };
    }

    member.colorHueDegrees = colorHueDegrees;

    return {
      status: "ok",
      updated: {
        name: memberName,
        color_hue_degrees: colorHueDegrees,
      },
      ...(swapped && {
        swapped,
      }),
    };
  }
}
