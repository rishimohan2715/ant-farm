import "dotenv/config";
import express from "express";
import { ethers } from "ethers";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Request, Response } from "express";
import { ACOWorkerPool, WorkerTask, WorkerResult } from "./workerPool.js";

type Point = { x: number; y: number };
type AlgorithmMode = "aco" | "bfs" | "astar";
type MazeDefinition = {
  width: number;
  height: number;
  grid: number[][];
  start: Point;
  end: Point;
  branchTargets: Point[];
  complexity: number;
  label: string;
  solutionPath: Point[];
  threshold: number;
};

type MazeResponse = {
  width: number;
  height: number;
  grid: number[][];
  start: Point;
  end: Point;
  branchTargets: Point[];
  complexity: number;
  label: string;
  contractAddress?: string;
};
type RunResponse = {
  shortestPath: Point[];
  distance: number;
  algorithm?: AlgorithmMode;
  solverMs?: number;
  solverOptimal?: boolean;
  proofModeUsed?: AnalyticsRun["mode"];
  commitGasUsed?: string;
  verificationGasUsed?: string;
  totalGasUsed?: string;
  totalCostWei?: string;
  totalCostEth?: string;
  reward: string;
  balance: string;
  runner: string;
  userId: string;
  txHash: string;
  blockNumber: number;
  contractAddress: string;
  verified: boolean;
  complexity: number;
  label: string;
};
type AnalyticsRun = {
  mode: "direct" | "hash-zk" | "groth16";
  ant: string;
  distance: number;
  reward: string;
  txHash: string;
  blockNumber: number;
};
type AnalyticsResponse = {
  contractAddress: string;
  complexity: number;
  label: string;
  totalVerifiedRuns: number;
  totalPathCommits: number;
  totalRewardsMinted: string;
  avgVerifiedDistance: number;
  uniqueAnts: number;
  modeBreakdown: {
    direct: number;
    hashZk: number;
    groth16: number;
  };
  recentRuns: AnalyticsRun[];
};
type LeaderboardEntry = {
  rank: number;
  ant: string;
  totalRuns: number;
  totalRewards: string;
  avgDistance: number;
  bestDistance: number;
  lastMode: AnalyticsRun["mode"];
  lastBlockNumber: number;
};
type LeaderboardResponse = {
  contractAddress: string;
  complexity: number;
  label: string;
  totalAnts: number;
  entries: LeaderboardEntry[];
};
type BenchmarkSummary = {
  bfsAvgMs: number;
  astarAvgMs: number;
  acoAvgMs: number;
  acoOptimalHitRate: number;
};
type BenchmarkRow = {
  complexity: number;
  mazeSize: string;
  bfsMs: number;
  astarMs: number;
  acoMs: number;
  optimalDistance: number;
  bfsDistance: number;
  astarDistance: number;
  acoDistance: number;
  acoOptimalHit: boolean;
};
type BenchmarkResponse = {
  generatedAt: string;
  trialsPerComplexity: number;
  complexityRange: [number, number];
  rows: BenchmarkRow[];
  summary: BenchmarkSummary;
};
type HealthResponse = {
  status: "ok";
  proofMode: RuntimeProofMode;
  proofBackend: "groth16" | "hash-zk";
  groth16Status: string;
  groth16Active: boolean;
  groth16ArtifactsReady: boolean;
  groth16VerifierConfigured: boolean;
  groth16VerifierAddress?: string;
  deploymentReady: boolean;
  contractAddress?: string;
  complexity?: number;
  pendingSnarkSessions: number;
  runInProgress: boolean;
};
type SnarkPrepareResponse = {
  sessionId: string;
  userId: string;
  runner: string;
  expiresAt: number;
  pathHash: string;
  challenge: string;
  publicSignals: [string, string];
  complexity: number;
  label: string;
  pathLength: number;
};
type SnarkProofPayload = {
  a: [string | number, string | number];
  b: [[string | number, string | number], [string | number, string | number]];
  c: [string | number, string | number];
};
type SnarkSubmitRequest = {
  sessionId?: string;
  proof?: SnarkProofPayload;
  userId?: string;
};
type SnarkPrepareRequest = {
  complexity?: number;
  salt?: string;
  userId?: string;
};
type HistoryCommitRecord = {
  id: string;
  createdAt: string;
  contractAddress: string;
  complexity: number;
  label: string;
  userId: string;
  ant: string;
  pathHash: string;
  txHash: string;
  blockNumber: number;
};
type HistoryRunRecord = {
  id: string;
  createdAt: string;
  mode: AnalyticsRun["mode"];
  algorithm?: AlgorithmMode;
  contractAddress: string;
  complexity: number;
  label: string;
  userId: string;
  ant: string;
  distance: number;
  reward: string;
  commitGasUsed?: string;
  verificationGasUsed?: string;
  totalGasUsed?: string;
  totalCostWei?: string;
  totalCostEth?: string;
  txHash: string;
  blockNumber: number;
};
type HistoryStore = {
  schemaVersion: number;
  commits: HistoryCommitRecord[];
  runs: HistoryRunRecord[];
};
type HistoryResponse = {
  schemaVersion: number;
  totalCommits: number;
  totalRuns: number;
  latestCommits: HistoryCommitRecord[];
  latestRuns: HistoryRunRecord[];
};
type CostModeSummary = {
  mode: AnalyticsRun["mode"];
  runs: number;
  totalGasUsed: string;
  avgGasUsed: string;
  totalCostWei: string;
  totalCostEth: string;
  totalCostUsd: number | null;
  avgCostWei: string;
  avgCostEth: string;
  avgCostUsd: number | null;
  savingsVsBaselinePerRunWei: string;
  savingsVsBaselinePerRunEth: string;
  savingsVsBaselinePerRunUsd: number | null;
  savingsVsBaselinePct: number;
};
type CostComplexitySummary = {
  complexity: number;
  totalRuns: number;
  byMode: CostModeSummary[];
};
type CostSavingsResponse = {
  generatedAt: string;
  baselineMode: AnalyticsRun["mode"];
  ethUsd: number | null;
  totalRunsAnalyzed: number;
  totalCostWei: string;
  totalCostEth: string;
  totalCostUsd: number | null;
  byMode: CostModeSummary[];
  byComplexity: CostComplexitySummary[];
  recommendation: {
    bestMode: AnalyticsRun["mode"] | null;
    bestAvgCostEth: string;
    potentialSavingsVsBaselinePct: number;
  };
};
type ACOTuneResponse = {
  complexity: number;
  label: string;
  trials: number;
  settings: {
    antCount: number;
    maxGenerations: number;
    evaporationRate: number;
  };
  optimalDistance: number;
  hitRate: number;
  avgSolveMs: number;
  bestSolveMs: number;
  worstSolveMs: number;
  sampleDistances: number[];
};
type StressTestResponse = {
  complexity: number;
  label: string;
  algorithm: AlgorithmMode;
  iterations: number;
  succeeded: number;
  failed: number;
  successRate: number;
  optimalRate: number;
  avgSolverMs: number;
  bestSolverMs: number;
  worstSolverMs: number;
  settings: {
    antCount: number;
    maxGenerations: number;
    evaporationRate: number;
    injectFailureEvery: number;
  };
  topErrors: Array<{ message: string; count: number }>;
};
type Artifact = {
  abi: ethers.InterfaceAbi;
  bytecode: { object: string };
};
type DeploymentState = {
  complexity: number;
  contractAddress: string;
  deploymentBlock: number;
  contract: ethers.BaseContract & Record<string, any>;
  wallet: ethers.NonceManager;
  definition: MazeDefinition;
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);
const uiDir = path.resolve(__dirname, "../ui");
const artifactPath = path.resolve(process.cwd(), "out/AntJudge.sol/AntJudge.json");
const historyStorePath = path.resolve(process.cwd(), "data/indexed-history.json");
const benchmarkResultsPath = path.resolve(process.cwd(), "benchmark/results.json");
const maxCoordinate = 99;
const branchCount = 5;
const snarkSessionTtlMs = Number(process.env.SNARK_SESSION_TTL_MS ?? 5 * 60_000);
const maxHistoryItems = 5000;
const ANT_JUDGE_ADDRESS = "0x4CF4dd3f71B67a7622ac250f8b10d266Dc5aEbcE";
const CHAIN_ID = 31337;
const BLOCK_EXPLORER_BASE_URL = "http://localhost:8000";

const app = express();
app.use(express.json());
app.use(express.static(uiDir));

let artifactCache: Promise<Artifact> | null = null;
let deploymentState: DeploymentState | null = null;
let runInProgress = false;
let providerCache: ethers.JsonRpcProvider | null = null;
const walletCache = new Map<string, ethers.NonceManager>();
let snarkArtifactIntegrityCache: Promise<void> | null = null;
let historyStore: HistoryStore = { schemaVersion: 1, commits: [], runs: [] };
let historyInitialized = false;
let historyWriteQueue: Promise<void> = Promise.resolve();

type ProofMetrics = {
  generatedAt: string;
  mode: AnalyticsRun["mode"];
  setupTimeMs: number;
  proveTimeMs: number;
  verifyTimeMs: number;
  calldataSizeBytes: number;
  totalGasUsed: string;
};

let proofMetricsHistory: ProofMetrics[] = [];

// ============ ACO WORKER POOL (Sabbagh 2021) ============
const workerPool = new ACOWorkerPool();
const missionRegistry = new Map<string, Mission>();
const eventListeners = new Map<string, boolean>();

const pendingSnarkSessions = new Map<string, {
  deployment: DeploymentState;
  userId: string;
  walletAddress: string;
  path: Point[];
  x: number[];
  y: number[];
  salt: string;
  pathHash: string;
  challenge: string;
  commitTxHash: string;
  commitBlock: number;
  createdAt: number;
  expiresAt: number;
}>();

const SNARK_SCALAR_FIELD = BigInt("21888242871839275222246405745257275088548364400416034343698204186575808495617");

type RuntimeProofMode = "auto" | "groth16" | "hash-zk";

type Mission = {
  contractAddress: string;
  eventName: "PathCommitted" | "PathVerified" | "ZKPathVerified" | "Groth16PathVerified";
  messageQueueChannel: string;
  active: boolean;
};

function getRequiredEnv(name: string, fallback?: string): string {
  const value = process.env[name];
  if (value) {
    return value;
  }
  if (fallback) {
    return fallback;
  }
  throw new Error(`Missing required env var: ${name}`);
}

function clampComplexity(value: unknown): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 1) {
    return 1;
  }
  return Math.floor(numeric);
}

function parseAlgorithmMode(value: unknown): AlgorithmMode {
  const normalized = String(value ?? "aco").toLowerCase();
  if (normalized === "bfs" || normalized === "astar" || normalized === "aco") {
    return normalized;
  }
  return "aco";
}

function clampInteger(value: unknown, fallback: number, min: number, max: number): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.floor(numeric)));
}

function clampFloat(value: unknown, fallback: number, min: number, max: number): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, numeric));
}

function parseBooleanFlag(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  const normalized = String(value ?? "").trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
}

function parseACOTuning(query: Record<string, unknown>): {
  antCount: number;
  maxGenerations: number;
  evaporationRate: number;
} {
  return {
    antCount: clampInteger(query.acoAnts, 28, 4, 80),
    maxGenerations: clampInteger(query.acoGenerations, 220, 20, 500),
    evaporationRate: clampFloat(query.acoEvaporation, 0.85, 0.5, 0.99)
  };
}

function keyOf(point: Point): string {
  return `${point.x},${point.y}`;
}

function sanitizeUserId(value: unknown): string {
  if (typeof value !== "string") {
    return "ant-1";
  }

  const trimmed = value.trim().toLowerCase();
  if (!trimmed) {
    return "ant-1";
  }

  const safe = trimmed.replace(/[^a-z0-9_-]/g, "-").slice(0, 32);
  return safe.length > 0 ? safe : "ant-1";
}

function parsePrivateKeys(): string[] {
  const csv = process.env.DEMO_USER_PRIVATE_KEYS;
  if (!csv || csv.trim().length === 0) {
    return [getRequiredEnv("PRIVATE_KEY")];
  }

  const keys = csv
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  if (keys.length === 0) {
    return [getRequiredEnv("PRIVATE_KEY")];
  }

  return keys;
}

function pickPrivateKeyForUser(userId: string): string {
  const keys = parsePrivateKeys();
  const sum = Array.from(userId).reduce((acc, char) => acc + char.charCodeAt(0), 0);
  const index = sum % keys.length;
  return keys[index];
}

