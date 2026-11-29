import React from "react";
import type { Metadata } from "next";
import { getDb } from "@/db/client";
import { automationSettings } from "@/db/schema";
import { calculateDaySlotTimes } from "@/services/scheduling/slots";
import { formatDualTime } from "@/lib/utils/time";
import { AutomationManager } from "@/components/admin/AutomationManager";
import { ExtraXScheduleManager } from "@/components/admin/ExtraXScheduleManager";
import { AdminDbUnavailableBanner } from "@/components/admin/AdminDbUnavailableBanner";
import { formatDbUnavailableMessage } from "@/lib/db/errors";
import { getXScheduleSettings, getXTelemetry } from "@/services/scheduling/x-slots";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Automation & Scheduling Control",
  robots: { index: false, follow: false },
};

export default async function AdminAutomationPage(): Promise<React.JSX.Element> {
  const db = getDb();
  let settings: typeof automationSettings.$inferSelect | undefined;
  let dbError: string | null = null;

  try {
    [settings] = await db.select().from(automationSettings).limit(1);
  } catch (err) {
    dbError = formatDbUnavailableMessage(err);
  }

  if (dbError) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
            Automation & Scheduling Engine
          </h1>
          <p className="text-sm text-foreground-muted">
            Configure publication velocity, daily time distribution, topic
            rotation, and manual dispatch triggers.
          </p>
        </div>
        <AdminDbUnavailableBanner message={dbError} />
      </div>
    );
  }

  if (!settings) {
    return (
      <div className="p-8 rounded-2xl bg-surface border border-border text-center">
        Automation settings record not initialized. Please run database seeding.
      </div>
    );
  }

  const now = new Date();
  const todayStr = now.toISOString().split("T")[0];
  const tomorrow = new Date(now.getTime() + 86400000);
  const tomorrowStr = tomorrow.toISOString().split("T")[0];

  let todayOverride: { enabled: boolean; postsCount?: number | null; fixedTimes?: string[] | null } | undefined;
  let tomorrowOverride: { enabled: boolean; postsCount?: number | null; fixedTimes?: string[] | null } | undefined;
  let xScheduleSettings: Awaited<ReturnType<typeof getXScheduleSettings>> | null = null;
  let xTelemetry: Awaited<ReturnType<typeof getXTelemetry>> | null = null;

  try {
    [todayOverride, tomorrowOverride, xScheduleSettings, xTelemetry] = await Promise.all([
      db.query.dateOverrides.findFirst({
        where: (d, { eq }) => eq(d.date, todayStr),
      }),
      db.query.dateOverrides.findFirst({
        where: (d, { eq }) => eq(d.date, tomorrowStr),
      }),
      getXScheduleSettings(),
      getXTelemetry(),
    ]);
  } catch (err) {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
            Automation & Scheduling Engine
          </h1>
          <p className="text-sm text-foreground-muted">
            Configure publication velocity, daily time distribution, topic
            rotation, and manual dispatch triggers.
          </p>
        </div>
        <AdminDbUnavailableBanner message={formatDbUnavailableMessage(err)} />
      </div>
    );
  }

  const todayDates = calculateDaySlotTimes(
    todayStr,
    settings,
    todayOverride || undefined,
  );
  const tomorrowDates = calculateDaySlotTimes(
    tomorrowStr,
    settings,
    tomorrowOverride || undefined,
  );

  const formatSlot = (d: Date) => formatDualTime(d);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-foreground tracking-tight">
          Automation & Scheduling Engine
        </h1>
        <p className="text-sm text-foreground-muted">
          Configure publication velocity, daily time distribution, topic
          rotation, and manual dispatch triggers.
        </p>
      </div>

      <AutomationManager
        initialSettings={settings}
        todaySlots={todayDates.map(formatSlot)}
        tomorrowSlots={tomorrowDates.map(formatSlot)}
      />

      <ExtraXScheduleManager
        initialSettings={xScheduleSettings}
        initialTelemetry={xTelemetry}
        blogPostsPerDay={settings.postsPerDay}
      />
    </div>
  );
}
