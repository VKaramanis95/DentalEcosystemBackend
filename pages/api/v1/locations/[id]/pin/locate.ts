import "@/composition/wiring";
import { locateLocationAgain } from "@/modules/practices";
import { apiRoute } from "@/platform/middleware/api-handler";

/** /api/v1/locations/{id}/pin/locate – find the address on the map again. */
export default apiRoute({ POST: locateLocationAgain });
