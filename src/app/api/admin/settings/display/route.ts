import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  getDisplaySettings,
  saveDisplaySettings,
} from "@/services/settings/display";
import { recordAuditLog } from "@/services/audit/logger";
import { adminDbErrorResponse, isDatabaseUnavailableError } from "@/lib/db/errors";

const updateSchema = z.object({
  showDeveloperFooter: z.boolean().optional(),
  showDeveloperPostCard: z.boolean().optional(),
  showDeveloperAboutPage: z.boolean().optional(),
  showPrimarySources: z.boolean().optional(),
  showEditorialAuthor: z.boolean().optional(),
  showTelegramJoin: z.boolean().optional(),
  telegramChannelUrl: z.string().optional(),
  showShareButtons: z.boolean().optional(),
  shareX: z.boolean().optional(),
  shareLinkedIn: z.boolean().optional(),
  shareTelegram: z.boolean().optional(),
  shareWhatsApp: z.boolean().optional(),
  shareReddit: z.boolean().optional(),
  shareHackerNews: z.boolean().optional(),
  shareFacebook: z.boolean().optional(),
  shareCopyLink: z.boolean().optional(),
});

export async function GET(): Promise<NextResponse> {
  try {
    const config = await getDisplaySettings();
    return NextResponse.json({ success: true, settings: config });
  } catch (error) {
    return adminDbErrorResponse(error);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const body = await req.json();
    const parsed = updateSchema.parse(body);

    const updated = await saveDisplaySettings(parsed);
    revalidatePath("/", "layout");

    await recordAuditLog({
      action: "UPDATE_DISPLAY_SETTINGS",
      entityType: "settings",
      details: { ...updated },
    });

    return NextResponse.json({ success: true, settings: updated });
  } catch (error) {
    if (isDatabaseUnavailableError(error)) {
      return adminDbErrorResponse(error);
    }
    return NextResponse.json(
      { error: (error as Error).message },
      { status: 400 },
    );
  }
}
