import "@/composition/wiring";
import { jobsRoute } from "@/composition/jobs/jobs.controller";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/jobs/review-invites – the review-invites job (Bearer CRON_SECRET). */
const handler = jobsRoute(["review-invites"]);
export default apiRoute({ GET: handler, POST: handler });
