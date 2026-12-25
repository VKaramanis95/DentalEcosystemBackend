import type { NextApiRequest } from "next";
import { requireAuth } from "@/modules/identity";

/** The signed-in user's id (401 otherwise), for modules that do not depend on identity (notifications). */
export async function currentUserId(req: NextApiRequest): Promise<string> {
  return (await requireAuth(req)).user.id;
}
