import type { DbClient } from "@/platform/database/transaction";
import type { AuditRepository } from "@/platform/audit/audit.repository";
import type { AuditEntry, AuditRecorder } from "@/platform/audit/audit.types";

export class AuditService implements AuditRecorder {
  constructor(private readonly repository: AuditRepository) {}

  /** Pass `db` (a transaction client) when the audit row must commit or roll back with the change it records. */
  async record(entry: AuditEntry, db?: DbClient): Promise<void> {
    await this.repository.insert(entry, db);
  }
}
