<script setup>
  import { computed, onBeforeUnmount, ref, watch } from "vue";
  import { activityPresentation, formatActivityNumber } from "../../game/activity";
  import { recapRange } from "../../game/activity-recap";
  import { useActivityRecapStore } from "../../stores/activity-recap";
  import { useGameDataStore } from "../../stores/game-data";
  import CachedImage from "../cached-image/CachedImage.vue";
  import PlayerIcon from "../player-icon/PlayerIcon.vue";
  import "./activity-recap.css";

  const props = defineProps({ inTimeline: Boolean, sidebar: Boolean });
  const emit = defineEmits(["dismiss", "view-timeline"]);
  const store = useActivityRecapStore();
  const gameData = useGameDataStore();
  const desktop = ref();
  const expanded = ref(false);

  function updateViewport() {
    desktop.value = window.innerWidth >= 768 && window.innerHeight > 500;
  }

  updateViewport();
  window.addEventListener("resize", updateViewport);
  onBeforeUnmount(() => window.removeEventListener("resize", updateViewport));

  const recap = computed(() => store.period);
  const players = computed(function highlights() {
    return recap.value.players.map(function highlight(player) {
      const { entry } = player;
      const event = activityPresentation(entry, gameData.gameData);
      let text = event.text;

      if (entry.type === "xp" && event.details.length === 1) {
        text = `Gained ${formatActivityNumber(Object.values(entry.data.skills)[0])} ${event.details[0].skill} XP`;
      } else if (event.itemId && entry.data.source !== "Collection log") {
        text += ` from ${entry.data.source}`;
      }

      const label = entry.type === "boss" || (entry.type === "diary" && !entry.data.complete);

      return {
        ...player,
        label,
        icon: event.icon ?? event.details[0]?.icon,
        text: label ? text : text[0].toLowerCase() + text.slice(1),
        unlock: event.collectionUnlock,
      };
    });
  });
  const multiple = computed(() => players.value.length > 1);

  function gains({ experience, levels }) {
    const parts = [];

    if (experience) {
      parts.push(`${formatActivityNumber(experience)} XP`);
    }

    if (levels) {
      parts.push(`${levels} level${levels === 1 ? "" : "s"}`);
    }

    return parts.join(" and ");
  }

  watch(
    [recap, desktop, () => props.sidebar],
    function resetDisclosure() {
      expanded.value = !props.sidebar && desktop.value;
    },
    { immediate: true },
  );

  async function dismiss() {
    await store.dismiss();

    if (store.dismissed) {
      emit("dismiss");
    }
  }
</script>

<template>
  <section v-if="recap && !store.dismissed" class="activity-recap" aria-labelledby="recap-title">
    <header>
      <component :is="props.sidebar ? 'h3' : 'h2'" id="recap-title">While you were away</component>
      <span>{{ recapRange(recap) }}</span>
      <button
        type="button"
        class="dialog-close"
        aria-label="Dismiss activity recap"
        data-tooltip="Dismiss this recap. You’ll see a new one if your teammates make progress while you’re away for at least 2 hours."
        :disabled="store.dismissing"
        @click="dismiss"
      />
    </header>
    <ul id="recap-highlights">
      <li v-for="player in expanded ? players : players.slice(0, 1)" :key="player.id">
        <div>
          <PlayerIcon :name="player.name" aria-hidden="true" />
          <strong>{{ player.name }}{{ player.label ? ":" : "" }}</strong>
          {{ player.text }}.<template v-if="player.unlock"> New collection log slot!</template>
          <CachedImage v-if="player.icon" :src="player.icon" alt="" width="18" height="18" />
        </div>
        <span v-if="multiple && !expanded" class="recap-teammates">
          {{ players.length - 1 }} other {{ players.length === 2 ? "teammate" : "teammates" }} made progress.
        </span>
        <span v-if="(expanded || !multiple) && player.entry.type !== 'xp' && gains(player)">
          +{{ gains(player) }}
        </span>
      </li>
    </ul>
    <footer>
      <strong v-if="multiple && expanded && !recap.partial && gains(recap)"
        >Together they gained {{ gains(recap) }}.</strong
      >
      <span v-if="recap.partial && (expanded || !multiple)">Some skill gains are unavailable.</span>
      <button
        v-if="multiple && !props.sidebar"
        type="button"
        class="men-button small"
        :aria-expanded="expanded"
        aria-controls="recap-highlights"
        @click="expanded = !expanded"
      >
        {{ expanded ? "Show less" : "Show recap" }}
      </button>
      <button v-if="!props.inTimeline" type="button" class="recap-timeline" @click="emit('view-timeline')">
        {{ props.sidebar ? "View recap" : "View timeline" }}
      </button>
    </footer>
    <p v-if="store.error" role="alert">{{ store.error }}</p>
  </section>
  <div v-else-if="store.error" class="player-preferences-save-error rsbackground" role="alert">
    {{ store.error }}
    <button type="button" class="men-button small" @click="store.visit">Retry</button>
  </div>
</template>
