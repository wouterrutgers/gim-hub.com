<script setup>
  import { computed } from "vue";
  import { useActivityStore } from "../../stores/activity";
  import CachedImage from "../cached-image/CachedImage.vue";
  import { useWrappedInvitation, wrappedHelm } from "./use-wrapped-invitation";
  import "./wrapped-invitation.css";

  const emit = defineEmits(["dismiss"]);
  const activityStore = useActivityStore();
  const { seenYear, dismissInvitation } = useWrappedInvitation();
  const year = computed(function getYear() {
    return activityStore.fromTime && new Date(activityStore.fromTime).getUTCFullYear();
  });

  function dismiss() {
    dismissInvitation(year.value);
    emit("dismiss");
  }
</script>

<template>
  <section v-if="year && year !== seenYear" class="wrapped-invitation" aria-labelledby="wrapped-invitation-title">
    <div class="wrapped-invitation-art" aria-hidden="true">
      <div class="wrapped-invitation-helm">
        <CachedImage :src="wrappedHelm" alt="" width="44" height="39" />
      </div>
    </div>
    <div class="wrapped-invitation-copy">
      <h2 id="wrapped-invitation-title">Your {{ year }} Wrapped</h2>
      <p>See your group’s XP gains this year and its recent drops.</p>
    </div>
    <RouterLink class="men-button button-primary wrapped-invitation-open" to="/group/wrapped">Open Wrapped</RouterLink>
    <button
      class="wrapped-invitation-dismiss dialog-close"
      type="button"
      aria-label="Dismiss Wrapped invitation"
      @click="dismiss"
    />
  </section>
</template>
