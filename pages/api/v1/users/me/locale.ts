import "@/composition/wiring";
import { updateMyLocale } from "@/modules/identity";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/users/me/locale – method → controller. */
export default apiRoute({ PUT: updateMyLocale });
