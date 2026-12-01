import { computed, ref, shallowRef, watch } from "vue";
import { defineStore } from "pinia";
import { useApiStore } from "./api";
import { useGameDataStore } from "./game-data";
import {
  createGroupState,
  mapGroupResponse,
  updateGroupMemberColors,
  updateGroupMemberOrder,
  updateGroupState,
} from "./group-state";

const FETCH_INTERVAL_MILLISECONDS = 1000;

export const useGroupStore = defineStore("group", function createGroupStore() {
  const apiStore = useApiStore();
  const gameDataStore = useGameDataStore();
  const state = shallowRef(createGroupState());
  const collectionLogsLoaded = ref(false);
  const collectionLogsError = ref(false);
  const loaded = ref(false);
  const syncError = ref(false);

  const items = computed(function getItems() {
    return state.value.items;
  });
  const memberStates = computed(function getMemberStates() {
    return state.value.memberStates;
  });
  const memberNames = computed(function getMemberNames() {
    return state.value.memberNames;
  });
  const memberColors = computed(function getMemberColors() {
    return state.value.memberColors;
  });
  const collections = computed(function getCollections() {
    return state.value.collections;
  });
  const experienceDrops = computed(function getExperienceDrops() {
    return state.value.xpDrops;
  });

  function updateMemberColors(updates) {
    state.value = updateGroupMemberColors(state.value, updates);
  }

  function updateMemberOrder(memberNames) {
    state.value = updateGroupMemberOrder(state.value, memberNames);
  }

  async function refreshCollectionLogs(client = apiStore.client) {
    if (!client) {
      throw new Error("No active API connection.");
    }

    try {
      const collections = await client.fetchGroupCollectionLogs();

      if (apiStore.client !== client) {
        return;
      }

      const updates = new Map();

      for (const [name, collection] of collections) {
        updates.set(name, { collection });
      }

      state.value = updateGroupState(state.value, updates, { partial: true });
      collectionLogsLoaded.value = true;
      collectionLogsError.value = false;
    } catch (reason) {
      if (apiStore.client === client && !collectionLogsLoaded.value) {
        collectionLogsError.value = true;
      }

      throw reason;
    }
  }

  watch(
    function getClient() {
      return apiStore.client;
    },
    function connectClient(client, _previousClient, onCleanup) {
      state.value = createGroupState();
      collectionLogsLoaded.value = false;
      collectionLogsError.value = false;
      loaded.value = false;
      syncError.value = false;

      if (!client) {
        return;
      }

      let cancelled = false;
      let timeout;
      let validUpTo = new Date(0);

      async function pollGroupData() {
        try {
          await gameDataStore.load(client);

          if (cancelled) {
            return;
          }

          const response = await client.fetchGroupData(validUpTo);

          if (cancelled) {
            return;
          }

          const { updates, colorUpdates, newestTimestamp } = mapGroupResponse(response, gameDataStore.gameData.quests);
          state.value = updateGroupState(state.value, updates, { colorUpdates });
          loaded.value = true;
          syncError.value = false;
          validUpTo = newestTimestamp;
        } catch (reason) {
          if (!cancelled) {
            syncError.value = true;
          }

          console.error("Failed to get group data", reason);
        }

        if (!cancelled) {
          timeout = window.setTimeout(pollGroupData, FETCH_INTERVAL_MILLISECONDS);
        }
      }

      refreshCollectionLogs(client).catch(function reportCollectionLogError(reason) {
        console.error("Failed to fetch collection logs", reason);
      });
      void pollGroupData();

      onCleanup(function disconnectClient() {
        cancelled = true;
        window.clearTimeout(timeout);
      });
    },
    { immediate: true },
  );

  return {
    items,
    memberStates,
    memberNames,
    memberColors,
    collections,
    experienceDrops,
    collectionLogsLoaded,
    collectionLogsError,
    loaded,
    syncError,
    updateMemberColors,
    updateMemberOrder,
    refreshCollectionLogs,
  };
});

function useGroupMember(selector) {
  const groupStore = useGroupStore();

  return computed(function selectGroupMemberState() {
    return selector(groupStore.memberStates);
  });
}

function createMemberSelector(key) {
  return function useMemberValue(getMember) {
    return useGroupMember(function selectMemberValue(state) {
      return state.get(typeof getMember === "function" ? getMember() : getMember)?.[key];
    });
  };
}

export const useMemberLastOnlineAt = createMemberSelector("lastOnlineAt");
export const useMemberRunePouch = createMemberSelector("runePouch");
export const useMemberQuiver = createMemberSelector("quiver");
export const useMemberEquipment = createMemberSelector("equipment");
export const useMemberInventory = createMemberSelector("inventory");
export const useMemberInteracting = createMemberSelector("interacting");
export const useMemberStats = createMemberSelector("stats");
export const useMemberSkills = createMemberSelector("skills");
export const useMemberQuests = createMemberSelector("quests");
export const useMemberCombatAchievements = createMemberSelector("combatAchievements");
export const useMemberDiaries = createMemberSelector("diaries");
export const useMemberTimezone = createMemberSelector("timezone");