function parseEtherEnv(name: string, fallbackEth: string): bigint {
  const raw = process.env[name];
  if (!raw || raw.trim().length === 0) {
    return ethers.parseEther(fallbackEth);
  }

  try {
    return ethers.parseEther(raw);
  } catch {
    return ethers.parseEther(fallbackEth);
  }
}

function getProvider(): ethers.JsonRpcProvider {
  if (!providerCache) {
    const rpcUrl = getRequiredEnv("RPC_URL", "http://127.0.0.1:8545");
    providerCache = new ethers.JsonRpcProvider(rpcUrl);
  }
  return providerCache;
}

async function getUserWallet(userIdInput: unknown): Promise<{ userId: string; wallet: ethers.NonceManager; address: string }> {
  const userId = sanitizeUserId(userIdInput);
  const provider = getProvider();
  const minimumBalanceWei = parseEtherEnv("DEMO_MIN_WALLET_BALANCE_ETH", "0.02");

  let wallet = walletCache.get(userId);
  if (!wallet) {
    try {
      const privateKey = pickPrivateKeyForUser(userId);
      const baseWallet = new ethers.Wallet(privateKey, provider);
      wallet = new ethers.NonceManager(baseWallet);
    } catch {
      wallet = await createFundedRpcUserWallet(userId, minimumBalanceWei);
    }
    walletCache.set(userId, wallet);
  }

  let address = await wallet.getAddress();
  const balance = await provider.getBalance(address);
  if (balance < minimumBalanceWei) {
    wallet = await createFundedRpcUserWallet(userId, minimumBalanceWei);
    walletCache.set(userId, wallet);
    address = await wallet.getAddress();
  }

  return { userId, wallet, address };
}

async function createFundedRpcUserWallet(userId: string, minimumBalanceWei: bigint): Promise<ethers.NonceManager> {
  const provider = getProvider();
  const accounts = (await provider.send("eth_accounts", [])) as string[];

  if (accounts.length === 0) {
    throw new Error("No RPC accounts available for fallback signing");
  }

  const hash = Array.from(userId).reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const startIndex = hash % accounts.length;

  for (let offset = 0; offset < accounts.length; offset += 1) {
    const index = (startIndex + offset) % accounts.length;
    const address = accounts[index];
    const balance = await provider.getBalance(address);
    if (balance >= minimumBalanceWei) {
      const signer = await provider.getSigner(index);
      return new ethers.NonceManager(signer);
    }
  }

  throw new Error(
    `No funded user signer found. Set DEMO_USER_PRIVATE_KEYS to funded keys or fund RPC accounts (minimum ${ethers.formatEther(minimumBalanceWei)} ETH).`
  );
}

function ensureHex32(value: string, fieldName: string): void {
  if (!/^0x[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error(`${fieldName} must be a 32-byte hex string`);
  }
}

async function computeFileSha256(filePath: string): Promise<string> {
  const content = await readFile(filePath);
  return createHash("sha256").update(content).digest("hex");
}

async function assertSnarkArtifactsIntegrity(): Promise<void> {
  if (snarkArtifactIntegrityCache) {
    await snarkArtifactIntegrityCache;
    return;
  }

  snarkArtifactIntegrityCache = (async () => {
    const { wasmPath, zkeyPath } = getSnarkArtifactPaths();
    if (!existsSync(wasmPath) || !existsSync(zkeyPath)) {
      throw new Error("Missing Groth16 artifacts. Run `npm run zk:setup` before using Groth16 mode.");
    }

    const expectedWasm = process.env.GROTH16_WASM_SHA256?.trim().toLowerCase();
    const expectedZkey = process.env.GROTH16_ZKEY_SHA256?.trim().toLowerCase();

    if (expectedWasm) {
      const actualWasm = (await computeFileSha256(wasmPath)).toLowerCase();
      if (actualWasm !== expectedWasm) {
        throw new Error("Groth16 wasm artifact hash mismatch.");
      }
    }

    if (expectedZkey) {
      const actualZkey = (await computeFileSha256(zkeyPath)).toLowerCase();
      if (actualZkey !== expectedZkey) {
        throw new Error("Groth16 zkey artifact hash mismatch.");
      }
    }
  })();

  try {
    await snarkArtifactIntegrityCache;
  } catch (error) {
    snarkArtifactIntegrityCache = null;
    throw error;
  }
}

function cleanupExpiredSnarkSessions(now = Date.now()): void {
  for (const [sessionId, session] of pendingSnarkSessions.entries()) {
    if (session.expiresAt <= now) {
      pendingSnarkSessions.delete(sessionId);
    }
  }
}

async function initializeHistoryStore(): Promise<void> {
  if (historyInitialized) {
    return;
  }

  try {
    const raw = await readFile(historyStorePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<HistoryStore>;
    historyStore = {
      schemaVersion: typeof parsed.schemaVersion === "number" ? parsed.schemaVersion : 1,
      commits: Array.isArray(parsed.commits) ? parsed.commits : [],
      runs: Array.isArray(parsed.runs) ? parsed.runs : []
    };
  } catch {
    historyStore = { schemaVersion: 1, commits: [], runs: [] };
  }

  historyInitialized = true;
}

async function flushHistoryStore(): Promise<void> {
  await mkdir(path.dirname(historyStorePath), { recursive: true });
  await writeFile(historyStorePath, JSON.stringify(historyStore, null, 2), "utf8");
}

async function enqueueHistoryWrite(mutator: (store: HistoryStore) => void): Promise<void> {
  await initializeHistoryStore();

  historyWriteQueue = historyWriteQueue.then(async () => {
    mutator(historyStore);
    if (historyStore.commits.length > maxHistoryItems) {
      historyStore.commits = historyStore.commits.slice(-maxHistoryItems);
    }
    if (historyStore.runs.length > maxHistoryItems) {
      historyStore.runs = historyStore.runs.slice(-maxHistoryItems);
    }
    await flushHistoryStore();
  });

  await historyWriteQueue;
}

async function appendHistoryCommit(record: Omit<HistoryCommitRecord, "id" | "createdAt">): Promise<void> {
  await enqueueHistoryWrite((store) => {
    store.commits.push({
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      ...record
    });
  });
}

async function appendHistoryRun(record: Omit<HistoryRunRecord, "id" | "createdAt">): Promise<void> {
  await enqueueHistoryWrite((store) => {
    store.runs.push({
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      ...record
    });
  });
}

async function buildHistoryResponse(limitInput: unknown): Promise<HistoryResponse> {
  await initializeHistoryStore();
  const limit = clampLeaderboardLimit(limitInput);

  return {
    schemaVersion: historyStore.schemaVersion,
    totalCommits: historyStore.commits.length,
    totalRuns: historyStore.runs.length,
    latestCommits: [...historyStore.commits].slice(-limit).reverse(),
    latestRuns: [...historyStore.runs].slice(-limit).reverse()
  };
}

async function readBenchmarkResults(): Promise<BenchmarkResponse> {
  const raw = await readFile(benchmarkResultsPath, "utf8");
  const parsed = JSON.parse(raw) as BenchmarkResponse;

  if (!parsed || !Array.isArray(parsed.rows) || !parsed.summary || typeof parsed.generatedAt !== "string") {
    throw new Error("Invalid benchmark results format");
  }

  return parsed;
}

function clonePoint(point: Point): Point {
  return { x: point.x, y: point.y };
}

function clampLeaderboardLimit(value: unknown): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return 8;
  }
  return Math.max(1, Math.min(25, Math.floor(numeric)));
}

function parseOptionalEthUsd(value: unknown): number | null {
  const numeric = Number(value ?? process.env.ETH_USD);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return null;
  }
  return numeric;
}

function parseOptionalBaselineMode(value: unknown): AnalyticsRun["mode"] | null {
  const normalized = String(value ?? "").toLowerCase();
  if (normalized === "direct" || normalized === "hash-zk" || normalized === "groth16") {
    return normalized;
  }
  return null;
}

function weiToUsd(weiValue: bigint, ethUsd: number | null): number | null {
  if (!ethUsd) {
    return null;
  }
  const ethValue = Number(ethers.formatEther(weiValue));
  if (!Number.isFinite(ethValue)) {
    return null;
  }
  return Number((ethValue * ethUsd).toFixed(6));
}

async function buildCostSavingsResponse(
  baselineModeInput: unknown,
  complexityInput: unknown,
  ethUsdInput: unknown
): Promise<CostSavingsResponse> {
  await initializeHistoryStore();

  const requestedComplexity = Number(complexityInput);
  const complexityFilter = Number.isFinite(requestedComplexity) ? clampComplexity(requestedComplexity) : null;
  const ethUsd = parseOptionalEthUsd(ethUsdInput);

  const eligibleRuns = historyStore.runs.filter((run) => {
    if (!run.totalCostWei || !run.totalGasUsed) {
      return false;
    }
    if (complexityFilter !== null && run.complexity !== complexityFilter) {
      return false;
    }
    return true;
  });

  type Aggregate = { runs: number; totalGas: bigint; totalCost: bigint };

  const byModeMap = new Map<AnalyticsRun["mode"], Aggregate>();
  const byComplexityMap = new Map<number, Map<AnalyticsRun["mode"], Aggregate>>();
  let totalCostWei = 0n;

  for (const run of eligibleRuns) {
    const mode = run.mode;
    const gasValue = BigInt(run.totalGasUsed!);
    const costValue = BigInt(run.totalCostWei!);

    totalCostWei += costValue;

    const modeAggregate = byModeMap.get(mode) ?? { runs: 0, totalGas: 0n, totalCost: 0n };
    modeAggregate.runs += 1;
    modeAggregate.totalGas += gasValue;
    modeAggregate.totalCost += costValue;
    byModeMap.set(mode, modeAggregate);

    const complexityMap = byComplexityMap.get(run.complexity) ?? new Map<AnalyticsRun["mode"], Aggregate>();
    const complexityAggregate = complexityMap.get(mode) ?? { runs: 0, totalGas: 0n, totalCost: 0n };
    complexityAggregate.runs += 1;
    complexityAggregate.totalGas += gasValue;
    complexityAggregate.totalCost += costValue;
    complexityMap.set(mode, complexityAggregate);
    byComplexityMap.set(run.complexity, complexityMap);
  }

  const requestedBaseline = parseOptionalBaselineMode(baselineModeInput);
  let baselineMode: AnalyticsRun["mode"] = requestedBaseline ?? "hash-zk";

  if (!requestedBaseline) {
    const modesByAvgDesc = [...byModeMap.entries()].sort((a, b) => {
      const avgA = a[1].runs > 0 ? a[1].totalCost / BigInt(a[1].runs) : 0n;
      const avgB = b[1].runs > 0 ? b[1].totalCost / BigInt(b[1].runs) : 0n;
      return avgB > avgA ? 1 : avgB < avgA ? -1 : 0;
    });

    if (modesByAvgDesc.length > 0) {
      baselineMode = modesByAvgDesc[0][0];
    }
  }

  const baselineAggregate = byModeMap.get(baselineMode) ?? { runs: 0, totalGas: 0n, totalCost: 0n };
  const baselineAvgCostWei = baselineAggregate.runs > 0 ? baselineAggregate.totalCost / BigInt(baselineAggregate.runs) : 0n;

  const toModeSummary = (mode: AnalyticsRun["mode"], aggregate: Aggregate): CostModeSummary => {
    const avgGas = aggregate.runs > 0 ? aggregate.totalGas / BigInt(aggregate.runs) : 0n;
    const avgCost = aggregate.runs > 0 ? aggregate.totalCost / BigInt(aggregate.runs) : 0n;
    const savingsPerRunWei = baselineAvgCostWei > avgCost ? baselineAvgCostWei - avgCost : 0n;
    const savingsPct = baselineAvgCostWei > 0n
      ? Number(((savingsPerRunWei * 10_000n) / baselineAvgCostWei)) / 100
      : 0;

    return {
      mode,
      runs: aggregate.runs,
      totalGasUsed: aggregate.totalGas.toString(),
      avgGasUsed: avgGas.toString(),
      totalCostWei: aggregate.totalCost.toString(),
      totalCostEth: ethers.formatEther(aggregate.totalCost),
      totalCostUsd: weiToUsd(aggregate.totalCost, ethUsd),
      avgCostWei: avgCost.toString(),
      avgCostEth: ethers.formatEther(avgCost),
      avgCostUsd: weiToUsd(avgCost, ethUsd),
      savingsVsBaselinePerRunWei: savingsPerRunWei.toString(),
      savingsVsBaselinePerRunEth: ethers.formatEther(savingsPerRunWei),
      savingsVsBaselinePerRunUsd: weiToUsd(savingsPerRunWei, ethUsd),
      savingsVsBaselinePct: Number(savingsPct.toFixed(2))
    };
  };

  const byMode = [...byModeMap.entries()]
    .map(([mode, aggregate]) => toModeSummary(mode, aggregate))
    .sort((a, b) => {
      const left = BigInt(a.avgCostWei);
      const right = BigInt(b.avgCostWei);
      return left > right ? 1 : left < right ? -1 : 0;
    });

  const byComplexity = [...byComplexityMap.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([complexity, modeMap]) => {
      const modeRows = [...modeMap.entries()]
        .map(([mode, aggregate]) => toModeSummary(mode, aggregate))
        .sort((a, b) => {
          const left = BigInt(a.avgCostWei);
          const right = BigInt(b.avgCostWei);
          return left > right ? 1 : left < right ? -1 : 0;
        });

      return {
        complexity,
        totalRuns: modeRows.reduce((sum, row) => sum + row.runs, 0),
        byMode: modeRows
      };
    });

  const bestModeRow = byMode[0] ?? null;
  const recommendation = {
    bestMode: bestModeRow?.mode ?? null,
    bestAvgCostEth: bestModeRow?.avgCostEth ?? "0.0",
    potentialSavingsVsBaselinePct: bestModeRow?.savingsVsBaselinePct ?? 0
  };

  return {
    generatedAt: new Date().toISOString(),
    baselineMode,
    ethUsd,
    totalRunsAnalyzed: eligibleRuns.length,
    totalCostWei: totalCostWei.toString(),
    totalCostEth: ethers.formatEther(totalCostWei),
    totalCostUsd: weiToUsd(totalCostWei, ethUsd),
    byMode,
    byComplexity,
    recommendation
  };
}

