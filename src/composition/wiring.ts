/**
 * Modules that react to other modules register their hooks when their container loads (rent-a-chair: address in use,
 * chairs published when an address is approved; appointments: address in use, visits cancelled with a rental).
 * Every API route imports this first, so the hooks are in place whichever route a fresh server process serves first.
 */
import "@/modules/rent-a-chair";
import "@/modules/appointments";
