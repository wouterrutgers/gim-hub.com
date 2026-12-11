<script setup>
  const emit = defineEmits(["close"]);
</script>

<template>
  <section
    class="items-page-tutorial-window banked-help-window rsborder rsbackground"
    role="dialog"
    aria-modal="true"
    aria-labelledby="banked-experience-help-title"
  >
    <div class="items-page-tutorial-window-header">
      <h2 id="banked-experience-help-title">Banked XP help</h2>
      <button type="button" class="dialog-close" aria-label="Close help" @click="emit('close')" />
    </div>
    <div class="items-page-tutorial-window-body banked-help-body" tabindex="0">
      <p>Banked XP estimates how much experience you could earn with the supplies you already have.</p>
      <ol class="banked-help-instructions">
        <li>
          <strong>Choose supplies and a skill.</strong> Under <strong>Supplies</strong>, pick the group or a player.
          Group supplies let you compare the XP and level each member could reach. Selecting a player uses their own
          supplies.
        </li>
        <li>
          <strong>Pick a method.</strong> If a material has several methods, leave it on <strong>Automatic</strong> or
          choose one from its menu. Some skills have extra settings, like which altar to use.
        </li>
        <li>
          <strong>Check your materials.</strong> The <strong>ready</strong> count shows how many items you can use or
          make with that method. Open <strong>Materials and locations</strong> to see where items are stored, what's
          missing, and what other methods already use. Clear an item's checkbox to skip its methods. Other selected
          methods can still use it as an ingredient.
        </li>
      </ol>
      <p class="banked-help-note">
        Each skill is estimated separately, so supplies can appear in several plans. The group total and materials show
        the player who can gain the most XP in that skill. Ties use player name order. Member projections use outfit
        pieces found in each player’s synced storage or equipment. With
        <strong>Respect level requirements</strong> enabled, only methods unlocked at the player’s starting levels
        count. All estimates assume access to quests, locations, and tools.
      </p>
    </div>
  </section>
</template>
