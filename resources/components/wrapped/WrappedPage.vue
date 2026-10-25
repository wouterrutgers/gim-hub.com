<script setup>
  import { computed, nextTick, onMounted, ref, shallowRef, watch } from "vue";
  import { useApiStore } from "../../stores/api";
  import { useGroupStore } from "../../stores/group";
  import { useGameDataStore } from "../../stores/game-data";
  import { useImageStore } from "../../stores/images";
  import { skillIcons } from "../../game/skill";
  import CachedImage from "../cached-image/CachedImage.vue";
  import { buildWrapped } from "./wrapped-data";
  import "./wrapped.css";

  const apiStore = useApiStore();
  const groupStore = useGroupStore();
  const gameDataStore = useGameDataStore();
  const imageStore = useImageStore();
  const history = shallowRef();
  const activity = shallowRef([]);
  const error = ref(false);
  const chapter = ref(0);
  const selectedMember = ref(0);
  const story = ref();
  const chapters = ref();
  const saving = ref(false);
  const saveError = ref(false);
  const touchStart = { x: 0, y: 0 };
  const chapterNames = ["Overview", "XP", "Skills", "Players", "Drops", "Collection", "Save"];

  const recap = computed(function getRecap() {
    if (!history.value || !groupStore.loaded || !groupStore.collectionLogsLoaded) {
      return null;
    }

    return buildWrapped({
      history: history.value,
      memberStates: groupStore.memberStates,
      memberColors: groupStore.memberColors,
      collections: groupStore.collections,
      entries: activity.value,
    });
  });
  const member = computed(function getSelectedMember() {
    return recap.value.members[selectedMember.value];
  });
  const groupName = computed(function getGroupName() {
    return apiStore.credentials.name;
  });
  const bestDrop = computed(function getBestDrop() {
    const entry = recap.value.recent.bestDrop;

    if (!entry) {
      return null;
    }

    return {
      ...entry.data,
      name: gameDataStore.gameData.items.get(entry.data.item_id).name,
      member: recap.value.members.find(function receivedDrop(player) {
        return player.id === entry.member_id;
      }).name,
    };
  });
  const topBoss = computed(function getTopBoss() {
    return recap.value.recent.bosses[0];
  });
  const year = computed(function getYear() {
    return history.value.end.getUTCFullYear();
  });

  function number(value) {
    return value.toLocaleString("en-GB");
  }

  function compact(value) {
    return new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 }).format(value);
  }

  function date(value) {
    return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(value);
  }

  function percent(value, total) {
    return total > 0 ? Math.round((value / total) * 100) : 0;
  }

  async function loadWrapped() {
    const client = apiStore.client;
    history.value = undefined;
    activity.value = [];
    chapter.value = 0;
    selectedMember.value = 0;
    error.value = false;
    const end = new Date();
    const start = new Date(Date.UTC(end.getUTCFullYear(), 0, 1));

    try {
      const [skillHistory, recent] = await Promise.all([
        client.fetchSkillData({ start, end }),
        client.fetchActivity({ fromTime: new Date(end.getTime() - 30 * 86_400_000).toISOString() }),
      ]);

      if (client !== apiStore.client) {
        return;
      }

      history.value = skillHistory;
      activity.value = recent.entries;
    } catch (reason) {
      if (client === apiStore.client) {
        error.value = true;
        console.error("Could not load Wrapped", reason);
      }
    }
  }

  async function goToChapter(index) {
    chapter.value = Math.max(0, Math.min(chapterNames.length - 1, index));
    await nextTick();
    story.value.focus({ preventScroll: true });
    story.value.scrollTop = 0;
    chapters.value.querySelector('[aria-current="step"]').scrollIntoView({ block: "nearest", inline: "center" });
  }

  function beginSwipe(event) {
    touchStart.x = event.changedTouches[0].clientX;
    touchStart.y = event.changedTouches[0].clientY;
  }

  function endSwipe(event) {
    const horizontal = event.changedTouches[0].clientX - touchStart.x;
    const vertical = event.changedTouches[0].clientY - touchStart.y;

    if (Math.abs(horizontal) > 70 && Math.abs(horizontal) > Math.abs(vertical) * 2) {
      void goToChapter(chapter.value + (horizontal < 0 ? 1 : -1));
    }
  }

  async function saveCard() {
    saving.value = true;
    saveError.value = false;

    try {
      await document.fonts.ready;
      const logo = new Image();
      logo.src = await imageStore.getImageUrl("/images/logo-quarter.webp");
      await logo.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 1080;
      canvas.height = 1350;
      const context = canvas.getContext("2d");
      context.fillStyle = "#23251f";
      context.fillRect(0, 0, 1080, 1350);
      context.drawImage(logo, 70, 48, 150, 111);
      context.fillStyle = "#e3c57f";
      context.font = "140px rsbold";
      context.textAlign = "right";
      context.fillText(String(year.value), 1010, 165);
      context.textAlign = "left";
      context.font = "72px rsbold";
      context.fillText(groupName.value, 70, 300, 940);
      context.fillStyle = "#b1b6a2";
      context.font = "30px rssmall";
      context.fillText(`${date(history.value.start)} to ${date(history.value.end)}`, 70, 350);
      context.fillStyle = "#e3c57f";
      context.font = "144px rsbold";
      context.fillText(compact(recap.value.experience), 70, 540);
      context.fillStyle = "#e9e5d4";
      context.font = "32px rssmall";
      context.fillText("XP gained this year", 70, 590);
      context.font = "64px rsbold";
      context.fillText(number(recap.value.levels), 70, 705);
      context.fillText(number(recap.value.collection.unique), 560, 705);
      context.fillStyle = "#b1b6a2";
      context.font = "28px rssmall";
      context.fillText("Levels gained", 70, 750);
      context.fillText("Lifetime collection items", 560, 750);
      context.font = "32px rssmall";

      for (const [index, player] of recap.value.members.entries()) {
        context.fillStyle = `hsl(${player.hue} 55% 72%)`;
        context.fillText(player.name, 70, 875 + index * 60, 560);
        context.fillStyle = "#e9e5d4";
        context.textAlign = "right";
        context.fillText(`${compact(player.experience)} XP`, 1010, 875 + index * 60);
        context.textAlign = "left";
      }

      context.fillStyle = "#b1b6a2";
      context.font = "24px rssmall";
      context.fillText("XP between recorded observations. Collection totals are lifetime.", 70, 1220);
      context.fillStyle = "#e3c57f";
      context.font = "30px rsbold";
      context.fillText("gim-hub.com", 70, 1290);
      const blob = await new Promise(function createImage(resolve) {
        canvas.toBlob(resolve, "image/png");
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `gim-wrapped-${year.value}.png`;
      link.click();
      story.value.focus({ preventScroll: true });
      window.setTimeout(function releaseImage() {
        URL.revokeObjectURL(url);
      }, 1000);
    } catch (reason) {
      saveError.value = true;
      console.error("Could not save Wrapped card", reason);
    } finally {
      saving.value = false;
    }
  }

  watch(
    function getClient() {
      return apiStore.client;
    },
    loadWrapped,
    { immediate: true },
  );

  onMounted(function focusStory() {
    story.value.focus({ preventScroll: true });
  });
</script>

<template>
  <div
    class="wrapped"
    @keydown.left.prevent="goToChapter(chapter - 1)"
    @keydown.right.prevent="goToChapter(chapter + 1)"
    @touchstart.passive="beginSwipe"
    @touchend.passive="endSwipe"
  >
    <header class="wrapped-header">
      <RouterLink to="/group/items" class="wrapped-brand" aria-label="Back to your group">
        <CachedImage src="/images/logo-quarter.webp" alt="GIM Hub" class="wrapped-brand-logo" />
        <span>Wrapped</span>
      </RouterLink>
      <RouterLink to="/group/items" class="wrapped-close">Back to group</RouterLink>
    </header>

    <main ref="story" class="wrapped-story" tabindex="-1" :aria-busy="!recap && !error" aria-label="Your group Wrapped">
      <div v-if="error" class="wrapped-message" role="alert">
        <h1>Couldn’t load your group</h1>
        <button class="wrapped-button" @click="loadWrapped">Try again</button>
      </div>
      <div v-else-if="!recap" class="wrapped-message" role="status">
        <h1>Loading your group</h1>
      </div>
      <Transition v-else name="wrapped-slide" mode="out-in">
        <section :key="chapter" class="wrapped-chapter" :aria-label="chapterNames[chapter]">
          <template v-if="chapter === 0">
            <div class="wrapped-intro-copy">
              <p class="wrapped-label">Your group in {{ year }}<span v-if="apiStore.isDemo"> (demo)</span></p>
              <h1>{{ groupName }}</h1>
              <p class="wrapped-lead">A year of XP, loot and unfinished grinds.</p>
              <button class="wrapped-button" @click="goToChapter(1)">Open your year</button>
              <p class="wrapped-caption">{{ date(history.start) }} to {{ date(history.end) }}</p>
            </div>
            <div class="wrapped-cover-art" aria-hidden="true">
              <CachedImage src="/item-icons/26156.webp" alt="" class="wrapped-crest" />
              <span class="wrapped-year">{{ year }}</span>
            </div>
          </template>

          <template v-else-if="chapter === 1">
            <div class="wrapped-chapter-heading">
              <p class="wrapped-label">XP gained this year</p>
              <h1>The group effort</h1>
              <div class="wrapped-inline-stats">
                <span
                  ><strong>{{ number(recap.levels) }}</strong> levels gained</span
                >
                <span
                  ><strong>{{ recap.ninetynines }}</strong> skills reached 99</span
                >
              </div>
            </div>
            <div class="wrapped-progress-content">
              <span class="wrapped-hero-number" :title="number(recap.experience)">{{ compact(recap.experience) }}</span>
              <span class="wrapped-stat-label">XP across all skills</span>
              <div class="wrapped-player-totals">
                <div v-for="player in recap.members" :key="player.id">
                  <span :style="{ color: `hsl(${player.hue} 55% 72%)` }">{{ player.name }}</span>
                  <strong>{{ compact(player.experience) }} <small>XP</small></strong>
                </div>
              </div>
              <p class="wrapped-caption">Measured from each player’s first recorded observation this year.</p>
            </div>
          </template>

          <template v-else-if="chapter === 2">
            <div class="wrapped-chapter-heading">
              <p class="wrapped-label">Your group’s biggest XP gain</p>
              <h1 v-if="recap.experience">{{ recap.skills[0].skill }}</h1>
              <h1 v-else>No XP recorded yet</h1>
              <p class="wrapped-lead" v-if="recap.experience">
                {{ percent(recap.skills[0].experience, recap.experience) }}% of all the XP your group gained.
              </p>
            </div>
            <div class="wrapped-skill-podium" v-if="recap.experience">
              <div v-for="skill in recap.skills.slice(0, 3)" :key="skill.skill" class="wrapped-ranked-skill">
                <CachedImage :src="skillIcons[skill.skill]" alt="" class="wrapped-skill-icon" />
                <div>
                  <h2>{{ skill.skill }}</h2>
                  <span>{{ number(skill.experience) }} XP</span>
                </div>
              </div>
              <p class="wrapped-aside">
                {{ recap.skills.at(-1).skill }} got {{ number(recap.skills.at(-1).experience) }} XP. There’s always next
                year.
              </p>
            </div>
            <p v-else class="wrapped-lead">
              Keep the plugin running as you play.<br />Your recorded progress will appear here.
            </p>
          </template>

          <template v-else-if="chapter === 3">
            <div class="wrapped-chapter-heading">
              <h1>Who did what</h1>
              <div class="wrapped-member-picker" aria-label="Choose a group member">
                <button
                  v-for="(player, index) in recap.members"
                  :key="player.id"
                  :aria-pressed="selectedMember === index"
                  @click="selectedMember = index"
                >
                  {{ player.name }}
                </button>
              </div>
            </div>
            <div v-if="member" class="wrapped-member-details">
              <p class="wrapped-label" :style="{ color: `hsl(${member.hue} 55% 72%)` }">{{ member.name }}</p>
              <div class="wrapped-member-heading" v-if="member.experience">
                <CachedImage :src="skillIcons[member.skills[0].skill]" alt="" class="wrapped-member-icon" />
                <div>
                  <p class="wrapped-label">Most XP gained</p>
                  <h2>{{ member.skills[0].skill }}</h2>
                </div>
              </div>
              <h2 v-else>No XP recorded yet</h2>
              <div class="wrapped-inline-stats" v-if="member.experience">
                <span
                  ><strong>{{ compact(member.skills[0].experience) }}</strong> {{ member.skills[0].skill }} XP
                  gained</span
                >
                <span
                  ><strong>{{ compact(member.experience) }}</strong> XP gained across all skills</span
                >
              </div>
              <div class="wrapped-member-skills" v-if="member.experience">
                <div v-for="skill in member.skills.slice(0, 3)" :key="skill.skill">
                  <span>{{ skill.skill }}</span
                  ><strong>{{ compact(skill.experience) }}</strong>
                </div>
              </div>
              <span class="wrapped-caption"
                >{{ member.trackedFrom ? `Recorded since ${date(member.trackedFrom)}` : "No skill history recorded yet"
                }}<br />
                {{ member.levels }} levels gained</span
              >
            </div>
            <p v-else class="wrapped-lead">Add your teammates to start your group’s story.</p>
          </template>

          <template v-else-if="chapter === 4">
            <div class="wrapped-chapter-heading">
              <h1>Recent adventures</h1>
              <p class="wrapped-lead" v-if="recap.recent.hasActivity">
                {{ date(recap.recent.start) }} to {{ date(recap.recent.end) }}
              </p>
              <p class="wrapped-lead" v-else>No recent activity recorded yet.</p>
            </div>
            <div class="wrapped-moments">
              <article v-if="bestDrop" class="wrapped-drop">
                <p class="wrapped-label">Biggest recorded drop</p>
                <CachedImage :src="`/item-icons/${bestDrop.item_id}.webp`" :alt="bestDrop.name" />
                <h2>{{ bestDrop.name }}</h2>
                <strong>{{ compact(bestDrop.value) }} <small>GP</small></strong>
                <p>{{ bestDrop.member }}<br />{{ bestDrop.source }}</p>
              </article>
              <article v-if="topBoss" class="wrapped-boss">
                <p class="wrapped-label">Most recorded {{ topBoss.type }}{{ topBoss.count === 1 ? "" : "s" }}</p>
                <h2>{{ topBoss.name }}</h2>
                <strong>{{ number(topBoss.count) }}</strong>
                <span>recorded {{ topBoss.type }}{{ topBoss.count === 1 ? "" : "s" }} across members</span>
              </article>
              <div class="wrapped-recent-totals" v-if="recap.recent.hasActivity">
                <span
                  ><strong>{{ recap.recent.quests }}</strong> quests completed</span
                >
                <span
                  ><strong>{{ recap.recent.diaries }}</strong> diary tiers completed</span
                >
                <span
                  ><strong>{{ recap.recent.unlocks }}</strong> new log slots across members</span
                >
              </div>
              <p class="wrapped-caption">
                For now, these highlights cover the last 30 days. Next year, there’ll be even more to look back on.
              </p>
            </div>
          </template>

          <template v-else-if="chapter === 5">
            <div class="wrapped-chapter-heading">
              <h1>The collection log</h1>
              <span class="wrapped-collection-number">{{ number(recap.collection.unique) }}</span>
              <p class="wrapped-lead">different items across your group.</p>
              <p class="wrapped-caption">Latest synced collection logs. Lifetime totals.</p>
            </div>
            <div class="wrapped-collection-content">
              <div class="wrapped-item-grid" aria-hidden="true">
                <div v-for="[identifier, quantity] in recap.collection.items" :key="identifier">
                  <CachedImage :src="`/item-icons/${identifier}.webp`" alt="" />
                  <span>{{ compact(quantity) }}</span>
                </div>
              </div>
              <div class="wrapped-collection-members">
                <div v-for="player in recap.members" :key="player.id">
                  <span>{{ player.name }}</span
                  ><strong>{{ number(player.collectionCount) }} <small>slots</small></strong>
                </div>
              </div>
              <p class="wrapped-caption">
                A shared item counts once in the group total. Member totals include their own unlocks.
              </p>
            </div>
          </template>

          <template v-else>
            <div class="wrapped-chapter-heading">
              <h1>Keep this one</h1>
              <p class="wrapped-lead">Your group’s year, ready for the group chat.</p>
              <button class="wrapped-button" :disabled="saving" @click="saveCard">
                {{ saving ? "Saving image" : "Download your group image" }}
              </button>
              <p v-if="saveError" class="wrapped-caption" role="alert">
                The image couldn’t be saved. Please try again.
              </p>
              <button class="wrapped-replay" @click="goToChapter(0)">Back to the start</button>
            </div>
            <div class="wrapped-keepsake">
              <div class="wrapped-keepsake-header">
                <CachedImage src="/images/logo-quarter.webp" alt="GIM Hub" /><span>{{ year }}</span>
              </div>
              <h2>{{ groupName }}</h2>
              <p class="wrapped-label">The year so far</p>
              <strong class="wrapped-keepsake-number">{{ compact(recap.experience) }}</strong>
              <span>XP gained</span>
              <div class="wrapped-keepsake-stats">
                <span>{{ number(recap.levels) }} levels gained</span
                ><span>{{ number(recap.collection.unique) }} different log items</span>
              </div>
              <div class="wrapped-keepsake-members">
                <span v-for="player in recap.members" :key="player.id"
                  >{{ player.name }} <strong>{{ compact(player.experience) }}</strong></span
                >
              </div>
              <span class="wrapped-caption"
                >{{ date(history.start) }} to {{ date(history.end) }}<br />Collection totals are lifetime</span
              >
              <span class="wrapped-keepsake-footer">gim-hub.com</span>
            </div>
          </template>
        </section>
      </Transition>
    </main>

    <footer class="wrapped-footer">
      <button aria-label="Previous chapter" :disabled="chapter === 0 || !recap" @click="goToChapter(chapter - 1)">
        Previous
      </button>
      <nav ref="chapters" class="wrapped-chapters" aria-label="Wrapped chapters">
        <button
          v-for="(name, index) in chapterNames"
          :key="name"
          :aria-label="name"
          :aria-current="chapter === index ? 'step' : undefined"
          :disabled="!recap"
          @click="goToChapter(index)"
        >
          {{ name }}
        </button>
      </nav>
      <button aria-label="Next chapter" :disabled="chapter === 6 || !recap" @click="goToChapter(chapter + 1)">
        Next
      </button>
    </footer>
  </div>
</template>
