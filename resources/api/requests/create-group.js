import * as z from "zod/v4";
import { request } from "../request";

const credentialsSchema = z.object({
  name: z.string(),
  token: z.string(),
});

export async function fetchCreateGroup(groupName, memberNames) {
  const url = `${__API_URL__}/create-group`;
  const response = await request(url, {
    body: JSON.stringify({
      name: groupName,
      member_names: memberNames,
    }),
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    method: "POST",
  });

  if (!response.ok) {
    throw new Error("Could not create your group. Please try again.", { cause: response });
  }

  return credentialsSchema.parseAsync(await response.json());
}
