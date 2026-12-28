import "@/composition/wiring";
import { unpublishChair } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/chairs/{id}/unpublish – method → controller. */
export default apiRoute({ POST: unpublishChair });
