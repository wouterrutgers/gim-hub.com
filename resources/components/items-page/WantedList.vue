<script setup>
  import { computed, nextTick, reactive, ref, shallowRef, watch } from "vue";
  import { useApiStore } from "../../stores/api";
  import { useGameDataStore } from "../../stores/game-data";
  import { useGroupStore } from "../../stores/group";
  import { MAX_WANTED_QUANTITY, WantedItemConflict } from "../../api/requests/wanted-items";
  import { fetchVersionedData } from "../../api/fetch-versioned-data";
  import { composeItemIconHref, fetchItemData } from "../../game/items";
  import {
    isWantedCatalogueItem,
    wantedItemId,
    wantedItemProgress,
    wantedOwnedQuantity,
    wantedSeasonalLabel,
  } from "../../game/wanted-items";
  import CachedImage from "../cached-image/CachedImage.vue";
  import WantedMaterials from "./WantedMaterials.vue";
  import WantedOrderControls from "./WantedOrderControls.vue";
  import "./wanted-list.css";

  const REFRESH_INTERVAL = 15_000;
  const SEARCH_LIMIT = 12;
  const NEW_CATEGORY = Symbol("New group");
  const props = defineProps({ active: Boolean });
  const apiStore = useApiStore();
  const gameDataStore = useGameDataStore();
  const groupStore = useGroupStore();
  const goals = ref([]);
  const goalsLoaded = ref(false);
  const reloadCount = ref(0);
  const loadError = ref(false);
  const fallbackCatalogue = ref();
  const editing = ref(false);
  const saving = ref(false);
  const saveError = ref("");
  const search = ref("");
  const selectedItemId = ref();
  const quantity = ref(1);
  const categoryChoice = ref(null);
  const newCategoryName = ref("");
  const beforeItemId = ref(null);
  const renamingCategory = ref(null);
  const renamedCategoryName = ref("");
  const renameError = ref("");
  const reordering = ref(false);
  const reorderError = ref("");
  const listStatus = ref("");
  const list = ref();
  const heading = ref();
  const addButton = ref();
  const reorderButton = ref();
  const searchInput = ref();
  const quantityInput = ref();
  const removalDialog = ref();
  const recipeCatalogue = shallowRef();
  const loadingRecipes = ref(false);
  const recipeLoadError = ref(false);
  const materialViews = reactive(new Map());
  let editorSource;
  let writeVersion = 0;

  const editorOpen = computed(() => editing.value || renamingCategory.value !== null);
  const catalogue = computed(function itemCatalogue() {
    return gameDataStore.gameData.items ?? fallbackCatalogue.value;
  });
  const countsAvailable = computed(function hasCurrentCounts() {
    return groupStore.loaded && !groupStore.syncError;
  });
  const goalsByItem = computed(function indexGoals() {
    return new Map(goals.value.map((goal) => [goal.item_id, goal]));
  });
  const savedIdsByCanonicalId = computed(function indexEquivalentTargets() {
    const saved = new Map();

    for (const itemId of goalsByItem.value.keys()) {
      const canonicalId = wantedItemId(itemId);
      const previous = saved.get(canonicalId);

      if (itemId === canonicalId || previous === undefined || (previous !== canonicalId && itemId < previous)) {
        saved.set(canonicalId, itemId);
      }
    }

    return saved;
  });

  function targetItemId(itemId) {
    if (goalsByItem.value.has(itemId)) {
      return itemId;
    }

    const canonicalId = wantedItemId(itemId);

    return savedIdsByCanonicalId.value.get(canonicalId) ?? canonicalId;
  }

  function itemName(itemId) {
    return catalogue.value?.get(itemId)?.name ?? `Item ${itemId}`;
  }

  function itemIcon(itemId) {
    return composeItemIconHref({ itemID: itemId, quantity: 1 }, catalogue.value?.get(itemId));
  }

  const goalsByCategory = computed(function groupGoals() {
    const categories = new Map();

    for (const goal of goals.value) {
      if (!categories.has(goal.category)) {
        categories.set(goal.category, []);
      }

      categories.get(goal.category).push({
        ...goal,
        name: itemName(goal.item_id),
        ...(countsAvailable.value ? wantedItemProgress(groupStore.items, goal) : {}),
      });
    }

    for (const [category, rows] of categories) {
      rows.sort(
        category
          ? (left, right) => left.priority - right.priority
          : (left, right) => left.name.localeCompare(right.name),
      );
    }

    return categories;
  });
  const categoryPositions = computed(function indexCategoryPositions() {
    return new Map(
      [...goalsByCategory.value]
        .filter(([category]) => category)
        .map(([category, [goal]]) => [category, goal.category_position]),
    );
  });
  const categories = computed(function orderedCategories() {
    return [...categoryPositions.value.keys()].sort(function compareCategories(left, right) {
      return (
        (categoryPositions.value.get(left) ?? Number.MAX_SAFE_INTEGER) -
          (categoryPositions.value.get(right) ?? Number.MAX_SAFE_INTEGER) || left.localeCompare(right)
      );
    });
  });
  const canReorder = computed(
    () =>
      categories.value.length > 1 ||
      categories.value.some((category) => goalsByCategory.value.get(category).length > 1),
  );
  const sections = computed(function goalSections() {
    const namedSections = categories.value.map(function categorySection(category, index) {
      const rows = goalsByCategory.value.get(category);

      return {
        key: `category:${category}`,
        title: category,
        ranked: true,
        index,
        rows,
        completed: rows.filter((row) => row.needed === 0).length,
      };
    });
    const ungrouped = goalsByCategory.value.get(undefined) ?? [];
    const otherSections = countsAvailable.value
      ? [
          { key: "needed", title: "Still needed", rows: ungrouped.filter((row) => row.needed > 0) },
          { key: "complete", title: "Completed", rows: ungrouped.filter((row) => row.needed === 0) },
        ]
      : [{ key: "targets", title: "Group targets", rows: ungrouped }];

    return [...namedSections, ...otherSections.filter(({ rows }) => rows.length)];
  });
  const hasMissingGoals = computed(() => sections.value.some(({ rows }) => rows.some((goal) => goal.needed > 0)));

  watch(
    goals,
    function syncMaterialViews(currentGoals) {
      const currentIds = new Set(currentGoals.map((goal) => goal.item_id));

      for (const itemId of materialViews.keys()) {
        if (!currentIds.has(itemId)) {
          materialViews.delete(itemId);
        }
      }

      for (const itemId of currentIds) {
        if (!materialViews.has(itemId)) {
          materialViews.set(itemId, { open: false, choices: new Map(), expanded: new Set() });
        }
      }
    },
    { flush: "sync" },
  );

  async function loadRecipes() {
    loadingRecipes.value = true;
    recipeLoadError.value = false;

    try {
      recipeCatalogue.value = await fetchVersionedData("/data/wanted_recipes.json");
    } catch (error) {
      recipeLoadError.value = true;
      console.error("Could not load Wanted recipes", error);
    } finally {
      loadingRecipes.value = false;
    }
  }

  watch(
    [() => props.active, hasMissingGoals],
    function loadRecipesWhenNeeded([active, needed]) {
      if (active && needed && !recipeCatalogue.value && !loadingRecipes.value && !recipeLoadError.value) {
        void loadRecipes();
      }
    },
    { immediate: true },
  );

  function retryRecipes() {
    heading.value.focus();
    void loadRecipes();
  }

  function toggleMaterial(itemId, { path, open }) {
    const expanded = materialViews.get(itemId).expanded;

    if (open) {
      expanded.add(path);
    } else {
      expanded.delete(path);
    }
  }

  const searchResults = computed(function searchCatalogue() {
    const query = search.value.trim().toLowerCase();

    if (!query || !catalogue.value) {
      return [];
    }

    const matches = [];

    for (const [itemId, item] of catalogue.value) {
      const name = item.name.toLowerCase();

      if (!isWantedCatalogueItem(itemId, item) || (String(itemId) !== query && !name.includes(query))) {
        continue;
      }

      const rank = name === query || String(itemId) === query ? 0 : name.startsWith(query) ? 1 : 2;
      matches.push({ itemId: targetItemId(itemId), name, rank });
    }

    matches.sort((left, right) => left.rank - right.rank || left.name.localeCompare(right.name));

    return [...new Set(matches.map(({ itemId }) => itemId))];
  });
  const visibleResults = computed(() => searchResults.value.slice(0, SEARCH_LIMIT));
  const searchStatus = computed(function describeSearch() {
    const count = searchResults.value.length;

    if (!search.value.trim()) {
      return "";
    }

    if (!count) {
      return "No matching items. Try a shorter item name.";
    }

    return count > SEARCH_LIMIT
      ? `Showing ${SEARCH_LIMIT} of ${count} matches. Refine your search for more.`
      : `${count} ${count === 1 ? "match" : "matches"}`;
  });
  const editedGoal = computed(() => goalsByItem.value.get(selectedItemId.value));
  const editedTarget = computed(() => editedGoal.value?.target_quantity);
  const chosenCategory = computed(function resolveCategoryName() {
    if (categoryChoice.value !== NEW_CATEGORY) {
      return categoryChoice.value;
    }

    const name = newCategoryName.value.trim();

    return categories.value.find((category) => category.toLowerCase() === name.toLowerCase()) ?? name;
  });
  const priorityOptions = computed(function destinationGoals() {
    return (goalsByCategory.value.get(chosenCategory.value) ?? []).filter(
      (goal) => goal.item_id !== selectedItemId.value,
    );
  });

  function nextInCategory(goal) {
    if (!goal?.category) {
      return null;
    }

    const rows = goalsByCategory.value.get(goal.category);
    const index = rows.findIndex(({ item_id }) => item_id === goal.item_id);

    return rows[index + 1]?.item_id ?? null;
  }

  function resetPlacement() {
    categoryChoice.value = editedGoal.value?.category ?? null;
    newCategoryName.value = "";
    beforeItemId.value = nextInCategory(editedGoal.value);
  }
  const selectedUnavailable = computed(function isUnavailable() {
    if (!catalogue.value || selectedItemId.value === undefined) {
      return false;
    }

    const item = catalogue.value.get(selectedItemId.value);

    return !item || !isWantedCatalogueItem(selectedItemId.value, item);
  });
  const editorOwned = computed(function ownedByGroup() {
    if (!countsAvailable.value || selectedItemId.value === undefined) {
      return undefined;
    }

    return wantedOwnedQuantity(groupStore.items, selectedItemId.value);
  });
  const editorShortfall = computed(function shortfall() {
    if (editorOwned.value !== undefined && Number.isInteger(quantity.value) && quantity.value > 0) {
      return Math.max(quantity.value - editorOwned.value, 0);
    }

    return undefined;
  });

  function editButton(itemId) {
    return list.value.querySelector(`[data-edit-goal="${itemId}"]`);
  }

  async function openCategoryRename(category) {
    renamingCategory.value = category;
    renamedCategoryName.value = category;
    renameError.value = "";
    listStatus.value = "";
    await nextTick();

    const input = list.value.querySelector("#wanted-rename-group");
    input.focus();
    input.select();
  }

  async function closeCategoryRename(category = renamingCategory.value) {
    renamingCategory.value = null;
    renameError.value = "";
    await nextTick();

    if (props.active) {
      const button = list.value.querySelector(`[data-rename-category="${CSS.escape(category)}"]`);
      (button ?? heading.value).focus();
    }
  }

  async function saveCategoryName() {
    if (saving.value || !props.active) {
      return;
    }

    const category = renamingCategory.value;
    const name = renamedCategoryName.value.trim();

    if (!name) {
      renameError.value = "Enter a group name.";

      return;
    }

    if (category === name) {
      await closeCategoryRename();

      return;
    }

    const client = apiStore.client;
    saving.value = true;
    writeVersion += 1;
    renameError.value = "";

    try {
      const result = await client.renameWantedCategory(category, name);

      if (apiStore.client !== client) {
        return;
      }

      goals.value = result.goals;

      if (result.error) {
        if (!goalsByCategory.value.has(category)) {
          await closeCategoryRename();
        }

        renameError.value = result.error;

        return;
      }

      listStatus.value = `Group renamed to ${name}.`;
      await closeCategoryRename(name);
    } catch (error) {
      if (apiStore.client === client) {
        console.error("Could not rename wanted group", error);
        renameError.value = "Could not rename group. Try again.";
      }
    } finally {
      if (apiStore.client === client) {
        saving.value = false;
      }
    }
  }

  function toggleReordering() {
    if (!saving.value) {
      reordering.value = !reordering.value;
      reorderError.value = "";
      listStatus.value = "";
    }
  }

  async function moveEntry(index, direction, button, section) {
    const destination = index + direction;
    const previousOrder = section ? section.rows.map((goal) => goal.item_id) : categories.value;

    if (saving.value || destination < 0 || destination >= previousOrder.length) {
      return;
    }

    const expectedOrder = section
      ? previousOrder
      : previousOrder.filter((category) => categoryPositions.value.get(category) !== undefined);
    const order = [...previousOrder];
    [order[index], order[destination]] = [order[destination], order[index]];
    const client = apiStore.client;
    saving.value = true;
    writeVersion += 1;
    reorderError.value = "";
    listStatus.value = "";

    try {
      const result = await client.reorderWanted(order, expectedOrder, section?.title);

      if (apiStore.client !== client) {
        return;
      }

      goals.value = result.goals;
      reorderError.value = result.error ?? "";

      if (!result.error) {
        const label = section ? section.rows[index].name : order[destination];
        const scope = section ? ` in ${section.title}` : "";
        listStatus.value = `${label} moved to position ${destination + 1} of ${order.length}${scope}.`;
      }
    } catch (error) {
      if (apiStore.client !== client) {
        return;
      }

      console.error("Could not reorder wanted list", error);
      reorderError.value = "Could not save the order. Try again.";
    } finally {
      if (apiStore.client === client) {
        saving.value = false;
      }
    }

    await nextTick();

    if (props.active && reordering.value) {
      if (reorderError.value) {
        reorderButton.value.focus();
      } else if (document.activeElement === document.body) {
        button.focus();
      } else if (document.activeElement === button) {
        button.scrollIntoView({ block: "nearest" });
      }
    }
  }

  async function openEditor(itemId) {
    editorSource = itemId;
    search.value = "";
    listStatus.value = "";
    editing.value = true;

    if (itemId !== undefined) {
      await selectItem(itemId);

      return;
    }

    await changeItem();
  }

  async function selectItem(itemId) {
    selectedItemId.value = targetItemId(itemId);
    saveError.value = "";
    quantity.value = editedTarget.value ?? Math.min((editorOwned.value ?? 0) + 1, MAX_WANTED_QUANTITY);
    resetPlacement();
    await nextTick();

    quantityInput.value?.focus();
  }

  async function changeItem() {
    selectedItemId.value = undefined;
    saveError.value = "";
    await nextTick();
    searchInput.value?.focus();
  }

  function chooseSearchResult() {
    if (searchResults.value.length === 1) {
      void selectItem(searchResults.value[0]);
    } else {
      list.value.querySelector(".wanted-search-results button")?.focus();
    }
  }

  async function closeEditor(focusItemId = editorSource) {
    editing.value = false;
    await nextTick();

    if (props.active && !editing.value) {
      const target = focusItemId === undefined ? addButton.value : (editButton(focusItemId) ?? addButton.value);
      (target ?? heading.value).focus();
    }
  }

  function replaceGoal(itemId, replacement) {
    const remaining = goals.value.filter((goal) => goal.item_id !== itemId);
    goals.value = replacement && replacement.target_quantity !== null ? [...remaining, replacement] : remaining;
  }

  async function submitGoal(remove = false) {
    const itemId = selectedItemId.value;

    if (saving.value || !props.active) {
      return;
    }

    if (itemId === undefined) {
      chooseSearchResult();

      return;
    }

    if (!remove && selectedUnavailable.value) {
      return;
    }

    const client = apiStore.client;
    const expectedQuantity = editedTarget.value ?? null;
    const expectedCategory = editedGoal.value?.category ?? null;
    const placementChanged =
      chosenCategory.value !== expectedCategory || beforeItemId.value !== nextInCategory(editedGoal.value);

    if (!remove && chosenCategory.value === "") {
      saveError.value = "Enter a name for the new group.";

      return;
    }

    saving.value = true;
    writeVersion += 1;
    saveError.value = "";

    try {
      const savedGoal = remove
        ? await client.removeWantedItem(itemId, expectedQuantity)
        : await client.saveWantedItem({
            item_id: itemId,
            target_quantity: quantity.value,
            expected_quantity: expectedQuantity,
            ...(expectedQuantity === null ? {} : { exact_item_id: true }),
            ...(placementChanged
              ? {
                  placement: {
                    category: chosenCategory.value,
                    before_item_id: beforeItemId.value,
                    expected_category: expectedCategory,
                    expected_priority: editedGoal.value?.priority ?? null,
                  },
                }
              : {}),
          });

      if (apiStore.client !== client) {
        return;
      }

      if (savedGoal?.goals) {
        goals.value = savedGoal.goals;
        const category = savedGoal.category;
        const rank = goalsByCategory.value.get(category).findIndex((goal) => goal.item_id === savedGoal.item_id) + 1;
        listStatus.value = category
          ? `${itemName(itemId)} is now priority ${rank} in ${category}.`
          : `${itemName(itemId)} is now ungrouped.`;
      } else {
        replaceGoal(savedGoal?.item_id ?? itemId, savedGoal);
      }

      await closeEditor(remove ? undefined : savedGoal.item_id);
    } catch (error) {
      if (apiStore.client !== client) {
        return;
      }

      if (error instanceof WantedItemConflict) {
        const current = error.current;

        if (current.goals) {
          goals.value = current.goals;
        } else {
          replaceGoal(current.item_id, current);
        }

        selectedItemId.value = current.item_id;
        resetPlacement();
        saveError.value = current.goals
          ? "A teammate changed the order. Choose a group and position again."
          : current.target_quantity === null
            ? "A teammate removed this goal. Review your quantity before adding it again."
            : `A teammate changed the target to ${current.target_quantity.toLocaleString()}. Review your change and try again.`;
        await nextTick();

        if (props.active && document.activeElement === document.body) {
          quantityInput.value?.focus();
        }
      } else {
        console.error("Could not change wanted item", error);
        saveError.value = remove ? "Could not remove goal. Try again." : "Could not save goal. Try again.";
      }
    } finally {
      if (apiStore.client === client) {
        saving.value = false;
      }
    }
  }

  function requestRemoval(event) {
    if (saving.value) {
      return;
    }

    event.currentTarget.focus();
    removalDialog.value.showModal();
  }

  function finishRemovalConfirmation(event) {
    const dialog = event.currentTarget;
    const confirmed = dialog.returnValue === "remove";
    dialog.returnValue = "";

    if (confirmed) {
      void submitGoal(true);
    }
  }

  function retryGoals() {
    heading.value.focus();
    reloadCount.value += 1;
  }

  watch(
    [() => props.active, () => apiStore.client, reloadCount],
    function loadGoals([active, client], [, previousClient], onCleanup) {
      if (client !== previousClient) {
        goals.value = [];
        goalsLoaded.value = false;
        saving.value = false;
        listStatus.value = "";
      }

      if (!active || !client) {
        return;
      }

      let cancelled = false;
      let refreshing = false;

      if (!saving.value) {
        editing.value = false;
        renamingCategory.value = null;
        renameError.value = "";
        reordering.value = false;
        reorderError.value = "";
      }

      async function refreshGoals() {
        if (refreshing || saving.value || editorOpen.value || document.hidden) {
          return;
        }

        const version = writeVersion;
        refreshing = true;

        try {
          const fetchedGoals = await client.fetchWantedItems();

          if (cancelled || apiStore.client !== client || version !== writeVersion || editorOpen.value) {
            return;
          }

          loadError.value = false;
          goals.value = fetchedGoals;
          goalsLoaded.value = true;
        } catch (error) {
          if (!cancelled && apiStore.client === client && version === writeVersion) {
            loadError.value = true;
            console.error("Could not load wanted items", error);
          }
        } finally {
          refreshing = false;
        }
      }

      loadError.value = false;
      void refreshGoals();
      const interval = window.setInterval(refreshGoals, REFRESH_INTERVAL);
      window.addEventListener("focus", refreshGoals);
      document.addEventListener("visibilitychange", refreshGoals);
      onCleanup(function stopRefreshing() {
        cancelled = true;
        window.clearInterval(interval);
        window.removeEventListener("focus", refreshGoals);
        document.removeEventListener("visibilitychange", refreshGoals);
      });
    },
    { immediate: true },
  );

  watch(
    [() => props.active, () => groupStore.syncError],
    async function loadCatalogueDuringSyncFailure([active, failed]) {
      if (!active || !failed || catalogue.value) {
        return;
      }

      try {
        fallbackCatalogue.value = await fetchItemData();
      } catch (error) {
        console.error("Could not load the item catalogue", error);
      }
    },
    { immediate: true },
  );

  watch(sections, async function preserveGoalFocus() {
    const focused = document.activeElement;
    const goal = focused?.closest(".wanted-goal");

    if (!props.active || !goal || !list.value.contains(goal)) {
      return;
    }

    const summaries = [];

    for (let details = focused.closest("details"); details; details = details.parentElement.closest("details")) {
      summaries.push(details.querySelector(":scope > summary"));
    }

    await nextTick();

    if (props.active && document.activeElement === document.body) {
      const summary = summaries.find((element) => element?.isConnected);
      const target = focused.isConnected ? focused : (summary ?? editButton(goal.dataset.itemId));
      (target ?? addButton.value ?? heading.value).focus();
    }
  });
