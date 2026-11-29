import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  isDatabaseQuotaError,
  isDatabaseUnavailableError,
  formatDbUnavailableMessage,
  adminDbErrorResponse,
} from "@/lib/db/errors";
import { AdminDbUnavailableBanner } from "@/components/admin/AdminDbUnavailableBanner";

const mockGetDb = vi.fn();

vi.mock("@/db/client", () => ({
  getDb: () => mockGetDb(),
}));

describe("Admin DB Unavailable & Quota Error Handling", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("detects Neon Postgres 53000 quota exceeded errors directly and via cause", () => {
    const direct = Object.assign(
      new Error("Your account or project has exceeded the quota. Upgrade your plan to increase limits."),
      { code: "53000" },
    );
    const wrapped = Object.assign(new Error("Failed query: select * from posts"), {
      cause: direct,
    });

    expect(isDatabaseQuotaError(direct)).toBe(true);
    expect(isDatabaseQuotaError(wrapped)).toBe(true);
    expect(isDatabaseUnavailableError(wrapped)).toBe(true);
    expect(formatDbUnavailableMessage(wrapped)).toContain("Neon Postgres quota exceeded (53000)");
  });

  it("returns 503 with dbUnavailable: true from adminDbErrorResponse on DB outage", async () => {
    const quotaErr = Object.assign(
      new Error("Your account or project has exceeded the quota."),
      { code: "53000" },
    );
    const res = adminDbErrorResponse(quotaErr);
    expect(res.status).toBe(503);

    const body = await res.json();
    expect(body.dbUnavailable).toBe(true);
    expect(body.error).toContain("53000");

    const genericErr = new Error("Invalid input payload");
    const nonDbRes = adminDbErrorResponse(genericErr);
    expect(nonDbRes.status).toBe(500);
  });

  it("renders AdminDbUnavailableBanner cleanly", () => {
    const html = renderToStaticMarkup(
      <AdminDbUnavailableBanner message="Database temporarily unavailable: Neon Postgres quota exceeded (53000)." />,
    );
    expect(html).toContain("Database Temporarily Unavailable");
    expect(html).toContain("Neon Postgres quota exceeded (53000)");
  });

  it("/admin/automation renders graceful DB unavailable notice instead of crashing on quota error", async () => {
    const quotaErr = Object.assign(
      new Error("Your account or project has exceeded the quota."),
      { code: "53000" },
    );
    mockGetDb.mockReturnValue({
      select: () => ({
        from: () => ({
          limit: vi.fn().mockRejectedValue(quotaErr),
        }),
      }),
    });

    const { default: AdminAutomationPage } = await import(
      "@/app/admin/automation/page"
    );
    const element = await AdminAutomationPage();
    const html = renderToStaticMarkup(element);

    expect(html).toContain("Database Temporarily Unavailable");
    expect(html).toContain("53000");
  });
});

