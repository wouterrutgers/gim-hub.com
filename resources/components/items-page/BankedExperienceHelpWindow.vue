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
          Selecting a player shows the level they could reach.
        </li>
        <li>
          <strong>Pick a method.</strong> If a material has several methods, leave it on <strong>Automatic</strong> or
          choose one from its menu. Some skills have extra settings, like which altar to use.
        </li>
        <li>
          <strong>Check your materials.</strong> The <strong>ready</strong> count shows how many items you can use or
          make with that method. Open <strong>Materials and locations</strong> to see where items are stored, what's
          missing, and what other methods already use. Select <strong>Exclude item</strong> to save supplies for later.
        </li>
      </ol>
      <p class="banked-help-note">
        Each skill is estimated separately, so supplies can appear in several plans. Group estimates combine supplies
        and assume the required levels. All estimates assume access to quests, locations, and tools.
      </p>
    </div>
  </section>
</template>