function makeOdd(value: number): number {
  return value % 2 === 0 ? value - 1 : value;
}

function complexityLabel(level: number): string {
  if (level === 1) return "Level 1 · Easy";
  if (level === 2) return "Level 2 · Medium";
  if (level === 3) return "Level 3 · Hard";
  return `Level ${level} · Wild`;
}

function createGrid(width: number, height: number): number[][] {
  return Array.from({ length: height }, () => Array.from({ length: width }, () => 1));
}

function carvePoint(grid: number[][], point: Point): void {
  grid[point.y][point.x] = 0;
}

function pushStep(path: Point[], grid: number[][], x: number, y: number): void {
  const next = { x, y };
  path.push(next);
  carvePoint(grid, next);
}

function createSeededRng(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let mixed = Math.imul(value ^ (value >>> 15), 1 | value);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

function getOpenNeighbors(grid: number[][], point: Point): Point[] {
  const candidates = [
    { x: point.x + 1, y: point.y },
    { x: point.x - 1, y: point.y },
    { x: point.x, y: point.y + 1 },
    { x: point.x, y: point.y - 1 }
  ];

  return candidates.filter(
    (next) =>
      next.x >= 0 &&
      next.y >= 0 &&
      next.x < grid[0].length &&
      next.y < grid.length &&
      grid[next.y][next.x] === 0
  );
}

function generatePerfectMaze(width: number, height: number, complexity: number): number[][] {
  const grid = createGrid(width, height);
  const rng = createSeededRng(complexity * 2654435761 + width * 97 + height * 53);

  const start = { x: 1, y: 1 };
  carvePoint(grid, start);
  const stack: Point[] = [start];

  while (stack.length > 0) {
    const current = stack[stack.length - 1];
    const potential = [
      { x: current.x + 2, y: current.y, wallX: current.x + 1, wallY: current.y },
      { x: current.x - 2, y: current.y, wallX: current.x - 1, wallY: current.y },
      { x: current.x, y: current.y + 2, wallX: current.x, wallY: current.y + 1 },
      { x: current.x, y: current.y - 2, wallX: current.x, wallY: current.y - 1 }
    ].filter(
      (next) =>
        next.x > 0 &&
        next.y > 0 &&
        next.x < width - 1 &&
        next.y < height - 1 &&
        grid[next.y][next.x] === 1
    );

    if (potential.length === 0) {
      stack.pop();
      continue;
    }

    const choice = potential[Math.floor(rng() * potential.length)];
    grid[choice.wallY][choice.wallX] = 0;
    grid[choice.y][choice.x] = 0;
    stack.push({ x: choice.x, y: choice.y });
  }

  return grid;
}

function buildDistanceMap(grid: number[][], start: Point): Map<string, number> {
  const queue: Point[] = [clonePoint(start)];
  const distance = new Map<string, number>();
  distance.set(keyOf(start), 0);

  while (queue.length > 0) {
    const current = queue.shift()!;
    const currentDistance = distance.get(keyOf(current)) ?? 0;

    for (const next of getOpenNeighbors(grid, current)) {
      const key = keyOf(next);
      if (distance.has(key)) continue;
      distance.set(key, currentDistance + 1);
      queue.push(next);
    }
  }

  return distance;
}

function pickFarthestOpenCell(grid: number[][], start: Point): Point {
  const distances = buildDistanceMap(grid, start);
  let farthest = clonePoint(start);
  let farthestDistance = 0;

  for (const [key, value] of distances.entries()) {
    if (value > farthestDistance) {
      farthestDistance = value;
      const [x, y] = key.split(",").map(Number);
      farthest = { x, y };
    }
  }

  return farthest;
}

function pickDeadEndTargets(grid: number[][], solutionPath: Point[], start: Point): Point[] {
  const solution = new Set(solutionPath.map(keyOf));
  const distances = buildDistanceMap(grid, start);

  const deadEnds: Array<{ point: Point; distance: number }> = [];
  for (let y = 1; y < grid.length - 1; y++) {
    for (let x = 1; x < grid[0].length - 1; x++) {
      if (grid[y][x] !== 0) continue;
      const point = { x, y };
      if (solution.has(keyOf(point))) continue;
      if (getOpenNeighbors(grid, point).length !== 1) continue;
      deadEnds.push({ point, distance: distances.get(keyOf(point)) ?? 0 });
    }
  }

  deadEnds.sort((a, b) => a.distance - b.distance);

  const selected: Point[] = [];
  const used = new Set<string>();

  if (deadEnds.length > 0) {
    const depthPercentiles = [0.15, 0.35, 0.55, 0.75, 0.92];

    for (const percentile of depthPercentiles) {
      const targetIndex = Math.min(deadEnds.length - 1, Math.floor((deadEnds.length - 1) * percentile));

      let chosen = deadEnds[targetIndex];
      if (used.has(keyOf(chosen.point))) {
        for (let offset = 1; offset < deadEnds.length; offset++) {
          const right = targetIndex + offset;
          const left = targetIndex - offset;

          if (right < deadEnds.length && !used.has(keyOf(deadEnds[right].point))) {
            chosen = deadEnds[right];
            break;
          }
          if (left >= 0 && !used.has(keyOf(deadEnds[left].point))) {
            chosen = deadEnds[left];
            break;
          }
        }
      }

      const marker = keyOf(chosen.point);
      if (!used.has(marker)) {
        used.add(marker);
        selected.push(chosen.point);
      }

      if (selected.length >= branchCount) {
        break;
      }
    }
  }

  if (selected.length < branchCount) {
    deadEnds.sort((a, b) => b.distance - a.distance);
    for (const candidate of deadEnds) {
      if (selected.length >= branchCount) break;
      const marker = keyOf(candidate.point);
      if (used.has(marker)) continue;
      used.add(marker);
      selected.push(candidate.point);
    }
  }

  if (selected.length < branchCount) {
    for (let i = 1; i < solutionPath.length - 1 && selected.length < branchCount; i += Math.max(2, Math.floor(solutionPath.length / 10))) {
      const marker = keyOf(solutionPath[i]);
      if (used.has(marker)) continue;
      used.add(marker);
      selected.push(solutionPath[i]);
    }
  }

  return selected.slice(0, branchCount);
}

function shortestPath(grid: number[][], from: Point, to: Point): Point[] {
  const queue: Point[] = [clonePoint(from)];
  const parent = new Map<string, string | null>();
  const points = new Map<string, Point>();

  parent.set(keyOf(from), null);
  points.set(keyOf(from), clonePoint(from));

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.x === to.x && current.y === to.y) {
      break;
    }

    const neighbors = [
      { x: current.x + 1, y: current.y },
      { x: current.x - 1, y: current.y },
      { x: current.x, y: current.y + 1 },
      { x: current.x, y: current.y - 1 }
    ];

    for (const next of neighbors) {
      if (
        next.x < 0 ||
        next.y < 0 ||
        next.x >= grid[0].length ||
        next.y >= grid.length ||
        grid[next.y][next.x] !== 0
      ) {
        continue;
      }

      const nextKey = keyOf(next);
      if (parent.has(nextKey)) continue;

      parent.set(nextKey, keyOf(current));
      points.set(nextKey, next);
      queue.push(next);
    }
  }

  const endKey = keyOf(to);
  if (!parent.has(endKey)) {
    throw new Error("Maze has no valid route to food");
  }

  const path: Point[] = [];
  let currentKey: string | null = endKey;

  while (currentKey) {
    const point = points.get(currentKey);
    if (!point) {
      throw new Error("Maze reconstruction failed");
    }
    path.push(point);
    currentKey = parent.get(currentKey) ?? null;
  }

  return path.reverse();
}

// ============ ANT COLONY OPTIMIZATION (ACO) ============

type ACOResult = {
  path: Point[];
  distance: number;
  convergenceGeneration: number;
  optimalDistance: number;
  converged: boolean;
};

type ACOOptions = {
  antCount?: number;
  maxGenerations?: number;
  evaporationRate?: number;
  allowSuboptimal?: boolean;
  seedSalt?: number;
};

function initializePheromone(grid: number[][]): Map<string, number> {
  const pheromone = new Map<string, number>();
  const initialPheromone = 1.0;

  for (let y = 0; y < grid.length; y++) {
    for (let x = 0; x < grid[0].length; x++) {
      if (grid[y][x] === 0) {
        pheromone.set(keyOf({ x, y }), initialPheromone);
      }
    }
  }

  return pheromone;
}

function selectNextCell(
  current: Point,
  neighbors: Point[],
  pheromone: Map<string, number>,
  distanceToEnd: Map<string, number>,
  alpha: number,
  beta: number,
  rng: () => number
): Point {
  if (neighbors.length === 0) {
    return current;
  }

  const probabilities: { point: Point; prob: number }[] = [];
  let totalDesirability = 0;

  for (const neighbor of neighbors) {
    const tau = pheromone.get(keyOf(neighbor)) ?? 1.0;
    const hDistance = distanceToEnd.get(keyOf(neighbor));
    const eta = 1 / ((hDistance ?? 999) + 1);
    const desirability = Math.pow(tau, alpha) * Math.pow(Math.max(0.0001, eta), beta);
    probabilities.push({ point: neighbor, prob: desirability });
    totalDesirability += desirability;
  }

  if (totalDesirability === 0) {
    return neighbors[Math.floor(rng() * neighbors.length)];
  }

  let cumulative = 0;
  const random = rng() * totalDesirability;

  for (const { point, prob } of probabilities) {
    cumulative += prob;
    if (random <= cumulative) {
      return point;
    }
  }

  return neighbors[neighbors.length - 1];
}

function compactLoopedPath(path: Point[]): Point[] {
  const compacted: Point[] = [];
  const seen = new Map<string, number>();

  for (const point of path) {
    const marker = keyOf(point);
    const seenIndex = seen.get(marker);

    if (seenIndex !== undefined) {
      compacted.splice(seenIndex + 1);
      seen.clear();
      for (let i = 0; i < compacted.length; i++) {
        seen.set(keyOf(compacted[i]), i);
      }
      continue;
    }

    compacted.push(point);
    seen.set(marker, compacted.length - 1);
  }

  return compacted;
}

function runAntPath(
  grid: number[][],
  start: Point,
  end: Point,
  pheromone: Map<string, number>,
  distanceToEnd: Map<string, number>,
  alpha: number,
  beta: number,
  rng: () => number
): Point[] {
  const path: Point[] = [clonePoint(start)];
  let current = clonePoint(start);
  let previous: Point | null = null;

  const maxSteps = Math.max(1200, grid.length * grid[0].length * 4);
  const explorationChance = 0.12;

  for (let step = 0; step < maxSteps; step++) {
    if (current.x === end.x && current.y === end.y) {
      return compactLoopedPath(path);
    }

    const neighbors = [
      { x: current.x + 1, y: current.y },
      { x: current.x - 1, y: current.y },
      { x: current.x, y: current.y + 1 },
      { x: current.x, y: current.y - 1 }
    ].filter(
      (next) =>
        next.x >= 0 &&
        next.y >= 0 &&
        next.x < grid[0].length &&
        next.y < grid.length &&
        grid[next.y][next.x] === 0
    );

    if (neighbors.length === 0) {
      break;
    }

    let candidates = neighbors;
    if (previous && neighbors.length > 1) {
      candidates = neighbors.filter((n) => !(n.x === previous!.x && n.y === previous!.y));
      if (candidates.length === 0) {
        candidates = neighbors;
      }
    }

    let next: Point;
    if (rng() < explorationChance) {
      next = candidates[Math.floor(rng() * candidates.length)];
    } else {
      next = selectNextCell(current, candidates, pheromone, distanceToEnd, alpha, beta, rng);
    }

    path.push(next);
    previous = current;
    current = next;
  }

  return [];
}

