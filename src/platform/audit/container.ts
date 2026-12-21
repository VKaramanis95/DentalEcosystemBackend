import { PrismaAuditRepository } from "./audit.repository";
import { AuditService } from "./audit.service";

export const auditService = new AuditService(new PrismaAuditRepository());
