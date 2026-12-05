import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { getCoverImage } from "@/services/images/cover";

const SAMPLES = [
  {
    id: "security",
    title: "Unpacking the Secondhand 5G Router Backdoor Threat",
    category: "Security",
    keyword: "5G router security",
    summary:
      "A secondhand Arcadyan AW1000 5G router carried a hidden Tailscale VPN backdoor baked into its read-only system partition, exposing the buyer's home LAN even after a factory reset.",
  },
  {
    id: "ai",
    title: "NVIDIA Nemotron 3.5 Parse Cuts Document Parser Loops by 77%",
    category: "AI",
    keyword: "AI document parser",
    summary:
      "NVIDIA open-sourced 18.8M synthetic examples and used reinforcement learning with verifiable rewards to stop AI parsers from getting trapped in infinite repetition loops on dense tables.",
  },
  {
    id: "cloud",
    title: "Why Multi-Region Cloud Failover Quietly Breaks Stateful Databases",
    category: "Cloud",
    keyword: "cloud database failover",
    summary:
      "During regional cloud outages, asynchronous replication lag causes split-brain writes when traffic shifts across continents faster than database state can synchronize.",
  },
];

async function main(): Promise<void> {
  const outDir =
    process.argv[2] ||
    "/home/dialedin/.gemini/antigravity/brain/df77a502-d0b8-4707-bcf0-4c180596a53a/scratch/metaphor-samples";
  fs.mkdirSync(outDir, { recursive: true });

  for (const sample of SAMPLES) {
    console.log(`\n============================================================`);
    console.log(`SAMPLE [${sample.id.toUpperCase()}]: ${sample.title}`);
    console.log(`============================================================`);

    const result = await getCoverImage({
      prompt: sample.title,
      keyword: sample.keyword,
      title: sample.title,
      category: sample.category,
      altText: sample.title,
      summary: sample.summary,
      useDiagram: false,
      onAttempt: ({ attempt, brief, blogBuffer, xBuffer, verification }) => {
        const attemptBlog = path.join(outDir, `${sample.id}-attempt-${attempt}-blog.webp`);
        const attemptX = path.join(outDir, `${sample.id}-attempt-${attempt}-x.webp`);
        fs.writeFileSync(attemptBlog, blogBuffer);
        fs.writeFileSync(attemptX, xBuffer);

        console.log(`\n--- Attempt ${attempt} ---`);
        console.log("Brief:", JSON.stringify(brief, null, 2));
        console.log("Checklist:", JSON.stringify(verification.checklist, null, 2));
        console.log("Forbidden:", JSON.stringify(verification.forbidden, null, 2));
        console.log("Scores:", JSON.stringify(verification.scores));
        console.log(`Pass: ${verification.pass} | Status: ${verification.status} | Reason: ${verification.reason}`);
        console.log(`Saved attempt files: ${attemptBlog}, ${attemptX}`);
      },
    });

    const blogPath = path.join(outDir, `${sample.id}-blog-1200x630.webp`);
    fs.writeFileSync(blogPath, result.buffer);
    if (result.xBuffer) {
      const xPath = path.join(outDir, `${sample.id}-x-1200x675.webp`);
      fs.writeFileSync(xPath, result.xBuffer);
    }
    console.log(
      `\nFINAL [${sample.id}]: source=${result.source}, status=${result.status}, attempts=${result.attempts}, altText="${result.altText}"`,
    );
  }
}

main().catch((err) => {
  console.error("Sample generation failed:", err);
  process.exit(1);
});
