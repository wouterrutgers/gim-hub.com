<script setup>
  import { computed, ref } from "vue";
  import PlayerIcon from "../player-icon/PlayerIcon.vue";

  const props = defineProps({
    member: { type: String, required: true },
    onConfirm: { type: Function, required: true },
  });
  const emit = defineEmits(["close"]);

  const input = ref();

  const inputMatchesMember = computed(function inputMatchesMember() {
    return input.value?.trim() === props.member;
  });

  function confirm() {
    if (!inputMatchesMember.value) {
      return;
    }

    props.onConfirm();
    emit("close");
  }
</script>

<template>
  <div
    id="group-settings-remove-confirmation"
    class="rsbackground rsborder"
    role="dialog"
    aria-modal="true"
    aria-labelledby="remove-player-title"
    aria-describedby="remove-player-warning"
  >
    <h2 id="remove-player-title"><PlayerIcon :name="props.member" aria-hidden="true" /> Delete {{ props.member }}?</h2>
    <p id="remove-player-warning">This permanently deletes all data for this player. You can’t undo this.</p>
    <label>
      <span>Type <strong>{{ props.member }}</strong> to confirm.</span>
      <input v-model="input" autocomplete="off" autocapitalize="off" spellcheck="false" />
    </label>
    <footer>
      <button type="button" class="men-button" @click="emit('close')">Cancel</button>
      <button
        type="button"
        :disabled="!inputMatchesMember"
        class="group-settings-member-remove men-button"
        @click="confirm"
      >
        Delete player
      </button>
    </footer>
  </div>
</template>
