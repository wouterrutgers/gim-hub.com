<script setup>
  import ItemPanel from "./ItemPanel.vue";

  const props = defineProps({
    itemName: { type: String, required: true },
    items: { type: Array, required: true },
    pinnedItems: { type: Set, required: true },
  });
  const emit = defineEmits(["close", "togglePin"]);
  const noMemberFilter = new Set();
</script>

<template>
  <section
    class="items-page-tutorial-window wanted-owners-window rsborder rsbackground"
    role="dialog"
    aria-modal="true"
    aria-labelledby="wanted-owners-title"
  >
    <header class="items-page-tutorial-window-header">
      <h2 id="wanted-owners-title">Owners of {{ props.itemName }}</h2>
      <button type="button" class="dialog-close" aria-label="Close owners" @click="emit('close')" />
    </header>
    <div class="wanted-owners-content">
      <ItemPanel
        v-for="item in props.items"
        :key="item.itemID"
        detailed
        :item-i-d="item.itemID"
        :item-name="item.itemName"
        :image-u-r-l="item.imageURL"
        :total-quantity="item.totalQuantity"
        :quantities="item.breakdownByMember"
        :high-alch-per="item.highAlch"
        :alchable="item.alchable"
        :ge-price-per="item.gePrice"
        :member-filter="noMemberFilter"
        container-filter="All"
        :is-pinned="props.pinnedItems.has(item.itemID)"
        @toggle-pin="emit('togglePin', $event)"
      />
      <p v-if="!props.items.length" role="status">No recorded copies in the group bank.</p>
    </div>
  </section>
</template>
