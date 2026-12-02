import sharp from "sharp";
import { z } from "zod";
import { defaultAiChain } from "@/services/ai/fallback";

export interface XInsightCardInput {
  category: string;
  headline: string;
  keyMetric?: string;
  takeaway: string;
  sourceName?: string;
  backdropBuffer?: Buffer;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapText(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let current = "";

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines) break;
    }
  }

  if (lines.length < maxLines && current) {
    lines.push(current);
  }

  if (lines.length === maxLines && words.join(" ").length > lines.join(" ").length) {
    const last = lines[maxLines - 1] ?? "";
    lines[maxLines - 1] =
      last.length > maxCharsPerLine - 1
        ? `${last.slice(0, maxCharsPerLine - 1).trimEnd()}…`
        : `${last.trimEnd()}…`;
  }

  return lines;
}

/**
 * Renders a crisp 1200x675 WebP editorial insight card for X (Twitter) using SVG + sharp.
 * Communicates the core story, stat, and takeaway cleanly with zero AI text distortion.
 */
export async function generateXInsightCard(input: XInsightCardInput): Promise<Buffer> {
  const width = 1200;
  const height = 675;

  const category = input.category.trim().toUpperCase().slice(0, 28) || "AI BRIEFING";
  const headlineLines = wrapText(input.headline, 34, 3);
  const takeawayLines = wrapText(input.takeaway, 62, 2);
  const metric = input.keyMetric?.trim().slice(0, 48);
  const source = input.sourceName?.trim().slice(0, 36) || "freshangle.vercel.app";

  const hasBackdrop = Boolean(input.backdropBuffer);
  const headlineStartY = metric ? 245 : 245;
  const headlineTspans = headlineLines
    .map(
      (line, idx) =>
        `<tspan x="72" dy="${idx === 0 ? 0 : 62}">${escapeXml(line)}</tspan>`,
    )
    .join("");

  const takeawayStartY = headlineStartY + headlineLines.length * 62 + 34;
  const takeawayTspans = takeawayLines
    .map(
      (line, idx) =>
        `<tspan x="72" dy="${idx === 0 ? 0 : 36}">${escapeXml(line)}</tspan>`,
    )
    .join("");

  const svg = `
  <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#07111a" stop-opacity="${hasBackdrop ? "0.90" : "1"}" />
        <stop offset="55%" stop-color="#0b1926" stop-opacity="${hasBackdrop ? "0.84" : "1"}" />
        <stop offset="100%" stop-color="#08242c" stop-opacity="${hasBackdrop ? "0.80" : "1"}" />
      </linearGradient>
      <linearGradient id="accentBar" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#10b981" />
        <stop offset="100%" stop-color="#06b6d4" />
      </linearGradient>
    </defs>

    <rect width="${width}" height="${height}" fill="url(#bgGrad)" />
    <rect x="0" y="0" width="${width}" height="8" fill="url(#accentBar)" />

    <!-- Subtle editorial grid -->
    <g stroke="#1e3a4c" stroke-opacity="0.28" stroke-width="1">
      <line x1="72" y1="128" x2="1128" y2="128" />
      <line x1="72" y1="572" x2="1128" y2="572" />
    </g>

    <!-- Category pill -->
    <rect x="72" y="54" width="${Math.max(150, category.length * 13 + 44)}" height="42" rx="21" fill="#10b981" fill-opacity="0.16" stroke="#10b981" stroke-opacity="0.55" />
    <text x="94" y="81" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="18" font-weight="700" letter-spacing="1.8" fill="#34d399">${escapeXml(category)}</text>

    <!-- Brand mark -->
    <text x="1128" y="81" text-anchor="end" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="22" font-weight="700" fill="#e2e8f0">Fresh Angle</text>

    ${
      metric
        ? `
    <!-- Key Metric Pill -->
    <rect x="72" y="152" width="${Math.min(1056, Math.max(240, metric.length * 13 + 44))}" height="42" rx="8" fill="#06b6d4" fill-opacity="0.15" stroke="#22d3ee" stroke-opacity="0.45" />
    <text x="92" y="179" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="700" fill="#67e8f9">${escapeXml(metric)}</text>
    `
        : ""
    }

    <!-- Main Headline -->
    <text x="72" y="${headlineStartY}" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="50" font-weight="800" fill="#f8fafc">${headlineTspans}</text>

    <!-- Takeaway -->
    <text x="72" y="${takeawayStartY}" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="26" font-weight="500" fill="#cbd5e1">${takeawayTspans}</text>

    <!-- Footer -->
    <text x="72" y="620" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="600" fill="#94a3b8">Source: ${escapeXml(source)}</text>
    <text x="1128" y="620" text-anchor="end" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="600" fill="#34d399">@FreshAngleTech</text>
  </svg>`;

  const svgBuffer = Buffer.from(svg);

  if (input.backdropBuffer) {
    const base = await sharp(input.backdropBuffer)
      .resize(width, height, { fit: "cover" })
      .composite([{ input: svgBuffer, top: 0, left: 0 }])
      .webp({ quality: 86 })
      .toBuffer();
    return base;
  }

  return sharp(svgBuffer).webp({ quality: 86 }).toBuffer();
}

