<script setup>
  import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
  import { useRoute } from "vue-router";
  import { inventorySchema } from "../../api/requests/group-data";
  import { useApiStore } from "../../stores/api";
  import { useGroupStore } from "../../stores/group";
  import LoadingScreen from "../loading-screen/LoadingScreen.vue";
  import PlayerInventory from "../player-panel/PlayerInventory.vue";
  import StatBar from "../player-panel/StatBar.vue";
  import "./live-view.css";

  const props = defineProps({
    member: { type: String, required: true },
    memberId: { type: Number, required: true },
  });
  const emit = defineEmits(["close"]);
  const group = useGroupStore();
  const api = useApiStore();
  const route = useRoute();
  const dialog = ref();
  const canvas = ref();
  const status = ref("waiting");
  const live = computed(() => status.value === "playing" || status.value === "region");
  const hud = shallowRef();
  const labels = shallowRef([]);
  const fullscreenEnabled = document.fullscreenEnabled;
  const fullscreen = ref(false);
  const names = computed(function getNames() {
    return new Map([...group.memberStates].map(([name, player]) => [player.id, name]));
  });
  const messages = {
    waiting: api.isDemo
      ? "Starting live view…"
      : "Viewing is delayed by 15 seconds. Keep this tab visible while you wait.",
    loading: "Loading game world…",
    region: "Loading new area…",
    reconnecting: "Reconnecting…",
    ended: "Live viewing has ended.",
    error: "Could not start live view.",
  };

  let controller;
  let disconnect;
  let timeout;
  let retry;

  function stop() {
    controller?.abort();
    window.clearTimeout(timeout);
    window.clearTimeout(retry);
    disconnect?.();
    disconnect = undefined;
    hud.value = undefined;
    labels.value = [];
  }

  function expire() {
    status.value = "error";
    stop();
  }

  function updateStatus(next) {
    if (next === "playing") {
      window.clearTimeout(timeout);
    } else if (next === "waiting" && !api.isDemo) {
      window.clearTimeout(timeout);
      timeout = window.setTimeout(expire, 30000);
    } else if (status.value === "playing") {
      timeout = window.setTimeout(expire, 15000);
    }

    status.value = next;

    if (next === "reconnecting") {
      disconnect?.();
      disconnect = undefined;
      retry = window.setTimeout(connect, 1000);
    } else if (next === "ended" || next === "error") {
      stop();
    }
  }

  async function connect() {
    controller = new AbortController();
    const { signal } = controller;

    try {
      const [{ watchLive }, ticket] = await Promise.all([
        import("./live-stream"),
        api.isDemo
          ? import("../../api/demo/live-kitchen").then(({ kitchenStream }) =>
              kitchenStream(() => group.memberStates.get(props.member), api.client.startMS),
            )
          : api.client.requestLiveTicket(props.memberId, signal),
      ]);

      if (signal.aborted) {
        return;
      }

      disconnect = watchLive(canvas.value, ticket, {
        onStatus: updateStatus,
        onHud(data) {
          const inventory = inventorySchema.parse(data.inventory.map((value) => Math.max(0, value)));
          hud.value = { ...data, inventory };
        },
        onLabels(next) {
          labels.value = next;
        },
      });
    } catch (error) {
      if (!signal.aborted) {
        updateStatus(error.cause?.status === 404 ? "ended" : "error");
      }
    }
  }

  function start() {
    stop();
    status.value = "waiting";
    timeout = window.setTimeout(expire, 15000);
    void connect();
  }

  function visibilityChanged() {
    if (document.hidden) {
      stop();
    } else if (status.value !== "ended" && status.value !== "error") {
      start();
    }
  }

  function fullscreenChanged() {
    fullscreen.value = document.fullscreenElement === dialog.value;
  }

  async function toggleFullscreen() {
    if (fullscreen.value) {
      await document.exitFullscreen();
    } else {
      await dialog.value.requestFullscreen();
    }
  }

  watch([() => route.fullPath, () => api.client], function closeOnNavigation() {
    emit("close");
  });

  onMounted(function openViewer() {
    document.addEventListener("visibilitychange", visibilityChanged);
    document.addEventListener("fullscreenchange", fullscreenChanged);
    visibilityChanged();
  });

  onBeforeUnmount(function closeViewer() {
    document.removeEventListener("visibilitychange", visibilityChanged);
    document.removeEventListener("fullscreenchange", fullscreenChanged);
    stop();
  });
</script>

<template>
  <section
    ref="dialog"
    class="live-view metal-border rsbackground"
    role="dialog"
    aria-modal="true"
    aria-labelledby="live-title"
  >
    <header>
      <h2 id="live-title">Watching {{ props.member }}</h2>
      <span v-if="live" class="live-badge">Live</span>
      <button v-if="fullscreenEnabled" type="button" class="live-action" @click="toggleFullscreen">
        {{ fullscreen ? "Exit fullscreen" : "Fullscreen" }}
      </button>
      <button
        type="button"
        class="dialog-close"
        aria-label="Close live view"
        data-initial-focus
        @click="emit('close')"
      />
    </header>
    <div class="live-content">
      <div class="live-scene">
        <canvas ref="canvas" :aria-label="`${props.member} playing Old School RuneScape`" />
        <div
          v-if="status !== 'playing'"
          class="live-message"
          :class="{ 'live-region': status === 'region' }"
          role="status"
        >
          <LoadingScreen v-if="status !== 'error' && status !== 'ended'" />
          {{ messages[status] }}
          <button v-if="status === 'error'" type="button" class="live-action" @click="start">Try again</button>
        </div>
        <template v-else>
          <div
            v-for="(label, index) in labels"
            :key="index"
            class="live-label"
            :style="{ left: `${label.x}%`, top: `${label.y}%` }"
          >
            {{ label.member ? names.get(label.member) : "" }}
            <span v-for="(hit, i) in label.hits" :key="i">{{ hit }}</span>
          </div>
        </template>
      </div>
      <aside v-if="live && hud" class="live-hud">
        <div class="live-stat">
          <StatBar color="#157145" bg-color="#073823" :ratio="hud.health[0] / hud.health[1]" />
          <span>Hitpoints</span><span>{{ hud.health[0] }} / {{ hud.health[1] }}</span>
        </div>
        <div class="live-stat">
          <StatBar color="#336699" bg-color="#112233" :ratio="hud.prayer[0] / hud.prayer[1]" />
          <span>Prayer</span><span>{{ hud.prayer[0] }} / {{ hud.prayer[1] }}</span>
        </div>
        <PlayerInventory :member="props.member" :live-inventory="hud.inventory" />
      </aside>
    </div>
  </section>
</template>
