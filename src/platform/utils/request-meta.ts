import type { IncomingMessage } from "node:http";

/**
 * Where a request came from, for audit records only (never for access decisions).
 * `x-forwarded-for` is trusted only because the production proxy overwrites it – see docs/modules/identity/auth.md.
 */
export interface RequestMeta {
  ipAddress: string | null;
  userAgent: string | null;
}

const MAX_USER_AGENT_LENGTH = 512;

function firstForwardedIp(value: string | null | undefined): string | null {
  if (!value) return null;
  const first = value.split(",")[0]?.trim();
  return first && first.length > 0 ? first : null;
}

function truncate(value: string | null | undefined, max: number): string | null {
  if (!value) return null;
  return value.length > max ? value.slice(0, max) : value;
}

/** From Web `Headers` (Better Auth hooks). */
export function metaFromHeaders(headers: Headers | null | undefined): RequestMeta {
  if (!headers) return { ipAddress: null, userAgent: null };
  return {
    ipAddress: firstForwardedIp(headers.get("x-forwarded-for")) ?? headers.get("x-real-ip"),
    userAgent: truncate(headers.get("user-agent"), MAX_USER_AGENT_LENGTH),
  };
}

/** From a Node request (`pages/api` routes). */
export function metaFromNodeRequest(req: IncomingMessage): RequestMeta {
  const forwarded = req.headers["x-forwarded-for"];
  const forwardedValue = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return {
    ipAddress: firstForwardedIp(forwardedValue) ?? req.socket.remoteAddress ?? null,
    userAgent: truncate(req.headers["user-agent"], MAX_USER_AGENT_LENGTH),
  };
}
