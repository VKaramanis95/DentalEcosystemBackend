import "@/composition/wiring";
import { markAllNotificationsRead } from "@/modules/notifications";
import { currentUserId } from "@/composition/current-user";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/notifications/read-all – marks every notification of the user read. */
export default apiRoute({ POST: markAllNotificationsRead(currentUserId) });
