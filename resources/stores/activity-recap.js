import { computed, ref, shallowRef, watch } from "vue";
import { defineStore } from "pinia";
import { updateActivityVisit } from "../api/requests/activity";
import { buildActivityRecap } from "../game/activity-recap";
import { useApiStore } from "./api";
import { useGroupStore } from "./group";
import { usePlayerPreferencesStore } from "./player-preferences";

export const useActivityRecapStore = defineStore("activity-recap", function createActivityRecapStore() {
  const api = useApiStore();
  const group = useGroupStore();
  const preferences = usePlayerPreferencesStore();
  const period = shallowRef(null);
  const available = computed(() => api.isDemo || Boolean(preferences.selectedMemberId));
  const initializing = ref(false);
  const loading = computed(() => !group.loaded || preferences.pending || initializing.value);
  const unread = computed(() => Boolean(period.value));
  const error = ref();
  const markingRead = ref(false);
  let requestId = 0;
  let readAt;

  async function update(checkpoint) {
    const client = api.client;
    const memberId = preferences.selectedMemberId;

    if (!client || !memberId || markingRead.value || document.hidden) {
      return;
    }

    const current = ++requestId;
    markingRead.value = checkpoint !== undefined;

    try {
      const recap = await updateActivityVisit({
        baseURL: client.baseURL,
        credentials: client.credentials,
        memberId,
        readAt: checkpoint,
      });

      if (current !== requestId) {
        return;
      }

      period.value = buildActivityRecap(recap, group.memberStates, memberId);
      readAt = recap?.read_at;
      error.value = undefined;
    } catch (reason) {
      if (current === requestId) {
        console.error("Could not update activity recap", reason);
        error.value =
          checkpoint !== undefined ? "Could not mark your recap as read. Try again." : "Could not refresh your recap.";
      }
    } finally {
      if (current === requestId) {
        initializing.value = false;
        markingRead.value = false;
      }
    }
  }

  function refresh() {
    return update();
  }

  function markRead() {
    if (api.isDemo) {
      period.value = null;

      return;
    }

    return update(readAt);
  }

  watch(
    [() => api.client, () => preferences.selectedMemberId, () => group.loaded],
    function trackRecap([client, memberId, loaded], _previous, onCleanup) {
      requestId++;
      initializing.value = false;
      period.value = null;
      readAt = undefined;
      markingRead.value = false;
      error.value = undefined;

      if (loaded && api.isDemo) {
        period.value = client.activityRecap(group.memberStates);

        return;
      }

      if (!client || !memberId || !loaded) {
        return;
      }

      initializing.value = true;
      void refresh();
      const timer = window.setInterval(refresh, 60_000);
      document.addEventListener("visibilitychange", refresh);
      onCleanup(function stopTracking() {
        window.clearInterval(timer);
        document.removeEventListener("visibilitychange", refresh);
      });
    },
    { immediate: true },
  );

  return { period, available, loading, unread, markingRead, error, refresh, markRead };
});