</script>

<template>
  <section ref="list" class="wanted-list" aria-labelledby="wanted-heading">
    <header class="wanted-heading">
      <h2 id="wanted-heading" ref="heading" tabindex="-1">Wanted list</h2>
      <div v-if="goalsLoaded && !editorOpen" class="wanted-list-actions">
        <button
          v-if="canReorder || reordering"
          ref="reorderButton"
          type="button"
          class="men-button"
          :class="{ 'button-primary': reordering }"
          :aria-disabled="saving"
          @click="toggleReordering"
        >
          {{ reordering ? "Done" : "Reorder" }}
        </button>
        <button
          v-if="catalogue"
          ref="addButton"
          type="button"
          class="men-button button-primary"
          :disabled="reordering"
          @click="openEditor()"
        >
          Add item
        </button>
      </div>
    </header>

    <div v-if="loadError" class="wanted-heading">
      <p role="alert">
        {{ goalsLoaded ? "Could not refresh goals. Showing the last saved list." : "Could not load wanted items." }}
      </p>
      <button type="button" class="men-button" :disabled="editorOpen || reordering" @click="retryGoals">Retry</button>
    </div>
    <p v-if="renameError && renamingCategory === null" class="validation-error" role="alert">{{ renameError }}</p>
    <p v-if="reorderError" class="validation-error" role="alert">{{ reorderError }}</p>
    <p v-if="!goalsLoaded && !loadError" role="status">Loading wanted items…</p>
    <template v-if="goalsLoaded">
      <form
        v-if="editing"
        class="wanted-editor rsborder rsbackground"
        @submit.prevent="submitGoal()"
        @keydown.esc.prevent="!saving && closeEditor()"
      >
        <template v-if="selectedItemId === undefined">
          <div class="wanted-heading">
            <label for="wanted-search">Search item catalogue</label>
            <button type="button" class="men-button" @click="closeEditor()">Cancel</button>
          </div>
          <input
            id="wanted-search"
            ref="searchInput"
            v-model="search"
            class="search-element-input"
            type="search"
            @keydown.enter.prevent="chooseSearchResult"
          />
          <p class="wanted-note wanted-status" role="status">{{ searchStatus }}</p>
          <ul v-if="visibleResults.length" class="wanted-search-results" role="list">
            <li v-for="itemId in visibleResults" :key="itemId">
              <button type="button" class="men-button" @click="selectItem(itemId)">
                <CachedImage :src="itemIcon(itemId)" alt="" width="24" height="24" />
                <span>
                  {{ itemName(itemId) }}
                  <small
                    v-if="visibleResults.some((other) => other !== itemId && itemName(other) === itemName(itemId))"
                  >
                    #{{ itemId }}
                  </small>
                  <small v-if="goalsByItem.has(itemId)" class="wanted-search-note">Already wanted</small>
                </span>
              </button>
            </li>
          </ul>
        </template>
        <template v-else>
          <div class="wanted-editor-item">
            <CachedImage :src="itemIcon(selectedItemId)" alt="" width="32" height="32" />
            <h3 id="wanted-editor-item">
              {{ itemName(selectedItemId) }}
              <small v-if="wantedSeasonalLabel(selectedItemId)" class="wanted-search-note">
                {{ wantedSeasonalLabel(selectedItemId) }}
              </small>
            </h3>
            <button
              v-if="editedTarget !== undefined"
              type="button"
              class="men-button men-button-small wanted-remove"
              aria-haspopup="dialog"
              :aria-disabled="saving"
              @click="requestRemoval"
            >
              Remove goal
            </button>
          </div>
          <div class="wanted-editor-fields">
            <div class="wanted-editor-quantity">
              <label for="wanted-quantity">Total quantity wanted</label>
              <input
                id="wanted-quantity"
                ref="quantityInput"
                v-model.number="quantity"
                class="search-element-input wanted-quantity"
                type="number"
                inputmode="numeric"
                min="1"
                :max="MAX_WANTED_QUANTITY"
                aria-describedby="wanted-editor-item wanted-quantity-preview"
                :readonly="saving || selectedUnavailable"
                required
              />
              <p id="wanted-quantity-preview" class="wanted-note">
                <template v-if="editorOwned !== undefined">
                  {{ editorOwned.toLocaleString() }} already owned<span v-if="editorShortfall !== undefined"
                    >, {{ editorShortfall.toLocaleString() }} still needed</span
                  >.
                </template>
                <template v-else>Group counts are not available yet.</template>
              </p>
            </div>
            <div v-if="!selectedUnavailable" class="wanted-placement">
              <label for="wanted-category">Group</label>
              <span class="select-container">
                <select id="wanted-category" v-model="categoryChoice" :disabled="saving" @change="beforeItemId = null">
                  <option :value="null">No group</option>
                  <option v-for="category in categories" :key="category" :value="category">{{ category }}</option>
                  <option :value="NEW_CATEGORY">New group…</option>
                </select>
              </span>
              <template v-if="categoryChoice === NEW_CATEGORY">
                <label for="wanted-category-name">Group name</label>
                <input
                  id="wanted-category-name"
                  v-model="newCategoryName"
                  class="search-element-input"
                  maxlength="40"
                  placeholder="e.g. Raids"
                  :readonly="saving"
                  required
                  @input="beforeItemId = null"
                />
              </template>
              <template v-if="priorityOptions.length">
                <label for="wanted-priority">Priority</label>
                <span class="select-container">
                  <select id="wanted-priority" v-model="beforeItemId" :disabled="saving">
                    <option v-for="(goal, index) in priorityOptions" :key="goal.item_id" :value="goal.item_id">
                      {{ index + 1 }}. Before {{ goal.name }}
                    </option>
                    <option :value="null">{{ priorityOptions.length + 1 }}. Last</option>
                  </select>
                </span>
              </template>
            </div>
          </div>
          <p v-if="selectedUnavailable" class="wanted-note">
            This item is unavailable. You can still remove this goal.
          </p>
          <div class="wanted-actions">
            <button
              v-if="catalogue && editorSource === undefined"
              type="button"
              class="men-button"
              :aria-disabled="saving"
              @click="!saving && changeItem()"
            >
              Change item
            </button>
            <button type="button" class="men-button" :aria-disabled="saving" @click="!saving && closeEditor()">
              Cancel
            </button>
            <button v-if="!selectedUnavailable" type="submit" class="men-button button-primary" :aria-disabled="saving">
              {{ editedTarget === undefined ? "Add goal" : "Save changes" }}
            </button>
          </div>
        </template>
        <p v-if="saveError" class="validation-error" role="alert">{{ saveError }}</p>
      </form>

      <dialog
        v-if="editing && editedTarget !== undefined"
        ref="removalDialog"
        class="wanted-removal-dialog rsborder rsbackground"
        aria-labelledby="wanted-removal-title"
        aria-describedby="wanted-removal-description"
        @close="finishRemovalConfirmation"
      >
        <h2 id="wanted-removal-title">Remove {{ itemName(selectedItemId) }}?</h2>
        <p id="wanted-removal-description">This removes the goal from the Wanted list for everyone in the group.</p>
        <form method="dialog" class="wanted-actions">
          <button type="submit" class="men-button" value="cancel" autofocus>Cancel</button>
          <button type="submit" class="men-button" value="remove">Remove goal</button>
        </form>
      </dialog>

      <p v-if="!catalogue" class="wanted-note">
        {{ groupStore.syncError ? "Item search is unavailable." : "Loading item catalogue…" }}
      </p>
      <p v-if="!goals.length && !editing" class="wanted-note">Add an item and set how many your group wants to own.</p>
      <template v-if="goals.length">
        <p v-if="!countsAvailable" class="wanted-note">
          {{ groupStore.syncError ? "Synced item counts are temporarily unavailable." : "Loading synced item counts…" }}
        </p>
        <p v-if="loadingRecipes && hasMissingGoals" class="wanted-note" role="status">Loading recipes…</p>
        <div v-else-if="recipeLoadError && hasMissingGoals" class="wanted-heading">
          <p role="status">Could not load recipes. If retrying fails, reload the page.</p>
          <button type="button" class="men-button" @click="retryRecipes">Retry recipes</button>
        </div>
        <section
          v-for="section in sections"
          :key="section.key"
          class="wanted-section"
          :class="{ 'wanted-section-ranked': section.ranked }"
        >
          <header class="wanted-section-heading">
            <h3>{{ section.title }}</h3>
            <div v-if="section.ranked" class="wanted-section-actions">
              <span v-if="countsAvailable" class="wanted-section-progress">
                {{ section.completed }} of {{ section.rows.length }} complete
              </span>
              <WantedOrderControls
                v-if="reordering && categories.length > 1"
                :label="section.title"
                :index="section.index"
                :count="categories.length"
                :busy="saving"
                @move="(direction, button) => moveEntry(section.index, direction, button)"
              />
              <button
                v-else-if="!reordering && renamingCategory !== section.title"
                type="button"
                class="men-button men-button-small"
                :aria-label="`Rename group ${section.title}`"
                :data-rename-category="section.title"
                :disabled="editorOpen"
                @click="openCategoryRename(section.title)"
              >
                Rename
              </button>
            </div>
            <form
              v-if="section.ranked && renamingCategory === section.title"
              class="wanted-rename"
              @submit.prevent="saveCategoryName"
              @keydown.esc.prevent="!saving && closeCategoryRename()"
            >
              <label for="wanted-rename-group" class="visually-hidden">Group name</label>
              <input
                id="wanted-rename-group"
                v-model="renamedCategoryName"
                class="search-element-input"
                maxlength="40"
                :readonly="saving"
                required
              />
              <button type="submit" class="men-button button-primary" :aria-disabled="saving">Save name</button>
              <button
                type="button"
                class="men-button"
                :aria-disabled="saving"
                @click="!saving && closeCategoryRename()"
              >
                Cancel
              </button>
              <p v-if="renameError" class="validation-error" role="alert">{{ renameError }}</p>
            </form>
          </header>
          <component :is="section.ranked ? 'ol' : 'ul'" class="wanted-goals rsborder rsbackground" role="list">
            <li
              v-for="(goal, index) in section.rows"
              :key="goal.item_id"
              class="wanted-goal"
              :data-item-id="goal.item_id"
            >
              <div class="wanted-goal-row">
                <CachedImage :src="itemIcon(goal.item_id)" alt="" width="32" height="32" />
                <div class="wanted-goal-item">
                  <strong>{{ goal.name }}</strong>
                  <small v-if="wantedSeasonalLabel(goal.item_id)" class="wanted-search-note">
                    {{ wantedSeasonalLabel(goal.item_id) }}
                  </small>
                  <div class="wanted-note">
                    <template v-if="goal.owned !== undefined">{{ goal.owned.toLocaleString() }} owned / </template
                    >{{ goal.target_quantity.toLocaleString() }} wanted
                  </div>
                </div>
                <strong v-if="goal.needed" class="wanted-shortfall">{{ goal.needed.toLocaleString() }} needed</strong>
                <strong v-else-if="section.ranked && goal.needed === 0" class="wanted-shortfall wanted-complete">
                  Complete
                </strong>
                <WantedOrderControls
                  v-if="reordering && section.ranked && section.rows.length > 1"
                  class="wanted-goal-action"
                  :label="goal.name"
                  :index="index"
                  :count="section.rows.length"
                  :busy="saving"
                  @move="(direction, button) => moveEntry(index, direction, button, section)"
                />
                <button
                  v-else-if="!reordering"
                  type="button"
                  class="men-button men-button-small wanted-edit wanted-goal-action"
                  :aria-label="`Edit goal for ${goal.name}`"
                  :data-edit-goal="goal.item_id"
                  :disabled="editorOpen"
                  @click="openEditor(goal.item_id)"
                >
                  Edit
                </button>
              </div>
              <WantedMaterials
                v-if="goal.needed && recipeCatalogue"
                :item-id="goal.item_id"
                :quantity="goal.needed"
                :group-items="groupStore.items"
                :item-name="itemName"
                :item-icon="itemIcon"
                :recipes="recipeCatalogue"
                :view="materialViews.get(goal.item_id)"
                @open-change="materialViews.get(goal.item_id).open = $event"
                @choose-method="materialViews.get(goal.item_id).choices.set($event.path, $event.index)"
                @toggle-material="toggleMaterial(goal.item_id, $event)"
              />
            </li>
          </component>
        </section>
      </template>
    </template>
    <p class="visually-hidden" role="status">{{ listStatus }}</p>
  </section>
</template>
