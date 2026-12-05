<script setup>
  import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
  import * as Member from "../../game/member";
  import PlayerIcon from "../player-icon/PlayerIcon.vue";
  import StatBar from "../player-panel/StatBar.vue";
  import { deserializeTooltip } from "./tooltip-data";
  import "./tooltip.css";

  const container = ref(null);
  const tooltipElement = ref(null);
  const pointerPosition = ref({ x: 0, y: 0 });
  const tooltip = ref();
  let touchTarget;
  let touchTooltipElement;
  let tooltipTrigger;

  const itemLines = computed(function getItemLines() {
    if (!tooltip.value || typeof tooltip.value === "string") {
      return [];
    }

    return buildItemLines(tooltip.value);
  });

  onMounted(function addTooltipListeners() {
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerover", handlePointerOver);
    window.addEventListener("pointerout", handlePointerOut);
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("pointercancel", handlePointerCancel);
    window.addEventListener("resize", hideTooltip);
    window.addEventListener("click", handleClick);
    window.addEventListener("scroll", handleScroll, { capture: true });
    window.addEventListener("focusin", handleFocusIn);
    window.addEventListener("focusout", handleFocusOut);
    window.addEventListener("keydown", dismissOnEscape, { capture: true });
  });

  onBeforeUnmount(function removeTooltipListeners() {
    window.removeEventListener("pointermove", handlePointerMove);
    window.removeEventListener("pointerover", handlePointerOver);
    window.removeEventListener("pointerout", handlePointerOut);
    window.removeEventListener("pointerdown", handlePointerDown);
    window.removeEventListener("pointercancel", handlePointerCancel);
    window.removeEventListener("resize", hideTooltip);
    window.removeEventListener("click", handleClick);
    window.removeEventListener("scroll", handleScroll, { capture: true });
    window.removeEventListener("focusin", handleFocusIn);
    window.removeEventListener("focusout", handleFocusOut);
    window.removeEventListener("keydown", dismissOnEscape, { capture: true });
    hideTooltip();
  });

  function buildItemLines(data) {
    const lines = [];

    if (data.type === "item") {
      lines.push({
        key: "name",
        value: data.quantity > 1 ? `${data.name} x ${data.quantity.toLocaleString()}` : data.name,
      });

      if (data.highAlch > 0 || data.gePrice > 0) {
        lines.push({ key: "after-name", type: "separator" });
      }

      if (data.highAlch > 0) {
        const unitPrice = data.highAlch.toLocaleString();
        const totalPrice = (data.highAlch * data.quantity).toLocaleString();
        lines.push({
          key: "high-alch",
          value: data.quantity > 1 ? `HA: ${totalPrice}gp (${unitPrice}gp each)` : `HA: ${unitPrice}gp`,
        });
      }

      if (data.gePrice > 0) {
        const unitPrice = data.gePrice.toLocaleString();
        const totalPrice = (data.gePrice * data.quantity).toLocaleString();
        lines.push({
          key: "grand-exchange",
          value: data.quantity > 1 ? `GE: ${totalPrice}gp (${unitPrice}gp each)` : `GE: ${unitPrice}gp`,
        });
      }
    } else if (data.type === "rune-pouch") {
      lines.push(
        { key: "name", value: data.name },
        { key: "after-name", type: "separator" },
        { key: "high-alch", value: `HA total: ${data.totalHighAlch.toLocaleString()}gp` },
        { key: "grand-exchange", value: `GE total: ${data.totalGePrice.toLocaleString()}gp` },
        { key: "after-prices", type: "separator" },
      );

      for (const { name, quantity } of data.runes) {
        lines.push({ key: `rune ${name} ${quantity}`, value: `${quantity.toLocaleString()} ${name}` });
      }
    }

    if (data.storageItems) {
      lines.push({ key: "storage-separator", type: "separator" });

      if (data.storageNotice) {
        lines.push({ key: "storage-notice", value: data.storageNotice });
      }

      for (const { name, quantity } of data.storageItems) {
        lines.push({ key: `stored-${name}`, value: `${quantity.toLocaleString()} ${name}` });
      }
    }

    let previousWasSeparator = false;

    return lines.map(function addBreakInformation(line, index) {
      const lineWithBreak = { ...line, breakBefore: index > 0 && !previousWasSeparator && line.type !== "separator" };
      previousWasSeparator = line.type === "separator";

      return lineWithBreak;
    });
  }

  function positionTooltip() {
    if (!container.value || !tooltipElement.value?.hasChildNodes()) {
      return;
    }

    const { x, y } = pointerPosition.value;
    container.value.style.transform = `translate(${x}px, ${y}px)`;

    const rectangle = tooltipElement.value.getBoundingClientRect();
    const offsetX = x + 5 + rectangle.width > window.innerWidth ? Math.max(5 - x, -(rectangle.width + 5)) : 5;
    const offsetY =
      y - rectangle.height - 5 < 0
        ? Math.min(5, window.innerHeight - y - rectangle.height - 5)
        : -(rectangle.height + 5);
    tooltipElement.value.style.transform = `translate(${offsetX}px, ${offsetY}px)`;
  }

  function handleScroll(event) {
    if (!tooltipElement.value.contains(event.target)) {
      hideTooltip();
    }
  }

  function getDataTooltipElement(target) {
    return target instanceof Element ? target.closest("[data-tooltip]") : null;
  }

  function handlePointerMove({ clientX: x, clientY: y, pointerType, target }) {
    if (
      pointerType === "touch" ||
      (document.activeElement === tooltipTrigger && !tooltipTrigger.contains(target)) ||
      (target instanceof Node && tooltipElement.value.contains(target))
    ) {
      return;
    }

    pointerPosition.value = { x, y };
    positionTooltip();
  }

  function handlePointerOver(event) {
    if (event.pointerType === "touch") {
      return;
    }

    const hoveredElement = getDataTooltipElement(event.target);

    if (!hoveredElement) {
      return;
    }

    touchTooltipElement = undefined;
    pointerPosition.value = { x: event.clientX, y: event.clientY };
    showTooltip(hoveredElement, hoveredElement.dataset.tooltip);
  }

  function handlePointerOut(event) {
    if (event.pointerType === "touch") {
      return;
    }

    if (
      tooltipTrigger?.contains(event.relatedTarget) ||
      tooltipElement.value.contains(event.relatedTarget) ||
      tooltipTrigger?.matches(":focus-visible")
    ) {
      return;
    }

    hideTooltip();
  }

  function handlePointerDown(event) {
    touchTarget = event.pointerType === "touch" ? getDataTooltipElement(event.target) : undefined;

    if (!touchTarget || touchTarget !== touchTooltipElement) {
      hideTooltip();
    }
  }

  function handlePointerCancel() {
    touchTarget = undefined;
    hideTooltip();
  }

  function handleClick(event) {
    const touchedElement = touchTarget;
    touchTarget = undefined;

    if (!touchedElement || event.detail === 0 || getDataTooltipElement(event.target) !== touchedElement) {
      return;
    }

    if (touchedElement === touchTooltipElement || touchedElement.tagName === "BUTTON") {
      hideTooltip();

      return;
    }

    if (touchedElement.tagName === "A") {
      event.preventDefault();
    }

    touchTooltipElement = touchedElement;
    pointerPosition.value = { x: event.clientX, y: event.clientY };
    showTooltip(touchedElement, touchedElement.dataset.tooltip);
  }

  function hideTooltip() {
    tooltipTrigger?.removeAttribute("aria-describedby");
    tooltipTrigger = undefined;
    touchTooltipElement = undefined;
    tooltip.value = undefined;
  }

  function showTooltip(trigger, value) {
    tooltipTrigger?.removeAttribute("aria-describedby");
    tooltipTrigger = trigger;
    trigger.setAttribute("aria-describedby", "tooltip");
    tooltip.value = deserializeTooltip(value);
  }

  function handleFocusIn(event) {
    const value = getDataTooltipElement(event.target)?.dataset.tooltip;

    if (!value || !event.target.matches(":focus-visible")) {
      return;
    }

    const rectangle = event.target.getBoundingClientRect();
    pointerPosition.value = { x: rectangle.left, y: rectangle.bottom };
    showTooltip(event.target, value);
  }

  function handleFocusOut(event) {
    if (event.target === tooltipTrigger) {
      hideTooltip();
    }
  }

  function dismissOnEscape(event) {
    if (event.key === "Escape" && tooltip.value) {
      hideTooltip();
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }

  watch(tooltip, async function repositionAfterContentChange() {
    await nextTick();
    positionTooltip();
  });
</script>

<template>
  <div v-show="tooltip !== undefined" id="tooltip-container" ref="container">
    <div id="tooltip" ref="tooltipElement" role="tooltip">
      <template v-if="typeof tooltip === 'string'">{{ tooltip }}</template>

      <template v-else-if="tooltip?.type === 'item' || tooltip?.type === 'rune-pouch'">
        <template v-for="line in itemLines" :key="line.key">
          <hr v-if="line.type === 'separator'" />
          <template v-else>
            <br v-if="line.breakBefore" />
            {{ line.value }}
          </template>
        </template>
      </template>

      <template v-else-if="tooltip?.type === 'skill-total'"
        >Total XP: {{ tooltip.experience.toLocaleString() }}</template
      >

      <template v-else-if="tooltip?.type === 'skill-individual'">
        Level: {{ tooltip.level.toLocaleString() }}
        <br />
        Total XP: {{ tooltip.experience.toLocaleString() }}
        <br />
        Until level: {{ tooltip.untilNext.toLocaleString() }}
        <StatBar
          :color="`hsl(${107 * tooltip.untilNextRatio}, 100%, 41%)`"
          bg-color="#222222"
          :ratio="tooltip.untilNextRatio"
        />
        Until max: {{ tooltip.untilMax.toLocaleString() }}
        <StatBar
          :color="`hsl(${107 * tooltip.untilMaxRatio}, 100%, 41%)`"
          bg-color="#222222"
          :ratio="tooltip.untilMaxRatio"
        />
      </template>

      <template v-else-if="tooltip?.type === 'item-price'">
        {{ tooltip.perPiecePrice.toLocaleString() }}gp × {{ tooltip.quantity.toLocaleString() }}
      </template>

      <template v-else-if="tooltip?.type === 'item-breakdown'">
        {{ tooltip.name }}
        <section v-for="owner in tooltip.owners" :key="owner.name" class="tooltip-item-owner">
          <hr />
          <strong class="tooltip-item-breakdown">
            <span>{{ owner.name === "@SHARED" ? "Shared" : owner.name }}:</span>
            <span>{{ owner.quantity.toLocaleString() }}</span>
          </strong>
          <div class="tooltip-item-breakdown">
            <template v-for="itemContainer in Member.itemContainerNames" :key="itemContainer">
              <template
                v-if="
                  (tooltip.filter === 'All' || tooltip.filter === itemContainer) &&
                  (owner.breakdown[itemContainer] ?? 0) !== 0
                "
              >
                <span>{{ itemContainer }}</span>
                <span>{{ owner.breakdown[itemContainer].toLocaleString() }}</span>
              </template>
            </template>
            <template v-if="tooltip.filter === 'All' || tooltip.filter === 'STASH units'">
              <template v-for="unit in owner.stashLocations" :key="unit.id">
                <span>{{ unit.name }} ({{ unit.tier }})</span>
                <span>{{ unit.quantity.toLocaleString() }}</span>
              </template>
            </template>
            <template v-if="tooltip.filter === 'All' || tooltip.filter === 'Cargo holds'">
              <template v-for="hold in owner.cargoHolds" :key="hold.id">
                <span>{{ hold.name }}</span>
                <span>{{ hold.quantity.toLocaleString() }}</span>
              </template>
            </template>
          </div>
        </section>
      </template>

      <template v-else-if="tooltip?.type === 'collection-log-stat'">
        <strong>{{ tooltip.name }}</strong>
        <dl class="tooltip-collection-log-stats">
          <template v-for="member in tooltip.memberQuantities" :key="member.name">
            <dt>
              <PlayerIcon :name="member.name" />
              <span>{{ member.name }}</span>
            </dt>
            <dd>{{ member.quantity }}</dd>
          </template>
        </dl>
      </template>

      <template v-else-if="tooltip?.type === 'collection-log-item'">
        {{ tooltip.name }}
        <template v-for="member in tooltip.memberQuantities" :key="member.name">
          <br />
          <PlayerIcon :name="member.name" />
          {{ member.name }}: {{ member.quantity }}
        </template>
      </template>

      <template v-else-if="tooltip?.type === 'local-time'">
        Local time for {{ tooltip.name }}
        <br />
        Timezone: {{ tooltip.timezone }}
      </template>
    </div>
  </div>
</template>
