<script setup>
  import { computed, onBeforeUnmount, ref } from "vue";
  import { useApiStore } from "../../stores/api";
  import { useGroupStore } from "../../stores/group";
  import AppLink from "../app-link/AppLink.vue";
  import CachedImage from "../cached-image/CachedImage.vue";
  import "./setup-instructions.css";

  const apiStore = useApiStore();
  const groupStore = useGroupStore();

  const tokenVisible = ref(false);
  const copyStatus = ref("");
  let copyStatusTimer;

  const syncedMemberCount = computed(function countSyncedMembers() {
    return [...groupStore.memberStates].filter(function hasSynced([name, state]) {
      return name !== "@SHARED" && state.lastOnlineAt;
    }).length;
  });

  function copyWithSelection(value) {
    const focusedElement = document.activeElement;
    const field = document.createElement("textarea");
    field.value = value;
    field.readOnly = true;
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.append(field);
    field.select();

    try {
      if (!document.execCommand("copy")) {
        throw new Error("Copy failed");
      }
    } finally {
      field.remove();
      focusedElement?.focus({ preventScroll: true });
    }
  }

  async function copyCredential(key) {
    window.clearTimeout(copyStatusTimer);

    try {
      const value = credentials.value[key];

      if (navigator.clipboard) {
        await navigator.clipboard.writeText(value);
      } else {
        copyWithSelection(value);
      }

      copyStatus.value = key === "token" ? "Group token copied." : "Group name copied.";
    } catch {
      copyStatus.value = "Could not copy. Select the value to copy it manually.";
    }

    copyStatusTimer = window.setTimeout(function clearCopyStatus() {
      copyStatus.value = "";
    }, 4000);
  }

  onBeforeUnmount(function clearCopyTimer() {
    window.clearTimeout(copyStatusTimer);
  });

  const credentials = computed(function getCredentials() {
    return apiStore.isDemo ? undefined : apiStore.credentials;
  });
</script>

<template>
  <div id="setup-instructions-container">
    <div id="setup-instructions" class="rsbackground rsborder">
      <div v-if="credentials" class="setup-block">
        <h2>Your group credentials</h2>
        <p>Share these only with your group. Your token cannot be recovered, so save it somewhere safe.</p>
        <div class="setup-block">
          <h4>Group name</h4>
          <div class="setup-credential-row">
            <div class="setup-credential rsborder-tiny rsbackground">{{ credentials.name }}</div>
            <button type="button" class="men-button small" aria-label="Copy group name" @click="copyCredential('name')">
              Copy
            </button>
          </div>
        </div>

        <div class="setup-block">
          <h4>Group token</h4>
          <div class="setup-credential-row">
            <div class="setup-credential rsborder-tiny rsbackground">
              <span v-if="tokenVisible">{{ credentials.token }}</span>
              <span v-else class="setup-token-hidden">Token hidden</span>
            </div>
            <button type="button" class="men-button small" @click="tokenVisible = !tokenVisible">
              {{ tokenVisible ? "Hide token" : "Show token" }}
            </button>
            <button
              type="button"
              class="men-button small"
              aria-label="Copy group token"
              @click="copyCredential('token')"
            >
              Copy
            </button>
          </div>
          <p class="setup-copy-status" role="status">{{ copyStatus }}</p>
        </div>
      </div>

      <div v-else class="setup-block">
        <h2>Set up your group</h2>
        <p v-if="apiStore.isDemo">
          You’re exploring a demo with sample players. Connect your own group to sync with RuneLite.
        </p>
        <p>
          <RouterLink to="/create-group" class="orange-link">Create a group</RouterLink> to get your group name and
          token, or <RouterLink to="/login" class="orange-link">sign in</RouterLink> with the credentials shared by your
          teammates.
        </p>
      </div>

      <div class="setup-block">
        <h2>Install the plugin</h2>
        <p>
          Each member needs the GIM hub plugin to share their progress. Open the Plugin Hub in RuneLite and search for
          <span class="emphasize">GIM hub</span>.
        </p>
      </div>

      <div id="setup-config">
        <p>
          Enter your group name and token in the plugin's group configuration. Log in to OSRS and your group will appear
          here.
        </p>
        <CachedImage alt="GIM Hub Runelite plugin screenshot" src="/images/plugin-screenshot.png" />
      </div>

      <div v-if="credentials" id="setup-go-to-group">
        <p v-if="groupStore.loaded" class="setup-connection-status" role="status">
          {{
            syncedMemberCount
              ? `${syncedMemberCount} ${syncedMemberCount === 1 ? "member has" : "members have"} synced with GIM hub.`
              : "Waiting for the first player to sync. Log in to OSRS with the plugin enabled."
          }}
        </p>
        <AppLink href="/group" class="button-primary">Go to your group</AppLink>
      </div>
    </div>
  </div>
</template>