export interface VisualInfographicInput {
  category: string;
  headline: string;
  beforeTitle: string;
  beforePoints: string[];
  howLabel: string;
  howMetric: string;
  afterTitle: string;
  afterPoints: string[];
  takeaway: string;
  sourceName?: string;
  variant?: "x" | "blog";
}

function renderBulletLines(
  points: string[],
  x: number,
  startY: number,
  bulletColor: string,
): string {
  return points
    .slice(0, 3)
    .map((pt, idx) => {
      const y = startY + idx * 54;
      const lines = wrapText(pt, 25, 2);
      const tspans = lines
        .map(
          (line, lineIdx) =>
            `<tspan x="${x + 22}" dy="${lineIdx === 0 ? 0 : 24}">${escapeXml(line)}</tspan>`,
        )
        .join("");
      return `
        <circle cx="${x + 6}" cy="${y - 6}" r="5" fill="${bulletColor}" />
        <text x="${x + 22}" y="${y}" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="500" fill="#e2e8f0">${tspans}</text>
      `;
    })
    .join("");
}

/**
 * Renders a 1200x675 WebP Before -> Mechanism -> After visual diagram card
 * so a reader understands the entire post directly from the image itself.
 */
export async function generateVisualInfographicCard(
  input: VisualInfographicInput,
): Promise<Buffer> {
  const isBlog = input.variant === "blog";
  const width = 1200;
  const height = isBlog ? 630 : 675;
  const panelHeight = isBlog ? 316 : 350;
  const bulletStartY = isBlog ? 330 : 344;
  const centerBoxY = isBlog ? 276 : 294;
  const arrowY = isBlog ? 354 : 372;
  const footerBoxY = isBlog ? 526 : 568;
  const footerTextY = isBlog ? 555 : 597;
  const footerMetaY = isBlog ? 604 : 646;
  const brandHandle = isBlog ? "freshangle.vercel.app" : "@FreshAngleTech";

  const category = input.category.trim().toUpperCase().slice(0, 26) || "AI BREAKDOWN";
  const headlineLines = wrapText(input.headline, 44, 2);
  const headlineTspans = headlineLines
    .map(
      (line, idx) =>
        `<tspan x="56" dy="${idx === 0 ? 0 : 44}">${escapeXml(line)}</tspan>`,
    )
    .join("");

  const howLabelLines = wrapText(input.howLabel, 17, 2);
  const howLabelTspans = howLabelLines
    .map(
      (line, idx) =>
        `<tspan x="600" dy="${idx === 0 ? 0 : 24}">${escapeXml(line)}</tspan>`,
    )
    .join("");

  const howMetricLines = wrapText(input.howMetric, 18, 2);
  const howMetricTspans = howMetricLines
    .map(
      (line, idx) =>
        `<tspan x="600" dy="${idx === 0 ? 0 : 22}">${escapeXml(line)}</tspan>`,
    )
    .join("");

  const takeawayLines = wrapText(input.takeaway, 78, 1);
  const source = input.sourceName?.trim().slice(0, 34) || "Fresh Angle Editorial";

  const svg = `
  <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="diagramBg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#070f18" />
        <stop offset="100%" stop-color="#0c1b29" />
      </linearGradient>
      <linearGradient id="topAccent" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#f59e0b" />
        <stop offset="50%" stop-color="#06b6d4" />
        <stop offset="100%" stop-color="#10b981" />
      </linearGradient>
    </defs>

    <rect width="${width}" height="${height}" fill="url(#diagramBg)" />
    <rect x="0" y="0" width="${width}" height="7" fill="url(#topAccent)" />

    <!-- Header -->
    <rect x="56" y="32" width="${Math.max(140, category.length * 12 + 38)}" height="34" rx="17" fill="#06b6d4" fill-opacity="0.16" stroke="#22d3ee" stroke-opacity="0.5" />
    <text x="75" y="55" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="15" font-weight="700" letter-spacing="1.5" fill="#67e8f9">${escapeXml(category)}</text>
    <text x="1144" y="55" text-anchor="end" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="700" fill="#e2e8f0">Fresh Angle</text>

    <!-- Main Title -->
    <text x="56" y="112" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="38" font-weight="800" fill="#f8fafc">${headlineTspans}</text>

    <!-- BEFORE PANEL (Left) -->
    <rect x="56" y="190" width="420" height="${panelHeight}" rx="18" fill="#1b1216" stroke="#f43f5e" stroke-opacity="0.55" stroke-width="2" />
    <rect x="78" y="210" width="128" height="30" rx="8" fill="#f43f5e" fill-opacity="0.2" />
    <text x="142" y="230" text-anchor="middle" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="14" font-weight="800" letter-spacing="1.2" fill="#fda4af">PROBLEM</text>
    <text x="78" y="274" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="25" font-weight="700" fill="#ffe4e6">${escapeXml(input.beforeTitle.slice(0, 28))}</text>
    <line x1="78" y1="292" x2="454" y2="292" stroke="#f43f5e" stroke-opacity="0.25" />
    ${renderBulletLines(input.beforePoints, 78, bulletStartY, "#fb7185")}

    <!-- CENTER FLOW ARROW & MECHANISM -->
    <line x1="484" y1="${arrowY}" x2="700" y2="${arrowY}" stroke="#22d3ee" stroke-width="4" stroke-dasharray="8 6" />
    <polygon points="716,${arrowY} 694,${arrowY - 14} 694,${arrowY + 14}" fill="#22d3ee" />
    <rect x="498" y="${centerBoxY}" width="204" height="156" rx="16" fill="#0b2333" stroke="#22d3ee" stroke-width="2" />
    <text x="600" y="${centerBoxY + 30}" text-anchor="middle" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="13" font-weight="800" letter-spacing="1.4" fill="#67e8f9">SOLUTION</text>
    <text x="600" y="${centerBoxY + 62}" text-anchor="middle" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="20" font-weight="800" fill="#f8fafc">${howLabelTspans}</text>
    <text x="600" y="${centerBoxY + 116}" text-anchor="middle" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="17" font-weight="700" fill="#34d399">${howMetricTspans}</text>

    <!-- AFTER PANEL (Right) -->
    <rect x="724" y="190" width="420" height="${panelHeight}" rx="18" fill="#0d1f1d" stroke="#10b981" stroke-opacity="0.65" stroke-width="2" />
    <rect x="746" y="210" width="128" height="30" rx="8" fill="#10b981" fill-opacity="0.2" />
    <text x="810" y="230" text-anchor="middle" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="14" font-weight="800" letter-spacing="1.2" fill="#6ee7b7">RESULT</text>
    <text x="746" y="274" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="25" font-weight="700" fill="#ecfdf5">${escapeXml(input.afterTitle.slice(0, 28))}</text>
    <line x1="746" y1="292" x2="1122" y2="292" stroke="#10b981" stroke-opacity="0.25" />
    ${renderBulletLines(input.afterPoints, 746, bulletStartY, "#34d399")}

    <!-- Footer Takeaway -->
    <rect x="56" y="${footerBoxY}" width="1088" height="46" rx="10" fill="#102130" />
    <text x="74" y="${footerTextY}" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="19" font-weight="600" fill="#e2e8f0">${escapeXml(takeawayLines[0] || "")}</text>

    <text x="56" y="${footerMetaY}" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="17" font-weight="600" fill="#94a3b8">Source: ${escapeXml(source)}</text>
    <text x="1144" y="${footerMetaY}" text-anchor="end" font-family="Inter, DejaVu Sans, Arial, sans-serif" font-size="17" font-weight="600" fill="#34d399">${escapeXml(brandHandle)}</text>
  </svg>`;

  return sharp(Buffer.from(svg)).webp({ quality: 88 }).toBuffer();
}

