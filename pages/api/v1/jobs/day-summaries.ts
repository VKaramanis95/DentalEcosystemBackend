import "@/composition/wiring";
import { jobsRoute } from "@/composition/jobs/jobs.controller";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/jobs/day-summaries – the day-summaries job (Bearer CRON_SECRET). */
const handler = jobsRoute(["day-summaries"]);
export default apiRoute({ GET: handler, POST: handler });
