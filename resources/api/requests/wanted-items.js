import * as z from "zod/v4";
import { request } from "../request";

export const MAX_WANTED_QUANTITY = 2_147_483_647;

const goalSchema = z.object({
  item_id: z.uint32().positive(),
  target_quantity: z.int().min(1).max(MAX_WANTED_QUANTITY),
  category_id: z.int().positive().optional(),
  priority: z.uint32().positive().optional(),
});
const snapshotSchema = z.object({
  goals: z.array(goalSchema),
  categories: z.array(
    z.object({
      id: z.int().positive(),
      name: z.string(),
      parent_id: z.int().positive().nullable(),
      position: z.uint32().positive(),
    }),
  ),
});
const categoryChangeSchema = snapshotSchema.extend({
  category_id: z.int().positive().optional(),
  error: z.string().optional(),
});
const savedGoalSchema = snapshotSchema.extend(goalSchema.shape);
const conflictSchema = savedGoalSchema.extend({
  target_quantity: goalSchema.shape.target_quantity.nullable(),
  error: z.string().optional(),
});

export class WantedItemConflict extends Error {
  constructor(current) {
    super("The wanted item changed since it was opened.");
    this.current = current;
  }
}

async function checkWriteResponse(response, message) {
  if (response.status === 409) {
    throw new WantedItemConflict(conflictSchema.parse(await response.json()));
  }

  if (!response.ok) {
    throw new Error(message, { cause: response });
  }
}

export async function fetchWantedItems({ baseURL, credentials }) {
  const response = await request(`${baseURL}/group/${credentials.name}/wanted-items`, {
    headers: { Authorization: credentials.token },
  });

  if (!response.ok) {
    throw new Error("Could not load wanted items.", { cause: response });
  }

  return snapshotSchema.parse(await response.json());
}

export async function saveWantedItem({ baseURL, credentials, goal }) {
  const response = await request(`${baseURL}/group/${credentials.name}/wanted-items`, {
    method: "PUT",
    headers: { Authorization: credentials.token, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(goal),
  });

  await checkWriteResponse(response, "Could not save wanted item.");

  return savedGoalSchema.parse(await response.json());
}

export async function removeWantedItem({ baseURL, credentials, itemId, expectedQuantity }) {
  const response = await request(`${baseURL}/group/${credentials.name}/wanted-items/${itemId}`, {
    method: "DELETE",
    headers: { Authorization: credentials.token, "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ expected_quantity: expectedQuantity, exact_item_id: true }),
  });

  await checkWriteResponse(response, "Could not remove wanted item.");
}

async function changeWantedCategories({ baseURL, credentials, method, path, changes }) {
  const response = await request(`${baseURL}/group/${credentials.name}/wanted-items/categories${path}`, {
    method,
    headers: { Authorization: credentials.token, "Content-Type": "application/json", Accept: "application/json" },
    ...(changes === undefined ? {} : { body: JSON.stringify(changes) }),
  });

  if (!response.ok && response.status !== 409) {
    throw new Error("Could not change wanted groups.", { cause: response });
  }

  return categoryChangeSchema.parse(await response.json());
}

export function saveWantedCategory({ baseURL, credentials, categoryId, changes }) {
  return changeWantedCategories({
    baseURL,
    credentials,
    method: categoryId === null ? "POST" : "PATCH",
    path: categoryId === null ? "" : `/${categoryId}`,
    changes,
  });
}

export function removeWantedCategory({ baseURL, credentials, categoryId }) {
  return changeWantedCategories({ baseURL, credentials, method: "DELETE", path: `/${categoryId}` });
}

export function reorderWanted({ baseURL, credentials, order, expectedOrder, scope }) {
  return changeWantedCategories({
    baseURL,
    credentials,
    method: "PATCH",
    path: "/order",
    changes: { order, expected_order: expectedOrder, ...scope },
  });
}
