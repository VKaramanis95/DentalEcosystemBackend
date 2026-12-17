import type { DbClient } from "@/lib/transaction";
import type { AuditRepository } from "@/repositories/audit.repository";
import type { AuditEntry, AuditRecorder } from "@/types/audit.types";

export class AuditService implements AuditRecorder {
  constructor(private readonly repository: AuditRepository) {}

  /** Pass `db` (a transaction client) when the audit row must commit or roll back with the change it records. */
  async record(entry: AuditEntry, db?: DbClient): Promise<void> {
    await this.repository.insert(entry, db);
  }
}
