import * as z from "zod/v4";
import { dateSchema } from "./shared";

const storageLogSchema = z.object({
  entries: z.array(
    z.object({
      id: z.number().int().positive(),
      recorded_at: dateSchema,
      synced_by: z.string(),
      changes: z.array(
        z.object({
          item_id: z.number().int().positive(),
          quantity: z.number().int(),
        }),
      ),
    }),
  ),
  older_cursor: z.number().int().positive().nullable(),
});

export async function fetchStorageLog({ baseURL, credentials, before, after, signal }) {
  const parameters = new URLSearchParams();

  if (before) {
    parameters.set("before", before);
  }

  if (after) {
    parameters.set("after", after);
  }

  const query = parameters.size ? `?${parameters}` : "";
  const response = await fetch(`${baseURL}/group/${credentials.name}/storage-log${query}`, {
    headers: { Authorization: credentials.token },
    signal,
  });

  if (!response.ok) {
    throw new Error("Could not load the group storage log.");
  }

  return storageLogSchema.parse(await response.json());
}
