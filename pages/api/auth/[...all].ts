import "@/composition/wiring";
import { authHandler } from "@/modules/identity";

export const config = { api: { bodyParser: false } };
export default authHandler;