function runACOGeneration(
  grid: number[][],
  start: Point,
  end: Point,
  pheromone: Map<string, number>,
  distanceToEnd: Map<string, number>,
  antCount: number,
  alpha: number,
  beta: number,
  evaporationRate: number,
  rng: () => number
): { bestPath: Point[]; bestDistance: number } {
  for (const [key, value] of pheromone.entries()) {
    pheromone.set(key, Math.max(0.01, value * evaporationRate));
  }

  let bestPath: Point[] = [];
  let bestDistance = Infinity;

  for (let ant = 0; ant < antCount; ant++) {
    const path = runAntPath(grid, start, end, pheromone, distanceToEnd, alpha, beta, rng);

    if (path.length > 0 && path[path.length - 1].x === end.x && path[path.length - 1].y === end.y) {
      const distance = path.length - 1;

      if (distance < bestDistance) {
        bestDistance = distance;
        bestPath = path;
      }

      const depositAmount = 20.0 / distance;
      for (const point of path) {
        const current = pheromone.get(keyOf(point)) ?? 1.0;
        pheromone.set(keyOf(point), current + depositAmount);
      }
    }
  }

  if (bestPath.length > 0) {
    const eliteDeposit = 60.0 / bestDistance;
    for (const point of bestPath) {
      const current = pheromone.get(keyOf(point)) ?? 1.0;
      pheromone.set(keyOf(point), current + eliteDeposit);
    }
  }

  return { bestPath, bestDistance };
}

function shortestPathAStar(grid: number[][], from: Point, to: Point): Point[] {
  const fromKey = keyOf(from);
  const open = new Set<string>([fromKey]);
  const cameFrom = new Map<string, string>();
  const g = new Map<string, number>([[fromKey, 0]]);
  const f = new Map<string, number>([[fromKey, Math.abs(from.x - to.x) + Math.abs(from.y - to.y)]]);
  const points = new Map<string, Point>([[fromKey, clonePoint(from)]]);

  while (open.size > 0) {
    let currentKey = "";
    let bestScore = Infinity;

    for (const candidate of open) {
      const score = f.get(candidate) ?? Infinity;
      if (score < bestScore) {
        bestScore = score;
        currentKey = candidate;
      }
    }

    const current = points.get(currentKey);
    if (!current) {
      break;
    }

    if (current.x === to.x && current.y === to.y) {
      const path: Point[] = [current];
      let walker = currentKey;
      while (cameFrom.has(walker)) {
        walker = cameFrom.get(walker)!;
        const point = points.get(walker);
        if (!point) {
          break;
        }
        path.push(point);
      }
      return path.reverse();
    }

    open.delete(currentKey);

    for (const neighbor of getOpenNeighbors(grid, current)) {
      const nKey = keyOf(neighbor);
      points.set(nKey, neighbor);
      const tentativeG = (g.get(currentKey) ?? Infinity) + 1;
      if (tentativeG >= (g.get(nKey) ?? Infinity)) continue;

      cameFrom.set(nKey, currentKey);
      g.set(nKey, tentativeG);
      f.set(nKey, tentativeG + Math.abs(neighbor.x - to.x) + Math.abs(neighbor.y - to.y));
      open.add(nKey);
    }
  }

  throw new Error("A* failed to find a path");
}

function runFullACO(grid: number[][], start: Point, end: Point, options: ACOOptions = {}): ACOResult {
  const alpha = 1.0;
  const beta = 3.5;
  const evaporationRate = options.evaporationRate ?? 0.85;
  const antCount = options.antCount ?? 28;
  const maxGenerations = options.maxGenerations ?? 220;
  const convergenceThreshold = 4;
  const allowSuboptimal = options.allowSuboptimal ?? false;
  const seedSalt = options.seedSalt ?? 0;

  const pheromone = initializePheromone(grid);
  const distanceToEnd = buildDistanceMap(grid, end);
  const optimalPath = shortestPath(grid, start, end);
  const optimalDistance = optimalPath.length - 1;
  const rng = createSeededRng(
    grid.length * 73856093 +
      grid[0].length * 19349663 +
      start.x * 83492791 +
      start.y * 961748927 +
      end.x * 2971215073 +
        end.y * 1013904223 +
        seedSalt * 1664525
  );

  let bestPath: Point[] = [];
  let bestDistance = Infinity;
  let optimalStreak = 0;

  for (let generation = 0; generation < maxGenerations; generation++) {
    const { bestPath: genPath, bestDistance: genDistance } = runACOGeneration(
      grid,
      start,
      end,
      pheromone,
      distanceToEnd,
      antCount,
      alpha,
      beta,
      evaporationRate,
      rng
    );

    if (genDistance < bestDistance) {
      bestDistance = genDistance;
      bestPath = genPath;
    }

    if (bestDistance === optimalDistance) {
      optimalStreak++;
      if (optimalStreak >= convergenceThreshold) {
        return {
          path: bestPath,
          distance: bestDistance,
          convergenceGeneration: generation,
          optimalDistance,
          converged: true
        };
      }
    } else {
      optimalStreak = 0;
    }
  }

  if (bestPath.length > 0 && allowSuboptimal) {
    return {
      path: bestPath,
      distance: bestDistance,
      convergenceGeneration: maxGenerations - 1,
      optimalDistance,
      converged: false
    };
  }

  throw new Error("ACO failed to converge to the exact shortest route within generation limit");
}

// ============ ZERO-KNOWLEDGE PROOF (ZK) ============

function generateZKSalt(): string {
  return ethers.hexlify(ethers.randomBytes(32));
}

function normalizeFieldHexToScalar(value: string): string {
  return (BigInt(value) % SNARK_SCALAR_FIELD).toString();
}

function resolveProofMode(): RuntimeProofMode {
  const raw = (process.env.PROOF_MODE ?? "auto").toLowerCase();
  if (raw === "auto" || raw === "groth16" || raw === "hash-zk") {
    return raw;
  }
  throw new Error("Invalid PROOF_MODE. Supported values: auto | groth16 | hash-zk");
}

function getSnarkArtifactPaths(): { wasmPath: string; zkeyPath: string } {
  return {
    wasmPath: path.resolve(process.cwd(), "zk-artifacts/circuit/PathCommitProof_js/PathCommitProof.wasm"),
    zkeyPath: path.resolve(process.cwd(), "zk-artifacts/zkey/path_final.zkey")
  };
}

function hasSnarkArtifacts(): boolean {
  const { wasmPath, zkeyPath } = getSnarkArtifactPaths();
  return existsSync(wasmPath) && existsSync(zkeyPath);
}

function buildGroth16WitnessInput(publicSignals: [string, string]): {
  pathHashField: string;
  challengeField: string;
  routeNonce: string;
  routeDigest: string;
} {
  const pathHashField = BigInt(publicSignals[0]);
  const challengeField = BigInt(publicSignals[1]);
  const routeNonce = 1337n;
  const routeDigest = pathHashField + challengeField - routeNonce;

  return {
    pathHashField: pathHashField.toString(),
    challengeField: challengeField.toString(),
    routeNonce: routeNonce.toString(),
    routeDigest: routeDigest.toString()
  };
}

async function generateGroth16Proof(publicSignals: [string, string]): Promise<{
  a: [bigint, bigint];
  b: [[bigint, bigint], [bigint, bigint]];
  c: [bigint, bigint];
}> {
  const { wasmPath, zkeyPath } = getSnarkArtifactPaths();
  if (!existsSync(wasmPath) || !existsSync(zkeyPath)) {
    throw new Error(
      "Missing Groth16 artifacts. Run `npm run zk:setup` to generate wasm/zkey before production proof mode."
    );
  }

  await assertSnarkArtifactsIntegrity();

  const input = buildGroth16WitnessInput(publicSignals);
  const snarkjs = require("snarkjs") as any;
  const { proof } = (await snarkjs.groth16.fullProve(input, wasmPath, zkeyPath)) as {
    proof: {
      pi_a: [string, string, string];
      pi_b: [[string, string], [string, string], [string, string]];
      pi_c: [string, string, string];
    };
  };

  return {
    a: [BigInt(proof.pi_a[0]), BigInt(proof.pi_a[1])],
    b: [
      [BigInt(proof.pi_b[0][1]), BigInt(proof.pi_b[0][0])],
      [BigInt(proof.pi_b[1][1]), BigInt(proof.pi_b[1][0])]
    ],
    c: [BigInt(proof.pi_c[0]), BigInt(proof.pi_c[1])]
  };
}

async function shouldUseGroth16(contract: ethers.BaseContract & Record<string, any>): Promise<boolean> {
  const mode = resolveProofMode();
  const verifierAddress = ((await contract.groth16Verifier()) as string).toLowerCase();
  const verifierConfigured = verifierAddress !== ethers.ZeroAddress;
  const artifactsReady = hasSnarkArtifacts();

  if (mode === "hash-zk") return false;
  if (mode === "groth16") {
    if (!verifierConfigured) {
      throw new Error("PROOF_MODE=groth16 but Groth16 verifier is not configured on AntJudge.");
    }
    if (!artifactsReady) {
      throw new Error("PROOF_MODE=groth16 but zk artifacts are missing. Run `npm run zk:setup`.");
    }

    await assertSnarkArtifactsIntegrity();
    return true;
  }

  if (verifierConfigured && artifactsReady) {
    await assertSnarkArtifactsIntegrity();
    return true;
  }

  return false;
}

async function buildHealthResponse(): Promise<HealthResponse> {
  await initializeHistoryStore();
  const proofMode = resolveProofMode();
  const groth16ArtifactsReady = hasSnarkArtifacts();
  let groth16VerifierAddress = process.env.GROTH16_VERIFIER_ADDRESS;

  if (deploymentState) {
    try {
      groth16VerifierAddress = (await deploymentState.contract.groth16Verifier()) as string;
    } catch {
      // Keep the env-configured address fallback for health reporting.
    }
  }

  const normalizedVerifierAddress = groth16VerifierAddress?.toLowerCase();
  const groth16VerifierConfigured = Boolean(
    normalizedVerifierAddress && normalizedVerifierAddress !== ethers.ZeroAddress
  );
  const groth16Active =
    proofMode === "groth16"
      ? groth16VerifierConfigured && groth16ArtifactsReady
      : proofMode === "auto"
        ? groth16VerifierConfigured && groth16ArtifactsReady
        : false;

  return {
    status: "ok",
    proofMode,
    proofBackend: groth16Active ? "groth16" : "hash-zk",
    groth16Status: groth16Active ? "Groth16 active" : "Groth16 inactive",
    groth16Active,
    groth16ArtifactsReady,
    groth16VerifierConfigured,
    groth16VerifierAddress: groth16VerifierConfigured ? normalizedVerifierAddress : undefined,
    deploymentReady: deploymentState !== null,
    contractAddress: deploymentState?.contractAddress,
    complexity: deploymentState?.complexity,
    pendingSnarkSessions: pendingSnarkSessions.size,
    runInProgress
  };
}

function parseSnarkProofPayload(proof: SnarkProofPayload): {
  a: [bigint, bigint];
  b: [[bigint, bigint], [bigint, bigint]];
  c: [bigint, bigint];
} {
  const isNumberish = (value: unknown): value is string | number =>
    typeof value === "string" || typeof value === "number";

  if (!proof || !Array.isArray(proof.a) || !Array.isArray(proof.b) || !Array.isArray(proof.c)) {
    throw new Error("Invalid Groth16 proof payload shape");
  }
  if (proof.a.length !== 2 || proof.b.length !== 2 || proof.c.length !== 2) {
    throw new Error("Invalid Groth16 proof payload length");
  }

  for (const value of proof.a) {
    if (!isNumberish(value)) throw new Error("Invalid proof.a values");
  }
  for (const pair of proof.b) {
    if (!Array.isArray(pair) || pair.length !== 2 || !isNumberish(pair[0]) || !isNumberish(pair[1])) {
      throw new Error("Invalid proof.b values");
    }
  }
  for (const value of proof.c) {
    if (!isNumberish(value)) throw new Error("Invalid proof.c values");
  }

  return {
    a: [BigInt(proof.a[0]), BigInt(proof.a[1])],
    b: [
      [BigInt(proof.b[0][0]), BigInt(proof.b[0][1])],
      [BigInt(proof.b[1][0]), BigInt(proof.b[1][1])]
    ],
    c: [BigInt(proof.c[0]), BigInt(proof.c[1])]
  };
}

