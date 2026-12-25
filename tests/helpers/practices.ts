// Service-level fixtures exercise the real workflows without publishing domain models.
export { locationDetailsService, practicesService } from "@/modules/practices/container";

import type { UserRead } from "@/modules/identity";
import { chairsService } from "@/modules/rent-a-chair/container";

const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

/** Offers the chair every day 07:00–22:00, so it can be published. */
export async function giveHours(owner: UserRead, _locationId: string, chairId: string): Promise<void> {
  await chairsService.setHours(owner, chairId, EVERY_DAY.map((weekday) => ({ weekday, intervals: [{ opensAt: 420, closesAt: 1320 }] })));
}
