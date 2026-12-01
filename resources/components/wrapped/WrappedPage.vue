<script setup>
  import { computed, nextTick, ref, shallowRef, watch } from "vue";
  import { useApiStore } from "../../stores/api";
  import { useGroupStore } from "../../stores/group";
  import { useGameDataStore } from "../../stores/game-data";
  import { useImageStore } from "../../stores/images";
  import { getBossIcon } from "../../game/boss-icons";
  import { playerIconPath } from "../../game/member-colors";
  import { skillIcons } from "../../game/skill";
  import CachedImage from "../cached-image/CachedImage.vue";
  import PlayerIcon from "../player-icon/PlayerIcon.vue";
  import { useWrappedInvitation, wrappedHelm } from "./use-wrapped-invitation";
  import { buildWrapped, wrappedActivityStart } from "./wrapped-data";
  import { compact, date, makeWrappedCard, number } from "./wrapped-card";
  import "./wrapped.css";

  const chapterNames = ["Overview", "XP", "Skills", "Players", "Activity", "Collection", "Keepsake"];
  const lastChapter = chapterNames.length - 1;
  const mapTiles = [52, 51, 50, 49].flatMap(function mapRow(row) {
    return [48, 49, 50, 51].map(function mapTile(column) {
      return `/map-tiles/0_${column}_${row}.webp`;
    });
  });

  const apiStore = useApiStore();
  const groupStore = useGroupStore();
  const gameDataStore = useGameDataStore();
  const imageStore = useImageStore();
  const { dismissInvitation } = useWrappedInvitation();
  const history = shallowRef();
  const activity = shallowRef();
  const historyError = ref(false);
  const chapter = ref(0);
  const selectedMember = ref(null);
  const story = ref();
  const heading = ref();
  const card = shallowRef();
  const cardError = ref(false);
  const cardAttempt = ref(0);
  let request = 0;
  let touchStart;

  const recap = computed(function getRecap() {
    if (!history.value || !groupStore.loaded) {
      return null;
    }

    return buildWrapped({
      history: history.value,
      memberStates: groupStore.memberStates,
      memberColors: groupStore.memberColors,
      collections: groupStore.collections,
      entries: activity.value ?? [],
    });
  });

  const member = computed(function getSelectedMember() {
    return (
      recap.value.members.find(function isSelected(player) {
        return player.id === selectedMember.value;
      }) ?? recap.value.members[0]
    );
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
      name: itemName(entry.data.item_id),
      member: recap.value.members.find(function receivedDrop(player) {
        return player.id === entry.member_id;
      })?.name,
    };
  });

  const topBoss = computed(function getTopBoss() {
    return recap.value.recent.bosses[0];
  });

  const year = computed(function getYear() {
    return history.value.end.getUTCFullYear();
  });

  const period = computed(function getPeriod() {
    return `${date(history.value.start)} to ${date(history.value.end)} ${year.value}`;
  });

  function describeCard({ groupName, period, recap, collectionAvailable, isDemo }) {
    return [
      `${groupName} Wrapped${isDemo ? " demo" : ""}, ${period}`,
      `${number(recap.experience)} XP gained, ${number(recap.levels)} levels gained, ${number(recap.ninetynines)} new 99s`,
      collectionAvailable ? `Lifetime log items: ${number(recap.collection.unique)}` : null,
      ...recap.members.map(function describeMember(player) {
        return `${player.name}, ${number(player.experience)} XP`;
      }),
    ]
      .filter(Boolean)
      .join(". ");
  }

  function itemName(identifier) {
    return gameDataStore.gameData.items.get(identifier)?.name ?? `Item ${identifier}`;
  }

  function percent(value, total) {
    return total > 0 ? (value / total) * 100 : 0;
  }

  async function loadRecentActivity(client, range, requested) {
    activity.value = undefined;

    try {
      const response = await client.fetchActivity({ fromTime: wrappedActivityStart(range).toISOString() });

      if (requested === request && client === apiStore.client) {
        activity.value = response.entries;
      }
    } catch (reason) {
      if (requested === request && client === apiStore.client) {
        activity.value = null;
        console.error("Could not load Wrapped activity", reason);
      }
    }
  }

  function retryActivity() {
    void loadRecentActivity(apiStore.client, history.value, request);
  }

  async function loadWrapped() {
    const client = apiStore.client;
    const requested = ++request;
    history.value = undefined;
    activity.value = undefined;
    chapter.value = 0;
    selectedMember.value = null;
    historyError.value = false;

    if (!client) {
      return;
    }

    try {
      const skillHistory = await client.fetchSkillData({ period: "YearToDate" });

      if (requested === request && client === apiStore.client) {
        history.value = skillHistory;
        dismissInvitation(skillHistory.end.getUTCFullYear());
        void loadRecentActivity(client, skillHistory, requested);
      }
    } catch (reason) {
      if (requested === request && client === apiStore.client) {
        historyError.value = true;
        console.error("Could not load Wrapped skill history", reason);
      }
    }
  }

  function retryCollection() {
    groupStore.refreshCollectionLogs().catch(function reportCollectionError(reason) {
      console.error("Could not load Wrapped collection logs", reason);
    });
  }

  async function goToChapter(index) {
    if (!recap.value || index === chapter.value || index < 0 || index > lastChapter) {
      return;
    }

    chapter.value = index;
    await nextTick();
    story.value.scrollTop = 0;
    heading.value.focus({ preventScroll: true });
  }

  function navigateWithKey(event) {
    if (event.target !== heading.value && event.target !== story.value) {
      return;
    }

    event.preventDefault();
    void goToChapter(chapter.value + (event.key === "ArrowRight" ? 1 : -1));
  }

  function beginSwipe(event) {
    touchStart = event.touches.length === 1 ? event.touches[0] : undefined;
  }

  function cancelSwipe() {
    touchStart = undefined;
  }

  function endSwipe(event) {
    if (!touchStart || event.touches.length) {
      return;
    }

    const horizontal = event.changedTouches[0].clientX - touchStart.clientX;
    const vertical = event.changedTouches[0].clientY - touchStart.clientY;
    cancelSwipe();

    if (Math.abs(horizontal) > 70 && Math.abs(horizontal) > Math.abs(vertical) * 2) {
      void goToChapter(chapter.value + (horizontal < 0 ? 1 : -1));
    }
  }

  watch(
    function getClient() {
      return apiStore.client;
    },
    loadWrapped,
    { immediate: true },
  );

  watch(
    recap,
    function focusCover(current, previous) {
      if (current && !previous && document.activeElement === document.body) {
        heading.value.focus({ preventScroll: true });
      }
    },
    { flush: "post" },
  );

  watch(
    [chapter, heading],
    function fitCoverTitle([currentChapter, title], _previous, onCleanup) {
      if (currentChapter !== 0 || !title) {
        return;
      }

      const name = document.createRange();
      name.selectNodeContents(title);
      let frame;

      function fitName() {
        title.style.removeProperty("--wrapped-name-scale");
        title.style.whiteSpace = "nowrap";
        const nameWidth = Math.ceil(name.getBoundingClientRect().width);
        title.style.removeProperty("white-space");

        if (nameWidth > title.clientWidth) {
          title.style.setProperty("--wrapped-name-scale", title.clientWidth / nameWidth);
        }
      }

      const observer = new ResizeObserver(function scheduleFit() {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(fitName);
      });
      fitName();
      observer.observe(title);
      onCleanup(function stopFitting() {
        observer.disconnect();
        cancelAnimationFrame(frame);
      });
    },
    { flush: "post" },
  );

  watch(
    [chapter, () => groupStore.collectionLogsLoaded, cardAttempt],
    async function prepareCard([currentChapter, collectionAvailable], _previous, onCleanup) {
      if (currentChapter !== lastChapter) {
        return;
      }

      card.value = undefined;
      cardError.value = false;
      let cancelled = false;
      let url;
      onCleanup(function discardCard() {
        cancelled = true;

        if (url) {
          URL.revokeObjectURL(url);
        }
      });
      const details = {
        groupName: groupName.value,
        period: period.value,
        recap: recap.value,
        collectionAvailable,
        isDemo: apiStore.isDemo,
      };

      try {
        const [helmSource, playerIconSource] = await Promise.all([
          imageStore.getImageUrl(wrappedHelm),
          imageStore.getImageUrl(playerIconPath),
        ]);
        const blob = await makeWrappedCard({ ...details, helmSource, playerIconSource });

        if (!cancelled) {
          url = URL.createObjectURL(blob);
          card.value = { url, description: describeCard(details) };
        }
      } catch (reason) {
        if (!cancelled) {
          cardError.value = true;
          console.error("Could not prepare Wrapped card", reason);
        }
      }
    },
  );
