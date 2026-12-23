import { fetchGameData } from "./game-data";
import { fetchActivity, fetchPlayerActivity } from "./requests/activity";
import { fetchGroupCollectionLogs } from "./requests/collection-log";
import { fetchGroupData } from "./requests/group-data";
import { requestLiveTicket } from "./requests/live";
import { fetchMemberHiscores } from "./requests/hiscores";
import {
  addGroupMember,
  deleteGroupMember,
  renameGroupMember,
  reorderGroupMembers,
  updateMemberColor,
} from "./requests/group-members";
import { fetchSkillData } from "./requests/skill-data";
import { fetchStorageLog } from "./requests/storage-log";
import {
  fetchWantedItems,
  removeWantedItem,
  saveWantedCategory,
  removeWantedCategory,
  reorderWanted,
  saveWantedItem,
} from "./requests/wanted-items";

export default class LiveClient {
  baseURL = __API_URL__;

  constructor(credentials) {
    this.credentials = credentials;
  }

  fetchGameData() {
    return fetchGameData(this.baseURL);
  }

  fetchActivity(options) {
    return fetchActivity({ baseURL: this.baseURL, credentials: this.credentials, ...options });
  }

  fetchPlayerActivity(options) {
    return fetchPlayerActivity({ baseURL: this.baseURL, credentials: this.credentials, ...options });
  }

  fetchGroupData(fromTime) {
    return fetchGroupData({ baseURL: this.baseURL, credentials: this.credentials, fromTime });
  }

  requestLiveTicket(member, signal) {
    return requestLiveTicket({ baseURL: this.baseURL, credentials: this.credentials, member, signal });
  }

  fetchStorageLog(options) {
    return fetchStorageLog({ baseURL: this.baseURL, credentials: this.credentials, ...options });
  }

  fetchWantedItems() {
    return fetchWantedItems({ baseURL: this.baseURL, credentials: this.credentials });
  }

  saveWantedItem(goal) {
    return saveWantedItem({ baseURL: this.baseURL, credentials: this.credentials, goal });
  }

  removeWantedItem(itemId, expectedQuantity) {
    return removeWantedItem({ baseURL: this.baseURL, credentials: this.credentials, itemId, expectedQuantity });
  }

  saveWantedCategory(categoryId, changes) {
    return saveWantedCategory({ baseURL: this.baseURL, credentials: this.credentials, categoryId, changes });
  }

  removeWantedCategory(categoryId) {
    return removeWantedCategory({ baseURL: this.baseURL, credentials: this.credentials, categoryId });
  }

  reorderWanted(order, expectedOrder, scope) {
    return reorderWanted({ baseURL: this.baseURL, credentials: this.credentials, order, expectedOrder, scope });
  }

  fetchSkillData(range) {
    return fetchSkillData({ baseURL: this.baseURL, credentials: this.credentials, ...range });
  }

  addGroupMember(member) {
    return addGroupMember({ baseURL: this.baseURL, credentials: this.credentials, member });
  }

  renameGroupMember({ oldName, newName }) {
    return renameGroupMember({ baseURL: this.baseURL, credentials: this.credentials, oldName, newName });
  }

  reorderGroupMembers(memberNames) {
    return reorderGroupMembers({ baseURL: this.baseURL, credentials: this.credentials, memberNames });
  }

  deleteGroupMember(member) {
    return deleteGroupMember({ baseURL: this.baseURL, credentials: this.credentials, member });
  }

  fetchGroupCollectionLogs() {
    return fetchGroupCollectionLogs({ baseURL: this.baseURL, credentials: this.credentials });
  }

  fetchMemberHiscores(memberName) {
    return fetchMemberHiscores({ baseURL: this.baseURL, credentials: this.credentials, memberName });
  }

  updateMemberColor({ memberName, colorHueDegrees }) {
    return updateMemberColor({
      baseURL: this.baseURL,
      credentials: this.credentials,
      memberName,
      colorHueDegrees,
    });
  }
}

export async function authenticateGroup({ name, token }) {
  return fetch(`${__API_URL__}/group/${name}/am-i-logged-in`, {
    headers: { Authorization: token },
  });
}
