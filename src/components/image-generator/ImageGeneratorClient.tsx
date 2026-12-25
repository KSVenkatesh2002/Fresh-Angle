"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Clock,
  Copy,
  Download,
  Image as ImageIcon,
  Layers,
  Moon,
  RefreshCw,
  Sparkles,
  Sun,
  Trash2,
  Zap,
} from "lucide-react";
import type { UsageStats } from "@/lib/image-generator/usage-tracker";

type AspectRatio = "1:1" | "16:9" | "9:16" | "4:3" | "3:4";

const ASPECT_RATIO_OPTIONS: Array<{
  value: AspectRatio;
  label: string;
  dimensions: string;
  aspectClass: string;
}> = [
  {
    value: "1:1",
    label: "1:1",
    dimensions: "1024×1024",
    aspectClass: "aspect-square",
  },
  {
    value: "16:9",
    label: "16:9",
    dimensions: "1344×768",
    aspectClass: "aspect-video",
  },
  {
    value: "9:16",
    label: "9:16",
    dimensions: "768×1344",
    aspectClass: "aspect-[9/16]",
  },
  {
    value: "4:3",
    label: "4:3",
    dimensions: "1152×896",
    aspectClass: "aspect-[4/3]",
  },
  {
    value: "3:4",
    label: "3:4",
    dimensions: "896×1152",
    aspectClass: "aspect-[3/4]",
  },
];

const SQUARE_MAX_PROMPT_LENGTH = 2048;
const MAX_PROMPT_LENGTH = 20000;

interface GeneratedImageItem {
  id: string;
  prompt: string;
  imageDataUrl: string;
  mimeType: string;
  aspectRatio: AspectRatio;
  width: number;
  height: number;
  steps: number;
  durationMs: number;
  neuronsCost: number;
  model: string;
  createdAt: string;
}

interface ImageGeneratorClientProps {
  initialUsage: UsageStats;
  initialConfigured: boolean;
  initialModel: string;
}

const SAMPLE_PROMPTS = [
  "A serene futuristic glass greenhouse on a misty mountain cliff at golden hour, architectural photography, 8k",
  "Minimalist isometric 3D render of a cozy developer workspace with warm desk lamp and glowing terminal",
  "Bioluminescent cyberpunk street market in rain, neon reflections on wet cobblestones, cinematic lighting",
  "Watercolor illustration of a red fox reading a book under an ancient oak tree in autumn",
];

const LOADING_MESSAGES = [
  "Connecting to Cloudflare Workers AI...",
  "Diffusing 1024×1024 latent canvas...",
  "Running 4-step FLUX.1 [schnell] refinement...",
  "Polishing lighting, textures & encoding...",
];

