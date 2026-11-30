<script setup>
  const props = defineProps({
    label: { type: String, required: true },
    index: { type: Number, required: true },
    count: { type: Number, required: true },
    busy: Boolean,
  });
  const emit = defineEmits(["move"]);
</script>

<template>
  <div class="wanted-order-controls" role="group" :aria-label="`Order ${props.label}`">
    <button
      type="button"
      class="men-button men-button-small"
      :aria-disabled="props.busy || props.index === 0"
      :aria-label="`Move ${props.label} up`"
      :title="`Move ${props.label} up`"
      @click="emit('move', -1, $event.currentTarget)"
    >
      <span class="chevron chevron-up" aria-hidden="true" />
    </button>
    <button
      type="button"
      class="men-button men-button-small"
      :aria-disabled="props.busy || props.index === props.count - 1"
      :aria-label="`Move ${props.label} down`"
      :title="`Move ${props.label} down`"
      @click="emit('move', 1, $event.currentTarget)"
    >
      <span class="chevron" aria-hidden="true" />
    </button>
  </div>
</template>
