import { NextResponse } from "next/server";

function extractErrorDetails(err: unknown): { code: string; message: string } {
  if (!err || typeof err !== "object") {
    return { code: "", message: String(err ?? "") };
  }

  const record = err as Record<string, unknown>;
  const cause =
    record.cause && typeof record.cause === "object"
      ? (record.cause as Record<string, unknown>)
      : null;

  const code = String(record.code ?? cause?.code ?? "");
  const message = [
    record.message ? String(record.message) : "",
    cause?.message ? String(cause.message) : "",
  ]
    .filter(Boolean)
    .join(" | ");

  return { code, message };
}

/**
 * Returns true if an error is a Postgres/Neon quota limit error (e.g., code 53000).
 */
export function isDatabaseQuotaError(err: unknown): boolean {
  const { code, message } = extractErrorDetails(err);
  if (code === "53000" || code === "53300") {
    return true;
  }
  return /exceeded the quota|quota|too many connections/i.test(message);
}

/**
 * Returns true if an error indicates the database is unavailable or over quota.
 */
export function isDatabaseUnavailableError(err: unknown): boolean {
  if (isDatabaseQuotaError(err)) {
    return true;
  }
  const { code, message } = extractErrorDetails(err);
  if (
    code === "ECONNREFUSED" ||
    code === "ETIMEDOUT" ||
    code === "ENOTFOUND" ||
    code === "08001" ||
    code === "08006"
  ) {
    return true;
  }
  return /DATABASE_URL|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|Failed query|connection|WebSocket|socket|terminated unexpectedly/i.test(
    message,
  );
}

/**
 * Returns a clean, user-friendly admin notice when Postgres is unreachable or over quota.
 */
export function formatDbUnavailableMessage(err?: unknown): string {
  if (isDatabaseQuotaError(err)) {
    return "Database temporarily unavailable: Neon Postgres quota exceeded (53000). Check Neon Console billing/usage or switch DATABASE_URL.";
  }
  return "Database temporarily unavailable (check Neon quota or DATABASE_URL connection).";
}

/**
 * Converts a route handler error into an HTTP response, returning 503 with a
 * structured DB unavailable message whenever Postgres cannot be reached.
 */
export function adminDbErrorResponse(err: unknown): NextResponse {
  if (isDatabaseUnavailableError(err)) {
    const msg = formatDbUnavailableMessage(err);
    return NextResponse.json(
      {
        success: false,
        dbUnavailable: true,
        error: msg,
        message: msg,
      },
      { status: 503 },
    );
  }

  const msg = (err as Error)?.message || "Internal server error";
  return NextResponse.json(
    {
      success: false,
      error: msg,
      message: msg,
    },
    { status: 500 },
  );
}

