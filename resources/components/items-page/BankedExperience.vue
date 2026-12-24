<script setup>
  import { computed, nextTick, reactive, ref, shallowRef, watch } from "vue";
  import { fetchVersionedData } from "../../api/fetch-versioned-data";
  import { useLocalStorage } from "../../composables/local-storage";
  import {
    applyTrainingOptions,
    configureSkillRecipes,
    detectedOutfit,
    memberTrainingOptions,
    outfitPieces,
    trainingGear,
  } from "../../game/banked-experience-options";
  import { bankedSupplies, calculateSkillExperience } from "../../game/banked-experience";
  import { composeItemIconHref } from "../../game/items";
  import { decomposeExperience, skillIcons, skills } from "../../game/skill";
  import { useApiStore } from "../../stores/api";
  import { useGameDataStore } from "../../stores/game-data";
  import { useGroupStore, useMemberSkills } from "../../stores/group";
  import { useSettingsStore } from "../../stores/settings";
  import CachedImage from "../cached-image/CachedImage.vue";
  import Modal from "../modal/Modal.vue";
  import { useModal } from "../modal/use-modal";
  import BankedExperienceHelpWindow from "./BankedExperienceHelpWindow.vue";
  import BankedTrainingMaterial from "./BankedTrainingMaterial.vue";
  import "./banked-experience.css";

  const apiStore = useApiStore();
  const groupStore = useGroupStore();
  const settingsStore = useSettingsStore();
  const gameDataStore = useGameDataStore();
  const catalogue = shallowRef();
  const loadFailed = ref(false);
  const retrying = ref(false);
  const heading = ref();
  const { open: helpOpen, openModal: openHelp, closeModal: closeHelp } = useModal();
  const selectedMember = ref("");
  const choices = reactive(new Map());
  const announcement = ref("");
  const experienceFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 });
  const [rememberedSkill, setRememberedSkill] = useLocalStorage({
    key: "banked-experience-skill",
    validator: (value) => (skills.includes(value) ? value : undefined),
  });
  const [altar, setAltar] = useLocalStorage({
    key: "banked-experience-bone-altar",
    defaultValue: "gilded",
    validator: (value) => (["gilded", "wilderness", "ectofuntus", "sinister"].includes(value) ? value : undefined),
  });
  const [plankMethod, setPlankMethod] = useLocalStorage({
    key: "banked-experience-plank-method",
    defaultValue: "sawmill",
    validator: (value) => (["sawmill", "plank-make"].includes(value) ? value : undefined),
  });
  const [gear, setGear] = useLocalStorage({
    key: "banked-experience-gear",
    defaultValue: [],
    validator: (value) => value?.split(",").filter((skill) => Object.hasOwn(trainingGear, skill)),
  });
  const [respectLevels, setRespectLevels] = useLocalStorage({
    key: "banked-experience-respect-levels",
    validator: (value) => value !== "false",
  });
  const [demonicOffering, setDemonicOffering] = useLocalStorage({
    key: "banked-experience-demonic-offering",
    validator: (value) => value === "true",
  });
  const [collectSlime, setCollectSlime] = useLocalStorage({
    key: "banked-experience-collect-slime",
    validator: (value) => value === "true",
  });
  const [includeOutputs, setIncludeOutputs] = useLocalStorage({
    key: "banked-experience-include-outputs",
    validator: (value) => value !== "false",
  });
  const [boost, setBoost] = useLocalStorage({
    key: "banked-experience-boost",
    defaultValue: 0,
    validator: (value) => (/^\d{1,2}$/.test(value) ? Number(value) : undefined),
  });
  const [outfitOverrides, setOutfitOverrides] = useLocalStorage({
    key: "banked-experience-outfit-overrides",
    defaultValue: {},
    validator: (value) =>
      readSavedSelections(
        value,
        (key, pieces) =>
          Array.isArray(pieces) && pieces.every((name) => outfitPieces.some((piece) => piece.name === name)),
      ),
  });
  const [ignored, setIgnored] = useLocalStorage({
    key: "banked-experience-excluded-materials",
    defaultValue: {},
    validator: readSavedSelections,
  });
  const excluded = computed(() =>
    Object.fromEntries(Object.entries(ignored.value).map(([skill, ids]) => [skill, new Set(ids)])),
  );
  const memberNames = computed(() => [...groupStore.memberNames].filter((name) => name !== "@SHARED"));
  const member = computed(() => (memberNames.value.includes(selectedMember.value) ? selectedMember.value : ""));
  function outfitKey(skill) {
    return JSON.stringify([apiStore.isDemo, apiStore.credentials?.name, member.value || null, skill]);
  }

  const outfits = computed(function selectedSupplyOutfits() {
    const members = member.value ? [member.value] : memberNames.value;

    return Object.fromEntries(
      Object.entries(trainingGear)
        .filter(([, option]) => option.outfit)
        .map(([skill]) => [
          skill,
          outfitOverrides.value[outfitKey(skill)] ?? detectedOutfit(skill, groupStore.items, members),
        ]),
    );
  });
  const trainingOptions = computed(() => ({
    altar: altar.value,
    collectSlime: collectSlime.value,
    gear: gear.value,
    outfits: outfits.value,
    demonicOffering: demonicOffering.value,
  }));
  const trainingCatalogue = computed(
    () => catalogue.value && applyTrainingOptions(catalogue.value.recipes, trainingOptions.value),
  );

  const memberSkills = useMemberSkills(() => member.value);
  const personalSupplies = computed(() => bankedSupplies(groupStore.items, member.value, catalogue.value?.aliases));
  const groupCandidates = computed(() =>
    memberNames.value.toSorted().map((name) => ({
      name,
      experience: groupStore.memberStates.get(name)?.skills,
      supplies: bankedSupplies(groupStore.items, name, catalogue.value?.aliases, gameDataStore.gameData.items),
    })),
  );

  function skillLevels(experienceBySkill) {
    return Object.fromEntries(
      Object.entries(experienceBySkill ?? {}).map(([skill, experience]) => [
        skill,
        decomposeExperience(experience).levelReal,
      ]),
    );
  }

  function estimateSkill(skill, methods, levels, temporaryBoost, availableSupplies) {
    return calculateSkillExperience(availableSupplies, methods, {
      itemData: gameDataStore.gameData.items,
      choices: choices.get(skill),
      level: levels?.[skill],
      levels,
      boost: temporaryBoost,
      plankMethod: plankMethod.value,
      includeOutputs: includeOutputs.value,
      excluded: excluded.value[skill],
    });
  }

  function displayedLevel(experience) {
    return settingsStore.enableVirtualLevels ? experience.levelVirtual : experience.levelReal;
  }

  function projectMembers(skill) {
    return groupCandidates.value.map(({ name, experience, supplies }) => {
      const currentXp = experience?.[skill];

      if (currentXp === undefined) {
        return { name };
      }

      const options = memberTrainingOptions(skill, groupStore.items, name, trainingOptions.value);
      const methods = configureSkillRecipes(skill, catalogue.value.recipes[skill], options);
      const levels = respectLevels.value ? skillLevels(experience) : undefined;
      const estimate = estimateSkill(skill, methods, levels, 0, supplies);
      const projectedXp = Math.min(200_000_000, Math.floor(currentXp + estimate.total));

      return {
        ...estimate,
        name,
        supplies,
        currentXp,
        projectedXp,
        currentLevel: displayedLevel(decomposeExperience(currentXp)),
        projectedLevel: displayedLevel(decomposeExperience(projectedXp)),
      };
    });
  }

  const plans = computed(function calculateEstimates() {
    if (!groupStore.loaded || !gameDataStore.gameData.items || !trainingCatalogue.value) {
      return [];
    }

    const levels = respectLevels.value && memberSkills.value ? skillLevels(memberSkills.value) : undefined;

    return Object.entries(trainingCatalogue.value).map(function estimateSelectedSupplies([skill, methods]) {
      if (!member.value) {
        const projections = projectMembers(skill);
        const best = projections.reduce(
          (winner, row) => (row.total !== undefined && (!winner || row.total > winner.total) ? row : winner),
          undefined,
        );

        return { skill, rows: [], ...best, highest: best?.total, projections };
      }

      const currentExperience = memberSkills.value?.[skill];
      const current = currentExperience === undefined ? undefined : decomposeExperience(currentExperience);
      const estimate = estimateSkill(skill, methods, levels, boost.value, personalSupplies.value);

      return {
        skill,
        ...estimate,
        supplies: personalSupplies.value,
        level: current && displayedLevel(current),
        projected:
          current && displayedLevel(decomposeExperience(Math.min(200_000_000, currentExperience + estimate.total))),
        nextLevel: current && current.levelReal < 99 ? current.xpMilestoneOfNext - currentExperience : undefined,
      };
    });
  });
  const selectedPlayers = reactive(new Map());
  const estimates = computed(() =>
    plans.value.map((plan) => {
      const name = selectedPlayers.get(plan.skill);
      const selected = plan.projections?.find((row) => row.name === name && row.total !== undefined);

      return selected ? { ...plan, ...selected } : plan;
    }),
  );
  const selectedSkill = computed(() => estimates.value.find(({ skill }) => skill === rememberedSkill.value));
  const memberProjections = computed(() => selectedSkill.value?.projections ?? []);
  const syncedProjections = computed(() => memberProjections.value.filter((row) => row.total !== undefined));
  const topProjections = computed(() =>
    syncedProjections.value.filter((row) => Math.floor(row.total) === Math.floor(selectedSkill.value.highest)),
  );
  const equalGains = computed(
    () => syncedProjections.value.length > 0 && topProjections.value.length === syncedProjections.value.length,
  );
  const groupSupplies = computed(() =>
    bankedSupplies(groupStore.items, "", catalogue.value.aliases, gameDataStore.gameData.items),
  );
  const otherStock = computed(() => {
    const plan = selectedSkill.value;
    const stock = new Map();

    if (!plan?.name) {
      return stock;
    }

    for (const [itemId, supply] of groupSupplies.value) {
      if (!supply.owned) {
        continue;
      }

      const owners = [...supply.owned].filter(([owner]) => owner !== plan.name);

      if (owners.length) {
        stock.set(itemId, {
          owners,
          total: supply.quantity,
          quantity: supply.quantity - (plan.supplies.get(itemId)?.quantity ?? 0),
        });
      }
    }

    return stock;
  });
  const otherMaterials = computed(() => {
    const plan = selectedSkill.value;

    if (!plan.name) {
      return [];
    }

    const shown = new Set(plan.rows.flatMap((row) => row.materials.map(({ itemId }) => itemId)));
    const materials = new Set(trainingCatalogue.value[plan.skill].map(([, , inputs]) => inputs[0][0]));

    return [...materials]
      .filter((id) => !shown.has(id) && otherStock.value.has(id))
      .map((id) => ({ id, ...otherStock.value.get(id) }));
  });

  function selectPlayer(name) {
    selectedPlayers.set(selectedSkill.value.skill, name);
    announceTrainingTotal();
  }

  const hasExcludedMaterials = computed(() => Boolean(excluded.value[selectedSkill.value?.skill]?.size));
  const hasIncludedMaterials = computed(() => selectedSkill.value?.rows.some(({ excluded }) => !excluded));
  const activeGear = computed(() => trainingGear[selectedSkill.value?.skill]);

  const activeOutfit = computed(() => outfits.value[selectedSkill.value?.skill] ?? []);
  const customOutfit = computed(() => Object.hasOwn(outfitOverrides.value, outfitKey(selectedSkill.value?.skill)));

  watch(estimates, function selectInitialSkill(availableSkills) {
    if (!availableSkills.length || selectedSkill.value) {
      return;
    }

    const firstSkill = availableSkills.reduce((best, entry) =>
      (entry.total ?? -1) > (best.total ?? -1) ? entry : best,
    );
    setRememberedSkill(firstSkill.skill);
  });

  async function loadMethods() {
    try {
      catalogue.value = await fetchVersionedData("/data/banked_experience.json");
      loadFailed.value = false;
    } catch (error) {
      loadFailed.value = true;
      console.error("Could not load banked XP methods", error);
    }
  }

  async function retryMethods() {
    if (retrying.value) {
      return;
    }

    retrying.value = true;
    await loadMethods();
    retrying.value = false;

    if (!loadFailed.value) {
      await nextTick();
      heading.value?.focus();
    }
  }

  function storedItemName(itemId) {
    return gameDataStore.gameData.items.get(itemId).name;
  }

  function itemName(itemId) {
    return catalogue.value.stockLabels?.[itemId] ?? storedItemName(itemId);
  }

  function itemIcon(itemId) {
    return composeItemIconHref({ itemID: itemId, quantity: 1 }, gameDataStore.gameData.items.get(itemId));
  }

  function selectSkill(skill) {
    setRememberedSkill(skill);
    announceTrainingTotal();
  }

  function chooseMethod(itemId, methodIndex) {
    const { skill } = selectedSkill.value;

    if (methodIndex === undefined) {
      choices.get(skill)?.delete(itemId);
      announceTrainingTotal();

      return;
    }

    if (!choices.has(skill)) {
      choices.set(skill, new Map());
    }

    choices.get(skill).set(itemId, methodIndex);
    const updatedRow = selectedSkill.value.rows.find((row) => row.itemId === itemId);

    if (!updatedRow) {
      announceTrainingTotal();

      return;
    }

    announceTrainingTotal(
      `${updatedRow.method.name} gives ${experienceFormat.format(Math.floor(updatedRow.experience))} XP. `,
    );
  }

  function formatGain(total) {
    return total === undefined ? "Waiting for skill data" : `${experienceFormat.format(Math.floor(total))} XP`;
  }

  function announceTrainingTotal(methodSummary = "") {
    const { skill, total } = selectedSkill.value;
    announcement.value = `${methodSummary}${skill}: ${formatGain(total)}.`;
  }

  function changeProjectionRequirements(event) {
    setRespectLevels(event.target.checked);
    announcement.value = respectLevels.value
      ? "Member projections updated using current levels."
      : "Member projections updated without level requirements.";
  }

  function updateTrainingOption(setValue, value) {
    setValue(value);
    announceTrainingTotal();
  }

  function readSavedSelections(value, valid = (skill, entries) => skills.includes(skill) && Array.isArray(entries)) {
    if (!value) {
      return undefined;
    }

    try {
      const parsed = JSON.parse(value);

      return Object.fromEntries(Object.entries(parsed).filter(([key, entries]) => valid(key, entries)));
    } catch {
      return undefined;
    }
  }

  function changeGear(event) {
    const { skill } = selectedSkill.value;

    if (activeGear.value.outfit) {
      saveOutfit(event.target.checked ? outfitPieces.map(({ name }) => name) : []);

      return;
    }

    const updatedGear = event.target.checked ? [...gear.value, skill] : gear.value.filter((name) => name !== skill);
    updateTrainingOption(setGear, updatedGear.join(","));
  }

  function saveOutfit(pieces) {
    const overrides = { ...outfitOverrides.value };
    const key = outfitKey(selectedSkill.value.skill);

    if (pieces === undefined) {
      delete overrides[key];
    } else {
      overrides[key] = pieces;
    }

    updateTrainingOption(setOutfitOverrides, JSON.stringify(overrides));
  }

  function changeOutfitPiece(name) {
    saveOutfit(
      activeOutfit.value.includes(name)
        ? activeOutfit.value.filter((piece) => piece !== name)
        : [...activeOutfit.value, name],
    );
  }

  function toggleExcluded(itemId) {
    const { skill } = selectedSkill.value;
    const items = new Set(ignored.value[skill]);

    if (items.has(itemId)) {
      items.delete(itemId);
    } else {
      items.add(itemId);
    }

    saveExcludedMaterials(items);
  }

  function selectAllMaterials() {
    if (hasExcludedMaterials.value) {
      saveExcludedMaterials([]);
    }
  }

  function deselectAllMaterials() {
    if (hasIncludedMaterials.value) {
      const { skill, rows } = selectedSkill.value;
      saveExcludedMaterials(new Set([...(ignored.value[skill] ?? []), ...rows.map(({ itemId }) => itemId)]));
    }
  }

  function saveExcludedMaterials(items) {
    updateTrainingOption(setIgnored, JSON.stringify({ ...ignored.value, [selectedSkill.value.skill]: [...items] }));
  }

  function changeBoost(event) {
    if (event.target.reportValidity()) {
      updateTrainingOption(setBoost, event.target.valueAsNumber);
    }
  }

  void loadMethods();
