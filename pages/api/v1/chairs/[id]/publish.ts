import "@/composition/wiring";
import { publishChair } from "@/modules/rent-a-chair";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/chairs/{id}/publish – method → controller. */
export default apiRoute({ POST: publishChair });
