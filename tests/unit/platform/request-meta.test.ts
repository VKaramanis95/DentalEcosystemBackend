import { describe, expect, it } from "vitest";
import { metaFromHeaders } from "@/platform/utils/request-meta";

describe("metaFromHeaders", () => {
  it("takes the first forwarded IP and the user agent", () => {
    const headers = new Headers({ "x-forwarded-for": "5.6.7.8, 10.0.0.1", "user-agent": "Mozilla" });
    expect(metaFromHeaders(headers)).toEqual({ ipAddress: "5.6.7.8", userAgent: "Mozilla" });
  });

  it("handles missing headers", () => {
    expect(metaFromHeaders(undefined)).toEqual({ ipAddress: null, userAgent: null });
  });

  it("truncates very long user agents", () => {
    const meta = metaFromHeaders(new Headers({ "user-agent": "a".repeat(2000) }));
    expect(meta.userAgent).toHaveLength(512);
  });
});
