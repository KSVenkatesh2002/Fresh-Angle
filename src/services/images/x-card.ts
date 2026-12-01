import sharp from "sharp";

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
  const headlineStartY = metric ? 225 : 245;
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

