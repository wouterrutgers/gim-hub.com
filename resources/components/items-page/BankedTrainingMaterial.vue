<script setup>
  import { computed, ref } from "vue";
  import { itemWikiUrl } from "../../game/items";
  import CachedImage from "../cached-image/CachedImage.vue";

  const props = defineProps({
    row: { type: Object, required: true },
    otherStock: { type: Map, required: true },
    supplies: { type: Map, required: true },
    skill: { type: String, required: true },
    itemName: { type: Function, required: true },
    storedItemName: { type: Function, required: true },
    itemIcon: { type: Function, required: true },
    format: { type: Intl.NumberFormat, required: true },
  });
  const emit = defineEmits(["choose-method", "toggle-excluded"]);
  const materialsOpen = ref(false);
  const materialName = computed(() => props.itemName(props.row.itemId));
  const shortfall = computed(() => {
    const { excluded, locked, method, usedElsewhere, ownershipLimited, materials } = props.row;

    if (excluded) {
      return "";
    }

    if (locked) {
      const [skill, level] = method.lock;

      return `Requires ${skill || props.skill} level ${level}`;
    }

    if (usedElsewhere) {
      return "Used by other methods in this plan";
    }

    if (ownershipLimited) {
      return "Remaining untradeable supplies are held by different players";
    }

    const shortages = materials.filter(({ missing }) => missing > 0);

    if (!shortages.length) {
      return "";
    }

    const [{ missing, itemId }] = shortages;
    const more = shortages.length > 1 ? `, plus ${shortages.length - 1} more` : "";

    return `${props.format.format(missing)} × ${props.itemName(itemId)} missing${more}`;
  });

  function chooseMethod(event) {
    const value = event.target.value;
    emit("choose-method", props.row.itemId, value === "" ? undefined : Number(value));
  }
</script>

<template>
  <li class="banked-training-row" :class="{ 'banked-training-excluded': row.excluded }">
    <div class="banked-training-row-main">
      <label v-if="!row.followUp" class="banked-training-include">
        <input
          type="checkbox"
          :aria-label="`Include methods for ${materialName}`"
          :checked="!row.excluded"
          @change="$emit('toggle-excluded', row.itemId)"
        />
      </label>
      <span class="banked-experience-item">
        <CachedImage :src="itemIcon(row.itemId)" alt="" width="36" height="36" />
      </span>
      <div class="banked-training-material">
        <strong
          ><a :href="itemWikiUrl(row.itemId)" target="_blank" rel="noopener noreferrer">{{ materialName }}</a></strong
        >
        <span v-if="row.quantity">{{ format.format(row.quantity) }} banked</span>
        <span v-if="row.fromPlan">{{ format.format(row.fromPlan) }} from this plan</span>
      </div>
      <div class="banked-training-method">
        <span v-if="row.options.length > 1" class="select-container">
          <select
            :aria-label="`Training method for ${materialName}`"
            :value="row.selection ?? ''"
            @change="chooseMethod"
          >
            <option value="">
              Automatic ({{ row.selection === undefined ? row.method.name : "use available materials" }})
            </option>
            <option v-for="method in row.options" :key="method.index" :value="method.index">
              {{ method.name }}{{ method.lock ? ` (${method.lock[0] || skill} level ${method.lock[1]})` : "" }}
            </option>
          </select>
        </span>
        <strong
          v-else
          :class="{ 'banked-repeated-method': row.method.name.toLowerCase() === materialName.toLowerCase() }"
          >{{ row.method.name }}</strong
        >
      </div>
      <div class="banked-training-result">
        <strong v-if="row.excluded">Excluded</strong>
        <template v-else>
          <span v-if="row.method.experience" class="banked-experience-value">
            {{ format.format(Math.floor(row.experience)) }}
            <small>{{ row.method.modifier?.estimated ? "avg. XP" : "XP" }}</small>
          </span>
          <span v-else>Preparation</span>
          <span>{{ format.format(row.ready) }} ready</span>
        </template>
      </div>
    </div>

    <p v-if="shortfall" class="banked-training-shortfall">
      <span>{{ shortfall }}</span>
    </p>

    <details class="banked-training-ingredients" @toggle="materialsOpen = $event.target.open">
      <summary :aria-label="`Materials and locations for ${materialName}`">Materials and locations</summary>
      <ul v-if="materialsOpen" role="list">
        <li v-for="ingredient in row.materials" :key="ingredient.itemId">
          <div class="banked-training-ingredient">
            <CachedImage :src="itemIcon(ingredient.itemId)" alt="" width="18" height="18" />
            <strong
              ><a :href="itemWikiUrl(ingredient.itemId)" target="_blank" rel="noopener noreferrer">{{
                itemName(ingredient.itemId)
              }}</a></strong
            >
            <span :class="{ 'banked-ingredient-missing': ingredient.missing }">
              {{ format.format(ingredient.required - ingredient.missing) }} / {{ format.format(ingredient.required) }}
              {{ row.ownershipLimited ? "across the group" : "available for this method" }}
            </span>
          </div>
          <p v-if="ingredient.usedElsewhere">
            {{ format.format(ingredient.usedElsewhere) }} assigned to other methods in this plan
          </p>
          <ul v-if="supplies.has(ingredient.itemId)" class="banked-training-locations" role="list">
            <li
              v-for="{ owner, container, quantity, itemId } in supplies.get(ingredient.itemId).locations"
              :key="owner + ':' + container + ':' + itemId"
            >
              <span>
                {{ owner === "@SHARED" ? "Shared storage" : owner }}
                <small v-if="owner !== '@SHARED'">{{ container }}</small>
              </span>
              <span>
                {{ format.format(quantity)
                }}<template v-if="storedItemName(itemId) !== itemName(ingredient.itemId)">
                  × {{ storedItemName(itemId) }}</template
                >
              </span>
            </li>
          </ul>
          <p v-else>No banked stock available for this plan</p>
          <div v-if="otherStock.has(ingredient.itemId)" class="banked-other-stock">
            <strong>{{ format.format(otherStock.get(ingredient.itemId).total) }} in group</strong>
            <span>{{ format.format(otherStock.get(ingredient.itemId).quantity) }} held by others (untradeable)</span>
            <ul class="banked-other-owners" role="list">
              <li v-for="[owner, quantity] in otherStock.get(ingredient.itemId).owners" :key="owner">
                <span>{{ owner }}</span><span>{{ format.format(quantity) }}</span>
              </li>
            </ul>
          </div>
        </li>
      </ul>
      <p v-if="materialsOpen && row.method.modifier?.note" class="banked-ingredients-note">
        {{ row.method.modifier.note }}
      </p>
    </details>
  </li>
</template>
