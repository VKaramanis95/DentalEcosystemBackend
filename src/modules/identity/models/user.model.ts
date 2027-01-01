import { isLocale, type Locale } from "@/platform/i18n/locale";
import type { PlatformRole } from "./roles";
import {
  CannotChangeVerificationError,
  InvalidUserStatusTransitionError,
  UserCannotSignInError,
  UserStatusUnchangedError,
} from "../errors/users.errors";
import { permissionsFor, type Permission } from "../policies/permissions";

/**
 * User model – the state of one user and the rules that belong to that user alone.
 * No database, HTTP or other-area access here (AGENTS.md section 2).
 * Sign-in, limited-access and status-transition rules follow the earlier NestJS backend.
 */

export const ACCOUNT_TYPES = [
  "PATIENT",
  "DENTIST",
  "DENTAL_TECHNICIAN", // includes dental laboratories
  "DENTAL_SERVICES",
  "DENTAL_BUSINESS",
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];

export const USER_STATUSES = [
  "PENDING",
  "ACTIVE",
  "RESTRICTED",
  "SUSPENDED",
  "CLOSURE_PENDING",
  "CLOSED",
  "ANONYMIZED",
] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const VERIFICATION_STATUSES = ["NOT_REQUIRED", "PENDING", "VERIFIED", "REJECTED"] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export { PLATFORM_ROLES, type PlatformRole } from "./roles";

/** Account types that need professional licence verification in addition to email verification. */
const LICENCE_REQUIRED: readonly AccountType[] = ["DENTIST", "DENTAL_TECHNICIAN"];

/** Statuses that may sign in and keep using a session. */
const CAN_SIGN_IN: readonly UserStatus[] = ["PENDING", "ACTIVE", "RESTRICTED"];

/** Signed in, but only endpoints that allow limited access are available. */
const LIMITED_ACCESS: readonly UserStatus[] = ["PENDING", "RESTRICTED"];

/**
 * Status changes an admin may make. CLOSED -> ANONYMIZED belongs to the data-erasure workflow (not built yet).
 * CLOSURE_PENDING -> ACTIVE means the closure was cancelled.
 */
const STATUS_TRANSITIONS: Readonly<Record<UserStatus, readonly UserStatus[]>> = {
  PENDING: ["ACTIVE", "SUSPENDED", "CLOSURE_PENDING"],
  ACTIVE: ["RESTRICTED", "SUSPENDED", "CLOSURE_PENDING"],
  RESTRICTED: ["ACTIVE", "SUSPENDED", "CLOSURE_PENDING"],
  SUSPENDED: ["ACTIVE", "RESTRICTED", "CLOSURE_PENDING"],
  CLOSURE_PENDING: ["ACTIVE", "CLOSED"],
  CLOSED: [],
  ANONYMIZED: [],
};

export interface StaffRoleGrant {
  role: PlatformRole;
  grantedAt: Date;
}

/** Longest first or last name accepted. */
export const MAX_NAME_LENGTH = 80;

export interface UserProps {
  id: string;
  name: string;
  firstName: string | null;
  lastName: string | null;
  /** The name in Latin characters the person chose for the English website; null = made from `name` (29 Dec 2026). */
  nameLatin?: string | null;
  /** The language the user reads the platform in; emails are written in it (29 Dec 2026). Default "el". */
  locale?: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  accountType: AccountType | null;
  verificationStatus: VerificationStatus;
  status: UserStatus;
  lastLoginAt: Date | null;
  closureRequestedAt: Date | null;
  closedAt: Date | null;
  /** Active staff roles only (revoked roles are not loaded into the model). */
  staffRoles: StaffRoleGrant[];
  createdAt: Date;
  updatedAt: Date;
}

/** The server-owned fields a newly registered user starts with. */
export interface NewUserState {
  status: UserStatus;
  verificationStatus: VerificationStatus;
}

export class User {
  private constructor(private props: UserProps) {}

  static fromPersistence(props: UserProps): User {
    return new User({ ...props, staffRoles: props.staffRoles.map((grant) => ({ ...grant })) });
  }

  /**
   * Starting state for a newly registered user.
   * With email confirmation required: PENDING (limited access) until the email is confirmed; otherwise ACTIVE.
   * Licence review starts PENDING for dentists and dental technicians either way.
   */
  static initialStateFor(accountType: AccountType, options: { requireEmailVerification: boolean } = { requireEmailVerification: true }): NewUserState {
    return {
      status: options.requireEmailVerification ? "PENDING" : "ACTIVE",
      verificationStatus: User.requiresLicenceVerification(accountType) ? "PENDING" : "NOT_REQUIRED",
    };
  }

  /** The display name stored in `name`: "First Last". */
  static fullName(firstName: string, lastName: string): string {
    return `${firstName} ${lastName}`;
  }

  static requiresLicenceVerification(accountType: AccountType | null): boolean {
    return accountType !== null && LICENCE_REQUIRED.includes(accountType);
  }

  static canSignInWithStatus(status: UserStatus): boolean {
    return CAN_SIGN_IN.includes(status);
  }

  static canTransition(from: UserStatus, to: UserStatus): boolean {
    return STATUS_TRANSITIONS[from].includes(to);
  }

