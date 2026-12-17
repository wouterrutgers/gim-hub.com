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
  const dismissed = ref(false);
  const seen = ref(false);
  const unread = computed(() => Boolean(period.value && !seen.value && !dismissed.value));
  const error = ref();
  const dismissing = ref(false);
  let requestId = 0;
  let endedAt;

  async function update(action) {
    const client = api.client;
    const memberId = preferences.selectedMemberId;

    if (!client || !memberId || dismissing.value || document.hidden) {
      return;
    }

    const current = ++requestId;
    dismissing.value = action === "dismiss";

    try {
      const recap = await updateActivityVisit({
        baseURL: client.baseURL,
        credentials: client.credentials,
        memberId,
        endedAt,
        action,
      });

      if (current !== requestId) {
        return;
      }

      if (!recap || recap.ended_at !== endedAt) {
        period.value = recap ? buildActivityRecap(recap, group.memberStates, memberId) : null;
      }

      endedAt = recap?.ended_at;
      seen.value = recap?.seen ?? false;
      dismissed.value = recap?.dismissed ?? false;
      error.value = undefined;
    } catch (reason) {
      if (current === requestId) {
        console.error("Could not update activity recap", reason);
        error.value = action === "dismiss" ? "Could not dismiss your recap." : "Could not refresh your recap.";
      }
    } finally {
      if (current === requestId) {
        dismissing.value = false;
      }
    }
  }

  function visit() {
    return update();
  }

  function markSeen() {
    if (!unread.value || document.hidden) {
      return;
    }

    seen.value = true;

    if (!api.isDemo) {
      return update("seen");
    }
  }

  function dismiss() {
    if (api.isDemo) {
      dismissed.value = true;

      return;
    }

    return update("dismiss");
  }

  watch(
    [() => api.client, () => preferences.selectedMemberId, () => api.isDemo && group.loaded],
    function trackVisits([client, memberId, demoReady], _previous, onCleanup) {
      requestId++;
      period.value = null;
      endedAt = undefined;
      seen.value = false;
      dismissed.value = false;
      dismissing.value = false;
      error.value = undefined;

      if (demoReady) {
        period.value = client.activityRecap(group.memberStates);

        return;
      }

      if (!client || !memberId || api.isDemo) {
        return;
      }

      void visit();
      const timer = window.setInterval(visit, 60_000);
      document.addEventListener("visibilitychange", visit);
      onCleanup(function stopTracking() {
        window.clearInterval(timer);
        document.removeEventListener("visibilitychange", visit);
      });
    },
    { immediate: true },
  );

  return { period, unread, dismissed, dismissing, error, visit, markSeen, dismiss };
});
