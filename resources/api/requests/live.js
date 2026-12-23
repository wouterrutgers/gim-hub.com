import * as z from "zod/v4";
import { request } from "../request";

const ticketSchema = z.object({ url: z.string().min(1), ticket: z.string().min(1) });

export async function requestLiveTicket({ baseURL, credentials, member, signal }) {
  const response = await request(`${baseURL}/group/${credentials.name}/live/${member}/watch`, {
    method: "POST",
    headers: { Authorization: credentials.token },
    signal,
  });

  if (!response.ok) {
    throw new Error("Unable to request a live view", { cause: response });
  }

  return ticketSchema.parse(await response.json());
}