</script>

<template>
  <div class="wrapped">
    <header class="wrapped-header">
      <div class="wrapped-brand">
        <CachedImage src="/images/logo-quarter.webp" alt="GIM Hub" width="54" height="40" />
        <span>Wrapped</span>
      </div>
      <RouterLink to="/group/items" class="wrapped-close">Back to group</RouterLink>
    </header>

    <main
      ref="story"
      class="wrapped-story"
      tabindex="-1"
      aria-label="Your group Wrapped"
      @keydown.left="navigateWithKey"
      @keydown.right="navigateWithKey"
      @touchstart.passive="beginSwipe"
      @touchcancel.passive="cancelSwipe"
      @touchend.passive="endSwipe"
    >
      <div v-if="historyError" class="wrapped-message" role="alert">
        <h1>Couldn’t load your skill history</h1>
        <button class="wrapped-button" @click="loadWrapped">Try again</button>
      </div>
      <div v-else-if="!groupStore.loaded && groupStore.syncError" class="wrapped-message" role="status">
        <h1>Couldn’t sync your group</h1>
        <p class="wrapped-lead">Trying to reconnect…</p>
      </div>
      <div v-else-if="!recap" class="wrapped-message" role="status">
        <h1>Loading your Wrapped</h1>
      </div>
      <section
        v-else
        :key="chapter"
        class="wrapped-chapter"
        :class="{ 'wrapped-cover': chapter === 0 }"
        :aria-label="chapterNames[chapter]"
      >
        <template v-if="chapter === 0">
          <div>
            <p class="wrapped-label">{{ year }} in Gielinor<span v-if="apiStore.isDemo"> (demo)</span></p>
            <h1 ref="heading" tabindex="-1">{{ groupName }}</h1>
            <p class="wrapped-lead">Your year so far in XP, loot, and unfinished grinds.</p>
            <button class="wrapped-button" @click="goToChapter(1)">
              Open your Wrapped <span aria-hidden="true">›</span>
            </button>
          </div>
          <div class="wrapped-cover-art" aria-hidden="true">
            <div class="wrapped-map">
              <CachedImage v-for="tile in mapTiles" :key="tile" :src="tile" alt="" width="256" height="256" />
            </div>
            <div class="wrapped-medallion">
              <CachedImage :src="wrappedHelm" alt="" width="72" height="64" />
            </div>
            <span class="wrapped-map-year">{{ year }}</span>
          </div>
        </template>

        <template v-else-if="chapter === 1">
          <div>
            <h1 ref="heading" tabindex="-1">The group effort</h1>
            <dl class="wrapped-metrics">
              <div>
                <dt>Levels gained</dt>
                <dd>{{ number(recap.levels) }}</dd>
              </div>
              <div>
                <dt>New 99s</dt>
                <dd>{{ number(recap.ninetynines) }}</dd>
              </div>
            </dl>
            <p class="wrapped-caption">Gains are measured between recorded skill updates from {{ period }} (UTC).</p>
          </div>
          <div class="wrapped-panel">
            <p class="wrapped-label">Group XP gained</p>
            <strong class="wrapped-total" :title="number(recap.experience)">{{ compact(recap.experience) }}</strong>
            <div v-for="player in recap.members" :key="player.id" class="wrapped-bar-row">
              <div>
                <span class="wrapped-player-name">
                  <PlayerIcon :name="player.name" aria-hidden="true" />{{ player.name }}
                </span>
                <strong>{{ number(player.experience) }} XP</strong>
              </div>
              <span class="wrapped-bar" aria-hidden="true">
                <span
                  :style="{
                    width: `${percent(player.experience, recap.experience)}%`,
                    filter: `hue-rotate(${player.hue}deg)`,
                  }"
                />
              </span>
            </div>
          </div>
        </template>

        <template v-else-if="chapter === 2">
          <div>
            <p v-if="recap.skills.length" class="wrapped-label">Your group’s biggest XP gain</p>
            <h1 ref="heading" tabindex="-1">{{ recap.skills[0]?.skill ?? "No XP gains recorded yet" }}</h1>
            <p v-if="recap.skills.length" class="wrapped-lead">
              {{ Math.round(percent(recap.skills[0].experience, recap.experience)) }}% of all XP your group gained.
            </p>
            <p v-else class="wrapped-lead">Keep the plugin running as you play to see your skill gains here.</p>
          </div>
          <ol v-if="recap.skills.length" class="wrapped-panel wrapped-ranked-list" aria-label="Top skills by XP gained">
            <li v-for="(skill, index) in recap.skills.slice(0, 3)" :key="skill.skill">
              <span class="wrapped-rank" aria-hidden="true">{{ index + 1 }}</span>
              <CachedImage :src="skillIcons[skill.skill]" alt="" width="44" height="44" />
              <span>{{ skill.skill }}</span>
              <strong>{{ number(skill.experience) }} <small>XP</small></strong>
            </li>
          </ol>
        </template>

        <template v-else-if="chapter === 3">
          <div>
            <h1 ref="heading" tabindex="-1">Who did what</h1>
            <div v-if="member" class="wrapped-member-picker" role="group" aria-label="Choose a group member">
              <button
                v-for="player in recap.members"
                :key="player.id"
                :aria-pressed="member.id === player.id"
                @click="selectedMember = player.id"
              >
                <PlayerIcon :name="player.name" aria-hidden="true" />
                {{ player.name }}
              </button>
            </div>
            <p v-else class="wrapped-lead">Add teammates to see their progress here.</p>
          </div>
          <div v-if="member" class="wrapped-panel wrapped-member" aria-live="polite">
            <div v-if="member.skills.length" class="wrapped-member-heading">
              <CachedImage :src="skillIcons[member.skills[0].skill]" alt="" width="56" height="56" />
              <div>
                <p class="wrapped-label">Most XP gained by {{ member.name }}</p>
                <h2>{{ member.skills[0].skill }}</h2>
              </div>
            </div>
            <h2 v-else>{{ member.name }} has no recorded XP gains yet</h2>
            <dl class="wrapped-metrics">
              <div>
                <dt>XP gained</dt>
                <dd>{{ compact(member.experience) }}</dd>
              </div>
              <div>
                <dt>Levels gained</dt>
                <dd>{{ number(member.levels) }}</dd>
              </div>
            </dl>
            <ol v-if="member.skills.length" class="wrapped-ranked-list" aria-label="Top skills by XP gained">
              <li v-for="skill in member.skills.slice(0, 3)" :key="skill.skill">
                <span>{{ skill.skill }}</span><strong>{{ number(skill.experience) }} <small>XP</small></strong>
              </li>
            </ol>
            <p class="wrapped-caption">
              {{ member.trackedFrom ? `Recorded since ${date(member.trackedFrom)}` : "No skill history recorded yet" }}
            </p>
          </div>
        </template>

        <template v-else-if="chapter === 4">
          <div>
            <h1 ref="heading" tabindex="-1">Recent adventures</h1>
            <p class="wrapped-lead">{{ date(recap.recent.start) }} to {{ date(history.end) }} {{ year }} (UTC)</p>
            <p class="wrapped-caption">Highlights cover up to 30 days of recorded activity.</p>
          </div>
          <div v-if="activity === null" class="wrapped-panel" role="status">
            <h2>Recent activity couldn’t load</h2>
            <button class="wrapped-button" @click="retryActivity">Try again</button>
          </div>
          <div v-else-if="!activity" class="wrapped-panel" role="status">Loading recent activity…</div>
          <div v-else-if="!recap.recent.hasHighlights" class="wrapped-panel">
            <h2>No recent highlights recorded</h2>
          </div>
          <div v-else class="wrapped-panel">
            <article v-if="bestDrop" class="wrapped-highlight">
              <div class="wrapped-highlight-art">
                <CachedImage :src="`/item-icons/${bestDrop.item_id}.webp`" alt="" width="60" height="60" />
              </div>
              <div>
                <p class="wrapped-label">Most valuable recorded drop</p>
                <h2>{{ bestDrop.name }}</h2>
                <strong>{{ number(bestDrop.value) }} GP</strong>
                <p class="wrapped-caption">
                  <span v-if="bestDrop.member" class="wrapped-player-name">
                    <PlayerIcon :name="bestDrop.member" aria-hidden="true" />{{ bestDrop.member }}
                  </span>
                  {{ bestDrop.source }}
                </p>
              </div>
            </article>
            <article v-if="topBoss" class="wrapped-highlight">
              <div class="wrapped-highlight-art">
                <CachedImage :src="getBossIcon(topBoss.name) ?? '/ui/216-0.png'" alt="" width="60" height="60" />
              </div>
              <div>
                <p class="wrapped-label">Most recorded {{ topBoss.type }}s</p>
                <h2>{{ topBoss.name }}</h2>
                <strong>{{ number(topBoss.count) }} {{ topBoss.type }}{{ topBoss.count === 1 ? "" : "s" }}</strong>
              </div>
            </article>
            <dl class="wrapped-metrics">
              <div>
                <dt>Quests</dt>
                <dd>{{ number(recap.recent.quests) }}</dd>
              </div>
              <div>
                <dt>Diary tiers</dt>
                <dd>{{ number(recap.recent.diaries) }}</dd>
              </div>
              <div>
                <dt>New log slots</dt>
                <dd>{{ number(recap.recent.unlocks) }}</dd>
              </div>
            </dl>
          </div>
        </template>

        <template v-else-if="chapter === 5">
          <div>
            <h1 ref="heading" tabindex="-1">The collection log</h1>
            <template v-if="groupStore.collectionLogsLoaded">
              <strong class="wrapped-total">{{ number(recap.collection.unique) }}</strong>
              <p class="wrapped-lead">unique lifetime items in your latest collection log sync</p>
            </template>
          </div>
          <div v-if="groupStore.collectionLogsError" class="wrapped-panel" role="alert">
            <h2>Collection logs couldn’t load</h2>
            <button class="wrapped-button" @click="retryCollection">Try again</button>
          </div>
          <div v-else-if="!groupStore.collectionLogsLoaded" class="wrapped-panel" role="status">
            Loading collection logs…
          </div>
          <div v-else-if="!recap.collection.unique" class="wrapped-panel">
            <h2>No collection items synced yet</h2>
            <p class="wrapped-caption">Open the collection log in game with the plugin running to sync it.</p>
          </div>
          <div v-else class="wrapped-panel">
            <p class="wrapped-label">Your most collected items</p>
            <ul class="wrapped-item-grid">
              <li
                v-for="[identifier, quantity] in recap.collection.items"
                :key="identifier"
                :title="itemName(identifier)"
              >
                <CachedImage
                  :src="`/item-icons/${identifier}.webp`"
                  :alt="itemName(identifier)"
                  width="40"
                  height="40"
                />
                <span>{{ number(quantity) }}</span>
              </li>
            </ul>
            <dl class="wrapped-list">
              <div v-for="player in recap.members" :key="player.id">
                <dt class="wrapped-player-name">
                  <PlayerIcon :name="player.name" aria-hidden="true" />{{ player.name }}
                </dt>
                <dd>{{ number(player.collectionCount) }} slots</dd>
              </div>
            </dl>
          </div>
        </template>

        <template v-else>
          <div>
            <h1 ref="heading" tabindex="-1">Keep this one</h1>
            <p class="wrapped-lead">Send your group’s year to the group chat.</p>
            <a v-if="card" :href="card.url" :download="`gim-wrapped-${year}.png`" class="wrapped-button">
              Download image
            </a>
            <div v-else-if="cardError" role="alert">
              <p>The image couldn’t be prepared.</p>
              <button class="wrapped-button" @click="cardAttempt++">Try again</button>
            </div>
            <p v-else role="status">Preparing image…</p>
            <button class="wrapped-replay" @click="goToChapter(0)">Back to the start</button>
          </div>
          <div class="wrapped-keepsake">
            <img v-if="card" :src="card.url" :alt="card.description" width="1080" height="1350" />
          </div>
        </template>
      </section>
    </main>

    <footer class="wrapped-footer" v-if="recap">
      <button class="wrapped-step" :disabled="chapter === 0" @click="goToChapter(chapter - 1)">
        <span class="chevron chevron-left" aria-hidden="true" />
        <span class="wrapped-step-label">Previous</span>
      </button>
      <nav class="wrapped-chapters" aria-label="Wrapped chapters">
        <button
          v-for="(name, index) in chapterNames"
          :key="name"
          :aria-current="chapter === index ? 'step' : undefined"
          @click="goToChapter(index)"
        >
          <span>{{ name }}</span>
        </button>
      </nav>
      <p class="wrapped-current" aria-hidden="true">
        {{ chapterNames[chapter] }} {{ chapter + 1 }}/{{ chapterNames.length }}
      </p>
      <button class="wrapped-step" :disabled="chapter === lastChapter" @click="goToChapter(chapter + 1)">
        <span class="wrapped-step-label">Next</span>
        <span class="chevron chevron-right" aria-hidden="true" />
      </button>
    </footer>
  </div>
</template>
