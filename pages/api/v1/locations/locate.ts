import "@/composition/wiring";
import { locateAddress } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/locations/locate – find a typed address on the map before saving it. */
export default apiRoute({ POST: locateAddress });
