import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

type Point = { x: number; y: number };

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

type BenchmarkOutput = {
  generatedAt: string;
  trialsPerComplexity: number;
  complexityRange: [number, number];
  rows: BenchmarkRow[];
  summary: {
    bfsAvgMs: number;
    astarAvgMs: number;
    acoAvgMs: number;
    acoOptimalHitRate: number;
  };
};

function keyOf(point: Point): string {
  return `${point.x},${point.y}`;
}

function clonePoint(point: Point): Point {
  return { x: point.x, y: point.y };
}

function makeOdd(value: number): number {
  return value % 2 === 0 ? value - 1 : value;
}

function createGrid(width: number, height: number): number[][] {
  return Array.from({ length: height }, () => Array.from({ length: width }, () => 1));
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
  grid[start.y][start.x] = 0;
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

function shortestPathBfs(grid: number[][], from: Point, to: Point): Point[] {
  const queue: Point[] = [clonePoint(from)];
  const parent = new Map<string, string | null>();
  const points = new Map<string, Point>();

  parent.set(keyOf(from), null);
  points.set(keyOf(from), clonePoint(from));

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.x === to.x && current.y === to.y) break;

    for (const next of getOpenNeighbors(grid, current)) {
      const nextKey = keyOf(next);
      if (parent.has(nextKey)) continue;
      parent.set(nextKey, keyOf(current));
      points.set(nextKey, next);
      queue.push(next);
    }
  }

  const endKey = keyOf(to);
  if (!parent.has(endKey)) throw new Error("No BFS route");

  const result: Point[] = [];
  let currentKey: string | null = endKey;
  while (currentKey) {
    const point = points.get(currentKey);
    if (!point) throw new Error("BFS reconstruction failed");
    result.push(point);
    currentKey = parent.get(currentKey) ?? null;
  }

  return result.reverse();
}