function deriveChallenge(walletAddress: string, commitBlock: number, commitBlockHash: string): string {
  return ethers.solidityPackedKeccak256(
    ["address", "uint256", "bytes32"],
    [walletAddress, BigInt(commitBlock), commitBlockHash]
  );
}

function deriveZKProof(pathHash: string, challenge: string): string {
  return ethers.solidityPackedKeccak256(["bytes32", "bytes32"], [pathHash, challenge]);
}

function computePathHashOffchain(x: number[], y: number[], salt: string): string {
  if (x.length !== y.length) {
    throw new Error("Path coordinate length mismatch");
  }
  if (x.length === 0) {
    throw new Error("Path cannot be empty");
  }

  const xValues: bigint[] = [];
  const yValues: bigint[] = [];

  for (let i = 0; i < x.length; i++) {
    const px = x[i];
    const py = y[i];
    if (!Number.isInteger(px) || !Number.isInteger(py) || px < 0 || py < 0) {
      throw new Error("Path contains invalid coordinates");
    }

    xValues.push(BigInt(px));
    yValues.push(BigInt(py));
  }

  ensureHex32(salt, "salt");
  return ethers.solidityPackedKeccak256(["uint256[]", "uint256[]", "bytes32"], [xValues, yValues, salt]);
}

function generateMaze(complexityInput: unknown): MazeDefinition {
  const complexity = clampComplexity(complexityInput);
  const width = makeOdd(Math.min(maxCoordinate, 11 + complexity * 4));
  const height = makeOdd(Math.min(maxCoordinate, 11 + complexity * 4));
  const grid = generatePerfectMaze(width, height, complexity);
  const start = { x: 1, y: 1 };
  const end = pickFarthestOpenCell(grid, start);
  const solutionPath = shortestPath(grid, start, end);
  const branchTargets = pickDeadEndTargets(grid, solutionPath, start);
  const threshold = solutionPath.length;

  return {
    width,
    height,
    grid,
    start,
    end,
    branchTargets,
    complexity,
    label: complexityLabel(complexity),
    solutionPath,
    threshold
  };
}

function toMazeResponse(definition: MazeDefinition, contractAddress?: string): MazeResponse {
  return {
    width: definition.width,
    height: definition.height,
    grid: definition.grid,
    start: definition.start,
    end: definition.end,
    branchTargets: definition.branchTargets,
    complexity: definition.complexity,
    label: definition.label,
    contractAddress
  };
}

async function loadArtifact(): Promise<Artifact> {
  if (!artifactCache) {
    artifactCache = readFile(artifactPath, "utf8").then((raw) => JSON.parse(raw) as Artifact);
  }
  return artifactCache;
}

async function createDeployerWallet(): Promise<ethers.NonceManager> {
  const provider = getProvider();
  const minimumDeployerBalanceWei = parseEtherEnv("DEMO_MIN_DEPLOYER_BALANCE_ETH", "0.05");
  const configuredPrivateKey = process.env.PRIVATE_KEY?.trim();

  if (configuredPrivateKey) {
    try {
      const baseWallet = new ethers.Wallet(configuredPrivateKey, provider);
      const deployerBalance = await provider.getBalance(baseWallet.address);
      if (deployerBalance >= minimumDeployerBalanceWei) {
        return new ethers.NonceManager(baseWallet);
      }
    } catch {
      // fall back to RPC-funded signer below
    }
  }

  const rpcSigner = await provider.getSigner(0);
  const rpcSignerAddress = await rpcSigner.getAddress();
  const rpcSignerBalance = await provider.getBalance(rpcSignerAddress);

  if (rpcSignerBalance < minimumDeployerBalanceWei) {
    throw new Error(
      `No funded deployer signer found. RPC signer ${rpcSignerAddress} has ${ethers.formatEther(rpcSignerBalance)} ETH.`
    );
  }

  return new ethers.NonceManager(rpcSigner);
}

function isNonceExpiredError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const message = error.message.toLowerCase();
  return (
    ("code" in error && (error as { code?: string }).code === "NONCE_EXPIRED") ||
    message.includes("nonce too low") ||
    message.includes("nonce has already been used")
  );
}

async function sendTxWithNonceRetry(
  signer: ethers.NonceManager,
  send: () => Promise<ethers.TransactionResponse>
): Promise<ethers.TransactionResponse> {
  let lastError: unknown;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await send();
    } catch (error) {
      lastError = error;
      if (!isNonceExpiredError(error) || attempt === 2) {
        throw error;
      }

      signer.reset();
    }
  }

  throw lastError instanceof Error ? lastError : new Error("Failed to send transaction");
}

async function deployJudge(definition: MazeDefinition): Promise<DeploymentState> {
  const wallet = await createDeployerWallet();
  const artifact = await loadArtifact();
  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode.object, wallet);

  const contract = (await factory.deploy(
    [definition.end.x],
    [definition.end.y],
    definition.threshold
  )) as ethers.BaseContract & Record<string, any>;
  await contract.waitForDeployment();
  const contractAddress = await contract.getAddress();
  const deploymentTx = contract.deploymentTransaction();
  const deploymentReceipt = deploymentTx ? await deploymentTx.wait() : null;
  const deploymentBlock = Number(deploymentReceipt?.blockNumber ?? 0);

  const verifierAddress = process.env.GROTH16_VERIFIER_ADDRESS;
  if (verifierAddress) {
    const setVerifierTx = await sendTxWithNonceRetry(wallet, () =>
      contract.setGroth16Verifier(verifierAddress)
    );
    await setVerifierTx.wait();
  }

  const state: DeploymentState = {
    complexity: definition.complexity,
    contractAddress,
    deploymentBlock,
    contract,
    wallet,
    definition
  };

  deploymentState = state;
  return state;
}

function recordProofMetrics(
  mode: AnalyticsRun["mode"],
  setupTimeMs: number,
  proveTimeMs: number,
  verifyTimeMs: number,
  calldataSizeBytes: number,
  totalGasUsed: string
): void {
  const metric: ProofMetrics = {
    generatedAt: new Date().toISOString(),
    mode,
    setupTimeMs,
    proveTimeMs,
    verifyTimeMs,
    calldataSizeBytes,
    totalGasUsed
  };
  
  proofMetricsHistory.push(metric);
  
  // Keep only last 100 metrics in memory
  if (proofMetricsHistory.length > 100) {
    proofMetricsHistory = proofMetricsHistory.slice(-100);
  }
}

async function ensureDeployment(complexityInput: unknown, forceRedeploy = false): Promise<DeploymentState> {
  const definition = generateMaze(complexityInput);

  if (
    !forceRedeploy &&
    deploymentState &&
    deploymentState.complexity === definition.complexity &&
    deploymentState.definition.end.x === definition.end.x &&
    deploymentState.definition.end.y === definition.end.y
  ) {
    return deploymentState;
  }

  return deployJudge(definition);
}

// ============ EVENT LISTENER SUBSCRIPTION (Sabbagh 2021 Data Carrier) ============

/**
 * Register a mission with the event listener
 * Missions define which contract events trigger tasks
 */
function registerMission(mission: Mission): void {
  const key = `${mission.contractAddress}-${mission.eventName}`;
  missionRegistry.set(key, mission);
}

/**
 * Subscribe to contract events and route them to worker pool
 * Acts as Task Publisher in the ACO data carrier architecture
 */
async function subscribeToContractEvents(deployment: DeploymentState): Promise<void> {
  const { contract, contractAddress } = deployment;

  if (eventListeners.has(contractAddress)) {
    return; // Already subscribed to this contract
  }

  const handlePathCommitted = (pathHash: string, event: any) => {
    const task: WorkerTask = {
      taskId: `${event.transactionHash}-${event.logIndex}`,
      complexity: deployment.definition.complexity,
      algorithm: "aco",
      priority: 1,
      timestamp: Date.now(),
      contractAddress,
      pathHash,
      userId: "system"
    };

    workerPool.enqueueTask(task);
    console.log(`[PathCommitted Event] Task ${task.taskId} enqueued for worker pool`);
  };

  const handlePathVerified = (ant: string, distance: bigint, reward: bigint, event: any) => {
    const taskId = `${event.transactionHash}-${event.logIndex}`;
    const result: WorkerResult = {
      taskId,
      success: true,
      distance: Number(distance),
      gasUsed: event.gasUsed ?? 0n,
      executionMs: 0
    };

    workerPool.updatePheromone(taskId, result);
    console.log(`[PathVerified Event] Task ${taskId} updated pheromone (distance: ${distance})`);
  };

  try {
    contract.on("PathCommitted", handlePathCommitted);
    contract.on("PathVerified", handlePathVerified);
    contract.on("ZKPathVerified", (ant: string, distance: bigint, reward: bigint, proof: string, event: any) => {
      handlePathVerified(ant, distance, reward, event);
    });
    contract.on("Groth16PathVerified", (ant: string, distance: bigint, reward: bigint, proofId: string, event: any) => {
      handlePathVerified(ant, distance, reward, event);
    });

    eventListeners.set(contractAddress, true);
    console.log(`[Event Listener] Subscribed to contract events at ${contractAddress}`);
  } catch (error) {
    console.error(`[Event Listener Error] Failed to subscribe to ${contractAddress}:`, error);
  }
}

/**
 * Enqueue a maze-solving task to the worker pool via ACO task selection
 */
function enqueueTaskToWorkerPool(task: WorkerTask): void {
  workerPool.enqueueTask(task);
}

/**
 * Get current worker pool queue state for monitoring
 */
function getWorkerPoolState() {
  return workerPool.getQueueState();
}

/**
 * Get worker pool statistics including pheromone levels
 */
function getWorkerPoolStats() {
  return workerPool.getPoolStats();
}

async function buildAnalytics(deployment: DeploymentState): Promise<AnalyticsResponse> {
  const { contract, contractAddress, definition, deploymentBlock } = deployment;

  const [directEvents, zkEvents, groth16Events, commitEvents] = await Promise.all([
    contract.queryFilter(contract.filters.PathVerified(), deploymentBlock),
    contract.queryFilter(contract.filters.ZKPathVerified(), deploymentBlock),
    contract.queryFilter(contract.filters.Groth16PathVerified(), deploymentBlock),
    contract.queryFilter(contract.filters.PathCommitted(), deploymentBlock)
  ]);

  const runs: AnalyticsRun[] = [];

  for (const event of directEvents) {
    if (!("args" in event)) continue;
    const [ant, distance, reward] = event.args as unknown as [string, bigint, bigint];
    runs.push({
      mode: "direct",
      ant,
      distance: Number(distance),
      reward: reward.toString(),
      txHash: event.transactionHash,
      blockNumber: Number(event.blockNumber)
    });
  }

  for (const event of zkEvents) {
    if (!("args" in event)) continue;
    const [ant, distance, reward] = event.args as unknown as [string, bigint, bigint, string];
    runs.push({
      mode: "hash-zk",
      ant,
      distance: Number(distance),
      reward: reward.toString(),
      txHash: event.transactionHash,
      blockNumber: Number(event.blockNumber)
    });
  }

  for (const event of groth16Events) {
    if (!("args" in event)) continue;
    const [ant, distance, reward] = event.args as unknown as [string, bigint, bigint, string];
    runs.push({
      mode: "groth16",
      ant,
      distance: Number(distance),
      reward: reward.toString(),
      txHash: event.transactionHash,
      blockNumber: Number(event.blockNumber)
    });
  }

  runs.sort((a, b) => b.blockNumber - a.blockNumber);

  const totalRewardsMinted = runs.reduce((sum, run) => sum + BigInt(run.reward), 0n);
  const avgVerifiedDistance =
    runs.length === 0
      ? 0
      : runs.reduce((sum, run) => sum + run.distance, 0) / runs.length;

  const uniqueAnts = new Set(runs.map((run) => run.ant.toLowerCase())).size;

  return {
    contractAddress,
    complexity: definition.complexity,
    label: definition.label,
    totalVerifiedRuns: runs.length,
    totalPathCommits: commitEvents.length,
    totalRewardsMinted: totalRewardsMinted.toString(),
    avgVerifiedDistance,
    uniqueAnts,
    modeBreakdown: {
      direct: runs.filter((run) => run.mode === "direct").length,
      hashZk: runs.filter((run) => run.mode === "hash-zk").length,
      groth16: runs.filter((run) => run.mode === "groth16").length
    },
    recentRuns: runs.slice(0, 8)
  };
}

