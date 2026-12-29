import "@/composition/wiring";
import { jobsRoute } from "@/composition/jobs/jobs.controller";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/jobs/reminders – the reminders job (Bearer CRON_SECRET). */
const handler = jobsRoute(["reminders"]);
export default apiRoute({ GET: handler, POST: handler });
