<script setup>
  import { computed, onMounted, ref, watch } from "vue";
  import { useApiStore } from "../../stores/api";
  import { useGameDataStore } from "../../stores/game-data";
  import { useGroupStore } from "../../stores/group";
  import * as CollectionLog from "../../game/collection-log";
  import { itemWikiUrl } from "../../game/items";
  import CachedImage from "../cached-image/CachedImage.vue";
  import PlayerIcon from "../player-icon/PlayerIcon.vue";
  import { serializeTooltip } from "../tooltip/tooltip-data";
  import mappings from "./mappings.json";
  import extraMappings from "./extra-mappings.json";
  import "./collection-log.css";

  const completionMappings = mappings;

  const props = defineProps({
    player: { type: String, required: true },
    initialItemId: { type: Number, default: undefined },
  });
  const emit = defineEmits(["close"]);

  const apiStore = useApiStore();
  const gameDataStore = useGameDataStore();
  const groupStore = useGroupStore();

  const initialPage =
    props.initialItemId === undefined
      ? undefined
      : gameDataStore.gameData.collectionLogInfo.itemPages.get(props.initialItemId);
  const currentTabName = ref(initialPage?.tab ?? "Bosses");
  const pageIndex = ref(initialPage?.index ?? 0);
  const pageSearch = ref("");
  const groupHiscores = ref(new Map());
  const hiscoresErrors = ref(new Map());
  const hiscoresError = computed(() => hiscoresErrors.value.get(props.player));

  const collection = computed(function getCollection() {
    return groupStore.collections.get(props.player);
  });
  const totalCollected = computed(function getTotalCollected() {
    return [...(collection.value?.values() ?? [])].filter(function isObtained(quantity) {
      return quantity > 0;
    }).length;
  });
  const totalGroupCollected = computed(function getTotalGroupCollected() {
    const unlockedItems = new Set();

    for (const memberCollection of groupStore.collections.values()) {
      for (const [itemId, quantity] of memberCollection) {
        if (quantity > 0) {
          unlockedItems.add(itemId);
        }
      }
    }

    return unlockedItems.size;
  });
  const pageDirectory = computed(function getPageDirectory() {
    const search = pageSearch.value.trim().toLowerCase();
    const tabs = search ? CollectionLog.tabNames : [currentTabName.value];

    return tabs.flatMap(function buildTabDirectory(tab) {
      return (gameDataStore.gameData.collectionLogInfo?.tabs.get(tab) ?? [])
        .map(function buildPageDirectory(page, index) {
          const unlocked = page.items.filter(function itemIsUnlocked(itemId) {
            return (collection.value?.get(itemId) ?? 0) > 0;
          }).length;

          return {
            name: page.name,
            tab,
            index,
            unlocked,
            total: page.items.length,
            className:
              unlocked >= page.items.length
                ? "collection-log-page-directory-page-all"
                : unlocked > 0
                  ? "collection-log-page-directory-page-some"
                  : "collection-log-page-directory-page-none",
          };
        })
        .filter(function matchesSearch(page) {
          return !search || page.name.toLowerCase().includes(search);
        });
    });
  });
  const currentPage = computed(function getCurrentPage() {
    const page = gameDataStore.gameData.collectionLogInfo?.tabs.get(currentTabName.value)?.at(pageIndex.value);

    if (!page) {
      return undefined;
    }

    const items = page.items.map(function buildPageItem(itemId) {
      const otherMembers = [];

      for (const [member, memberCollection] of groupStore.collections) {
        if (member !== props.player && (memberCollection.get(itemId) ?? 0) > 0) {
          otherMembers.push({ name: member, quantity: memberCollection.get(itemId) });
        }
      }

      return {
        id: itemId,
        name: gameDataStore.gameData.items?.get(itemId)?.name,
        quantity: collection.value?.get(itemId) ?? 0,
        otherMembers,
      };
    });

    return {
      ...page,
      wikiLink: resolvePageWikiLink(currentTabName.value, page.name),
      obtained: items.filter(function hasItem(item) {
        return item.quantity > 0;
      }).length,
      completionClass: items.every(function hasItem(item) {
        return item.quantity > 0;
      })
        ? "collection-log-page-obtained-all"
        : items.some(function hasItem(item) {
              return item.quantity > 0;
            })
          ? "collection-log-page-obtained-some"
          : "collection-log-page-obtained-none",
      completions: buildCompletionLines(page.name).map(function buildCompletion(line) {
        const memberQuantities = [];

        for (const name of groupStore.memberNames) {
          if (name === "@SHARED") {
            continue;
          }

          const value = completionValue(line, name);

          if (value > 0) {
            memberQuantities.push({ name, quantity: formatCompletion(line, value) });
          }
        }

        return {
          ...line,
          value: formatCompletion(line, completionValue(line, props.player)),
          tooltip: memberQuantities.length
            ? serializeTooltip({ type: "collection-log-stat", name: line.label, memberQuantities })
            : undefined,
        };
      }),
      items,
    };
  });

  onMounted(function loadCollectionLogs() {
    groupStore.refreshCollectionLogs().catch(function reportCollectionLogError(error) {
      console.error("Failed to fetch collection logs", error);
    });
  });

  function resolvePageWikiLink(tab, page) {
    let rawUrl = `https://oldschool.runescape.wiki/w/Special:Lookup?type=npc&name=${page}`;

    if (tab === "Clues") {
      rawUrl = page.startsWith("Shared")
        ? "https://oldschool.runescape.wiki/w/Collection_log#Shared_Treasure_Trail_Rewards"
        : `https://oldschool.runescape.wiki/w/Clue_scroll_(${page.split(" ")[0].toLowerCase()})`;
    }

    return URL.canParse(rawUrl) ? rawUrl : "";
  }

  function buildCompletionLines(pageName) {
    const entry = completionMappings[pageName];

    const lines = entry === "kills" ? [{ label: `${pageName} kills`, lookupKey: pageName }] : (entry ?? []);
    const extra = (extraMappings.automatic[pageName] ?? []).map(function extraLine(label) {
      return {
        label,
        lookupKey: label === "Rifts closed" ? label : undefined,
        statKey: `${pageName}|${label}`.toLowerCase(),
        personalBest: label.startsWith("Personal best"),
      };
    });

    return [...lines, ...extra];
  }

  function completionValue(line, player) {
    const hiscore = line.lookupKey ? groupHiscores.value.get(player)?.get(line.lookupKey) : undefined;
    const stat = line.statKey ? groupStore.memberStates.get(player)?.collectionLogStats?.get(line.statKey) : undefined;

    if (hiscore !== undefined && stat !== undefined) {
      return Math.max(hiscore, stat);
    }

    return stat ?? hiscore;
  }

  function formatCompletion(line, value) {
    if (value === undefined) {
      return undefined;
    }

    if (!line.personalBest) {
      return value.toLocaleString();
    }

    const hours = Math.floor(value / 360000);
    const minutes = Math.floor((value % 360000) / 6000)
      .toString()
      .padStart(hours ? 2 : 1, "0");
    const seconds = Math.floor((value % 6000) / 100)
      .toString()
      .padStart(2, "0");
    const fraction = value % 100;

    return `${hours ? `${hours}:` : ""}${minutes}:${seconds}${fraction ? `.${fraction.toString().padStart(2, "0")}` : ""}`;
  }

  function selectTab(tab) {
    pageSearch.value = "";

    if (tab !== currentTabName.value) {
      pageIndex.value = 0;
      currentTabName.value = tab;
    }
  }

  function selectPage(page) {
    currentTabName.value = page.tab;
    pageIndex.value = page.index;
  }

  watch(
    () => [apiStore.client, groupStore.memberNames, props.player],
    function loadHiscores([client, memberNames, player], _previous, onCleanup) {
      groupHiscores.value = new Map();
      hiscoresErrors.value = new Map();

      if (!client) {
        return;
      }

      let cancelled = false;
      onCleanup(function cancelHiscoresRequests() {
        cancelled = true;
      });

      for (const name of new Set([player, ...memberNames])) {
        if (name === "@SHARED") {
          continue;
        }

        client.fetchMemberHiscores(name).then(
          function storeHiscores(result) {
            if (!cancelled) {
              groupHiscores.value.set(name, result);
            }
          },
          function reportHiscoresError(reason) {
            if (!cancelled) {
              hiscoresErrors.value.set(name, reason instanceof Error ? reason.message : "Unknown error");
            }
          },
        );
      }
    },
    { immediate: true },
  );

  watch(
    function getCollectionLogInfo() {
      return gameDataStore.gameData.collectionLogInfo;
    },
    function verifyMappings(collectionLogInfo) {
      if (!import.meta.env.DEV || !collectionLogInfo) {
        return;
      }

      console.groupCollapsed("Collection log mappings");
      collectionLogInfo.tabs.forEach(function verifyPages(pages) {
        pages.forEach(function verifyPage(page) {
          buildCompletionLines(page.name);
        });
      });
      console.groupEnd();
    },
    { immediate: true },
  );
