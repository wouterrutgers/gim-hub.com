// @vitest-environment jsdom

import { setActivePinia } from "pinia";
import { createMemoryHistory } from "vue-router";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { createTestPinia } from "./vue-test-helpers";
import { createApplicationRouter } from "../../router";
import { useApiStore } from "../../stores/api";

function createTestRouter() {
  return createApplicationRouter(createMemoryHistory());
}

function storeCredentials() {
  localStorage.setItem("groupName", "Group name");
  localStorage.setItem("groupToken", "group-token");
}

describe("router", function describeRouter() {
  beforeEach(function setup() {
    setActivePinia(createTestPinia());
  });

  it("opens the demo and restores its current view on reload even with a saved group", async function testDemoRoute() {
    storeCredentials();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response()));
    const router = createTestRouter();

    await router.push("/demo");

    expect(useApiStore().isDemo).toBe(true);
    expect(router.currentRoute.value.path).toBe("/group/items");
    await router.push("/group/items?view=wanted");

    setActivePinia(createTestPinia());
    const restored = createTestRouter();
    await restored.push(router.currentRoute.value.fullPath);

    expect(restored.currentRoute.value.fullPath).toBe("/group/items?view=wanted");
    expect(useApiStore().credentials.name).toBe("Demo Group");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("disconnects the demo and keeps the saved group available after logout", async function testDemoLogout() {
    storeCredentials();
    const apiStore = useApiStore();
    const router = createTestRouter();
    await router.push("/demo");

    await router.push("/logout");

    expect(apiStore.client).toBeUndefined();
    expect(apiStore.isDemo).toBe(false);
    expect(router.currentRoute.value.path).toBe("/");

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response()));
    setActivePinia(createTestPinia());
    await createTestRouter().push("/group/items");

    expect(useApiStore().credentials.name).toBe("Group name");
  });

  it("restores the live group after switching out of the demo", async function testSessionRestore() {
    storeCredentials();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response()));
    await createTestRouter().push("/demo");
    await useApiStore().logInLive();

    setActivePinia(createTestPinia());
    const router = createTestRouter();
    await router.push("/group/history");

    expect(useApiStore().credentials.name).toBe("Group name");
    expect(router.currentRoute.value.path).toBe("/group/history");
  });

  it("returns home and clears credentials when the server rejects them", async function testFailedSessionRestore() {
    storeCredentials();
    const apiStore = useApiStore();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
    const router = createTestRouter();

    await router.push("/group/history");

    expect(localStorage.getItem("groupName")).toBeNull();
    expect(localStorage.getItem("groupToken")).toBeNull();
    expect(apiStore.client).toBeUndefined();
    expect(router.currentRoute.value.path).toBe("/");
  });

  it("redirects stored sessions away from the login page", async function testLoginRedirect() {
    storeCredentials();
    const apiStore = useApiStore();
    vi.spyOn(apiStore, "logInLive").mockImplementation(async function logInLive() {
      apiStore.client = {};
    });
    const router = createTestRouter();

    await router.push("/login");

    expect(router.currentRoute.value.path).toBe("/group/items");
  });
});
