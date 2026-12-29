import "@/composition/wiring";
import { jobsRoute } from "@/composition/jobs/jobs.controller";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/jobs/run – all scheduled jobs, in order (Bearer CRON_SECRET). */
const handler = jobsRoute();
export default apiRoute({ GET: handler, POST: handler });
