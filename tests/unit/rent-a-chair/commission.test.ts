import { describe, expect, it } from "vitest";
import { CommissionService } from "@/modules/rent-a-chair/services/commission.service";
import { SetCommissionRequest, toCommissionRateResponse } from "@/modules/rent-a-chair/dtos/commission.dto";
import { commissionOf, toBasisPoints, type CommissionRate } from "@/modules/rent-a-chair/models/commission.model";
import type { CommissionRepository } from "@/modules/rent-a-chair/repositories/commission.repository";
import { FakeAudit, fakeTransactionRunner } from "../../helpers/fakes";
import { buildStaff } from "../../helpers/users";

/** Rates in memory, newest effective first – like the real repository. */
export class InMemoryCommissionRepository implements CommissionRepository {
  rates: CommissionRate[] = [];
  async current(now: Date) {
    return [...this.rates].filter((rate) => rate.effectiveFrom <= now).sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())[0] ?? null;
  }
  async history(limit: number) {
    return [...this.rates].sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime()).slice(0, limit);
  }
  async add(rate: Omit<CommissionRate, "id">) {
    const saved = { ...rate, id: `00000000-0000-4000-8000-${String(this.rates.length + 1).padStart(12, "0")}` };
    this.rates.push(saved);
    return saved;
  }
}

describe("platform commission", () => {
  it("is a percentage of the total, rounded to whole cents", () => {
    expect(commissionOf(10000, 1000)).toBe(1000);
    expect(commissionOf(8500, 1250)).toBe(1063); // 10.625 € → 10.63 €
    expect(commissionOf(999, 0)).toBe(0);
    expect(toBasisPoints(12.5)).toBe(1250);
  });

  it("accepts 0–50% with at most two decimals", () => {
    expect(SetCommissionRequest.parse({ percent: 12.5 })).toEqual({ percent: 12.5, note: "" });
    expect(SetCommissionRequest.safeParse({ percent: 50.01 }).success).toBe(false);
    expect(SetCommissionRequest.safeParse({ percent: -1 }).success).toBe(false);
    expect(SetCommissionRequest.safeParse({ percent: 10.125 }).success).toBe(false);
  });

  it("starts at 0, keeps every change with the audit log, and the newest applies", async () => {
    let now = new Date("2027-01-10T10:00:00Z");
    const repository = new InMemoryCommissionRepository();
    const audit = new FakeAudit();
    const service = new CommissionService({ commission: repository, audit, runInTransaction: fakeTransactionRunner().run, now: () => now });
    const admin = buildStaff(["SUPER_ADMIN"]);

    expect(await service.currentBasisPoints()).toBe(0);
    expect(toCommissionRateResponse(await service.current())).toEqual({ id: null, percent: 0, basisPoints: 0, effectiveFrom: null, note: "" });

    await service.set(admin, 1000, " launch ");
    now = new Date("2027-02-01T10:00:00Z");
    await service.set(admin, 1250, "");
    expect(await service.currentBasisPoints()).toBe(1250);
    expect((await service.history()).map((rate) => rate.basisPoints)).toEqual([1250, 1000]);
    expect((await service.history())[1]!.note).toBe("launch");
    expect(audit.entries.map((entry) => entry.metadata)).toEqual([{ from: 0, to: 1000 }, { from: 1000, to: 1250 }]);
    expect(audit.entries[0]).toMatchObject({ action: "platform.commission_updated", actorUserId: admin.id, entityType: "platform_commission" });
  });
});
