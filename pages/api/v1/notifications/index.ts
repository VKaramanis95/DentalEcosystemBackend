import "@/composition/wiring";
import { listNotifications } from "@/modules/notifications";
import { currentUserId } from "@/composition/current-user";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/notifications – the signed-in user's notifications, newest first. */
export default apiRoute({ GET: listNotifications(currentUserId) });
