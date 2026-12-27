<script setup>
  import { computed, nextTick, ref } from "vue";
  import { activityPresentation, formatActivityNumber } from "../../game/activity";
  import { activityCategories } from "../../game/activity-summary";
  import { recapRange } from "../../game/activity-recap";
  import { useActivityRecapStore } from "../../stores/activity-recap";
  import { useGameDataStore } from "../../stores/game-data";
  import CachedImage from "../cached-image/CachedImage.vue";
  import PlayerIcon from "../player-icon/PlayerIcon.vue";
  import "./activity-recap.css";

  const emit = defineEmits(["explore"]);
  const store = useActivityRecapStore();
  const gameData = useGameDataStore();
  const caughtUp = ref();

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
        categories: activityCategories(player.remaining, gameData.gameData),
        label,
        icon: event.icon ?? event.details[0]?.icon,
        text: label ? text : text[0].toLowerCase() + text.slice(1),
        unlock: event.collectionUnlock,
      };
    });
  });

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

  async function markRead() {
    await store.markRead();
    await nextTick();
    caughtUp.value?.focus();
  }
</script>

<template>
  <section v-if="recap" class="activity-recap" aria-labelledby="recap-title">
    <header>
      <h2 id="recap-title">Teammate progress</h2>
      <span>{{ recapRange(recap) }}</span>
      <button type="button" class="men-button small" :disabled="store.markingRead" @click="markRead">
        {{ store.markingRead ? "Saving…" : "Mark as read" }}
      </button>
    </header>
    <ul>
      <li v-for="player in players" :key="player.id">
        <component
          :is="player.categories.length ? 'details' : 'div'"
          class="activity-card-content"
          :open="player.categories.length > 0"
        >
          <component :is="player.categories.length ? 'summary' : 'div'" class="activity-card-summary">
            <span class="recap-highlight">
              <PlayerIcon :name="player.name" aria-hidden="true" />
              <strong>{{ player.name }}{{ player.label ? ":" : "" }}</strong>
              {{ player.text }}.<template v-if="player.unlock"> New collection log slot!</template>
              <CachedImage v-if="player.icon" :src="player.icon" alt="" width="18" height="18" />
            </span>
            <span v-if="player.entry.type !== 'xp' && gains(player)" class="recap-gains">+{{ gains(player) }}</span>
            <span
              v-if="player.categories.length"
              class="activity-card-chevron chevron chevron-right"
              aria-hidden="true"
            />
          </component>
          <dl v-if="player.categories.length">
            <div v-for="[category, rows] in player.categories" :key="category">
              <dt>{{ category }}</dt>
              <dd v-for="(row, index) in rows" :key="index">
                <CachedImage v-if="row.icon" :src="row.icon" alt="" width="16" height="16" />
                {{ row.text }}
              </dd>
            </div>
          </dl>
        </component>
      </li>
    </ul>
    <span v-if="recap.partial">Some skill gains are unavailable.</span>
    <strong v-else-if="players.length > 1 && gains(recap)">Together they gained {{ gains(recap) }}.</strong>
    <footer>
      <span>Since last read</span>
      <button type="button" class="men-button small" @click="emit('explore', 'timeline')">View timeline</button>
      <button type="button" class="men-button small" @click="emit('explore', 'compare')">Compare players</button>
    </footer>
    <p v-if="store.error" class="activity-error" role="alert">{{ store.error }}</p>
  </section>
  <div v-else-if="store.error" class="player-preferences-save-error rsbackground" role="alert">
    {{ store.error }}
    <button type="button" class="men-button small" @click="store.refresh">Retry</button>
  </div>
  <p v-else-if="store.loading" class="activity-empty" role="status">Loading recap…</p>
  <p v-else-if="!store.available" class="activity-empty">
    Choose your player in <RouterLink to="/group/settings">Settings</RouterLink> to see your recap.
  </p>
  <p v-else ref="caughtUp" class="activity-empty" role="status" tabindex="-1">You’re caught up.</p>
</template>
