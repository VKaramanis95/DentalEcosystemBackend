import "@/composition/wiring";
import { checkUsername } from "@/modules/identity";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/usernames/check – is a username allowed and free (registration form, public). */
export default apiRoute({ POST: checkUsername });
