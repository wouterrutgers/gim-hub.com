<script setup>
  import { computed, ref, watch } from "vue";
  import { useRoute } from "vue-router";
  import { useActivityStore } from "../../stores/activity";
  import { useApiStore } from "../../stores/api";
  import CachedImage from "../cached-image/CachedImage.vue";
  import { useWrappedInvitation, wrappedHelm } from "./use-wrapped-invitation";
  import "./wrapped-invitation.css";

  const emit = defineEmits(["dismiss"]);
  const route = useRoute();
  const activityStore = useActivityStore();
  const apiStore = useApiStore();
  const { seenYear, dismissInvitation } = useWrappedInvitation();
  const compact = ref(false);
  const year = computed(function getYear() {
    return activityStore.fromTime && new Date(activityStore.fromTime).getUTCFullYear();
  });

  watch(
    [year, () => apiStore.isDemo, () => route.fullPath],
    function presentInvitation([year, demo]) {
      if (!year || year === seenYear.value) {
        return;
      }

      const key = demo ? "wrapped-demo-introduced-year" : "wrapped-introduced-year";
      compact.value = localStorage.getItem(key) === String(year);

      if (!compact.value) {
        localStorage.setItem(key, year);
      }
    },
    { immediate: true },
  );

  function dismiss() {
    dismissInvitation(year.value);
    emit("dismiss");
  }
</script>

<template>
  <section
    v-if="year && year !== seenYear"
    class="wrapped-invitation"
    :class="{ 'wrapped-invitation-compact': compact }"
    aria-labelledby="wrapped-invitation-title"
  >
    <RouterLink v-if="compact" id="wrapped-invitation-title" class="wrapped-invitation-reminder" to="/group/wrapped">
      <CachedImage :src="wrappedHelm" alt="" width="22" height="20" />
      Your {{ year }} Wrapped
    </RouterLink>
    <template v-else>
      <div class="wrapped-invitation-art" aria-hidden="true">
        <div class="wrapped-invitation-helm">
          <CachedImage :src="wrappedHelm" alt="" width="44" height="39" />
        </div>
      </div>
      <div class="wrapped-invitation-copy">
        <h2 id="wrapped-invitation-title">Your {{ year }} Wrapped</h2>
        <p>See your group’s XP gains this year and its recent drops.</p>
      </div>
      <RouterLink class="men-button button-primary wrapped-invitation-open" to="/group/wrapped"
        >Open Wrapped</RouterLink
      >
    </template>
    <button
      class="wrapped-invitation-dismiss dialog-close"
      type="button"
      aria-label="Dismiss Wrapped invitation"
      @click="dismiss"
    />
  </section>
</template>