  get id(): string {
    return this.props.id;
  }
  get name(): string {
    return this.props.name;
  }
  get firstName(): string | null {
    return this.props.firstName;
  }
  get lastName(): string | null {
    return this.props.lastName;
  }
  get nameLatin(): string | null {
    return this.props.nameLatin ?? null;
  }
  get locale(): Locale {
    return isLocale(this.props.locale) ? this.props.locale : "el";
  }
  get email(): string {
    return this.props.email;
  }
  get emailVerified(): boolean {
    return this.props.emailVerified;
  }
  get image(): string | null {
    return this.props.image;
  }
  get accountType(): AccountType | null {
    return this.props.accountType;
  }
  get verificationStatus(): VerificationStatus {
    return this.props.verificationStatus;
  }
  get status(): UserStatus {
    return this.props.status;
  }
  get lastLoginAt(): Date | null {
    return this.props.lastLoginAt;
  }
  get closureRequestedAt(): Date | null {
    return this.props.closureRequestedAt;
  }
  get closedAt(): Date | null {
    return this.props.closedAt;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }
  get updatedAt(): Date {
    return this.props.updatedAt;
  }
  get staffRoles(): PlatformRole[] {
    return this.props.staffRoles.map((grant) => grant.role);
  }
  get staffRoleGrants(): StaffRoleGrant[] {
    return this.props.staffRoles.map((grant) => ({ ...grant }));
  }

  // ── Sign-in and access ────────────────────────────────────────────────────

  canSignIn(): boolean {
    return User.canSignInWithStatus(this.props.status);
  }

  /** PENDING and RESTRICTED users are signed in but may only use endpoints that allow limited access. */
  hasLimitedAccess(): boolean {
    return LIMITED_ACCESS.includes(this.props.status);
  }

  /** Throws when the user may not sign in or keep a session. */
  assertCanSignIn(): void {
    if (!this.canSignIn()) {
      throw new UserCannotSignInError(this.props.status);
    }
  }

  /** Called every time the user signs in. */
  recordLogin(now: Date): void {
    this.assertCanSignIn();
    this.props.lastLoginAt = now;
  }

  /** Called when the user confirms their email. Only a PENDING account becomes ACTIVE; other statuses stay. */
  markEmailVerified(): void {
    this.props.emailVerified = true;
    if (this.props.status === "PENDING") {
      this.props.status = "ACTIVE";
    }
  }

  // ── Status lifecycle (admin) ──────────────────────────────────────────────

  /**
   * Moves the account to a new status, keeping the closure timestamps in step.
   * Returns true when the user can still sign in afterwards (false = sessions must be revoked).
   */
  changeStatus(to: UserStatus, now: Date): boolean {
    const from = this.props.status;
    if (from === to) {
      throw new UserStatusUnchangedError(to);
    }
    if (!User.canTransition(from, to)) {
      throw new InvalidUserStatusTransitionError(from, to);
    }
    this.props.status = to;
    if (to === "CLOSURE_PENDING") {
      this.props.closureRequestedAt = now;
    }
    if (from === "CLOSURE_PENDING" && to === "ACTIVE") {
      this.props.closureRequestedAt = null;
    }
    if (to === "CLOSED") {
      this.props.closedAt = now;
    }
    return this.canSignIn();
  }

  // ── Professional verification ─────────────────────────────────────────────

  requiresLicenceVerification(): boolean {
    return User.requiresLicenceVerification(this.props.accountType);
  }

  /** Licence review result. Applies only to dentists and dental technicians. */
  /** The person corrects their name; `name` is rebuilt as "First Last" (Better Auth reads it). */
  rename(firstName: string, lastName: string): void {
    Object.assign(this.props, { firstName, lastName, name: User.fullName(firstName, lastName) });
  }

  /** The language the user reads the platform in. Returns false when it was already that one. */
  setLocale(locale: Locale): boolean {
    if (this.locale === locale) return false;
    this.props.locale = locale;
    return true;
  }

  /** The name in Latin characters for the English website; empty or null = made from the name automatically. */
  setLatinName(value: string | null): void {
    const clean = value?.trim().replace(/\s+/g, " ") ?? "";
    this.props.nameLatin = clean || null;
  }

  setVerificationStatus(status: VerificationStatus): void {
    if (!this.requiresLicenceVerification()) {
      throw new CannotChangeVerificationError();
    }
    this.props.verificationStatus = status;
  }

  isProfessionallyVerified(): boolean {
    return this.requiresLicenceVerification() && this.props.verificationStatus === "VERIFIED";
  }

  // ── Staff ─────────────────────────────────────────────────────────────────

  /** Internal staff member (holds at least one active staff role). */
  isStaff(): boolean {
    return this.props.staffRoles.length > 0;
  }

  hasStaffRole(role: PlatformRole): boolean {
    return this.props.staffRoles.some((grant) => grant.role === role);
  }

  permissions(): Permission[] {
    return permissionsFor(this.staffRoles);
  }

  hasPermission(permission: Permission): boolean {
    return this.permissions().includes(permission);
  }

  /** A copy of the current state, for repositories and response mapping. */
  toSnapshot(): Readonly<UserProps> {
    return { ...this.props, staffRoles: this.staffRoleGrants };
  }
}

export type UserRead = Readonly<Pick<User,
  "id" | "firstName" | "lastName" | "name" | "accountType" | "verificationStatus" |
  "hasPermission" | "requiresLicenceVerification" | "isProfessionallyVerified"
>>;
