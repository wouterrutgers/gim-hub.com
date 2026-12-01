<script setup>
  import { computed, ref, watch } from "vue";
  import { composeItemIconHref } from "../../game/items";
  import { useApiStore } from "../../stores/api";
  import { useGameDataStore } from "../../stores/game-data";
  import CachedImage from "../cached-image/CachedImage.vue";
  import "./storage-log.css";

  const REFRESH_INTERVAL = 5_000;

  const apiStore = useApiStore();
  const gameDataStore = useGameDataStore();
  const entries = ref([]);
  const olderCursor = ref(null);
  const loaded = ref(false);
  const latestError = ref(false);
  const loadingOlder = ref(false);
  const olderError = ref(false);
  let groupSignal;
  const dateFormat = new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" });
  const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: "short" });
  const quantityFormat = new Intl.NumberFormat(undefined, { signDisplay: "always" });

  const snapshots = computed(function getSnapshots() {
    const itemData = gameDataStore.gameData.items;

    return entries.value.map(function describeSnapshot(entry) {
      const added = [];
      const removed = [];

      for (const change of entry.changes) {
        const item = itemData?.get(change.item_id);
        const imageURL = item
          ? composeItemIconHref({ itemID: change.item_id, quantity: Math.abs(change.quantity) }, item)
          : null;
        const items = change.quantity > 0 ? added : removed;

        items.push({
          id: change.item_id,
          name: item?.name ?? `Item #${change.item_id}`,
          imageURL,
          quantity: quantityFormat.format(change.quantity),
        });
      }

      const directions = [
        { label: "Added", type: "added", items: added },
        { label: "Removed", type: "removed", items: removed },
      ].filter(function hasChanges(direction) {
        return direction.items.length > 0;
      });

      return {
        id: entry.id,
        recordedAt: entry.recorded_at,
        syncedBy: entry.synced_by,
        directions,
      };
    });
  });

  async function loadOlderChanges() {
    const before = olderCursor.value;

    if (!before || loadingOlder.value) {
      return;
    }

    const signal = groupSignal;
    loadingOlder.value = true;
    olderError.value = false;

    try {
      const page = await apiStore.client.fetchStorageLog({ before, signal });

      if (!signal.aborted) {
        entries.value = [...entries.value, ...page.entries];
        olderCursor.value = page.older_cursor;
      }
    } catch (reason) {
      if (!signal.aborted) {
        olderError.value = true;
        console.error("Could not load older storage changes:", reason);
      }
    } finally {
      if (!signal.aborted) {
        loadingOlder.value = false;
      }
    }
  }

  watch(
    function getClient() {
      return apiStore.client;
    },
    function loadGroup(client, _previousClient, onCleanup) {
      entries.value = [];
      olderCursor.value = null;
      loaded.value = false;
      latestError.value = false;
      loadingOlder.value = false;
      olderError.value = false;

      if (!client) {
        return;
      }

      const request = new AbortController();
      const signal = request.signal;
      groupSignal = signal;
      let refreshing = false;

      async function refreshChanges() {
        if (refreshing || document.hidden) {
          return;
        }

        const after = entries.value[0]?.id;
        refreshing = true;

        try {
          const page = await client.fetchStorageLog({ after, signal });

          if (signal.aborted) {
            return;
          }

          if (!after) {
            entries.value = page.entries;
            olderCursor.value = page.older_cursor;
          } else if (page.entries.length) {
            entries.value = [...page.entries, ...entries.value];
          }

          loaded.value = true;
          latestError.value = false;
        } catch (reason) {
          if (!signal.aborted) {
            latestError.value = true;
            console.error("Could not load the group storage log:", reason);
          }
        } finally {
          refreshing = false;
        }
      }

      void refreshChanges();
      const interval = window.setInterval(refreshChanges, REFRESH_INTERVAL);
      document.addEventListener("visibilitychange", refreshChanges);
      onCleanup(function stopRefreshing() {
        request.abort();
        window.clearInterval(interval);
        document.removeEventListener("visibilitychange", refreshChanges);
      });
    },
    { immediate: true },
  );
</script>

<template>
  <section class="storage-log" aria-labelledby="storage-log-title">
    <header class="storage-log-header">
      <span class="storage-log-chest rsbackground" aria-hidden="true">
        <CachedImage class="shared-storage-icon" src="/icons/group-storage.png" alt="" width="24" height="20" />
      </span>
      <div class="storage-log-intro">
        <h2 id="storage-log-title">Group storage log</h2>
        <p>Changes from the past 30 days.</p>
      </div>
    </header>

    <p v-if="latestError" class="storage-log-status rsborder rsbackground" role="status">
      Could not load the latest storage changes. Trying again automatically.
    </p>
    <p v-else-if="!loaded" class="storage-log-status rsborder rsbackground">Loading storage changes…</p>
    <div v-else-if="!snapshots.length" class="storage-log-status rsborder rsbackground">
      <h3>No storage changes yet</h3>
    </div>

    <ol v-if="snapshots.length" class="storage-log-timeline" role="list">
      <li v-for="snapshot in snapshots" :key="snapshot.id" class="storage-log-entry rsborder">
        <header class="storage-log-entry-header rsbackground">
          <time class="storage-log-time" :datetime="snapshot.recordedAt.toISOString()">
            <span class="storage-log-date">{{ dateFormat.format(snapshot.recordedAt) }}</span>
            <span class="storage-log-clock">{{ timeFormat.format(snapshot.recordedAt) }}</span>
          </time>
          <span class="storage-log-synced-by">Synced by <strong>{{ snapshot.syncedBy }}</strong></span>
        </header>
        <div class="storage-log-directions">
          <div
            v-for="direction in snapshot.directions"
            :key="direction.type"
            class="storage-log-direction"
            :class="`storage-log-${direction.type}`"
          >
            <h3>{{ direction.label }}</h3>
            <ul role="list">
              <li v-for="item in direction.items" :key="item.id">
                <span class="storage-log-item-icon" aria-hidden="true">
                  <CachedImage v-if="item.imageURL" :src="item.imageURL" alt="" loading="lazy" />
                </span>
                <span>{{ item.name }}</span>
                <strong class="storage-log-quantity">{{ item.quantity }}</strong>
              </li>
            </ul>
          </div>
        </div>
      </li>
    </ol>
    <div v-if="olderCursor" class="storage-log-footer">
      <button type="button" class="men-button" :disabled="loadingOlder" @click="loadOlderChanges">
        {{ loadingOlder ? "Loading…" : "Load older changes" }}
      </button>
      <p v-if="olderError" role="status">Could not load older changes. Try again.</p>
    </div>
  </section>
</template>
