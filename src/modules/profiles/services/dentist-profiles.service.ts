import { DentistProfileNotAvailableError } from "../errors/profiles.errors";
import type { RequestMeta } from "@/platform/utils/request-meta";
import type { TransactionClient } from "@/platform/database/transaction";
import { normalizeDentistProfile, suggestedDisplayName, type DentistProfile, type DentistProfileInput } from "../models/dentist-profile.model";
import type { UserRead as User } from "@/modules/identity";
import type { DentistProfilesRepository } from "../repositories/dentist-profiles.repository";
import { AUDIT_ACTIONS, type AuditRecorder } from "@/platform/audit/audit.types";

export interface DentistProfilesServiceDeps {
  profiles: DentistProfilesRepository;
  audit: AuditRecorder;
  runInTransaction: <T>(work: (tx: TransactionClient) => Promise<T>) => Promise<T>;
}

/** What the signed-in dentist sees: their saved profile, or null with a suggested name before the first save. */
export interface MyDentistProfile {
  profile: DentistProfile | null;
  suggestedDisplayName: string;
  /** Whether the licence is verified; only then will the profile appear in the public search. */
  professionallyVerified: boolean;
}

/** The dentist's own profile. Public listing of profiles comes with the "find a dentist" area. */
export class DentistProfilesService {
  constructor(private readonly deps: DentistProfilesServiceDeps) {}

  private assertDentist(user: User): void {
    if (user.accountType !== "DENTIST") throw new DentistProfileNotAvailableError();
  }

  async getMine(user: User): Promise<MyDentistProfile> {
    this.assertDentist(user);
    return {
      profile: await this.deps.profiles.findByUserId(user.id),
      suggestedDisplayName: suggestedDisplayName(user.firstName, user.lastName, user.name),
      professionallyVerified: user.isProfessionallyVerified(),
    };
  }

  /** Saves the whole profile (create on first save) and records the change in the audit log. */
  async saveMine(user: User, input: DentistProfileInput, meta: Partial<RequestMeta> = {}): Promise<DentistProfile> {
    this.assertDentist(user);
    const values = normalizeDentistProfile(input);
    return this.deps.runInTransaction(async (tx) => {
      const existed = (await this.deps.profiles.findByUserId(user.id, tx)) !== null;
      const profile = await this.deps.profiles.upsert(user.id, values, tx);
      await this.deps.audit.record(
        {
          action: AUDIT_ACTIONS.dentistProfileSaved,
          entityType: "dentist_profile",
          entityId: user.id,
          actorUserId: user.id,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { created: !existed },
        },
        tx,
      );
      return profile;
    });
  }
}