function shortestPathAStar(grid: number[][], from: Point, to: Point): Point[] {
  const open = new Set<string>([keyOf(from)]);
  const cameFrom = new Map<string, string>();
  const g = new Map<string, number>([[keyOf(from), 0]]);
  const f = new Map<string, number>([[keyOf(from), Math.abs(from.x - to.x) + Math.abs(from.y - to.y)]]);
  const points = new Map<string, Point>([[keyOf(from), clonePoint(from)]]);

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

    const current = points.get(currentKey)!;
    if (current.x === to.x && current.y === to.y) {
      const path: Point[] = [current];
      let walker = currentKey;
      while (cameFrom.has(walker)) {
        walker = cameFrom.get(walker)!;
        path.push(points.get(walker)!);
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

  throw new Error("No A* route");
}

function buildDistanceMap(grid: number[][], start: Point): Map<string, number> {
  const queue: Point[] = [clonePoint(start)];
  const distance = new Map<string, number>();
  distance.set(keyOf(start), 0);

  while (queue.length > 0) {
    const current = queue.shift()!;
    const currentDistance = distance.get(keyOf(current)) ?? 0;

    for (const next of getOpenNeighbors(grid, current)) {
      const marker = keyOf(next);
      if (distance.has(marker)) continue;
      distance.set(marker, currentDistance + 1);
      queue.push(next);
    }
  }

  return distance;
}

function initializePheromone(grid: number[][]): Map<string, number> {
  const pheromone = new Map<string, number>();
  for (let y = 0; y < grid.length; y++) {
    for (let x = 0; x < grid[0].length; x++) {
      if (grid[y][x] === 0) pheromone.set(`${x},${y}`, 1.0);
    }
  }
  return pheromone;
}

function selectNextCell(
  neighbors: Point[],
  pheromone: Map<string, number>,
  distanceToEnd: Map<string, number>,
  alpha: number,
  beta: number,
  rng: () => number
): Point {
  const weighted: Array<{ point: Point; weight: number }> = [];
  let total = 0;

  for (const neighbor of neighbors) {
    const tau = pheromone.get(keyOf(neighbor)) ?? 1.0;
    const hDistance = distanceToEnd.get(keyOf(neighbor));
    const eta = 1 / ((hDistance ?? 999) + 1);
    const weight = Math.pow(tau, alpha) * Math.pow(Math.max(0.0001, eta), beta);
    weighted.push({ point: neighbor, weight });
    total += weight;
  }

  if (total <= 0) {
    return neighbors[Math.floor(rng() * neighbors.length)];
  }

  let threshold = rng() * total;
  for (const entry of weighted) {
    threshold -= entry.weight;
    if (threshold <= 0) return entry.point;
  }

  return weighted[weighted.length - 1].point;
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

  for (let step = 0; step < maxSteps; step++) {
    if (current.x === end.x && current.y === end.y) {
      return path;
    }

    const neighbors = getOpenNeighbors(grid, current);
    if (neighbors.length === 0) break;

    let candidates = neighbors;
    if (previous && neighbors.length > 1) {
      const filtered = neighbors.filter((n) => !(n.x === previous!.x && n.y === previous!.y));
      if (filtered.length > 0) candidates = filtered;
    }

    const next = rng() < 0.12
      ? candidates[Math.floor(rng() * candidates.length)]
      : selectNextCell(candidates, pheromone, distanceToEnd, alpha, beta, rng);

    path.push(next);
    previous = current;
    current = next;
  }

  return [];
}

function runFullAco(grid: number[][], start: Point, end: Point): Point[] {
  const alpha = 1.0;
  const beta = 3.5;
  const evaporationRate = 0.85;
  const antCount = 24;
  const maxGenerations = 160;

  const pheromone = initializePheromone(grid);
  const distanceToEnd = buildDistanceMap(grid, end);
  const optimalDistance = shortestPathBfs(grid, start, end).length - 1;
  const rng = createSeededRng(
    grid.length * 73856093 + grid[0].length * 19349663 + start.x * 83492791 + end.y * 1013904223
  );

  let bestPath: Point[] = [];
  let bestDistance = Infinity;
  let optimalStreak = 0;

  for (let generation = 0; generation < maxGenerations; generation++) {
    for (const [marker, value] of pheromone.entries()) {
      pheromone.set(marker, Math.max(0.01, value * evaporationRate));
    }

    let generationBest: Point[] = [];
    let generationDistance = Infinity;

    for (let ant = 0; ant < antCount; ant++) {
      const path = runAntPath(grid, start, end, pheromone, distanceToEnd, alpha, beta, rng);
      if (path.length === 0) continue;
      const distance = path.length - 1;

      if (distance < generationDistance) {
        generationBest = path;
        generationDistance = distance;
      }

      const depositAmount = 20 / Math.max(1, distance);
      for (const point of path) {
        const current = pheromone.get(keyOf(point)) ?? 1.0;
        pheromone.set(keyOf(point), current + depositAmount);
      }
    }

    if (generationBest.length > 0) {
      const eliteDeposit = 60 / Math.max(1, generationDistance);
      for (const point of generationBest) {
        const current = pheromone.get(keyOf(point)) ?? 1.0;
        pheromone.set(keyOf(point), current + eliteDeposit);
      }

      if (generationDistance < bestDistance) {
        bestDistance = generationDistance;
        bestPath = generationBest;
      }
    }

    if (bestDistance === optimalDistance) {
      optimalStreak++;
      if (optimalStreak >= 4) break;
    } else {
      optimalStreak = 0;
    }
  }

  if (bestPath.length === 0) {
    throw new Error("ACO failed to produce path");
  }

  return bestPath;
}

function pickFarthestOpenCell(grid: number[][], start: Point): Point {
  const distances = buildDistanceMap(grid, start);
  let farthest = clonePoint(start);
  let maxDistance = 0;

  for (const [marker, distance] of distances.entries()) {
    if (distance <= maxDistance) continue;
    maxDistance = distance;
    const [x, y] = marker.split(",").map(Number);
    farthest = { x, y };
  }

  return farthest;
}

function generateMazeDefinition(complexity: number): { grid: number[][]; start: Point; end: Point } {
  const width = makeOdd(Math.min(99, 11 + complexity * 4));
  const height = makeOdd(Math.min(99, 11 + complexity * 4));
  const grid = generatePerfectMaze(width, height, complexity);
  const start = { x: 1, y: 1 };
  const end = pickFarthestOpenCell(grid, start);
  return { grid, start, end };
}

function runBenchmarks(): BenchmarkOutput {
  const minComplexity = Number(process.env.BENCH_MIN_COMPLEXITY ?? 1);
  const maxComplexity = Number(process.env.BENCH_MAX_COMPLEXITY ?? 6);
  const trials = Number(process.env.BENCH_TRIALS ?? 4);

  const rows: BenchmarkRow[] = [];

  for (let complexity = minComplexity; complexity <= maxComplexity; complexity++) {
    for (let trial = 0; trial < trials; trial++) {
      const { grid, start, end } = generateMazeDefinition(complexity + trial);
      const mazeSize = `${grid[0].length}x${grid.length}`;

      const bfsStart = performance.now();
      const bfsPath = shortestPathBfs(grid, start, end);
      const bfsMs = performance.now() - bfsStart;

      const astarStart = performance.now();
      const astarPath = shortestPathAStar(grid, start, end);
      const astarMs = performance.now() - astarStart;

      const acoStart = performance.now();
      const acoPath = runFullAco(grid, start, end);
      const acoMs = performance.now() - acoStart;

      const optimalDistance = bfsPath.length - 1;
      rows.push({
        complexity,
        mazeSize,
        bfsMs,
        astarMs,
        acoMs,
        optimalDistance,
        bfsDistance: bfsPath.length - 1,
        astarDistance: astarPath.length - 1,
        acoDistance: acoPath.length - 1,
        acoOptimalHit: acoPath.length - 1 === optimalDistance
      });
    }
  }

  const count = rows.length;
  const summary = {
    bfsAvgMs: rows.reduce((acc, row) => acc + row.bfsMs, 0) / Math.max(1, count),
    astarAvgMs: rows.reduce((acc, row) => acc + row.astarMs, 0) / Math.max(1, count),
    acoAvgMs: rows.reduce((acc, row) => acc + row.acoMs, 0) / Math.max(1, count),
    acoOptimalHitRate:
      rows.reduce((acc, row) => acc + (row.acoOptimalHit ? 1 : 0), 0) / Math.max(1, count)
  };

  return {
    generatedAt: new Date().toISOString(),
    trialsPerComplexity: trials,
    complexityRange: [minComplexity, maxComplexity],
    rows,
    summary
  };
}

function main(): void {
  const result = runBenchmarks();

  const outputDir = resolve(process.cwd(), "benchmark");
  mkdirSync(outputDir, { recursive: true });

  const outputPath = resolve(outputDir, "results.json");
  writeFileSync(outputPath, JSON.stringify(result, null, 2));

  console.log("Benchmark suite complete");
  console.table(
    result.rows.slice(0, 10).map((row) => ({
      complexity: row.complexity,
      maze: row.mazeSize,
      bfsMs: row.bfsMs.toFixed(2),
      astarMs: row.astarMs.toFixed(2),
      acoMs: row.acoMs.toFixed(2),
      optimal: row.optimalDistance,
      aco: row.acoDistance,
      hit: row.acoOptimalHit
    }))
  );

  console.log(
    `Averages -> BFS ${result.summary.bfsAvgMs.toFixed(2)}ms | A* ${result.summary.astarAvgMs.toFixed(2)}ms | ACO ${result.summary.acoAvgMs.toFixed(2)}ms | ACO Optimal Hit ${(result.summary.acoOptimalHitRate * 100).toFixed(1)}%`
  );
  console.log(`Saved: ${outputPath}`);
}

main();
