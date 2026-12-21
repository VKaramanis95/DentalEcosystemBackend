import type { RouteHandler } from "@/platform/middleware/api-handler";
import { sendData } from "@/platform/middleware/api-handler";

/** GET /api/v1/health – liveness check for load balancers and monitoring. No auth, no database. */
export const getHealth: RouteHandler = async (_req, res) => {
  sendData(res, 200, { status: "ok" });
};