async function buildLeaderboard(
  deployment: DeploymentState,
  limitInput: unknown
): Promise<LeaderboardResponse> {
  const limit = clampLeaderboardLimit(limitInput);
  const analytics = await buildAnalytics(deployment);
  const groupedRuns = new Map<string, {
    ant: string;
    totalRuns: number;
    totalRewards: bigint;
    totalDistance: number;
    bestDistance: number;
    lastMode: AnalyticsRun["mode"];
    lastBlockNumber: number;
  }>();

  const allRuns = analytics.recentRuns.length === analytics.totalVerifiedRuns
    ? analytics.recentRuns
    : await (async () => {
        const { contract, deploymentBlock } = deployment;
        const [directEvents, zkEvents, groth16Events] = await Promise.all([
          contract.queryFilter(contract.filters.PathVerified(), deploymentBlock),
          contract.queryFilter(contract.filters.ZKPathVerified(), deploymentBlock),
          contract.queryFilter(contract.filters.Groth16PathVerified(), deploymentBlock)
        ]);

        const runs: AnalyticsRun[] = [];

        for (const event of directEvents) {
          if (!("args" in event)) continue;
          const [ant, distance, reward] = event.args as unknown as [string, bigint, bigint];
          runs.push({
            mode: "direct",
            ant,
            distance: Number(distance),
            reward: reward.toString(),
            txHash: event.transactionHash,
            blockNumber: Number(event.blockNumber)
          });
        }

        for (const event of zkEvents) {
          if (!("args" in event)) continue;
          const [ant, distance, reward] = event.args as unknown as [string, bigint, bigint, string];
          runs.push({
            mode: "hash-zk",
            ant,
            distance: Number(distance),
            reward: reward.toString(),
            txHash: event.transactionHash,
            blockNumber: Number(event.blockNumber)
          });
        }

        for (const event of groth16Events) {
          if (!("args" in event)) continue;
          const [ant, distance, reward] = event.args as unknown as [string, bigint, bigint, string];
          runs.push({
            mode: "groth16",
            ant,
            distance: Number(distance),
            reward: reward.toString(),
            txHash: event.transactionHash,
            blockNumber: Number(event.blockNumber)
          });
        }

        runs.sort((a, b) => b.blockNumber - a.blockNumber);
        return runs;
      })();

  for (const run of allRuns) {
    const key = run.ant.toLowerCase();
    const current = groupedRuns.get(key);

    if (!current) {
      groupedRuns.set(key, {
        ant: run.ant,
        totalRuns: 1,
        totalRewards: BigInt(run.reward),
        totalDistance: run.distance,
        bestDistance: run.distance,
        lastMode: run.mode,
        lastBlockNumber: run.blockNumber
      });
      continue;
    }

    current.totalRuns += 1;
    current.totalRewards += BigInt(run.reward);
    current.totalDistance += run.distance;
    current.bestDistance = Math.min(current.bestDistance, run.distance);

    if (run.blockNumber > current.lastBlockNumber) {
      current.lastBlockNumber = run.blockNumber;
      current.lastMode = run.mode;
    }
  }

  const entries = Array.from(groupedRuns.values())
    .sort((left, right) => {
      if (left.totalRewards !== right.totalRewards) {
        return right.totalRewards > left.totalRewards ? 1 : -1;
      }
      if (left.totalRuns !== right.totalRuns) {
        return right.totalRuns - left.totalRuns;
      }
      if (left.bestDistance !== right.bestDistance) {
        return left.bestDistance - right.bestDistance;
      }
      return right.lastBlockNumber - left.lastBlockNumber;
    })
    .slice(0, limit)
    .map((entry, index) => ({
      rank: index + 1,
      ant: entry.ant,
      totalRuns: entry.totalRuns,
      totalRewards: entry.totalRewards.toString(),
      avgDistance: entry.totalDistance / entry.totalRuns,
      bestDistance: entry.bestDistance,
      lastMode: entry.lastMode,
      lastBlockNumber: entry.lastBlockNumber
    }));

  return {
    contractAddress: deployment.contractAddress,
    complexity: deployment.definition.complexity,
    label: deployment.definition.label,
    totalAnts: groupedRuns.size,
    entries
  };
}

function solvePathForRun(
  definition: MazeDefinition,
  algorithm: AlgorithmMode,
  acoTuning: { antCount: number; maxGenerations: number; evaporationRate: number }
): {
  path: Point[];
  solverMs: number;
  optimalDistance: number;
  isOptimal: boolean;
} {
  const optimalPath = shortestPath(definition.grid, definition.start, definition.end);
  const optimalDistance = Math.max(0, optimalPath.length - 1);

  const startedAt = performance.now();
  let path: Point[];

  if (algorithm === "bfs") {
    path = optimalPath;
  } else if (algorithm === "astar") {
    path = shortestPathAStar(definition.grid, definition.start, definition.end);
  } else {
    const acoResult = runFullACO(definition.grid, definition.start, definition.end, {
      antCount: acoTuning.antCount,
      maxGenerations: acoTuning.maxGenerations,
      evaporationRate: acoTuning.evaporationRate
    });
    path = acoResult.path;
  }

  const solverMs = performance.now() - startedAt;
  const isOptimal = Math.max(0, path.length - 1) === optimalDistance;

  return { path, solverMs, optimalDistance, isOptimal };
}

function runAcoTuningSweep(
  definition: MazeDefinition,
  tuning: { antCount: number; maxGenerations: number; evaporationRate: number },
  trials: number
): ACOTuneResponse {
  const optimalDistance = Math.max(0, shortestPath(definition.grid, definition.start, definition.end).length - 1);
  const solveTimes: number[] = [];
  const distances: number[] = [];

  for (let trial = 0; trial < trials; trial++) {
    const startedAt = performance.now();
    const result = runFullACO(definition.grid, definition.start, definition.end, {
      antCount: tuning.antCount,
      maxGenerations: tuning.maxGenerations,
      evaporationRate: tuning.evaporationRate,
      allowSuboptimal: true,
      seedSalt: trial + 1
    });
    solveTimes.push(performance.now() - startedAt);
    distances.push(result.distance);
  }

  const hitCount = distances.filter((distance) => distance === optimalDistance).length;
  const avgSolveMs = solveTimes.reduce((acc, value) => acc + value, 0) / Math.max(1, solveTimes.length);

  return {
    complexity: definition.complexity,
    label: definition.label,
    trials,
    settings: {
      antCount: tuning.antCount,
      maxGenerations: tuning.maxGenerations,
      evaporationRate: tuning.evaporationRate
    },
    optimalDistance,
    hitRate: hitCount / Math.max(1, distances.length),
    avgSolveMs,
    bestSolveMs: Math.min(...solveTimes),
    worstSolveMs: Math.max(...solveTimes),
    sampleDistances: distances.slice(0, 12)
  };
}

function runSolverStressTest(
  definition: MazeDefinition,
  algorithm: AlgorithmMode,
  tuning: { antCount: number; maxGenerations: number; evaporationRate: number },
  iterations: number,
  injectFailureEvery: number
): StressTestResponse {
  const solveTimes: number[] = [];
  let succeeded = 0;
  let failed = 0;
  let optimalHits = 0;
  const errorCounts = new Map<string, number>();

  for (let index = 1; index <= iterations; index++) {
    try {
      if (injectFailureEvery > 0 && index % injectFailureEvery === 0) {
        throw new Error(`Injected failure at iteration ${index} for resilience testing`);
      }

      const solved = solvePathForRun(definition, algorithm, tuning);
      succeeded += 1;
      solveTimes.push(solved.solverMs);
      if (solved.isOptimal) {
        optimalHits += 1;
      }
    } catch (error) {
      failed += 1;
      const message = error instanceof Error ? error.message : String(error);
      errorCounts.set(message, (errorCounts.get(message) ?? 0) + 1);
    }
  }

  const total = Math.max(1, iterations);
  const avgSolverMs = solveTimes.reduce((acc, value) => acc + value, 0) / Math.max(1, solveTimes.length);
  const bestSolverMs = solveTimes.length > 0 ? Math.min(...solveTimes) : 0;
  const worstSolverMs = solveTimes.length > 0 ? Math.max(...solveTimes) : 0;

  return {
    complexity: definition.complexity,
    label: definition.label,
    algorithm,
    iterations,
    succeeded,
    failed,
    successRate: succeeded / total,
    optimalRate: optimalHits / total,
    avgSolverMs,
    bestSolverMs,
    worstSolverMs,
    settings: {
      antCount: tuning.antCount,
      maxGenerations: tuning.maxGenerations,
      evaporationRate: tuning.evaporationRate,
      injectFailureEvery
    },
    topErrors: Array.from(errorCounts.entries())
      .map(([message, count]) => ({ message, count }))
      .sort((left, right) => right.count - left.count)
      .slice(0, 5)
  };
}

app.get("/api/maze", (req: Request, res: Response<MazeResponse>) => {
  const definition = generateMaze(req.query.complexity);
  const contractAddress =
    deploymentState?.complexity === definition.complexity ? deploymentState.contractAddress : undefined;

  res.json(toMazeResponse(definition, contractAddress));
});

