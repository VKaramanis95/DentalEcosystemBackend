import type { UserRead as User } from "@/modules/identity";
import { AUDIT_ACTIONS, type AuditRecorder } from "@/platform/audit/audit.types";
import type { TransactionClient, DbClient } from "@/platform/database/transaction";
import type { RequestMeta } from "@/platform/utils/request-meta";
import type { CommissionRate } from "../models/commission.model";
import type { CommissionRepository } from "../repositories/commission.repository";

export interface CommissionServiceDeps {
  commission: CommissionRepository;
  audit: AuditRecorder;
  runInTransaction: <T>(work: (tx: TransactionClient) => Promise<T>) => Promise<T>;
  now?: () => Date;
}

/**
 * The platform's commission on chair rentals: one percentage for everyone, taken from the owner's side. A change
 * applies to rental requests made from then on; every rental keeps the rate of its request. The caller checks the
 * finance.manage permission before set() and history().
 */
export class CommissionService {
  constructor(private readonly deps: CommissionServiceDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  /** The rate in effect now, in basis points (0 when none was ever set). */
  async currentBasisPoints(db?: DbClient): Promise<number> {
    return (await this.deps.commission.current(this.now(), db))?.basisPoints ?? 0;
  }

  async current(): Promise<CommissionRate | null> {
    return this.deps.commission.current(this.now());
  }

  history(limit = 50): Promise<CommissionRate[]> {
    return this.deps.commission.history(limit);
  }

  async set(actor: User, basisPoints: number, note: string, meta: Partial<RequestMeta> = {}): Promise<CommissionRate> {
    return this.deps.runInTransaction(async (tx) => {
      const previous = (await this.deps.commission.current(this.now(), tx))?.basisPoints ?? 0;
      const rate = await this.deps.commission.add({ basisPoints, effectiveFrom: this.now(), setById: actor.id, note: note.trim() }, tx);
      await this.deps.audit.record(
        { action: AUDIT_ACTIONS.commissionUpdated, actorUserId: actor.id, entityType: "platform_commission", entityId: rate.id, ipAddress: meta.ipAddress, userAgent: meta.userAgent, metadata: { from: previous, to: basisPoints } },
        tx,
      );
      return rate;
    });
  }
}
