import React from "react";
import { AlertTriangle } from "lucide-react";
import { formatDbUnavailableMessage } from "@/lib/db/errors";

interface AdminDbUnavailableBannerProps {
  message?: string | null;
}

export function AdminDbUnavailableBanner({
  message,
}: AdminDbUnavailableBannerProps): React.JSX.Element {
  return (
    <div
      role="alert"
      className="p-4 rounded-2xl border border-warning/40 bg-warning/10 text-warning flex items-start gap-3 text-xs sm:text-sm"
    >
      <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
      <div className="space-y-1">
        <p className="font-bold">Database Temporarily Unavailable</p>
        <p className="opacity-90 leading-relaxed">
          {message || formatDbUnavailableMessage()}
        </p>
        <p className="text-[11px] opacity-80">
          Your articles and settings are safe. Restore your Neon Postgres quota or update{" "}
          <code className="font-mono">DATABASE_URL</code>, then refresh this page.
        </p>
      </div>
    </div>
  );
}

