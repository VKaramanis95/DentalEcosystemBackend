import "@/composition/wiring";
import { markNotificationRead } from "@/modules/notifications";
import { currentUserId } from "@/composition/current-user";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/notifications/{id}/read – marks one of the user's notifications read. */
export default apiRoute({ POST: markNotificationRead(currentUserId) });
