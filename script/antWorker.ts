import "dotenv/config";
import { ethers } from "ethers";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const abi = [
  "function getFoodLocations() view returns (uint256[] memory, uint256[] memory)",
  "function verifyPath(uint256[] x, uint256[] y) returns (uint256 totalDistance, uint256 reward)",
  "function pheromoneBalance(address) view returns (uint256)"
];

type Point = { x: number; y: number };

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

async function resolveJudgeAddress(): Promise<string> {
  const envAddress = process.env.ANT_JUDGE_ADDRESS;
  if (envAddress) {
    return ethers.getAddress(envAddress);
  }

  const broadcastFile =
    process.env.ANT_JUDGE_BROADCAST_FILE ??
    "broadcast/DeployAntJudge.s.sol/31337/run-latest.json";

  try {
    const raw = await readFile(resolve(process.cwd(), broadcastFile), "utf8");
    const json = JSON.parse(raw);

    const fromReturns = json?.returns?.deployed?.value;
    const fromTx = json?.transactions?.find(
      (tx: { contractName?: string; contractAddress?: string }) => tx.contractName === "AntJudge"
    )?.contractAddress;

    const address = fromReturns ?? fromTx;
    if (!address) {
      throw new Error("No AntJudge address in broadcast file");
    }

    return ethers.getAddress(address);
  } catch {
    throw new Error(
      "Missing ANT_JUDGE_ADDRESS and failed to auto-resolve from broadcast file. Set ANT_JUDGE_ADDRESS or ANT_JUDGE_BROADCAST_FILE."
    );
  }
}

function manhattan(a: Point, b: Point): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function greedyVisitOrder(start: Point, foods: Point[]): Point[] {
  const remaining = [...foods];
  const ordered: Point[] = [];
  let current = start;

  while (remaining.length > 0) {
    let bestIndex = 0;
    let bestDistance = manhattan(current, remaining[0]);

    for (let i = 1; i < remaining.length; i++) {
      const d = manhattan(current, remaining[i]);
      if (d < bestDistance) {
        bestDistance = d;
        bestIndex = i;
      }
    }

    const [next] = remaining.splice(bestIndex, 1);
    ordered.push(next);
    current = next;
  }

  return ordered;
}

function pathBetween(a: Point, b: Point): Point[] {
  const path: Point[] = [];
  let x = a.x;
  let y = a.y;

  while (x !== b.x) {
    x += x < b.x ? 1 : -1;
    path.push({ x, y });
  }

  while (y !== b.y) {
    y += y < b.y ? 1 : -1;
    path.push({ x, y });
  }

  return path;
}

function buildDiscretePath(start: Point, orderedStops: Point[]): Point[] {
  const fullPath: Point[] = [{ ...start }];
  let current = start;

  for (const stop of orderedStops) {
    const segment = pathBetween(current, stop);
    fullPath.push(...segment);
    current = stop;
  }

  return fullPath;
}

async function main(): Promise<void> {
  const rpcUrl = getRequiredEnv("RPC_URL", "http://127.0.0.1:8545");
  const privateKey = getRequiredEnv("PRIVATE_KEY");
  const antJudgeAddress = await resolveJudgeAddress();

  const provider = new ethers.JsonRpcProvider(rpcUrl);
  const wallet = new ethers.Wallet(privateKey, provider);
  const antJudge = new ethers.Contract(antJudgeAddress, abi, wallet);

  const [foodX, foodY] = (await antJudge.getFoodLocations()) as [bigint[], bigint[]];
  const allFoods: Point[] = foodX.map((fx, i) => ({ x: Number(fx), y: Number(foodY[i]) }));

  if (allFoods.length < 3) {
    throw new Error("Contract must expose at least 3 food sources");
  }

  const targets = allFoods.slice(0, 3);
  const start: Point = { x: 0, y: 0 };
  const orderedStops = greedyVisitOrder(start, targets);
  const path = buildDiscretePath(start, orderedStops);

  const x = path.map((p) => p.x);
  const y = path.map((p) => p.y);

  const [simulatedDistance, simulatedReward] = (await antJudge.verifyPath.staticCall(x, y, {
    from: wallet.address
  })) as [bigint, bigint];

  console.log(
    `Preflight OK: distance=${simulatedDistance.toString()} reward=${simulatedReward.toString()}`
  );

  const nonce = await provider.getTransactionCount(wallet.address, "pending");
  const feeData = await provider.getFeeData();
  const gasEstimate = await antJudge.verifyPath.estimateGas(x, y, {
    from: wallet.address
  });

  const tx = await antJudge.verifyPath(x, y, {
    nonce,
    gasLimit: (gasEstimate * 120n) / 100n,
    maxFeePerGas: feeData.maxFeePerGas ?? undefined,
    maxPriorityFeePerGas: feeData.maxPriorityFeePerGas ?? undefined
  });

  console.log(`Submitted tx: ${tx.hash}`);
  const receipt = await tx.wait();
  console.log(`Mined in block ${receipt?.blockNumber}`);

  const balance = (await antJudge.pheromoneBalance(wallet.address)) as bigint;
  console.log(`Pheromone balance: ${balance.toString()}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
