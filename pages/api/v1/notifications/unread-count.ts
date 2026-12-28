import "@/composition/wiring";
import { unreadNotificationCount } from "@/modules/notifications";
import { currentUserId } from "@/composition/current-user";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/notifications/unread-count – for the bell. */
export default apiRoute({ GET: unreadNotificationCount(currentUserId) });
