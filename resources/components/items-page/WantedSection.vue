<script setup>
  import { computed } from "vue";

  const props = defineProps({
    section: { type: Object, required: true },
    collapsed: { type: Set, required: true },
    filtering: Boolean,
  });
  const emit = defineEmits(["toggle"]);
  const expanded = computed(() => !props.section.ranked || props.filtering || !props.collapsed.has(props.section.id));
</script>

<template>
  <section
    class="wanted-section"
    :class="{
      'wanted-section-ranked': section.ranked,
      'wanted-section-with-goals': section.ranked && expanded && section.rows.length,
    }"
  >
    <header class="wanted-section-heading">
      <component :is="`h${Math.min((section.depth ?? 0) + 3, 6)}`" class="wanted-section-title">
        <button
          v-if="section.ranked && (section.rows.length || section.children.length)"
          type="button"
          class="wanted-section-toggle"
          :aria-expanded="expanded"
          :aria-controls="`wanted-group-${section.id}`"
          :disabled="filtering"
          @click="emit('toggle', section.id)"
        >
          <span class="chevron" :class="{ 'chevron-right': !expanded }" aria-hidden="true" />
          {{ section.displayTitle }}
        </button>
        <template v-else>{{ section.displayTitle ?? section.title }}</template>
      </component>
      <slot name="actions" :section="section" />
    </header>
    <div :id="section.ranked ? `wanted-group-${section.id}` : undefined" :hidden="!expanded">
      <template v-if="expanded">
        <slot v-if="section.rows.length" name="goals" :section="section" />
        <div
          v-if="section.children?.length"
          class="wanted-children"
          :class="{ 'wanted-children-deep': section.depth >= 3 }"
        >
          <WantedSection
            v-for="child in section.children"
            :key="child.key"
            :section="child"
            :collapsed="collapsed"
            :filtering="filtering"
            @toggle="emit('toggle', $event)"
          >
            <template #actions="slotProps">
              <slot name="actions" v-bind="slotProps" />
            </template>
            <template #goals="slotProps">
              <slot name="goals" v-bind="slotProps" />
            </template>
          </WantedSection>
        </div>
      </template>
    </div>
  </section>
</template>