const storyDiagramSchema = z.object({
  cardHeadline: z.string().min(12).max(86),
  beforeTitle: z.string().min(5).max(28),
  beforePoints: z.array(z.string().min(5).max(52)).min(2).max(3),
  howLabel: z.string().min(4).max(32),
  howMetric: z.string().min(4).max(36),
  afterTitle: z.string().min(5).max(28),
  afterPoints: z.array(z.string().min(5).max(52)).min(2).max(3),
  takeaway: z.string().min(15).max(78),
});

/**
 * Generates a Before -> Solution -> After visual diagram directly from article
 * title, category, and summary so both blog covers and X cards explain the post visually.
 */
export async function generateStoryDiagramCover(input: {
  title: string;
  category: string;
  summary?: string;
  sourceName?: string;
  variant?: "x" | "blog";
}): Promise<Buffer> {
  const prompt = `Turn this tech/AI article into a crystal-clear Before -> Solution -> After visual diagram.

TITLE: ${input.title}
CATEGORY: ${input.category}
SUMMARY / CONTENT: ${input.summary?.slice(0, 1200) || input.title}

Rules:
- Anyone looking ONLY at the diagram must understand the entire post without reading the article.
- Use concrete numbers, mechanisms, and short scannable phrases.
- cardHeadline (<=86 chars)
- beforeTitle (<=28 chars), beforePoints (2-3 bullets, <=52 chars each)
- howLabel (<=32 chars), howMetric (<=36 chars)
- afterTitle (<=28 chars), afterPoints (2-3 bullets, <=52 chars each)
- takeaway (1 punchy sentence <=78 chars)

Return JSON ONLY with keys: cardHeadline, beforeTitle, beforePoints, howLabel, howMetric, afterTitle, afterPoints, takeaway`;

  const { data } = await defaultAiChain.generateValidatedJson(
    {
      system: "You are a sharp technical editor turning complex AI news into crystal-clear visual diagrams.",
      prompt,
      temperature: 0.4,
      maxTokens: 600,
    },
    storyDiagramSchema,
  );

  return generateVisualInfographicCard({
    category: input.category,
    headline: data.cardHeadline,
    beforeTitle: data.beforeTitle,
    beforePoints: data.beforePoints,
    howLabel: data.howLabel,
    howMetric: data.howMetric,
    afterTitle: data.afterTitle,
    afterPoints: data.afterPoints,
    takeaway: data.takeaway,
    sourceName: input.sourceName,
    variant: input.variant ?? "blog",
  });
}


