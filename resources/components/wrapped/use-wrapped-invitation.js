import { computed } from "vue";
import { useLocalStorage } from "../../composables/local-storage";
import { useApiStore } from "../../stores/api";

export const wrappedHelm = "/item-icons/26156.webp";

export function useWrappedInvitation() {
  const apiStore = useApiStore();
  const year = new Date().getUTCFullYear();
  const [seenYear, setSeenYear] = useLocalStorage({ key: "wrapped-seen-year", validator: Number });
  const [seenDemoYear, setSeenDemoYear] = useLocalStorage({ key: "wrapped-demo-seen-year", validator: Number });

  const showInvitation = computed(function hasUnseenInvitation() {
    return (apiStore.isDemo ? seenDemoYear.value : seenYear.value) !== year;
  });

  function dismissInvitation() {
    const setInvitationYear = apiStore.isDemo ? setSeenDemoYear : setSeenYear;
    setInvitationYear(year);
  }

  return { year, showInvitation, dismissInvitation };
}