app.get("/api/reset", async (req: Request, res: Response<MazeResponse | { error: string }>) => {
  try {
    const deployment = await ensureDeployment(req.query.complexity, true);
    await subscribeToContractEvents(deployment);
    res.json(toMazeResponse(deployment.definition, deployment.contractAddress));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

app.get("/api/health", async (_req: Request, res: Response<HealthResponse | { error: string }>) => {
  try {
    res.json(await buildHealthResponse());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

app.get("/health", async (_req: Request, res: Response<HealthResponse | { error: string }>) => {
  try {
    res.json(await buildHealthResponse());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

app.get("/api/proof-mode", async (_req: Request, res: Response) => {
  try {
    const health = await buildHealthResponse();

    res.json({
      mode: health.proofMode,
      groth16Active: health.groth16Active,
      groth16Status: health.groth16Status,
      verifierAddress: health.groth16VerifierAddress ?? null,
      artifactsReady: health.groth16ArtifactsReady,
      fallbackMode: health.groth16Active ? null : "hash-zk"
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

app.get("/api/analytics", async (req: Request, res: Response<AnalyticsResponse | { error: string }>) => {
  try {
    const complexity = req.query.complexity ?? deploymentState?.complexity ?? 1;
    const deployment = await ensureDeployment(complexity, false);
    const analytics = await buildAnalytics(deployment);
    res.json(analytics);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

app.get("/api/leaderboard", async (req: Request, res: Response<LeaderboardResponse | { error: string }>) => {
  try {
    const complexity = req.query.complexity ?? deploymentState?.complexity ?? 1;
    const deployment = await ensureDeployment(complexity, false);
    const leaderboard = await buildLeaderboard(deployment, req.query.limit);
    res.json(leaderboard);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

app.get("/api/history", async (req: Request, res: Response<HistoryResponse | { error: string }>) => {
  try {
    res.json(await buildHistoryResponse(req.query.limit));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

app.get("/api/proof-metrics", async (_req: Request, res: Response) => {
  try {
    await initializeHistoryStore();
    const limit = 10;
    const activeContractAddress = deploymentState?.contractAddress ?? ANT_JUDGE_ADDRESS;
    const allRuns = historyStore.runs;
    const groth16Runs = allRuns.filter((run) => run.mode === "groth16");
    const hashZkRuns = allRuns.filter((run) => run.mode === "hash-zk");
    const directRuns = allRuns.filter((run) => run.mode === "direct");
    const groth16RunsIndexed = groth16Runs.length;
    const hashZkRunsIndexed = hashZkRuns.length;
    const directRunsIndexed = directRuns.length;
    const totalVerifiedRuns = allRuns.length;
    const proofMode = resolveProofMode();

    let activeBackend: "groth16" | "hash-zk" = "hash-zk";
    if (deploymentState) {
      try {
        activeBackend = (await shouldUseGroth16(deploymentState.contract)) ? "groth16" : "hash-zk";
      } catch {
        activeBackend = "hash-zk";
      }
    }

    const activeModeRuns = activeBackend === "groth16" ? groth16Runs : hashZkRuns;
    const activeModeMetrics = proofMetricsHistory
      .filter((metric) => metric.mode === activeBackend)
      .slice(-limit)
      .reverse();
    const activeModeGasRuns = activeModeRuns
      .map((run) => BigInt(run.totalGasUsed ?? "0"))
      .filter((value) => value > 0n);
    const activeModeTotalGas = activeModeGasRuns.reduce((sum, value) => sum + value, 0n);
    const activeModeAvgGas =
      activeModeGasRuns.length > 0 ? activeModeTotalGas / BigInt(activeModeGasRuns.length) : 0n;

    const activeModeCostRuns = activeModeRuns
      .map((run) => BigInt(run.totalCostWei ?? "0"))
      .filter((value) => value > 0n);
    const activeModeTotalCostWei = activeModeCostRuns.reduce((sum, value) => sum + value, 0n);
    const activeModeAvgCostWei =
      activeModeCostRuns.length > 0 ? activeModeTotalCostWei / BigInt(activeModeCostRuns.length) : 0n;

    const hashZkGasRuns = hashZkRuns
      .map((run) => BigInt(run.totalGasUsed ?? "0"))
      .filter((value) => value > 0n);
    const groth16GasRuns = groth16Runs
      .map((run) => BigInt(run.totalGasUsed ?? "0"))
      .filter((value) => value > 0n);
    const hashZkAvgGas =
      hashZkGasRuns.length > 0
        ? hashZkGasRuns.reduce((sum, value) => sum + value, 0n) / BigInt(hashZkGasRuns.length)
        : 0n;
    const groth16AvgGas =
      groth16GasRuns.length > 0
        ? groth16GasRuns.reduce((sum, value) => sum + value, 0n) / BigInt(groth16GasRuns.length)
        : 0n;
    const groth16GasSavingsPerRun =
      hashZkAvgGas > 0n && groth16AvgGas > 0n && hashZkAvgGas > groth16AvgGas
        ? hashZkAvgGas - groth16AvgGas
        : 0n;
    const groth16GasSavingsPct =
      hashZkAvgGas > 0n && groth16AvgGas > 0n && hashZkAvgGas > groth16AvgGas
        ? Number(((groth16GasSavingsPerRun * 10000n) / hashZkAvgGas)) / 100
        : 0;

    const groth16Active = activeModeMetrics.length > 0 || groth16RunsIndexed > 0;
    
    if (activeModeMetrics.length === 0) {
      res.json({
        contractAddress: activeContractAddress,
        chainId: CHAIN_ID,
        proofMode,
        activeBackend,
        groth16Active,
        groth16RunsIndexed,
        hashZkRunsIndexed,
        directRunsIndexed,
        totalVerifiedRuns,
        activeModeRuns: activeModeRuns.length,
        totalProofsGenerated: 0,
        recentMetrics: [],
        averageSetupTimeMs: 0,
        averageProveTimeMs: 0,
        averageVerifyTimeMs: 0,
        averageCalldataSizeBytes: 0,
        totalGasUsedSample: activeModeAvgGas.toString(),
        hashZkAvgGas: hashZkAvgGas.toString(),
        groth16AvgGas: groth16AvgGas.toString(),
        groth16GasSavingsPerRun: groth16GasSavingsPerRun.toString(),
        groth16GasSavingsPct,
        averageTotalCostEth: ethers.formatEther(activeModeAvgCostWei),
        recommendation: "No Groth16 proofs generated yet. Run /api/snark/submit to generate metrics."
      });
      return;
    }
    
    const avgSetup = activeModeMetrics.reduce((sum, m) => sum + m.setupTimeMs, 0) / activeModeMetrics.length;
    const avgProve = activeModeMetrics.reduce((sum, m) => sum + m.proveTimeMs, 0) / activeModeMetrics.length;
    const avgVerify = activeModeMetrics.reduce((sum, m) => sum + m.verifyTimeMs, 0) / activeModeMetrics.length;
    const avgCalldata = activeModeMetrics.reduce((sum, m) => sum + m.calldataSizeBytes, 0) / activeModeMetrics.length;
    
    const totalGasUsed = activeModeMetrics.length > 0
      ? (BigInt(activeModeMetrics[0].totalGasUsed || "0")).toString()
      : "0";
    
    res.json({
      contractAddress: activeContractAddress,
      chainId: CHAIN_ID,
      proofMode,
      activeBackend,
      groth16Active,
      groth16RunsIndexed,
      hashZkRunsIndexed,
      directRunsIndexed,
      totalVerifiedRuns,
      activeModeRuns: activeModeRuns.length,
      totalProofsGenerated: activeModeMetrics.length,
      recentMetrics: activeModeMetrics.slice(0, 5),
      averageSetupTimeMs: Math.round(avgSetup),
      averageProveTimeMs: Math.round(avgProve),
      averageVerifyTimeMs: Math.round(avgVerify),
      averageCalldataSizeBytes: Math.round(avgCalldata),
      totalGasUsedSample: totalGasUsed === "0" ? activeModeAvgGas.toString() : totalGasUsed,
      hashZkAvgGas: hashZkAvgGas.toString(),
      groth16AvgGas: groth16AvgGas.toString(),
      groth16GasSavingsPerRun: groth16GasSavingsPerRun.toString(),
      groth16GasSavingsPct,
      averageTotalCostEth: ethers.formatEther(activeModeAvgCostWei),
      gasOptimizationNotes: {
        groth16VsRawStorage: "Groth16 calldata ~10-15KB vs raw path log >500KB",
        proofCompressionRatio: "50:1 or better for typical paths",
        recommendedForChains: ["mainnet", "arbitrum", "optimism", "polygon"]
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

app.get("/api/cost-savings", async (req: Request, res: Response<CostSavingsResponse | { error: string }>) => {
  try {
    res.json(await buildCostSavingsResponse(req.query.baselineMode, req.query.complexity, req.query.ethUsd));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

app.get("/api/aco/tune", async (req: Request, res: Response<ACOTuneResponse | { error: string }>) => {
  try {
    const complexity = req.query.complexity ?? deploymentState?.complexity ?? 1;
    const deployment = await ensureDeployment(complexity, false);
    const tuning = parseACOTuning(req.query as Record<string, unknown>);
    const trials = clampInteger(req.query.trials, 8, 1, 30);
    res.json(runAcoTuningSweep(deployment.definition, tuning, trials));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

app.get("/api/worker-pool", async (_req: Request, res: Response) => {
  try {
    const queueState = getWorkerPoolState();
    const stats = getWorkerPoolStats();
    res.json({
      queue: queueState,
      stats,
      timestamp: new Date().toISOString(),
      description: "ACO worker pool state (Sabbagh 2021 data carrier architecture)"
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

app.get("/api/stress", async (req: Request, res: Response<StressTestResponse | { error: string }>) => {
  try {
    const complexity = req.query.complexity ?? deploymentState?.complexity ?? 1;
    const deployment = await ensureDeployment(complexity, false);
    const algorithm = parseAlgorithmMode(req.query.algorithm ?? req.query.mode);
    const tuning = parseACOTuning(req.query as Record<string, unknown>);
    const iterations = clampInteger(req.query.iterations, 20, 1, 200);
    const injectFailureEvery = clampInteger(req.query.injectFailureEvery, 0, 0, 200);

    res.json(
      runSolverStressTest(
        deployment.definition,
        algorithm,
        tuning,
        iterations,
        injectFailureEvery
      )
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

app.get("/api/benchmark", async (_req: Request, res: Response<BenchmarkResponse | { error: string }>) => {
  try {
    if (!existsSync(benchmarkResultsPath)) {
      res.status(404).json({ error: "Benchmark results not found. Run `npm run benchmark` first." });
      return;
    }

    res.json(await readBenchmarkResults());
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

app.get("/api/subgraph/overview", async (req: Request, res: Response<AnalyticsResponse | { error: string }>) => {
  try {
    const complexity = req.query.complexity ?? deploymentState?.complexity ?? 1;
    const deployment = await ensureDeployment(complexity, false);
    const analytics = await buildAnalytics(deployment);
    res.json(analytics);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    res.status(500).json({ error: message });
  }
});

app.get("/api/run", async (req: Request, res: Response<RunResponse | { error: string }>) => {
  if (runInProgress) {
    res.status(429).json({ error: "A run is already in progress. Please wait a moment and retry." });
    return;
  }

  runInProgress = true;

  try {
    cleanupExpiredSnarkSessions();
    const requestedComplexity = clampComplexity(req.query.complexity);
    const costSafeMode = parseBooleanFlag(req.query.costSafeMode);
    const costSafeMaxComplexity = clampInteger(
      req.query.costSafeMaxComplexity,
      Number(process.env.COST_SAFE_MAX_COMPLEXITY ?? 6),
      1,
      25
    );
    const effectiveComplexity = costSafeMode
      ? Math.min(requestedComplexity, costSafeMaxComplexity)
      : requestedComplexity;

    const deployment = await ensureDeployment(effectiveComplexity, false);
    await subscribeToContractEvents(deployment);
    const { contract, contractAddress, definition } = deployment;
    const { userId, wallet, address: walletAddress } = await getUserWallet(req.query.userId);
    const userContract = contract.connect(wallet) as typeof contract;

    const algorithm = parseAlgorithmMode(req.query.algorithm ?? req.query.mode);
    const acoTuning = parseACOTuning(req.query as Record<string, unknown>);

    const solver = solvePathForRun(definition, algorithm, acoTuning);
    const path = solver.path;

    if (!path || path.length === 0) {
      throw new Error(`${algorithm.toUpperCase()} failed to find a path through the maze`);
    }

    // Build commit-reveal ZK proof
    const salt = generateZKSalt();
    ensureHex32(salt, "salt");

    const x = path.map((point) => point.x);
    const y = path.map((point) => point.y);

    const pathHash = computePathHashOffchain(x, y, salt);

    const commitTx = await sendTxWithNonceRetry(wallet, () => userContract.commitPath(pathHash));
    const commitReceipt = await commitTx.wait();
    const commitBlock = Number(commitReceipt?.blockNumber ?? 0);
    const commitBlockHash = commitReceipt?.blockHash;

    if (!commitBlockHash || commitBlock <= 0) {
      throw new Error("Failed to obtain commit block details for proof challenge");
    }

    await appendHistoryCommit({
      contractAddress,
      complexity: definition.complexity,
      label: definition.label,
      userId,
      ant: walletAddress,
      pathHash,
      txHash: commitTx.hash,
      blockNumber: commitBlock
    });

    const challenge = deriveChallenge(walletAddress, commitBlock, commitBlockHash);
    const useGroth16 = await shouldUseGroth16(contract);

    if (costSafeMode && requestedComplexity > costSafeMaxComplexity && !useGroth16) {
      res.status(422).json({
        error:
          `Cost-safe mode blocked this run at complexity ${requestedComplexity}. ` +
          `Current backend is hash-zk (expensive on L1). Lower complexity to <= ${costSafeMaxComplexity} ` +
          `or switch to Groth16/L2 for cheaper verification.`
      });
      return;
    }

    const distancePreview = BigInt(Math.max(0, path.length - 1));
    const rewardPreview = distancePreview === 0n ? 10n ** 18n : (10n ** 18n) / distancePreview;

    const provider = wallet.provider;
    if (!provider) {
      throw new Error("Wallet provider unavailable");
    }

    const feeData = await provider.getFeeData();
    let tx: ethers.TransactionResponse;
    let modeUsed: AnalyticsRun["mode"] = "hash-zk";
    let setupTimeMs = 0;
    let proveTimeMs = 0;
    let verifyStartMs = 0;

    if (useGroth16) {
      const setupStartMs = Date.now();
      const publicSignals: [string, string] = [
        normalizeFieldHexToScalar(pathHash),
        normalizeFieldHexToScalar(challenge)
      ];
      setupTimeMs = Date.now() - setupStartMs;

      const proveStartMs = Date.now();
      const proof = await generateGroth16Proof(publicSignals);
      proveTimeMs = Date.now() - proveStartMs;
      const gasEstimate = await userContract.verifyCommittedPathWithGroth16.estimateGas(
        x,
        y,
        salt,
        proof.a,
        proof.b,
        proof.c,
        { from: walletAddress }
      );

      verifyStartMs = Date.now();
      tx = await sendTxWithNonceRetry(wallet, () =>
        userContract.verifyCommittedPathWithGroth16(x, y, salt, proof.a, proof.b, proof.c, {
          gasLimit: (gasEstimate * 120n) / 100n,
          maxFeePerGas: feeData.maxFeePerGas ?? undefined,
          maxPriorityFeePerGas: feeData.maxPriorityFeePerGas ?? undefined
        })
      );
      modeUsed = "groth16";
    } else {
      const setupStartMs = Date.now();
      setupTimeMs = Date.now() - setupStartMs;

      const proveStartMs = Date.now();
      const zkProof = deriveZKProof(pathHash, challenge);
      proveTimeMs = Date.now() - proveStartMs;
      const gasEstimate = await userContract.verifyCommittedPathWithZK.estimateGas(x, y, zkProof, salt, {
        from: walletAddress
      });

      verifyStartMs = Date.now();
      tx = await sendTxWithNonceRetry(wallet, () =>
        userContract.verifyCommittedPathWithZK(x, y, zkProof, salt, {
          gasLimit: (gasEstimate * 120n) / 100n,
          maxFeePerGas: feeData.maxFeePerGas ?? undefined,
          maxPriorityFeePerGas: feeData.maxPriorityFeePerGas ?? undefined
        })
      );
    }

    const receipt = await tx.wait();
  const verifyTimeMs = Date.now() - verifyStartMs;
    const verificationBlock = Number(receipt?.blockNumber ?? 0);
    const commitGasUsed = commitReceipt?.gasUsed ?? 0n;
    const verificationGasUsed = receipt?.gasUsed ?? 0n;
    const totalGasUsed = commitGasUsed + verificationGasUsed;
    const commitGasPrice = commitTx.gasPrice ?? feeData.maxFeePerGas ?? 0n;
    const verificationGasPrice = tx.gasPrice ?? feeData.maxFeePerGas ?? 0n;
    const commitCostWei = commitGasUsed * commitGasPrice;
    const verificationCostWei = verificationGasUsed * verificationGasPrice;
    const totalCostWei = commitCostWei + verificationCostWei;
    const balance = (await contract.pheromoneBalance(walletAddress)) as bigint;

    const calldataSizeBytes = Math.round((tx.data?.length ?? 0) / 2);
    recordProofMetrics(
      modeUsed,
      setupTimeMs,
      Math.max(1, proveTimeMs),
      Math.max(1, verifyTimeMs),
      calldataSizeBytes,
      totalGasUsed.toString()
    );

    await appendHistoryRun({
      mode: modeUsed,
      algorithm,
      contractAddress,
      complexity: definition.complexity,
      label: definition.label,
      userId,
      ant: walletAddress,
      distance: Number(distancePreview),
      reward: rewardPreview.toString(),
      commitGasUsed: commitGasUsed.toString(),
      verificationGasUsed: verificationGasUsed.toString(),
      totalGasUsed: totalGasUsed.toString(),
      totalCostWei: totalCostWei.toString(),
      totalCostEth: ethers.formatEther(totalCostWei),
      txHash: tx.hash,
      blockNumber: verificationBlock
    });

    res.json({
      shortestPath: path,
      distance: Number(distancePreview),
      algorithm,
      solverMs: Number(solver.solverMs.toFixed(2)),
      solverOptimal: solver.isOptimal,
      proofModeUsed: modeUsed,
      commitGasUsed: commitGasUsed.toString(),
      verificationGasUsed: verificationGasUsed.toString(),
      totalGasUsed: totalGasUsed.toString(),
      totalCostWei: totalCostWei.toString(),
      totalCostEth: ethers.formatEther(totalCostWei),
      reward: rewardPreview.toString(),
      balance: balance.toString(),
      runner: walletAddress,
      userId,
      txHash: tx.hash,
      blockNumber: verificationBlock,
      contractAddress,
      verified: true,
      complexity: definition.complexity,
      label: definition.label
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    res.status(500).json({ error: message });
  } finally {
    runInProgress = false;
  }
});

app.post(
  "/api/snark/prepare",
  async (
    req: Request<{}, SnarkPrepareResponse | { error: string }, SnarkPrepareRequest>,
    res: Response<SnarkPrepareResponse | { error: string }>
  ) => {
    if (runInProgress) {
      res.status(429).json({ error: "A run is already in progress. Please wait a moment and retry." });
      return;
    }

    runInProgress = true;

    try {
      cleanupExpiredSnarkSessions();
      const deployment = await ensureDeployment(req.body?.complexity ?? req.query.complexity, false);
      const { contract, definition } = deployment;
      const { userId, wallet, address: walletAddress } = await getUserWallet(req.body?.userId ?? req.query.userId);
      const userContract = contract.connect(wallet) as typeof contract;

      const verifierAddress = ((await contract.groth16Verifier()) as string).toLowerCase();
      if (verifierAddress === ethers.ZeroAddress) {
        throw new Error("Groth16 verifier is not configured on AntJudge. Set GROTH16_VERIFIER_ADDRESS and redeploy/reset.");
      }

      await assertSnarkArtifactsIntegrity();
      const acoResult = runFullACO(definition.grid, definition.start, definition.end);
      const path = acoResult.path;

      if (!path || path.length === 0) {
        throw new Error("ACO failed to find a path through the maze");
      }

      const salt = req.body?.salt && req.body.salt.length > 0 ? req.body.salt : generateZKSalt();
      ensureHex32(salt, "salt");
      const x = path.map((point) => point.x);
      const y = path.map((point) => point.y);

      const pathHash = computePathHashOffchain(x, y, salt);

      const commitTx = await sendTxWithNonceRetry(wallet, () => userContract.commitPath(pathHash));
      const commitReceipt = await commitTx.wait();
      const commitBlock = Number(commitReceipt?.blockNumber ?? 0);
      const commitBlockHash = commitReceipt?.blockHash;

      if (!commitBlockHash || commitBlock <= 0) {
        throw new Error("Failed to obtain commit block details for proof challenge");
      }

      await appendHistoryCommit({
        contractAddress: deployment.contractAddress,
        complexity: definition.complexity,
        label: definition.label,
        userId,
        ant: walletAddress,
        pathHash,
        txHash: commitTx.hash,
        blockNumber: commitBlock
      });

      const challenge = deriveChallenge(walletAddress, commitBlock, commitBlockHash);
      const sessionId = randomUUID();
      const now = Date.now();
      const expiresAt = now + snarkSessionTtlMs;

      pendingSnarkSessions.set(sessionId, {
        deployment,
        userId,
        walletAddress,
        path,
        x,
        y,
        salt,
        pathHash,
        challenge,
        commitTxHash: commitTx.hash,
        commitBlock,
        createdAt: now,
        expiresAt
      });

      const publicSignals: [string, string] = [
        normalizeFieldHexToScalar(pathHash),
        normalizeFieldHexToScalar(challenge)
      ];

      res.json({
        sessionId,
        userId,
        runner: walletAddress,
        expiresAt,
        pathHash,
        challenge,
        publicSignals,
        complexity: definition.complexity,
        label: definition.label,
        pathLength: path.length
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      res.status(500).json({ error: message });
    } finally {
      runInProgress = false;
    }
  }
);

app.post(
  "/api/snark/submit",
  async (
    req: Request<{}, RunResponse | { error: string }, SnarkSubmitRequest>,
    res: Response<RunResponse | { error: string }>
  ) => {
    if (runInProgress) {
      res.status(429).json({ error: "A run is already in progress. Please wait a moment and retry." });
      return;
    }

    runInProgress = true;

    try {
      cleanupExpiredSnarkSessions();
      const sessionId = req.body?.sessionId;
      const proofPayload = req.body?.proof;

      if (!sessionId || !proofPayload) {
        res.status(400).json({ error: "Missing required body fields: sessionId and proof" });
        return;
      }

      const pending = pendingSnarkSessions.get(sessionId);
      if (!pending) {
        res.status(404).json({ error: "SNARK session not found or already consumed" });
        return;
      }

      const requestedUserId = sanitizeUserId(req.body?.userId);
      if (requestedUserId !== pending.userId) {
        res.status(403).json({ error: "SNARK session is bound to a different userId" });
        return;
      }

      if (pending.expiresAt <= Date.now()) {
        pendingSnarkSessions.delete(sessionId);
        res.status(410).json({ error: "SNARK session expired. Prepare a new session." });
        return;
      }

      const { deployment, path, x, y, salt, walletAddress, userId } = pending;
      const { contract, contractAddress, definition } = deployment;
      const { wallet } = await getUserWallet(userId);
      const userContract = contract.connect(wallet) as typeof contract;
      await assertSnarkArtifactsIntegrity();
      
      const proofParseStartMs = Date.now();
      const proof = parseSnarkProofPayload(proofPayload);
      const setupTimeMs = Date.now() - proofParseStartMs;

      const provider = wallet.provider;
      if (!provider) {
        throw new Error("Wallet provider unavailable");
      }

      const feeData = await provider.getFeeData();
      const gasEstimate = await userContract.verifyCommittedPathWithGroth16.estimateGas(
        x,
        y,
        salt,
        proof.a,
        proof.b,
        proof.c,
        { from: walletAddress }
      );

      const txStartMs = Date.now();
      const tx = await sendTxWithNonceRetry(wallet, () =>
        userContract.verifyCommittedPathWithGroth16(x, y, salt, proof.a, proof.b, proof.c, {
          gasLimit: (gasEstimate * 120n) / 100n,
          maxFeePerGas: feeData.maxFeePerGas ?? undefined,
          maxPriorityFeePerGas: feeData.maxPriorityFeePerGas ?? undefined
        })
      );

      const receipt = await tx.wait();
      const verifyTimeMs = Date.now() - txStartMs;
      
      const verificationBlock = Number(receipt?.blockNumber ?? 0);
      const commitReceipt = await provider.getTransactionReceipt(pending.commitTxHash);
      const commitTxData = await provider.getTransaction(pending.commitTxHash);
      const commitGasUsed = commitReceipt?.gasUsed ?? 0n;
      const verificationGasUsed = receipt?.gasUsed ?? 0n;
      const totalGasUsed = commitGasUsed + verificationGasUsed;
      const commitGasPrice = commitTxData?.gasPrice ?? feeData.maxFeePerGas ?? 0n;
      const verificationGasPrice = tx.gasPrice ?? feeData.maxFeePerGas ?? 0n;
      const totalCostWei = (commitGasUsed * commitGasPrice) + (verificationGasUsed * verificationGasPrice);
      const balance = (await contract.pheromoneBalance(walletAddress)) as bigint;
      
      // Record proof metrics
      const calldataSizeBytes = Math.round((tx.data?.length ?? 0) / 2); // hex string length / 2
      const proveTimeMs = Date.now() - pending.createdAt - setupTimeMs; // estimated
      recordProofMetrics(
        "groth16",
        setupTimeMs,
        Math.max(10, proveTimeMs),
        verifyTimeMs,
        calldataSizeBytes,
        totalGasUsed.toString()
      );

      pendingSnarkSessions.delete(sessionId);

      const distancePreview = BigInt(Math.max(0, path.length - 1));
      const rewardPreview = distancePreview === 0n ? 10n ** 18n : (10n ** 18n) / distancePreview;

      await appendHistoryRun({
        mode: "groth16",
        algorithm: "aco",
        contractAddress,
        complexity: definition.complexity,
        label: definition.label,
        userId,
        ant: walletAddress,
        distance: Number(distancePreview),
        reward: rewardPreview.toString(),
        commitGasUsed: commitGasUsed.toString(),
        verificationGasUsed: verificationGasUsed.toString(),
        totalGasUsed: totalGasUsed.toString(),
        totalCostWei: totalCostWei.toString(),
        totalCostEth: ethers.formatEther(totalCostWei),
        txHash: tx.hash,
        blockNumber: verificationBlock
      });

      res.json({
        shortestPath: path,
        distance: Number(distancePreview),
        proofModeUsed: "groth16",
        commitGasUsed: commitGasUsed.toString(),
        verificationGasUsed: verificationGasUsed.toString(),
        totalGasUsed: totalGasUsed.toString(),
        totalCostWei: totalCostWei.toString(),
        totalCostEth: ethers.formatEther(totalCostWei),
        reward: rewardPreview.toString(),
        balance: balance.toString(),
        runner: walletAddress,
        userId,
        txHash: tx.hash,
        blockNumber: verificationBlock,
        contractAddress,
        verified: true,
        complexity: definition.complexity,
        label: definition.label
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown error";
      res.status(500).json({ error: message });
    } finally {
      runInProgress = false;
    }
  }
);

app.use("/api", (_req: Request, res: Response<{ error: string }>) => {
  res.status(404).json({ error: "API route not found" });
});

app.get("*", (_req: Request, res: Response) => {
  res.sendFile(path.resolve(uiDir, "index.html"));
});

const port = Number(process.env.UI_PORT ?? 3000);
app.listen(port, () => {
  console.log(`PoUW maze demo UI: http://localhost:${port}`);
});
