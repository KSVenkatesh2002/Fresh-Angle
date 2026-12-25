import fs from "node:fs/promises";
import path from "node:path";

export const DAILY_NEURON_LIMIT = 10_000;
export const STANDARD_NEURONS_PER_IMAGE = 200; // ~200 neurons for 1024x1024 @ 4 steps on flux-1-schnell
export const MAX_HISTORY_ITEMS = 30;

export const USAGE_FILE_PATH = path.join(
  process.cwd(),
  ".cache",
  "cf-image-usage.json",
);

export interface GenerationRecord {
  id: string;
  prompt: string;
  width: number;
  height: number;
  steps: number;
  neuronsCost: number;
  durationMs: number;
  createdAt: string;
}

interface StoredUsageFile {
  dateUtc: string;
  imagesGenerated: number;
  neuronsUsed: number;
  history: GenerationRecord[];
}

export interface UsageStats {
  dateUtc: string;
  imagesGenerated: number;
  neuronsUsed: number;
  neuronsRemaining: number;
  dailyNeuronLimit: number;
  neuronsPerImage: number;
  estimatedImagesLeft: number;
  maxDailyImages: number;
  lifePercentage: number;
  resetAtUtc: string;
  trackingFile: string;
  history: GenerationRecord[];
}

// Serialize file writes in-process to avoid race conditions on concurrent requests
let writeQueue: Promise<void> = Promise.resolve();

function getUtcDateString(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

function getNextUtcMidnightIso(date = new Date()): string {
  const nextMidnight = new Date(
    Date.UTC(
      date.getUTCFullYear(),
      date.getUTCMonth(),
      date.getUTCDate() + 1,
      0,
      0,
      0,
      0,
    ),
  );
  return nextMidnight.toISOString();
}

export function estimateNeuronCost(
  width: number,
  height: number,
  steps: number,
): number {
  const areaRatio = (width * height) / (1024 * 1024);
  const stepRatio = steps / 4;
  return Math.max(25, Math.round(STANDARD_NEURONS_PER_IMAGE * areaRatio * stepRatio));
}

function createFreshDayState(dateUtc = getUtcDateString()): StoredUsageFile {
  return {
    dateUtc,
    imagesGenerated: 0,
    neuronsUsed: 0,
    history: [],
  };
}

async function readUsageFile(): Promise<StoredUsageFile> {
  const todayUtc = getUtcDateString();
  try {
    const raw = await fs.readFile(USAGE_FILE_PATH, "utf-8");
    const parsed = JSON.parse(raw) as Partial<StoredUsageFile>;

    if (
      !parsed ||
      typeof parsed.dateUtc !== "string" ||
      parsed.dateUtc !== todayUtc
    ) {
      // New UTC day -> reset daily counters
      const fresh = createFreshDayState(todayUtc);
      await writeUsageFileAtomic(fresh);
      return fresh;
    }

    return {
      dateUtc: todayUtc,
      imagesGenerated:
        typeof parsed.imagesGenerated === "number" &&
        Number.isFinite(parsed.imagesGenerated) &&
        parsed.imagesGenerated >= 0
          ? parsed.imagesGenerated
          : 0,
      neuronsUsed:
        typeof parsed.neuronsUsed === "number" &&
        Number.isFinite(parsed.neuronsUsed) &&
        parsed.neuronsUsed >= 0
          ? parsed.neuronsUsed
          : 0,
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY_ITEMS) : [],
    };
  } catch {
    const fresh = createFreshDayState(todayUtc);
    await writeUsageFileAtomic(fresh);
    return fresh;
  }
}

async function writeUsageFileAtomic(data: StoredUsageFile): Promise<void> {
  const dir = path.dirname(USAGE_FILE_PATH);
  await fs.mkdir(dir, { recursive: true });
  const tempPath = `${USAGE_FILE_PATH}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(tempPath, JSON.stringify(data, null, 2), "utf-8");
  await fs.rename(tempPath, USAGE_FILE_PATH);
}

function toUsageStats(state: StoredUsageFile): UsageStats {
  const neuronsRemaining = Math.max(0, DAILY_NEURON_LIMIT - state.neuronsUsed);
  const estimatedImagesLeft = Math.floor(
    neuronsRemaining / STANDARD_NEURONS_PER_IMAGE,
  );
  const maxDailyImages = Math.floor(
    DAILY_NEURON_LIMIT / STANDARD_NEURONS_PER_IMAGE,
  );
  const lifePercentage = Math.max(
    0,
    Math.min(100, Math.round((neuronsRemaining / DAILY_NEURON_LIMIT) * 100)),
  );

  return {
    dateUtc: state.dateUtc,
    imagesGenerated: state.imagesGenerated,
    neuronsUsed: state.neuronsUsed,
    neuronsRemaining,
    dailyNeuronLimit: DAILY_NEURON_LIMIT,
    neuronsPerImage: STANDARD_NEURONS_PER_IMAGE,
    estimatedImagesLeft,
    maxDailyImages,
    lifePercentage,
    resetAtUtc: getNextUtcMidnightIso(),
    trackingFile: ".cache/cf-image-usage.json",
    history: state.history,
  };
}

export async function getUsageStats(): Promise<UsageStats> {
  const state = await readUsageFile();
  return toUsageStats(state);
}

export async function recordGeneration(
  record: Omit<GenerationRecord, "id" | "createdAt">,
): Promise<UsageStats> {
  let updatedStats: UsageStats | null = null;

  const task = writeQueue.then(async () => {
    const state = await readUsageFile();
    const entry: GenerationRecord = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      createdAt: new Date().toISOString(),
      ...record,
    };

    const nextState: StoredUsageFile = {
      dateUtc: state.dateUtc,
      imagesGenerated: state.imagesGenerated + 1,
      neuronsUsed: state.neuronsUsed + record.neuronsCost,
      history: [entry, ...state.history].slice(0, MAX_HISTORY_ITEMS),
    };

    await writeUsageFileAtomic(nextState);
    updatedStats = toUsageStats(nextState);
  });

  writeQueue = task.catch(() => undefined);
  await task;

  if (!updatedStats) {
    return getUsageStats();
  }
  return updatedStats;
}

