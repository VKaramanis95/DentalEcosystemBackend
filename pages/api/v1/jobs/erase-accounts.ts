import "@/composition/wiring";
import { jobsRoute } from "@/composition/jobs/jobs.controller";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/jobs/erase-accounts – the erase-accounts job (Bearer CRON_SECRET). */
const handler = jobsRoute(["erase-accounts"]);
export default apiRoute({ GET: handler, POST: handler });
