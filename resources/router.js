import { createRouter, createWebHistory, START_LOCATION } from "vue-router";
import pageTitles from "./page-titles.json";
import { useApiStore } from "./stores/api";
import LoadingScreen from "./components/loading-screen/LoadingScreen.vue";

const preloadErrors = new WeakSet();
window.addEventListener("vite:preloadError", function rememberPreloadError(event) {
  if (event.payload instanceof Error) {
    preloadErrors.add(event.payload);
  }
});

async function openDemo() {
  await useApiStore().logInDemo();

  return "/group/items";
}

async function openWrappedDemo() {
  await useApiStore().logInDemo();

  return "/group/wrapped";
}

function logOut() {
  const apiStore = useApiStore();

  if (apiStore.isDemo) {
    apiStore.disconnect();
  } else {
    apiStore.logOut();
  }

  return "/";
}

const routes = [
  {
    path: "/",
    component: function loadHomepage() {
      return import("./components/homepage/Homepage.vue");
    },
    meta: { layout: "unauthed" },
  },
  {
    path: "/demo",
    component: LoadingScreen,
    beforeEnter: openDemo,
  },
  {
    path: "/demo/wrapped",
    component: LoadingScreen,
    beforeEnter: openWrappedDemo,
  },
  {
    path: "/create-group",
    component: function loadCreateGroupPage() {
      return import("./components/create-group-page/CreateGroupPage.vue");
    },
    meta: { layout: "unauthed" },
  },
  {
    path: "/setup-instructions",
    component: function loadSetupInstructions() {
      return import("./components/setup-instructions/SetupInstructions.vue");
    },
    meta: { layout: "unauthed" },
  },
  {
    path: "/changelog",
    component: function loadChangelogRoute() {
      return import("./components/changelog-page/ChangelogRoute.vue");
    },
  },
  {
    path: "/login",
    component: function loadLoginPage() {
      return import("./components/login-page/LoginPage.vue");
    },
    meta: { layout: "unauthed" },
  },
  {
    path: "/logout",
    component: LoadingScreen,
    beforeEnter: logOut,
  },
  { path: "/group", redirect: "/group/items" },
  {
    path: "/group/wrapped",
    component: function loadWrappedPage() {
      return import("./components/wrapped/WrappedPage.vue");
    },
    meta: { layout: "wrapped" },
  },
  {
    path: "/group/setup-instructions",
    component: function loadAuthenticatedSetupInstructions() {
      return import("./components/setup-instructions/SetupInstructions.vue");
    },
    meta: { layout: "authed", showPanels: true },
  },
  {
    path: "/group/items",
    component: function loadItemsPage() {
      return import("./components/items-page/ItemsPage.vue");
    },
    meta: { layout: "authed", showPanels: true },
  },
  {
    path: "/group/map",
    component: function loadMapPage() {
      return import("./components/canvas-map/MapPage.vue");
    },
    meta: { layout: "authed", showPanels: true },
  },
  {
    path: "/group/history",
    component: function loadHistoryPage() {
      return import("./components/history-page/HistoryPage.vue");
    },
    meta: { layout: "authed", showPanels: true },
  },
  {
    path: "/group/activity",
    component: function loadActivityPage() {
      return import("./components/player-activity/ActivityPage.vue");
    },
    meta: { layout: "authed" },
  },
  {
    path: "/group/panels",
    component: function loadPanelsPage() {
      return import("./components/panels-page/PanelsPage.vue");
    },
    meta: { layout: "authed" },
  },
  {
    path: "/group/settings",
    component: function loadSettingsPage() {
      return import("./components/settings/SettingsPage.vue");
    },
    meta: { layout: "authed", showPanels: true },
  },
  { path: "/:pathMatch(.*)*", redirect: "/" },
];

async function restoreStoredSession(apiStore) {
  if (!apiStore.hasStoredCredentials) {
    return false;
  }

  try {
    await apiStore.logInLive();

    return true;
  } catch (error) {
    if (error.cause?.status === 401) {
      apiStore.logOut();
    }

    return false;
  }
}

async function prepareRoute(to) {
  const apiStore = useApiStore();

  if (apiStore.isDemo && !apiStore.client && !to.path.startsWith("/demo")) {
    await apiStore.logInDemo();
  }

  if (to.path.startsWith("/group") && !apiStore.client) {
    if (!(await restoreStoredSession(apiStore))) {
      return "/";
    }
  }

  if (to.path === "/login" && to.query.addGroup !== "true" && !apiStore.client && apiStore.hasStoredCredentials) {
    if (await restoreStoredSession(apiStore)) {
      return "/group/items";
    }
  }

  if (to.path === "/changelog") {
    if (!apiStore.client && apiStore.hasStoredCredentials) {
      await restoreStoredSession(apiStore);
    }

    to.meta.layout = apiStore.client ? "authed" : "unauthed";
    to.meta.showPanels = true;
  }
}

export function createApplicationRouter(history = createWebHistory()) {
  const router = createRouter({ history, routes });
  router.beforeEach(prepareRoute);
  router.afterEach(function updatePageTitle(to, from, failure) {
    if (!failure) {
      document.title = pageTitles[to.matched.at(-1)?.path] ?? "GIM hub";
    }
  });
  router.onError(function recoverNavigation(error, to, from) {
    if (from !== START_LOCATION && preloadErrors.has(error)) {
      window.location.assign(window.location.origin + (to.redirectedFrom ?? to).fullPath);

      return;
    }

    console.error(error);
  });

  return router;
}

export default createApplicationRouter();
