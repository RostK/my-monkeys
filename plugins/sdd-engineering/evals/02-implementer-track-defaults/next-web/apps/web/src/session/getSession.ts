import { cookies } from "next/headers";
import { z } from "zod";

const Session = z.object({ userId: z.string(), displayName: z.string().nullable() });
export type Session = z.infer<typeof Session>;

/** The visitor's session from the signed session cookie, or null when signed out. */
export async function getSession(): Promise<Session | null> {
  const raw = (await cookies()).get("session")?.value;
  if (!raw) return null;
  const parsed = Session.safeParse(JSON.parse(Buffer.from(raw, "base64url").toString("utf8")));
  return parsed.success ? parsed.data : null;
}
