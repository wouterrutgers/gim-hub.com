<script setup>
  import { computed, defineAsyncComponent, ref, watch } from "vue";
  import { useRoute } from "vue-router";
  import { applySiteTheme } from "../../game/theme";
  import { useSettingsStore } from "../../stores/settings";
  import AuthedLayout from "../layout/AuthedLayout.vue";
  import UnauthedLayout from "../layout/UnauthedLayout.vue";
  import Tooltip from "../tooltip/Tooltip.vue";
  import "./app.css";
  import "./classic-theme.css";

  const CanvasMap = defineAsyncComponent(function loadCanvasMap() {
    return import("../canvas-map/CanvasMap.vue");
  });

  const route = useRoute();
  const settingsStore = useSettingsStore();

  const canvasMapIsInteractive = computed(function canvasMapIsInteractive() {
    return route.path === "/group/map";
  });

  const canvasMapIsVisible = computed(function canvasMapIsVisible() {
    return (
      canvasMapIsInteractive.value ||
      route.meta.layout === "unauthed" ||
      route.meta.layout === "wrapped" ||
      (route.meta.layout === "authed" && settingsStore.pageBackgroundOpacity < 100)
    );
  });
  const canvasMapHasBeenVisible = ref(false);

  watch(
    canvasMapIsVisible,
    function rememberMapVisibility(visible) {
      if (visible) {
        canvasMapHasBeenVisible.value = true;
      }
    },
    { immediate: true },
  );

  watch(
    function getSiteTheme() {
      return settingsStore.siteTheme;
    },
    applySiteTheme,
    { immediate: true },
  );
</script>

<template>
  <CanvasMap v-if="canvasMapHasBeenVisible" :interactive="canvasMapIsInteractive" :active="canvasMapIsVisible" />

  <RouterView v-slot="{ Component }">
    <AuthedLayout v-if="route.meta.layout === 'authed'" :show-panels="route.meta.showPanels">
      <component :is="Component" />
    </AuthedLayout>

    <UnauthedLayout v-else-if="route.meta.layout === 'unauthed'">
      <component :is="Component" />
    </UnauthedLayout>

    <component :is="Component" v-else />
  </RouterView>

  <Tooltip />
</template>
