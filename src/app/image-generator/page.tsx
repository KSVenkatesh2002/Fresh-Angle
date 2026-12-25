import React from "react";
import type { Metadata } from "next";
import { getUsageStats } from "@/lib/image-generator/usage-tracker";
import { ImageGeneratorClient } from "@/components/image-generator/ImageGeneratorClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "AI Image Studio",
  description:
    "Generate 1024x1024 AI images locally using Cloudflare Workers AI (FLUX.1 schnell) with local Neurons quota tracking.",
};

export default async function ImageGeneratorPage(): Promise<React.JSX.Element> {
  const usage = await getUsageStats();
  const accountId = (process.env.CF_ACCOUNT_ID || "").trim();
  const apiToken = (process.env.CF_API_TOKEN || "").trim();
  const model = (
    process.env.CF_IMAGE_MODEL || "@cf/black-forest-labs/flux-1-schnell"
  ).trim();

  const isPlaceholder = (val: string) =>
    !val ||
    val.startsWith("your_") ||
    val === "dummy-cf-account" ||
    val === "dummy-cf-token";

  const configured = !isPlaceholder(accountId) && !isPlaceholder(apiToken);

  return (
    <ImageGeneratorClient
      initialUsage={usage}
      initialConfigured={configured}
      initialModel={model}
    />
  );
}