</script>

<template>
  <section class="banked-experience" aria-labelledby="banked-experience-heading">
    <Modal :open="helpOpen" :component="BankedExperienceHelpWindow" @close="closeHelp" />
    <div class="banked-experience-content">
      <header class="banked-workspace-heading">
        <div class="banked-heading-title">
          <h2 id="banked-experience-heading" ref="heading" tabindex="-1">Banked XP</h2>
          <button class="men-button small" type="button" aria-haspopup="dialog" @click="openHelp()">
            <CachedImage src="/ui/1094-0.png" alt="" width="16" height="16" />
            Help
          </button>
        </div>
        <label v-if="selectedSkill" class="banked-workspace-control banked-supply-select">
          <span>Supplies</span>
          <span class="select-container">
            <select :value="member" @change="selectedMember = $event.target.value">
              <option value="">All group supplies</option>
              <option v-for="name in memberNames" :key="name" :value="name">{{ name }}’s supplies only</option>
            </select>
          </span>
        </label>
      </header>

      <div v-if="loadFailed" class="banked-experience-status">
        <span role="status">{{ retrying ? "Loading training methods…" : "Could not load the training methods." }}</span>
        <button class="men-button" type="button" :aria-disabled="retrying" @click="retryMethods">Retry</button>
      </div>
      <p v-else-if="groupStore.syncError" class="banked-experience-status" role="status">
        {{
          selectedSkill
            ? "Group sync paused. Showing the latest available estimate."
            : "Waiting to sync group supplies…"
        }}
      </p>
      <p v-else-if="!selectedSkill" class="banked-experience-status" role="status">Calculating banked XP…</p>

      <div v-if="selectedSkill" class="banked-workspace">
        <label class="banked-workspace-control banked-skill-select">
          <span>Skill</span>
          <span class="select-container">
            <select :value="selectedSkill.skill" @change="selectSkill($event.target.value)">
              <option v-for="{ skill, total } in estimates" :key="skill" :value="skill">
                {{ skill }} ({{ formatGain(total) }})
              </option>
            </select>
          </span>
        </label>

        <div class="banked-skill-picker" role="group" aria-labelledby="banked-skills-heading">
          <h3 id="banked-skills-heading">Skills</h3>
          <button
            v-for="{ skill, total } in estimates"
            :key="skill"
            class="banked-skill-choice"
            type="button"
            :aria-pressed="skill === selectedSkill.skill"
            @click="selectSkill(skill)"
          >
            <CachedImage :src="skillIcons[skill]" alt="" width="21" height="21" />
            <span>{{ skill }}</span>
            <small>{{ formatGain(total) }}</small>
          </button>
        </div>

        <section class="banked-training" aria-labelledby="banked-training-skill">
          <div class="banked-training-summary">
            <div class="banked-training-score">
              <span class="banked-skill-emblem">
                <CachedImage :src="skillIcons[selectedSkill.skill]" alt="" width="36" height="36" />
              </span>
              <div class="banked-training-score-text">
                <h3 id="banked-training-skill">{{ selectedSkill.skill }}</h3>
                <p v-if="selectedSkill.total !== undefined" class="banked-experience-total">
                  <strong>{{ experienceFormat.format(Math.floor(selectedSkill.total)) }}</strong> <span>banked XP</span>
                </p>
                <p v-if="!member" class="banked-experience-caption">
                  <template v-if="equalGains && topProjections.length > 1">
                    Each
                    {{ syncedProjections.length === memberProjections.length ? "member" : "member with synced levels" }}
                    can gain this much XP.
                  </template>
                  <template v-else-if="selectedSkill.total < selectedSkill.highest">
                    Training plan for {{ selectedSkill.name }}.
                  </template>
                  <template v-else-if="topProjections.length">
                    Highest banked XP for {{ topProjections.map((row) => row.name).join(", ") }}.
                  </template>
                  <template v-else>Waiting for skill data.</template>
                </p>
                <p v-else-if="selectedSkill.level === undefined" class="banked-experience-caption">
                  Waiting for this player's skill levels.
                </p>
              </div>
              <div v-if="selectedSkill.level !== undefined" class="banked-training-level">
                <p class="banked-training-level-value">
                  <strong>Level {{ selectedSkill.level }}</strong>
                  <template v-if="selectedSkill.projected > selectedSkill.level">
                    <span aria-hidden="true">→</span>
                    <strong class="banked-projected-level">
                      <span class="banked-visually-hidden">Projected level</span>
                      {{ selectedSkill.projected }}
                    </strong>
                  </template>
                </p>
                <span
                  v-if="selectedSkill.projected <= 99 && selectedSkill.nextLevel !== undefined"
                  class="banked-experience-caption"
                >
                  {{ experienceFormat.format(selectedSkill.nextLevel) }} XP to level {{ selectedSkill.level + 1 }}
                </span>
              </div>
            </div>
            <section
              v-if="memberProjections.length"
              class="banked-member-results"
              aria-labelledby="banked-projections-heading"
            >
              <header class="banked-projection-header">
                <div>
                  <h4 id="banked-projections-heading">Member projections</h4>
                  <p class="banked-experience-caption">
                    Select a player to view their plan. Each player can use the group’s tradeable supplies and their own
                    untradeable items<span v-if="activeGear?.outfit"> and synced outfit</span>.
                  </p>
                </div>
                <label class="banked-training-checkbox">
                  <input type="checkbox" :checked="respectLevels" @change="changeProjectionRequirements" />
                  Respect level requirements
                </label>
              </header>
              <table class="banked-projections" aria-labelledby="banked-projections-heading">
                <thead>
                  <tr>
                    <th scope="col">Member</th>
                    <th v-if="!equalGains && syncedProjections.length" class="banked-member-gain-heading" scope="col">
                      Banked XP
                    </th>
                    <th scope="col">Level projection</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="row in memberProjections" :key="row.name">
                    <th scope="row">
                      <label class="banked-player-choice">
                        <input
                          type="radio"
                          name="banked-player"
                          :value="row.name"
                          :checked="row.name === selectedSkill.name"
                          :disabled="row.total === undefined"
                          @change="selectPlayer(row.name)"
                        />
                        {{ row.name }}
                      </label>
                      <small v-if="row.total !== undefined && !equalGains" class="banked-member-gain-inline">
                        +{{ experienceFormat.format(Math.floor(row.total)) }} banked XP
                      </small>
                    </th>
                    <td v-if="row.currentXp === undefined" :colspan="!equalGains && syncedProjections.length ? 2 : 1">
                      Waiting for skill data
                    </td>
                    <td v-if="row.currentXp !== undefined && !equalGains" class="banked-member-gain">
                      +{{ experienceFormat.format(Math.floor(row.total)) }}
                    </td>
                    <td v-if="row.currentXp !== undefined">
                      <template v-if="row.projectedLevel > row.currentLevel">
                        {{ row.currentLevel }} →
                        <strong class="banked-projected-level">
                          {{ row.projectedLevel }} (+{{ row.projectedLevel - row.currentLevel }}
                          {{ row.projectedLevel - row.currentLevel === 1 ? "level" : "levels" }})
                        </strong>
                      </template>
                      <template v-else>Level {{ row.currentLevel }} · Unchanged</template>
                      <small
                        >{{ experienceFormat.format(row.currentXp) }} →
                        {{ experienceFormat.format(row.projectedXp) }} XP</small
                      >
                    </td>
                  </tr>
                </tbody>
              </table>
            </section>
            <div v-if="activeGear || selectedSkill.level !== undefined" class="banked-training-options">
              <label
                v-if="selectedSkill.skill === 'Construction'"
                class="banked-workspace-control"
                for="banked-plank-method"
              >
                <span>Make planks with</span>
                <span class="select-container">
                  <select
                    id="banked-plank-method"
                    name="plank-method"
                    :value="plankMethod"
                    @change="updateTrainingOption(setPlankMethod, $event.target.value)"
                  >
                    <option value="sawmill">Sawmill</option>
                    <option value="plank-make">Plank Make</option>
                  </select>
                </span>
              </label>
              <div v-if="selectedSkill.skill === 'Prayer'" class="banked-prayer-selectors">
                <label class="banked-workspace-control">
                  <span>Bone offering</span>
                  <span class="select-container">
                    <select :value="altar" @change="updateTrainingOption(setAltar, $event.target.value)">
                      <option value="gilded">Lit gilded altar</option>
                      <option value="wilderness">Wilderness altar</option>
                      <option value="ectofuntus">Ectofuntus</option>
                      <option value="sinister">Sinister Offering</option>
                    </select>
                  </span>
                </label>
                <label class="banked-training-checkbox">
                  <input
                    type="checkbox"
                    :checked="demonicOffering"
                    :aria-describedby="demonicOffering ? 'banked-demonic-offering-help' : undefined"
                    @change="updateTrainingOption(setDemonicOffering, $event.target.checked)"
                  />
                  Demonic Offering
                </label>
                <label class="banked-training-checkbox">
                  <input
                    type="checkbox"
                    :checked="collectSlime"
                    @change="updateTrainingOption(setCollectSlime, $event.target.checked)"
                  />
                  Assume missing buckets of slime will be collected
                </label>
                <p v-if="altar === 'wilderness'" class="banked-experience-caption">
                  The altar saves bones 50% of the time. XP is shown as an average.
                </p>
                <p v-else-if="altar === 'ectofuntus'" class="banked-experience-caption">
                  The Ectofuntus uses one bucket of slime per offering.
                </p>
                <p v-else-if="altar === 'sinister'" class="banked-experience-caption">
                  Requires 92 Magic, a blood rune and a wrath rune per cast.
                </p>
                <p v-if="demonicOffering" id="banked-demonic-offering-help" class="banked-experience-caption">
                  Requires 84 Magic, a soul rune and a wrath rune per cast.
                </p>
              </div>
              <div
                v-if="activeGear && (member || (!activeGear.outfit && selectedSkill.skill !== 'Smithing'))"
                class="banked-training-gear"
              >
                <label class="banked-training-checkbox">
                  <input
                    type="checkbox"
                    :checked="
                      activeGear.outfit
                        ? activeOutfit.length === outfitPieces.length
                        : gear.includes(selectedSkill.skill)
                    "
                    :indeterminate="
                      activeGear.outfit && activeOutfit.length > 0 && activeOutfit.length < outfitPieces.length
                    "
                    aria-describedby="banked-training-gear-help"
                    @change="changeGear"
                  />
                  {{ activeGear.label }}
                </label>
                <button
                  v-if="activeGear.outfit && customOutfit"
                  type="button"
                  class="men-button small"
                  @click="saveOutfit()"
                >
                  Use synced gear
                </button>
                <p id="banked-training-gear-help" class="banked-experience-caption">
                  <template v-if="activeGear.outfit && !customOutfit">
                    <template v-if="!activeOutfit.length">No pieces detected for {{ member }}.</template>
                    <template v-else>Using pieces detected for {{ member }}.</template>
                  </template>
                  {{ activeGear.help }}
                </p>
                <details v-if="activeGear.outfit" class="banked-outfit-pieces">
                  <summary>Outfit pieces ({{ activeOutfit.length }} of {{ outfitPieces.length }} applied)</summary>
                  <div>
                    <label v-for="piece in outfitPieces" :key="piece.name" class="banked-training-checkbox">
                      <input
                        type="checkbox"
                        :checked="activeOutfit.includes(piece.name)"
                        @change="changeOutfitPiece(piece.name)"
                      />
                      {{ piece.name }} ({{ activeGear.saveChancePerPiece ?? piece.bonus / 10 }}%)
                    </label>
                  </div>
                </details>
              </div>
              <label v-if="selectedSkill.level !== undefined" class="banked-training-checkbox">
                <input
                  type="checkbox"
                  :checked="respectLevels"
                  @change="updateTrainingOption(setRespectLevels, $event.target.checked)"
                />
                Respect level requirements
              </label>
            </div>
            <details class="banked-calculation-options">
              <summary>Calculation options</summary>
              <div class="banked-calculation-fields">
                <label v-if="member" class="banked-number-field">
                  <span>Temporary skill boost</span>
                  <input
                    type="number"
                    name="temporary-level-boost"
                    min="0"
                    max="99"
                    step="1"
                    required
                    :value="boost"
                    @change="changeBoost"
                  />
                </label>
                <label class="banked-training-checkbox">
                  <input
                    type="checkbox"
                    :checked="includeOutputs"
                    @change="updateTrainingOption(setIncludeOutputs, $event.target.checked)"
                  />
                  Include items made in this plan
                </label>
              </div>
            </details>
          </div>

          <section v-if="selectedSkill.total !== undefined" aria-labelledby="banked-materials-heading">
            <header class="banked-materials-header">
              <h4 id="banked-materials-heading">
                Training materials<span v-if="selectedSkill.name"> for {{ selectedSkill.name }}</span>
              </h4>
              <div v-if="selectedSkill.rows.length" class="banked-materials-actions">
                <button
                  type="button"
                  class="men-button small"
                  :aria-disabled="!hasExcludedMaterials"
                  @click="selectAllMaterials"
                >
                  Select all
                </button>
                <button
                  type="button"
                  class="men-button small"
                  :aria-disabled="!hasIncludedMaterials"
                  @click="deselectAllMaterials"
                >
                  Deselect all
                </button>
              </div>
            </header>
            <div v-if="selectedSkill.rows.length" class="banked-training-ledger">
              <div class="banked-training-columns" aria-hidden="true">
                <span>Include</span>
                <span>Material</span>
                <span>Method</span>
                <span>XP</span>
              </div>
              <ul class="banked-training-materials" role="list">
                <BankedTrainingMaterial
                  v-for="row in selectedSkill.rows"
                  :key="selectedSkill.skill + ':' + row.itemId + ':' + (row.followUp ? row.method.index : 'primary')"
                  :row="row"
                  :supplies="selectedSkill.supplies"
                  :other-stock="otherStock"
                  :skill="selectedSkill.skill"
                  :item-name="itemName"
                  :stored-item-name="storedItemName"
                  :item-icon="itemIcon"
                  :format="experienceFormat"
                  @choose-method="chooseMethod"
                  @toggle-excluded="toggleExcluded"
                />
              </ul>
            </div>
            <p v-else class="banked-experience-status">
              No banked materials match the supported {{ selectedSkill.skill }} methods.
              <button v-if="member" type="button" class="men-button small" @click="selectedMember = ''">
                View group supplies
              </button>
            </p>
            <details v-if="otherMaterials.length" class="banked-training-ingredients banked-other-materials">
              <summary>Other members’ untradeable materials ({{ otherMaterials.length }})</summary>
              <ul role="list">
                <li v-for="{ id, quantity, owners } in otherMaterials" :key="id">
                  <details>
                    <summary>
                      <CachedImage :src="itemIcon(id)" alt="" width="18" height="18" />
                      <strong>{{ itemName(id) }}</strong>
                      <small>{{ owners.length }} {{ owners.length === 1 ? "owner" : "owners" }}</small>
                      <strong>{{ experienceFormat.format(quantity) }} total</strong>
                    </summary>
                    <ul class="banked-other-owners" role="list">
                      <li v-for="[owner, count] in owners" :key="owner">
                        <span>{{ owner }}</span><span>{{ experienceFormat.format(count) }}</span>
                      </li>
                    </ul>
                  </details>
                </li>
              </ul>
            </details>
          </section>
        </section>
      </div>
      <span class="banked-visually-hidden" role="status">{{ announcement }}</span>
    </div>
  </section>
</template>
