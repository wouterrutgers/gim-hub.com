import { computed } from "vue";
import { useLocalStorage } from "../../composables/local-storage";
import { useApiStore } from "../../stores/api";

export const wrappedHelm = "/item-icons/26156.webp";

export function useWrappedInvitation() {
  const apiStore = useApiStore();
  const [seenLiveYear, setSeenLiveYear] = useLocalStorage({ key: "wrapped-seen-year", validator: Number });
  const [seenDemoYear, setSeenDemoYear] = useLocalStorage({ key: "wrapped-demo-seen-year", validator: Number });

  const seenYear = computed(function getSeenYear() {
    return apiStore.isDemo ? seenDemoYear.value : seenLiveYear.value;
  });

  function dismissInvitation(year) {
    const setInvitationYear = apiStore.isDemo ? setSeenDemoYear : setSeenLiveYear;
    setInvitationYear(year);
  }

  return { seenYear, dismissInvitation };
}
