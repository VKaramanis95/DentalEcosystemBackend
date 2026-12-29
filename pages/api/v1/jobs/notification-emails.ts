import "@/composition/wiring";
import { jobsRoute } from "@/composition/jobs/jobs.controller";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/jobs/notification-emails – the notification-emails job (Bearer CRON_SECRET). */
const handler = jobsRoute(["notification-emails"]);
export default apiRoute({ GET: handler, POST: handler });