function formatCountdown(resetAtUtc: string): string {
  const diffMs = Math.max(0, new Date(resetAtUtc).getTime() - Date.now());
  const totalSeconds = Math.floor(diffMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
}

function getFileExtension(mimeType: string): string {
  if (mimeType.includes("jpeg") || mimeType.includes("jpg")) return "jpg";
  if (mimeType.includes("webp")) return "webp";
  return "png";
}

export function ImageGeneratorClient({
  initialUsage,
  initialConfigured,
  initialModel,
}: ImageGeneratorClientProps): React.JSX.Element {
  const [usage, setUsage] = useState<UsageStats>(initialUsage);
  const [configured, setConfigured] = useState<boolean>(initialConfigured);
  const [model] = useState<string>(initialModel);

  const [prompt, setPrompt] = useState<string>("");
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("1:1");
  const [steps, setSteps] = useState<number>(4);

  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [loadingStage, setLoadingStage] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);

  const [currentImage, setCurrentImage] = useState<GeneratedImageItem | null>(
    null,
  );
  const [sessionGallery, setSessionGallery] = useState<GeneratedImageItem[]>(
    [],
  );
  const [copiedPrompt, setCopiedPrompt] = useState<boolean>(false);
  const [countdown, setCountdown] = useState<string>(() =>
    formatCountdown(initialUsage.resetAtUtc),
  );
  const [isDark, setIsDark] = useState<boolean>(false);

  const abortControllerRef = useRef<AbortController | null>(null);

  // Sync theme state on mount
  useEffect(() => {
    setIsDark(document.documentElement.classList.contains("dark"));
  }, []);

  const toggleTheme = useCallback(() => {
    const nextDark = !isDark;
    setIsDark(nextDark);
    if (nextDark) {
      document.documentElement.classList.add("dark");
      localStorage.setItem("freshangle_theme", "dark");
    } else {
      document.documentElement.classList.remove("dark");
      localStorage.setItem("freshangle_theme", "light");
    }
  }, [isDark]);

  // Live UTC reset countdown
  useEffect(() => {
    const timer = setInterval(() => {
      setCountdown(formatCountdown(usage.resetAtUtc));
    }, 1000);
    return () => clearInterval(timer);
  }, [usage.resetAtUtc]);

  // Live elapsed timer + progressive Gemini-style status messages while generating
  useEffect(() => {
    if (!isGenerating) {
      setElapsedMs(0);
      setLoadingStage(0);
      return;
    }

    const start = Date.now();
    const timer = setInterval(() => {
      const elapsed = Date.now() - start;
      setElapsedMs(elapsed);
      const stage = Math.min(
        LOADING_MESSAGES.length - 1,
        Math.floor(elapsed / 2200),
      );
      setLoadingStage(stage);
    }, 100);

    return () => clearInterval(timer);
  }, [isGenerating]);

  const refreshUsage = useCallback(async () => {
    try {
      const res = await fetch("/api/image-generator", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        configured?: boolean;
        usage?: UsageStats;
      };
      if (typeof data.configured === "boolean") {
        setConfigured(data.configured);
      }
      if (data.usage) {
        setUsage(data.usage);
      }
    } catch {
      // Ignore background refresh error
    }
  }, []);

  const activeMaxPromptLength =
    aspectRatio === "1:1" ? SQUARE_MAX_PROMPT_LENGTH : MAX_PROMPT_LENGTH;

  const handleGenerate = useCallback(
    async (overridePrompt?: string) => {
      const targetPrompt = (overridePrompt ?? prompt).trim();

      if (targetPrompt.length < 3) {
        setError("Please enter a prompt (at least 3 characters) to generate an image.");
        return;
      }

      if (targetPrompt.length > activeMaxPromptLength) {
        setError(
          aspectRatio === "1:1"
            ? `1:1 (FLUX.1 schnell) supports up to ${SQUARE_MAX_PROMPT_LENGTH.toLocaleString()} characters. Shorten your prompt or select 16:9, 9:16, 4:3, or 3:4.`
            : `Prompt is too long. Please keep it under ${MAX_PROMPT_LENGTH.toLocaleString()} characters.`,
        );
        return;
      }

      if (!configured) {
        setError(
          "Cloudflare credentials are not configured. Add CF_ACCOUNT_ID and CF_API_TOKEN to .env or .env.local and restart the server.",
        );
        return;
      }

      if (isGenerating) return;

      setError(null);
      setIsGenerating(true);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const response = await fetch("/api/image-generator", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: targetPrompt,
            aspectRatio,
            steps,
          }),
          signal: controller.signal,
        });

        const data = (await response.json().catch(() => null)) as {
          imageDataUrl?: string;
          mimeType?: string;
          aspectRatio?: AspectRatio;
          width?: number;
          height?: number;
          steps?: number;
          durationMs?: number;
          neuronsCost?: number;
          model?: string;
          usage?: UsageStats;
          error?: string;
          code?: string;
        } | null;

        if (!response.ok || !data?.imageDataUrl) {
          setError(
            data?.error ||
              `Image generation failed (HTTP ${response.status}). Please try again.`,
          );
          return;
        }

        const generated: GeneratedImageItem = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          prompt: targetPrompt,
          imageDataUrl: data.imageDataUrl,
          mimeType: data.mimeType || "image/png",
          aspectRatio: data.aspectRatio || aspectRatio,
          width: data.width || 1024,
          height: data.height || 1024,
          steps: data.steps || steps,
          durationMs: data.durationMs || 0,
          neuronsCost: data.neuronsCost || 200,
          model: data.model || model,
          createdAt: new Date().toISOString(),
        };

        setCurrentImage(generated);
        setSessionGallery((prev) => [generated, ...prev].slice(0, 12));

        if (data.usage) {
          setUsage(data.usage);
        } else {
          void refreshUsage();
        }
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") {
          setError("Generation was cancelled.");
        } else {
          setError(
            err instanceof Error
              ? `Network error: ${err.message}`
              : "Failed to connect to the local API server.",
          );
        }
      } finally {
        setIsGenerating(false);
        abortControllerRef.current = null;
      }
    },
    [activeMaxPromptLength, aspectRatio, configured, isGenerating, model, prompt, refreshUsage, steps],
  );

  const handleCancel = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const handleDownload = useCallback((item: GeneratedImageItem) => {
    try {
      const ext = getFileExtension(item.mimeType);
      const slug = item.prompt
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 32);
      const filename = `${slug || "ai-image"}-${item.width}x${item.height}.${ext}`;

      const link = document.createElement("a");
      link.href = item.imageDataUrl;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch {
      setError("Could not download the image. Try right-clicking the image and selecting Save Image As.");
    }
  }, []);

  const handleCopyPrompt = useCallback(async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      // Clipboard API may be unavailable
    }
  }, []);

  const lifeBarColorClass = useMemo(() => {
    if (usage.lifePercentage <= 10) return "bg-danger";
    if (usage.lifePercentage <= 25) return "bg-warning";
    return "bg-primary";
  }, [usage.lifePercentage]);

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Top Navigation */}
      <header className="sticky top-0 z-20 border-b border-border bg-surface/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface-muted px-2.5 py-1.5 text-xs font-medium text-foreground-muted transition-colors hover:text-foreground"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Home
            </Link>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <h1 className="text-sm font-semibold leading-tight sm:text-base">
                  Cloudflare AI Image Studio
                </h1>
                <p className="text-[11px] text-foreground-muted">
                  {model} • 1024×1024 • 4 Steps • Local Mode
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden rounded-full border border-border bg-surface-muted px-2.5 py-1 text-xs font-medium text-foreground-muted sm:inline-flex">
              No DB • Local JSON Tracker
            </span>
            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-border bg-surface text-foreground-muted transition-colors hover:bg-surface-muted hover:text-foreground"
            >
              {isDark ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        {/* Missing credentials warning */}
        {!configured && (
          <div className="flex items-start gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm">
            <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-warning" />
            <div className="space-y-1">
              <p className="font-semibold text-foreground">
                Cloudflare Workers AI credentials not detected
              </p>
              <p className="text-foreground-muted">
                Add <code className="rounded bg-surface-muted px-1 py-0.5 text-xs">CF_ACCOUNT_ID</code> and{" "}
                <code className="rounded bg-surface-muted px-1 py-0.5 text-xs">CF_API_TOKEN</code> to your{" "}
                <code className="rounded bg-surface-muted px-1 py-0.5 text-xs">.env</code> or{" "}
                <code className="rounded bg-surface-muted px-1 py-0.5 text-xs">.env.local</code> file, then restart{" "}
                <code className="rounded bg-surface-muted px-1 py-0.5 text-xs">npm run dev</code>.
              </p>
            </div>
          </div>
        )}

        {/* Neurons Life & Daily Quota Bar */}
        <section className="rounded-lg border border-border bg-surface p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-primary" />
              <h2 className="text-sm font-semibold">
                Daily Neurons Life (Free Tier: 10,000 / day)
              </h2>
            </div>
            <div className="flex items-center gap-3 text-xs text-foreground-muted">
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3.5 w-3.5" />
                Resets in <strong className="font-mono text-foreground">{countdown}</strong> (00:00 UTC)
              </span>
              <button
                type="button"
                onClick={refreshUsage}
                title="Refresh local usage stats"
                className="inline-flex items-center gap-1 rounded border border-border bg-surface-muted px-2 py-1 text-foreground-muted transition-colors hover:text-foreground"
              >
                <RefreshCw className="h-3 w-3" />
                Sync
              </button>
            </div>
          </div>

          {/* Life Progress Bar */}
          <div className="mt-3 space-y-1.5">
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-surface-muted">
              <div
                className={`h-full rounded-full transition-all duration-500 ${lifeBarColorClass}`}
                style={{ width: `${usage.lifePercentage}%` }}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-foreground-muted">
              <span>
                Tracked in{" "}
                <code className="rounded bg-surface-muted px-1.5 py-0.5 text-[11px] text-foreground">
                  {usage.trackingFile}
                </code>{" "}
                ({usage.dateUtc} UTC)
              </span>
              <span className="font-medium text-foreground">
                {usage.lifePercentage}% Neurons Life Remaining
              </span>
            </div>
          </div>

          {/* 4 Metric Tiles */}
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-md border border-border bg-surface-muted/60 p-3">
              <p className="text-xs text-foreground-muted">Generated Today</p>
              <p className="mt-1 text-xl font-bold text-foreground">
                {usage.imagesGenerated}
              </p>
            </div>
            <div className="rounded-md border border-border bg-surface-muted/60 p-3">
              <p className="text-xs text-foreground-muted">Est. Images Left</p>
              <p className="mt-1 text-xl font-bold text-primary">
                ~{usage.estimatedImagesLeft}
                <span className="ml-1 text-xs font-normal text-foreground-muted">
                  / {usage.maxDailyImages}
                </span>
              </p>
            </div>
            <div className="rounded-md border border-border bg-surface-muted/60 p-3">
              <p className="text-xs text-foreground-muted">Neurons Remaining</p>
              <p className="mt-1 text-xl font-bold text-foreground">
                {usage.neuronsRemaining.toLocaleString()}
              </p>
            </div>
            <div className="rounded-md border border-border bg-surface-muted/60 p-3">
              <p className="text-xs text-foreground-muted">Neurons Used</p>
              <p className="mt-1 text-xl font-bold text-foreground">
                {usage.neuronsUsed.toLocaleString()}
                <span className="ml-1 text-xs font-normal text-foreground-muted">
                  / 10k
                </span>
              </p>
            </div>
          </div>

          {usage.estimatedImagesLeft === 0 && (
            <div className="mt-3 rounded-md border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger">
              Local tracker estimates your 10,000 daily free Neurons are used up for today ({usage.dateUtc} UTC). Cloudflare resets the free quota at 00:00 UTC.
            </div>
          )}
        </section>

        {/* Main Workspace: Prompt Controls + Preview Canvas */}
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Column: Prompt & Controls */}
          <section className="space-y-4 lg:col-span-5">
            <div className="rounded-lg border border-border bg-surface p-4 shadow-sm sm:p-5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="prompt-input"
                  className="text-sm font-semibold text-foreground"
                >
                  Image Prompt
                </label>
                {prompt.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPrompt("")}
                    disabled={isGenerating}
                    className="inline-flex items-center gap-1 text-xs text-foreground-muted transition-colors hover:text-danger disabled:opacity-50"
                  >
                    <Trash2 className="h-3 w-3" />
                    Clear
                  </button>
                )}
              </div>

              <textarea
                id="prompt-input"
                rows={5}
                value={prompt}
                onChange={(e) => {
                  setPrompt(e.target.value);
                  if (error) setError(null);
                }}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                    e.preventDefault();
                    void handleGenerate();
                  }
                }}
                disabled={isGenerating}
                placeholder="Describe the image you want to create... (Ctrl/Cmd + Enter to generate)"
                className="mt-2 w-full resize-y rounded-md border border-border bg-background px-3 py-2.5 text-sm text-foreground placeholder:text-foreground-muted focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/20 disabled:opacity-60"
              />

              <div className="mt-1.5 flex items-center justify-between text-[11px] text-foreground-muted">
                <span>Press Ctrl/Cmd + Enter to generate</span>
                <span
                  className={
                    prompt.length > activeMaxPromptLength
                      ? "font-semibold text-danger"
                      : undefined
                  }
                >
                  {prompt.length.toLocaleString()} /{" "}
                  {activeMaxPromptLength.toLocaleString()}
                </span>
              </div>

              {/* Aspect Ratio & Steps */}
              <div className="mt-4 space-y-3">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="block text-xs font-medium text-foreground-muted">
                      Aspect Ratio
                    </span>
                    <span className="text-[11px] text-foreground-muted">
                      {aspectRatio === "1:1"
                        ? "FLUX.1 [schnell]"
                        : "Leonardo Lucid Origin"}
                    </span>
                  </div>
                  <div className="mt-1.5 grid grid-cols-5 gap-1.5">
                    {ASPECT_RATIO_OPTIONS.map((option) => {
                      const active = aspectRatio === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          disabled={isGenerating}
                          onClick={() => setAspectRatio(option.value)}
                          className={`flex flex-col items-center justify-center rounded-md border px-2 py-2 text-center transition-colors disabled:opacity-60 ${
                            active
                              ? "border-primary bg-primary/10 text-primary"
                              : "border-border bg-background text-foreground-muted hover:border-primary/40 hover:text-foreground"
                          }`}
                        >
                          <span className="text-xs font-semibold">
                            {option.label}
                          </span>
                          <span className="text-[10px] opacity-80">
                            {option.dimensions}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="steps-select"
                    className="block text-xs font-medium text-foreground-muted"
                  >
                    Diffusion Steps
                  </label>
                  <select
                    id="steps-select"
                    value={steps}
                    onChange={(e) => setSteps(Number(e.target.value))}
                    disabled={isGenerating}
                    className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-2 text-sm text-foreground focus:border-primary focus:outline-none disabled:opacity-60"
                  >
                    <option value={4}>4 Steps (Recommended)</option>
                    <option value={2}>2 Steps (Ultra Fast)</option>
                    <option value={6}>6 Steps (More Detail)</option>
                    <option value={8}>8 Steps (Max Detail)</option>
                  </select>
                </div>
              </div>

              {/* Error Alert */}
              {error && (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2.5 rounded-md border border-danger/40 bg-danger/10 p-3 text-xs text-danger"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="flex-1 leading-relaxed">{error}</div>
                </div>
              )}

              {/* Action Buttons */}
              <div className="mt-4 flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleGenerate()}
                  disabled={isGenerating || prompt.trim().length < 3}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition-opacity hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  {isGenerating ? "Generating..." : "Generate Image"}
                </button>

                {isGenerating && (
                  <button
                    type="button"
                    onClick={handleCancel}
                    className="rounded-md border border-border bg-surface-muted px-3 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-danger/10 hover:text-danger"
                  >
                    Cancel
                  </button>
                )}
              </div>
            </div>

            {/* Quick Prompt Ideas */}
            <div className="rounded-lg border border-border bg-surface p-4 shadow-sm">
              <p className="text-xs font-semibold uppercase tracking-wider text-foreground-muted">
                Try an Example Prompt
              </p>
              <div className="mt-2.5 space-y-2">
                {SAMPLE_PROMPTS.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    disabled={isGenerating}
                    onClick={() => setPrompt(sample)}
                    className="block w-full rounded-md border border-border bg-surface-muted/50 px-3 py-2 text-left text-xs text-foreground-muted transition-colors hover:border-primary/40 hover:text-foreground disabled:opacity-50"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* Right Column: Gemini-Style Loader / Image Preview / Download */}
          <section className="space-y-4 lg:col-span-7">
            <div className="rounded-lg border border-border bg-surface p-4 shadow-sm sm:p-5">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ImageIcon className="h-4 w-4 text-primary" />
                  <h2 className="text-sm font-semibold">Output Preview</h2>
                </div>
                {currentImage && !isGenerating && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyPrompt(currentImage.prompt)}
                      className="inline-flex items-center gap-1 rounded-md border border-border bg-surface-muted px-2.5 py-1.5 text-xs font-medium text-foreground-muted transition-colors hover:text-foreground"
                    >
                      {copiedPrompt ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-success" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy Prompt
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownload(currentImage)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-95"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </button>
                  </div>
                )}
              </div>

              {/* Dynamic Aspect Preview Box */}
              <div
                className={`relative mx-auto max-h-[680px] w-full overflow-hidden rounded-lg border border-border bg-surface-muted ${
                  ASPECT_RATIO_OPTIONS.find(
                    (opt) =>
                      opt.value ===
                      (isGenerating
                        ? aspectRatio
                        : currentImage?.aspectRatio || aspectRatio),
                  )?.aspectClass || "aspect-square"
                }`}
              >
                {isGenerating ? (
                  /* Gemini-style Shimmer & Sparkle Loading Animation */
                  <div className="gemini-loader-canvas relative flex h-full w-full flex-col items-center justify-center p-6 text-center">
                    <div className="gemini-shimmer-beam pointer-events-none absolute inset-0" />

                    <div className="relative z-10 flex flex-col items-center space-y-4">
                      <div className="gemini-sparkle-icon flex h-16 w-16 items-center justify-center rounded-2xl border border-primary/30 bg-surface/80 shadow-lg backdrop-blur-sm">
                        <svg
                          viewBox="0 0 24 24"
                          className="h-9 w-9 text-primary"
                          fill="currentColor"
                          aria-hidden="true"
                        >
                          <path d="M12 2L14.4 9.6L22 12L14.4 14.4L12 22L9.6 14.4L2 12L9.6 9.6L12 2Z" />
                        </svg>
                      </div>

                      <div className="space-y-1.5">
                        <p className="text-sm font-semibold text-foreground sm:text-base">
                          {LOADING_MESSAGES[loadingStage]}
                        </p>
                        <p className="font-mono text-xs text-foreground-muted">
                          {aspectRatio} (
                          {
                            ASPECT_RATIO_OPTIONS.find(
                              (opt) => opt.value === aspectRatio,
                            )?.dimensions
                          }
                          ) • {steps} steps • {(elapsedMs / 1000).toFixed(1)}s
                        </p>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="h-2 w-2 animate-bounce rounded-full bg-primary [animation-delay:-0.3s]" />
                        <span className="h-2 w-2 animate-bounce rounded-full bg-accent [animation-delay:-0.15s]" />
                        <span className="h-2 w-2 animate-bounce rounded-full bg-primary" />
                      </div>
                    </div>
                  </div>
                ) : currentImage ? (
                  <img
                    src={currentImage.imageDataUrl}
                    alt={currentImage.prompt}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-surface text-foreground-muted shadow-sm">
                      <Layers className="h-6 w-6" />
                    </div>
                    <p className="mt-3 text-sm font-medium text-foreground">
                      Your generated image will appear here
                    </p>
                    <p className="mt-1 max-w-sm text-xs text-foreground-muted">
                      Enter a prompt on the left and click Generate Image. Defaults to 1024×1024 at 4 steps (~40–50 images/day free).
                    </p>
                  </div>
                )}
              </div>

              {/* Image Metadata Footer */}
              {currentImage && !isGenerating && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface-muted/50 px-3 py-2 text-xs text-foreground-muted">
                  <span className="truncate font-medium text-foreground">
                    “{currentImage.prompt}”
                  </span>
                  <span className="shrink-0 font-mono">
                    {currentImage.width}×{currentImage.height} • {currentImage.steps} steps •{" "}
                    {(currentImage.durationMs / 1000).toFixed(2)}s • ~{currentImage.neuronsCost} neurons
                  </span>
                </div>
              )}
            </div>

            {/* Session Gallery (current browser session) */}
            {sessionGallery.length > 1 && (
              <div className="rounded-lg border border-border bg-surface p-4 shadow-sm">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground-muted">
                  Session Gallery ({sessionGallery.length})
                </h3>
                <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4">
                  {sessionGallery.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setCurrentImage(item)}
                      className={`group relative aspect-square overflow-hidden rounded-md border transition-all ${
                        currentImage?.id === item.id
                          ? "border-primary ring-2 ring-ring/30"
                          : "border-border hover:border-primary/50"
                      }`}
                    >
                      <img
                        src={item.imageDataUrl}
                        alt={item.prompt}
                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Local File History Log */}
            {usage.history.length > 0 && (
              <div className="rounded-lg border border-border bg-surface p-4 shadow-sm">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground-muted">
                  Today&apos;s Local Log ({usage.history.length} recent)
                </h3>
                <div className="mt-2.5 max-h-48 space-y-1.5 overflow-y-auto pr-1">
                  {usage.history.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center justify-between gap-3 rounded-md border border-border bg-surface-muted/40 px-3 py-1.5 text-xs"
                    >
                      <span className="truncate text-foreground">
                        {entry.prompt}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-foreground-muted">
                        {entry.width}×{entry.height} • {entry.steps}s •{" "}
                        {(entry.durationMs / 1000).toFixed(1)}s
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}

