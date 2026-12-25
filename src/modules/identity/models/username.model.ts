import { UsernameInvalidError } from "../errors/usernames.errors";

/**
 * Public username (decided 19 Dec 2026, following the specification's privacy rule):
 * individual professionals appear in Marketplace and Rent a Chair under a username, never their private name.
 * Since 25 Dec 2026 a username is chosen at sign-up and applies at once: no staff approval, it only has to be free
 * (unique, case-insensitive) and follow the rules below. Rows still PENDING or REJECTED from before were settled by a migration.
 * No database, HTTP or other-area access here (AGENTS.md section 2).
 */

export const USERNAME_STATES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type UsernameState = (typeof USERNAME_STATES)[number];

export const MIN_USERNAME_LENGTH = 3;
export const MAX_USERNAME_LENGTH = 30;

/** Why a username is refused; the website shows a matching message. */
export const USERNAME_PROBLEMS = ["LENGTH", "CHARACTERS", "START", "SEPARATORS", "RESERVED", "CONTACT", "REAL_NAME"] as const;
export type UsernameProblem = (typeof USERNAME_PROBLEMS)[number];

/** Words that could pass for the platform or its staff. */
const RESERVED = ["admin", "administrator", "support", "staff", "moderator", "official", "dentalecosystem", "system", "root", "help", "null", "undefined"];

/** Greek letters → Latin, to catch a real name written in Greek inside a Latin username. */
const GREEKLISH: Record<string, string> = {
  α: "a", ά: "a", β: "v", γ: "g", δ: "d", ε: "e", έ: "e", ζ: "z", η: "i", ή: "i", θ: "th", ι: "i", ί: "i", ϊ: "i", ΐ: "i",
  κ: "k", λ: "l", μ: "m", ν: "n", ξ: "x", ο: "o", ό: "o", π: "p", ρ: "r", σ: "s", ς: "s", τ: "t", υ: "y", ύ: "y", ϋ: "y",
  ΰ: "y", φ: "f", χ: "ch", ψ: "ps", ω: "o", ώ: "o",
};

const latinise = (value: string): string =>
  [...value.toLowerCase()].map((char) => GREEKLISH[char] ?? char).join("").normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Lower case, trimmed; the form that must be unique. */
export const normalizeUsername = (value: string): string => value.trim().toLowerCase();

/** Returns the first rule the username breaks, or null. `names` are the user's private first and last names. */
export function usernameProblem(value: string, names: (string | null | undefined)[] = []): UsernameProblem | null {
  const username = value.trim();
  const plain = normalizeUsername(username);
  if (username.length < MIN_USERNAME_LENGTH || username.length > MAX_USERNAME_LENGTH) return "LENGTH";
  if (!/^[A-Za-z0-9._-]+$/.test(username)) return "CHARACTERS";
  if (!/^[A-Za-z]/.test(username) || /[._-]$/.test(username)) return "START";
  if (/[._-]{2,}/.test(username)) return "SEPARATORS";
  const squashed = plain.replace(/[._-]/g, "");
  if (RESERVED.some((word) => squashed.includes(word))) return "RESERVED";
  // Six or more digits look like a phone number; "www"/"http" like a link.
  if (/\d{6,}/.test(squashed) || /(www|http)/.test(squashed)) return "CONTACT";
  for (const name of names) {
    for (const part of (name ?? "").split(/[\s-]+/)) {
      const latin = latinise(part).replace(/[^a-z]/g, "");
      if (latin.length >= 3 && squashed.includes(latin)) return "REAL_NAME";
    }
  }
  return null;
}

export function assertUsernameAllowed(value: string, names: (string | null | undefined)[]): void {
  const problem = usernameProblem(value, names);
  if (problem) throw new UsernameInvalidError(problem);
}

export interface PublicUsernameProps {
  userId: string;
  username: string;
  normalized: string;
  state: UsernameState;
  submittedAt: Date;
  reviewedAt: Date | null;
  reviewedById: string | null;
  rejectionReason: string | null;
  approvedUsername: string | null;
  approvedNormalized: string | null;
}

export class PublicUsername {
  private constructor(private props: PublicUsernameProps) {}

  static fromPersistence(props: PublicUsernameProps): PublicUsername {
    return new PublicUsername({ ...props });
  }

  /** A first username; public at once. */
  static request(userId: string, username: string, now: Date): PublicUsername {
    const clean = username.trim();
    const normalized = normalizeUsername(username);
    return new PublicUsername({
      userId,
      username: clean,
      normalized,
      state: "APPROVED",
      submittedAt: now,
      reviewedAt: null,
      reviewedById: null,
      rejectionReason: null,
      approvedUsername: clean,
      approvedNormalized: normalized,
    });
  }

  get userId(): string { return this.props.userId; }
  get username(): string { return this.props.username; }
  get normalized(): string { return this.props.normalized; }
  get state(): UsernameState { return this.props.state; }
  get submittedAt(): Date { return this.props.submittedAt; }
  get reviewedAt(): Date | null { return this.props.reviewedAt; }
  get rejectionReason(): string | null { return this.props.rejectionReason; }
  /** What others see (the same as `username` since usernames apply at once). */
  get approvedUsername(): string | null { return this.props.approvedUsername; }

  /** Changes the name; public at once. Returns false when nothing changes. */
  change(username: string, now: Date): boolean {
    const normalized = normalizeUsername(username);
    const clean = username.trim();
    if (normalized === this.props.normalized && clean === this.props.username && this.props.state === "APPROVED") return false;
    Object.assign(this.props, {
      username: clean,
      normalized,
      state: "APPROVED",
      submittedAt: now,
      reviewedAt: null,
      reviewedById: null,
      rejectionReason: null,
      approvedUsername: clean,
      approvedNormalized: normalized,
    });
    return true;
  }

  toSnapshot(): PublicUsernameProps {
    return { ...this.props };
  }
}
