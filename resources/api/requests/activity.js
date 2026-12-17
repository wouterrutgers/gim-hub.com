import * as z from "zod/v4";
import { request } from "../request";

const activitySchema = z.object({
  id: z.number().int().positive(),
  member_id: z.number().int().positive(),
  revision: z.number().int().positive(),
  type: z.enum(["xp", "level", "boss", "quest", "diary", "loot", "collection"]),
  started_at: z.number().int().positive(),
  occurred_at: z.number().int().positive(),
  is_weekly: z.boolean(),
  data: z.record(z.string(), z.unknown()),
});
const responseSchema = z.object({
  entries: z.array(activitySchema),
  older_cursor: z.string().nullable().optional(),
  from_time: z.string(),
});
const playerResponseSchema = z.object({
  periods: z.array(
    z.object({
      key: z.string(),
      kind: z.enum(["day", "week"]),
      started_at: z.number().int(),
      ended_at: z.number().int(),
      entries: z.array(activitySchema),
    }),
  ),
  older_cursor: z.string().nullable().optional(),
  from_time: z.string(),
});

export async function fetchPlayerActivity({ baseURL, credentials, memberIdentifier, timezone, fromTime, cursor }) {
  const parameters = new URLSearchParams({ timezone });

  if (fromTime) {
    parameters.set("from_time", fromTime);
  }

  if (cursor) {
    parameters.set("cursor", cursor);
  }

  const response = await fetch(
    `${baseURL}/group/${credentials.name}/activity/player/${memberIdentifier}?${parameters}`,
    {
      headers: { Authorization: credentials.token },
    },
  );

  if (!response.ok) {
    throw new Error("Could not load player activity.");
  }

  return playerResponseSchema.parse(await response.json());
}

export async function fetchActivity({ baseURL, credentials, fromTime, cursor }) {
  const parameters = new URLSearchParams();

  if (fromTime) {
    parameters.set("from_time", fromTime);
  }

  if (cursor) {
    parameters.set("cursor", cursor);
  }

  const response = await fetch(`${baseURL}/group/${credentials.name}/activity?${parameters}`, {
    headers: { Authorization: credentials.token },
  });

  if (!response.ok) {
    throw new Error("Could not load group activity.");
  }

  return responseSchema.parse(await response.json());
}

const recapStatus = z.object({ ended_at: z.int(), seen: z.boolean(), dismissed: z.boolean() });
const skillSnapshot = z.array(z.uint32()).length(24);
const recapResponse = z.object({
  recap: z
    .union([
      recapStatus.extend({
        started_at: z.int(),
        entries: z.array(activitySchema),
        skills: z.array(z.object({ member_id: z.int(), before: skillSnapshot, after: skillSnapshot })),
      }),
      recapStatus.strict(),
    ])
    .nullable(),
});

export async function updateActivityVisit({ baseURL, credentials, memberId, endedAt, action }) {
  const response = await request(`${baseURL}/group/${credentials.name}/members/${memberId}/activity-visit`, {
    method: action ? "PATCH" : "POST",
    headers: { Authorization: credentials.token, "Content-Type": "application/json" },
    body: JSON.stringify({ ended_at: endedAt, action }),
  });

  if (!response.ok) {
    throw new Error("Could not update your activity recap.", { cause: response });
  }

  return recapResponse.parse(await response.json()).recap;
}
