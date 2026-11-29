<script setup>
  import CachedImage from "../cached-image/CachedImage.vue";
  import { useWrappedInvitation, wrappedHelm } from "./use-wrapped-invitation";
  import "./wrapped-invitation.css";

  const emit = defineEmits(["dismiss"]);
  const { year, showInvitation, dismissInvitation } = useWrappedInvitation();

  function dismiss() {
    dismissInvitation();
    emit("dismiss");
  }
</script>

<template>
  <section v-if="showInvitation" class="wrapped-invitation" aria-labelledby="wrapped-invitation-title">
    <div class="wrapped-invitation-art" aria-hidden="true">
      <div class="wrapped-invitation-helm">
        <CachedImage :src="wrappedHelm" alt="" width="44" height="39" />
      </div>
    </div>
    <div class="wrapped-invitation-copy">
      <h2 id="wrapped-invitation-title">Your {{ year }} Wrapped is here</h2>
      <p>See your group’s biggest grinds and drops.</p>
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