</script>

<template>
  <div
    class="collection-log-container dialog-container metal-border rsbackground"
    role="dialog"
    aria-modal="true"
    aria-labelledby="collection-log-title"
  >
    <div class="collection-log-header">
      <h1 id="collection-log-title" class="collection-log-title">
        {{ `${props.player}'s collection log` }}
        <span class="collection-log-totals">
          <span>{{ totalCollected }} / {{ gameDataStore.gameData.collectionLogInfo?.uniqueSlots ?? 0 }} collected</span>
          <span
            >Group {{ totalGroupCollected }} / {{ gameDataStore.gameData.collectionLogInfo?.uniqueSlots ?? 0 }}</span
          >
        </span>
      </h1>
      <button
        type="button"
        class="collection-log-close dialog-close"
        aria-label="Close dialog"
        data-tooltip="Close dialog"
        @click="emit('close')"
      />
    </div>
    <div class="collection-log-title-border" />
    <div v-if="hiscoresError" class="collection-log-error" role="alert">
      <template v-if="hiscoresError === 'User was not found in the hiscores'">
        User {{ props.player }} was not found in the hiscores.
      </template>
      <template v-else>Hiscores unavailable for {{ props.player }}: {{ hiscoresError }}</template>
    </div>
    <div class="collection-log-main">
      <div class="collection-log-tab-buttons">
        <button
          v-for="tab in CollectionLog.tabNames"
          :key="tab"
          :class="{ 'collection-log-tab-button-active': tab === currentTabName }"
          @click="selectTab(tab)"
        >
          {{ tab }}
        </button>
      </div>
      <div class="collection-log-tab-container">
        <div class="collection-log-directory">
          <input
            v-model="pageSearch"
            type="search"
            class="collection-log-search"
            placeholder="Search pages…"
            aria-label="Search collection log pages"
          />
          <div class="collection-log-tab-list">
            <button
              v-for="page in pageDirectory"
              :key="`${page.tab}-${page.index}`"
              :class="[
                'collection-log-page-directory-page',
                page.className,
                { 'collection-log-page-active': page.tab === currentTabName && page.index === pageIndex },
              ]"
              @click="selectPage(page)"
            >
              {{ page.name }}<span>{{ page.unlocked }} / {{ page.total }}</span>
            </button>
            <p v-if="pageSearch.trim() && !pageDirectory.length" class="collection-log-search-empty">
              No collection log pages match your search.
            </p>
          </div>
        </div>

        <div class="collection-log-page-container">
          <template v-if="currentPage">
            <div class="collection-log-page-top">
              <h2 class="collection-log-page-name-link">
                <a :href="currentPage.wikiLink" target="_blank" rel="noopener noreferrer">{{ currentPage.name }}</a>
              </h2>
              <dl class="collection-log-page-stats">
                <div class="collection-log-page-stat">
                  <dt>Obtained</dt>
                  <dd :class="currentPage.completionClass">
                    <span>{{ currentPage.obtained }} / {{ currentPage.items.length }}</span>
                    <span
                      v-if="currentPage.items.length"
                      class="collection-log-page-progress"
                      :style="{ '--obtained-share': currentPage.obtained / currentPage.items.length }"
                      aria-hidden="true"
                    />
                  </dd>
                </div>
                <div
                  v-for="completion in currentPage.completions"
                  :key="completion.label"
                  class="collection-log-page-stat"
                >
                  <dt>{{ completion.label }}</dt>
                  <dd>
                    <span
                      class="collection-log-page-stat-value"
                      :class="
                        completion.value === undefined
                          ? 'collection-log-page-completion-quantity-loading'
                          : 'collection-log-page-completion-quantity'
                      "
                      :data-tooltip="completion.tooltip"
                      :tabindex="completion.tooltip ? 0 : undefined"
                      :aria-label="
                        completion.tooltip
                          ? `${completion.label}: ${completion.value ?? 'Unknown'}. Compare group`
                          : undefined
                      "
                    >
                      {{ completion.value ?? "-" }}
                      <svg
                        v-if="completion.tooltip"
                        class="collection-log-page-stat-group-icon"
                        viewBox="0 0 20 20"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.5"
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        aria-hidden="true"
                      >
                        <circle cx="7" cy="6" r="3" />
                        <path
                          d="M2 17v-1.5A4.5 4.5 0 0 1 6.5 11h1a4.5 4.5 0 0 1 4.5 4.5V17M13 3.3a3 3 0 0 1 0 5.4M14 11a4.5 4.5 0 0 1 4 4.5V17"
                        />
                      </svg>
                    </span>
                  </dd>
                </div>
              </dl>
            </div>

            <div class="collection-log-page-items">
              <a
                v-for="(item, index) in currentPage.items"
                :key="`${item.id}-${index}`"
                :data-tooltip="
                  item.name
                    ? serializeTooltip({
                        type: 'collection-log-item',
                        name: item.name,
                        memberQuantities: item.otherMembers,
                      })
                    : undefined
                "
                class="collection-log-page-item"
                :class="{ 'collection-log-page-item-highlighted': item.id === props.initialItemId }"
                :data-initial-focus="item.id === props.initialItemId || undefined"
                :href="itemWikiUrl(item.id)"
                target="_blank"
                rel="noopener noreferrer"
              >
                <CachedImage
                  :class="{ 'collection-log-page-item-missing': item.quantity === 0 }"
                  :alt="item.name ?? 'osrs item'"
                  :src="`/item-icons/${item.id}.webp`"
                />
                <span v-if="item.quantity > 0" class="collection-log-page-item-quantity">{{ item.quantity }}</span>
                <span style="position: absolute; bottom: 0; left: 0">
                  <PlayerIcon
                    v-for="member in item.otherMembers.filter(function hasItem(otherMember) {
                      return otherMember.quantity > 0;
                    })"
                    :key="member.name"
                    :name="member.name"
                  />
                </span>
              </a>
            </div>
          </template>
        </div>
      </div>
    </div>
  </div>
</template>
