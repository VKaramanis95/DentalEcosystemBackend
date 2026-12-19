import type { DbClient } from "@/lib/transaction";
import { DentistProfile, type DentistProfileProps } from "@/models/dentist-profile.model";
import { Licence, type LicenceProps } from "@/models/licence.model";
import type { DentistProfilesRepository } from "@/repositories/dentist-profiles.repository";
import type { LicenceForReview, LicenceReviewQuery, LicencesRepository } from "@/repositories/licences.repository";
import type { PlatformRole, User } from "@/models/user.model";
import type { SessionsRepository } from "@/repositories/sessions.repository";
import type { StaffRolesRepository } from "@/repositories/staff-roles.repository";
import type { UserListQuery, UsersRepository } from "@/repositories/users.repository";
import type { AuditEntry, AuditRecorder } from "@/types/audit.types";

/** In-memory test doubles for repositories and the audit recorder. */

export class InMemoryUsersRepository implements UsersRepository {
  readonly users = new Map<string, User>();
  saved: User[] = [];
  deleted: string[] = [];

  add(...users: User[]): this {
    users.forEach((user) => this.users.set(user.id, user));
    return this;
  }
  async findById(id: string): Promise<User | null> {
    return this.users.get(id) ?? null;
  }
  async list({ skip, take }: UserListQuery): Promise<{ items: User[]; total: number }> {
    const all = [...this.users.values()];
    return { items: all.slice(skip, skip + take), total: all.length };
  }
  async save(user: User): Promise<void> {
    this.saved.push(user);
    this.users.set(user.id, user);
  }
  async delete(id: string): Promise<void> {
    this.deleted.push(id);
    this.users.delete(id);
  }
}

export class InMemoryStaffRolesRepository implements StaffRolesRepository {
  active: Array<{ userId: string; role: PlatformRole; assignedById: string | null }> = [];
  async hasActiveRole(userId: string, role: PlatformRole): Promise<boolean> {
    return this.active.some((entry) => entry.userId === userId && entry.role === role);
  }
  async assign(userId: string, role: PlatformRole, assignedById: string | null): Promise<void> {
    this.active.push({ userId, role, assignedById });
  }
  async revoke(userId: string, role: PlatformRole): Promise<number> {
    const before = this.active.length;
    this.active = this.active.filter((entry) => !(entry.userId === userId && entry.role === role));
    return before - this.active.length;
  }
}

export class FakeSessionsRepository implements SessionsRepository {
  revokedFor: string[] = [];
  async revokeAllForUser(userId: string): Promise<number> {
    this.revokedFor.push(userId);
    return 2;
  }
}

export class FakeAudit implements AuditRecorder {
  entries: AuditEntry[] = [];
  async record(entry: AuditEntry): Promise<void> {
    this.entries.push(entry);
  }
}

export const fakeTx = {} as DbClient;

/** Runs the work immediately and counts how many transactions were opened. */
export function fakeTransactionRunner(): { run: <T>(work: (tx: DbClient) => Promise<T>) => Promise<T>; count: () => number } {
  let count = 0;
  return {
    run: async (work) => {
      count += 1;
      return work(fakeTx);
    },
    count: () => count,
  };
}

/** In-memory licences; ids are "licence-1", "licence-2", … in creation order. */
export class InMemoryLicencesRepository implements LicencesRepository {
  readonly rows: Licence[] = [];
  saved: Licence[] = [];
  private nextId = 1;

  async findCurrentForUser(userId: string): Promise<Licence | null> {
    const mine = this.rows.filter((row) => row.userId === userId);
    return mine.at(-1) ?? null;
  }
  async findById(id: string): Promise<Licence | null> {
    return this.rows.find((row) => row.id === id) ?? null;
  }
  async create(data: Omit<LicenceProps, "id" | "createdAt" | "updatedAt">): Promise<Licence> {
    const licence = Licence.fromPersistence({ ...data, id: `licence-${this.nextId++}`, createdAt: data.submittedAt, updatedAt: data.submittedAt });
    this.rows.push(licence);
    return licence;
  }
  async save(licence: Licence): Promise<void> {
    this.saved.push(licence);
  }
  async listForReview({ status, skip, take }: LicenceReviewQuery): Promise<{ items: LicenceForReview[]; total: number }> {
    const matching = this.rows.filter((row) => !status || row.status === status);
    const items = matching.slice(skip, skip + take).map((licence) => ({
      licence,
      owner: { id: licence.userId, firstName: "Nikos", lastName: "Dentist", name: "Nikos Dentist", email: "nikos@example.com", accountType: "DENTIST" as const },
    }));
    return { items, total: matching.length };
  }
}

/** In-memory dentist profiles, keyed by user id. */
export class InMemoryDentistProfilesRepository implements DentistProfilesRepository {
  readonly rows = new Map<string, DentistProfile>();

  async findByUserId(userId: string): Promise<DentistProfile | null> {
    return this.rows.get(userId) ?? null;
  }
  async upsert(userId: string, values: Omit<DentistProfileProps, "userId" | "createdAt" | "updatedAt">): Promise<DentistProfile> {
    const now = new Date("2026-12-19T10:00:00.000Z");
    const createdAt = this.rows.get(userId)?.createdAt ?? now;
    const profile = DentistProfile.fromPersistence({ userId, ...values, createdAt, updatedAt: now });
    this.rows.set(userId, profile);
    return profile;
  }
}
