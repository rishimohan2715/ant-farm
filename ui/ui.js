const canvas = document.getElementById("map");
const ctx = canvas.getContext("2d");
const mazeBaseCache = document.createElement("canvas");
const mazeBaseCacheCtx = mazeBaseCache.getContext("2d");
let mazeCacheValid = false;
const runButton = document.getElementById("run");
const complexityButton = document.getElementById("complexity");
const resetButton = document.getElementById("reset");
const algorithmModeEl = document.getElementById("algorithmMode");
const costSafeModeEl = document.getElementById("costSafeMode");
const competitiveModeEl = document.getElementById("competitiveMode");
const acoControlsEl = document.getElementById("acoControls");
const acoAntsEl = document.getElementById("acoAnts");
const acoGenerationsEl = document.getElementById("acoGenerations");
const acoEvaporationEl = document.getElementById("acoEvaporation");
const acoTrialsEl = document.getElementById("acoTrials");
const acoTuneButton = document.getElementById("acoTune");
const stressIterationsEl = document.getElementById("stressIterations");
const stressInjectEveryEl = document.getElementById("stressInjectEvery");
const stressRunButton = document.getElementById("stressRun");
const acoAntsValueEl = document.getElementById("acoAntsValue");
const acoGenerationsValueEl = document.getElementById("acoGenerationsValue");
const acoEvaporationValueEl = document.getElementById("acoEvaporationValue");
const statusEl = document.getElementById("status");
const complexityLabelEl = document.getElementById("complexityLabel");
const verifiedEl = document.getElementById("verified");
const distanceEl = document.getElementById("distance");
const shortestEl = document.getElementById("shortest");
const algoUsedEl = document.getElementById("algoUsed");
const solverLatencyEl = document.getElementById("solverLatency");
const proofModeUsedEl = document.getElementById("proofModeUsed");
const rewardEl = document.getElementById("reward");
const balanceEl = document.getElementById("balance");
const commitGasEl = document.getElementById("commitGas");
const verifyGasEl = document.getElementById("verifyGas");
const totalGasEl = document.getElementById("totalGas");
const txCostEl = document.getElementById("txCost");
const foodPosEl = document.getElementById("foodpos");
const txEl = document.getElementById("tx");
const indexedRunsEl = document.getElementById("indexedRuns");
const avgDistanceEl = document.getElementById("avgDistance");
const totalRewardsEl = document.getElementById("totalRewards");
const indexedCommitsEl = document.getElementById("indexedCommits");
const modeMixEl = document.getElementById("modeMix");
const leaderboardSizeEl = document.getElementById("leaderboardSize");
const benchGeneratedAtEl = document.getElementById("benchGeneratedAt");
const benchRangeEl = document.getElementById("benchRange");
const benchAveragesEl = document.getElementById("benchAverages");
const benchHitRateEl = document.getElementById("benchHitRate");
const tuneHitRateEl = document.getElementById("tuneHitRate");
const tuneLatencyEl = document.getElementById("tuneLatency");
const stressSuccessRateEl = document.getElementById("stressSuccessRate");
const stressOptimalRateEl = document.getElementById("stressOptimalRate");
const stressAvgLatencyEl = document.getElementById("stressAvgLatency");
const stressFailuresEl = document.getElementById("stressFailures");
const stressErrorsEl = document.getElementById("stressErrors");
const leaderboardEl = document.getElementById("leaderboard");
const antLegendEl = document.getElementById("antLegend");
const competitionBoardEl = document.getElementById("competitionBoard");
const groth16SavingsEl = document.getElementById("groth16Savings");

const antColors = ["#ffd166", "#ff6b6b", "#4cc9f0", "#72efdd", "#c77dff", "#95d5b2", "#f72585", "#ff9f1c"];
const maxVisualAntsDefault = 20;
const costSafeMaxComplexity = 6;
let explorerAntCount = 5;
let maze = null;
let bestResult = null;
let latestProofMetrics = null;
let currentComplexity = 1;
let isRunning = false;
let plannedWinnerIndex = 0;
let lastFrameTime = 0;
const targetFrameTime = 1000 / 60; // 60 FPS target

function getExplorerAntColor(index) {
  return antColors[index % antColors.length];
}

function hashString(value) {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function getIdentityColor(identity) {
  return antColors[hashString(identity) % antColors.length];
}

function shortAntName(identity) {
  if (!identity || identity.length < 12) return identity || "Unknown ant";
  return `${identity.slice(0, 6)}…${identity.slice(-4)}`;
}

function formatReward(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return String(value);
  if (numeric >= 1e15) {
    return `${(numeric / 1e18).toFixed(4)} ETH`;
  }
  return numeric.toLocaleString();
}

function renderAntLegend() {
  const visualCount = getVisualAntCount();
  antLegendEl.innerHTML = Array.from({ length: visualCount }, (_, index) => {
    const color = getExplorerAntColor(index);
    return `<span><span class="swatch" style="background:${color}"></span>Ant ${index + 1}</span>`;
  }).join("");

  if (visualCount < explorerAntCount) {
    antLegendEl.innerHTML += `<span>+${explorerAntCount - visualCount} more simulated</span>`;
  }
}

function renderCompetitionBoard(entries = []) {
  if (!entries.length) {
    competitionBoardEl.className = "competition-board empty";
    competitionBoardEl.textContent = "Run the maze to watch the ants compete.";
    return;
  }

  competitionBoardEl.className = "competition-board";
  competitionBoardEl.innerHTML = entries
    .map((entry) => {
      const distanceLeft = Math.max(0, entry.planLength - entry.steps - 1);
      return `
        <article class="competition-item">
          <div class="competition-badge" style="background:${entry.color}">${entry.label}</div>
          <div class="competition-main">
            <div class="competition-title">
              <span class="swatch" style="background:${entry.color}"></span>
              <span>${entry.name}</span>
            </div>
            <div class="competition-meta">
              progress: ${entry.progress}% · steps: ${entry.steps} · left: ${distanceLeft}
            </div>
          </div>
          <div class="competition-status ${entry.statusClass}">${entry.statusText}</div>
        </article>
      `;
    })
    .join("");
}

function setStatus(text, good = false) {
  const raw = String(text ?? "");
  const isHexLikeError = raw.startsWith("0x") && raw.length > 40;
  let normalized = raw;

  if (isHexLikeError) {
    normalized =
      "Error: On-chain call failed at current settings. Try lower complexity or reduce ACO ants/generations, then reset contract.";
  } else if (raw.length > 220) {
    normalized = `${raw.slice(0, 217)}...`;
  }

  statusEl.textContent = normalized;
  statusEl.className = `pill ${good ? "good" : "warn"}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function setControlsDisabled(disabled) {
  runButton.disabled = disabled;
  complexityButton.disabled = disabled;
  resetButton.disabled = disabled;
  algorithmModeEl.disabled = disabled;
  costSafeModeEl.disabled = disabled;
  acoAntsEl.disabled = disabled;
  acoGenerationsEl.disabled = disabled;
  acoEvaporationEl.disabled = disabled;
  acoTrialsEl.disabled = disabled;
  acoTuneButton.disabled = disabled;
  stressIterationsEl.disabled = disabled;
  stressInjectEveryEl.disabled = disabled;
  stressRunButton.disabled = disabled;
}

function currentAlgorithmMode() {
  return algorithmModeEl.value || "aco";
}

function formatNumber(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return String(value);
  return numeric.toLocaleString();
}

function syncAcoSliderLabels() {
  acoAntsValueEl.textContent = String(acoAntsEl.value);
  acoGenerationsValueEl.textContent = String(acoGenerationsEl.value);
  acoEvaporationValueEl.textContent = Number(acoEvaporationEl.value).toFixed(2);

  const parsed = Number(acoAntsEl.value);
  explorerAntCount = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 5;
  renderAntLegend();
}

function getVisualAntCount() {
  let cap = maxVisualAntsDefault;
  if (currentComplexity >= 7) cap = 8;
  else if (currentComplexity >= 6) cap = 10;
  else if (currentComplexity >= 5) cap = 12;
  else if (currentComplexity >= 4) cap = 16;

  if (maze && maze.width * maze.height > 1400) {
    cap = Math.min(cap, 10);
  }

  return Math.max(2, Math.min(explorerAntCount, cap));
}

function updateAcoControlsVisibility() {
  const visible = currentAlgorithmMode() === "aco";
  acoControlsEl.style.display = visible ? "block" : "none";
}

function buildRunQueryParams() {
  const params = new URLSearchParams();
  const safeEnabled = Boolean(costSafeModeEl?.checked);
  const effectiveComplexity = safeEnabled
    ? Math.min(currentComplexity, costSafeMaxComplexity)
    : currentComplexity;

  params.set("complexity", String(effectiveComplexity));
  params.set("algorithm", currentAlgorithmMode());
  const routedUserId = competitiveModeEl?.checked ? `ant-${plannedWinnerIndex + 1}` : "ant-1";
  params.set("userId", routedUserId);

  if (safeEnabled) {
    params.set("costSafeMode", "1");
    params.set("costSafeMaxComplexity", String(costSafeMaxComplexity));
  }

  if (currentAlgorithmMode() === "aco") {
    params.set("acoAnts", String(acoAntsEl.value));
    params.set("acoGenerations", String(acoGenerationsEl.value));
    params.set("acoEvaporation", String(acoEvaporationEl.value));
  }

  return params;
}

function buildAcoQueryParams() {
  const params = new URLSearchParams({
    acoAnts: String(acoAntsEl.value),
    acoGenerations: String(acoGenerationsEl.value),
    acoEvaporation: String(acoEvaporationEl.value)
  });
  return params;
}

function keyOf(point) {
  return `${point.x},${point.y}`;
}

function clonePoint(point) {
  return { x: point.x, y: point.y };
}

function appendPlanSegment(trail, plan, fromIndex, toIndex) {
  if (!Array.isArray(plan) || !Array.isArray(trail)) return fromIndex;
  if (toIndex <= fromIndex) return fromIndex;

  const end = Math.min(toIndex, plan.length - 1);
  for (let index = fromIndex + 1; index <= end; index++) {
    trail.push(clonePoint(plan[index]));
  }
  return end;
}

function cellSize() {
  return canvas.width / maze.width;
}

function toCanvas(point) {
  const size = cellSize();
  return {
    x: point.x * size,
    y: point.y * size,
    centerX: point.x * size + size / 2,
    centerY: point.y * size + size / 2
  };
}

function neighbors(point) {
  const deltas = [
    { x: 1, y: 0 },
    { x: -1, y: 0 },
    { x: 0, y: 1 },
    { x: 0, y: -1 }
  ];

  return deltas
    .map((d) => ({ x: point.x + d.x, y: point.y + d.y }))
    .filter(
      (p) =>
        p.x >= 0 &&
        p.y >= 0 &&
        p.x < maze.width &&
        p.y < maze.height &&
        maze.grid[p.y][p.x] === 0
    );
}

function shortestPath(from, to) {
  const queue = [clonePoint(from)];
  const parent = new Map([[keyOf(from), null]]);
  const points = new Map([[keyOf(from), clonePoint(from)]]);

  while (queue.length > 0) {
    const current = queue.shift();
    if (current.x === to.x && current.y === to.y) break;

    for (const next of neighbors(current)) {
      const nextKey = keyOf(next);
      if (parent.has(nextKey)) continue;
      parent.set(nextKey, keyOf(current));
      points.set(nextKey, next);
      queue.push(next);
    }
  }

  const endKey = keyOf(to);
  if (!parent.has(endKey)) {
    throw new Error("No route through maze");
  }

  const result = [];
  let currentKey = endKey;
  while (currentKey) {
    result.push(points.get(currentKey));
    currentKey = parent.get(currentKey);
  }

  return result.reverse();
}

function pathToTargets(start, targets) {
  const full = [clonePoint(start)];
  let current = clonePoint(start);

  for (const target of targets) {
    const segment = shortestPath(current, target);
    full.push(...segment.slice(1));
    current = clonePoint(target);
  }

  return full;
}

function buildCompetitionPlans(shortestVerifiedPath, antCount = explorerAntCount) {
  const shortestPlan = shortestVerifiedPath.map(clonePoint);
  const plans = [shortestPlan];
  const usableTargets = maze.branchTargets
    .filter((target) => !(target.x === maze.start.x && target.y === maze.start.y))
    .slice(0, antCount - 1);

  for (const target of usableTargets) {
    plans.push(pathToTargets(maze.start, [target, maze.end]));
  }

  while (plans.length < antCount) {
    const ratio = plans.length / antCount;
    const index = Math.min(
      shortestVerifiedPath.length - 2,
      Math.max(1, Math.floor((shortestVerifiedPath.length - 1) * ratio))
    );
    const waypoint = shortestVerifiedPath[index];
    plans.push(pathToTargets(maze.start, [waypoint, maze.end]));
  }

  const isCompetitive = Boolean(competitiveModeEl?.checked) && antCount > 1;
  if (!isCompetitive) {
    return plans;
  }

  const winnerIndex = Math.max(0, Math.min(antCount - 1, plannedWinnerIndex));
  const alternates = plans.slice(1);
  const arranged = Array.from({ length: antCount }, () => shortestPlan);
  arranged[winnerIndex] = shortestPlan;

  let alternateCursor = 0;
  for (let index = 0; index < antCount; index++) {
    if (index === winnerIndex) continue;
    arranged[index] = alternates[alternateCursor % alternates.length] ?? shortestPlan;
    alternateCursor += 1;
  }

  return arranged;
}

function buildCompetitionEntries(plans) {
  return plans.map((plan, index) => ({
    label: String(index + 1),
    name: `Ant ${index + 1}`,
    color: getExplorerAntColor(index),
    steps: 0,
    progress: 0,
    statusText: "ready",
    statusClass: "racing",
    finished: false,
    planLength: plan.length
  }));
}

function drawMazeBase() {
  const size = cellSize();
  
  // Use cache if available and valid
  if (mazeCacheValid && mazeBaseCache.width === canvas.width && mazeBaseCache.height === canvas.height) {
    ctx.drawImage(mazeBaseCache, 0, 0);
    return;
  }

  // Rebuild cache
  mazeBaseCache.width = canvas.width;
  mazeBaseCache.height = canvas.height;
  
  mazeBaseCacheCtx.fillStyle = "#0f1728";
  mazeBaseCacheCtx.fillRect(0, 0, mazeBaseCache.width, mazeBaseCache.height);

  const showGridLines = size > 3; // Only draw grid lines if cells are large enough
  
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      mazeBaseCacheCtx.fillStyle = maze.grid[y][x] === 1 ? "#24324e" : "#101827";
      mazeBaseCacheCtx.fillRect(x * size, y * size, size, size);
      
      if (showGridLines) {
        mazeBaseCacheCtx.strokeStyle = "rgba(125, 150, 200, 0.18)";
        mazeBaseCacheCtx.strokeRect(x * size, y * size, size, size);
      }
    }
  }

  // Draw to both cache and main canvas
  drawSpecialCellsOn(mazeBaseCacheCtx, size);
  ctx.drawImage(mazeBaseCache, 0, 0);
  mazeCacheValid = true;
}

function drawSpecialCellsOn(targetCtx, size) {
  const startCell = toCanvas(maze.start);
  const endCell = toCanvas(maze.end);

  targetCtx.fillStyle = "#37d67a";
  targetCtx.fillRect(startCell.x + size * 0.18, startCell.y + size * 0.18, size * 0.64, size * 0.64);

  targetCtx.fillStyle = "#ff7b72";
  targetCtx.beginPath();
  targetCtx.arc(endCell.centerX, endCell.centerY, size * 0.28, 0, Math.PI * 2);
  targetCtx.fill();
}

function drawSpecialCells() {
  const size = cellSize();
  drawSpecialCellsOn(ctx, size);
}

function drawTrail(path, color, width = 6, alpha = 0.35) {
  if (path.length < 2) return;
  
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.globalAlpha = alpha;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  
  const start = toCanvas(path[0]);
  ctx.moveTo(start.centerX, start.centerY);
  
  // Preserve exact route geometry while reducing redundant collinear points.
  // This avoids zigzag artifacts caused by stride-based point skipping.
  if (path.length <= 2) {
    const endPoint = toCanvas(path[path.length - 1]);
    ctx.lineTo(endPoint.centerX, endPoint.centerY);
  } else {
    let prev = path[0];
    let current = path[1];

    for (let i = 2; i < path.length; i++) {
      const next = path[i];
      const dx1 = current.x - prev.x;
      const dy1 = current.y - prev.y;
      const dx2 = next.x - current.x;
      const dy2 = next.y - current.y;

      const directionChanged = dx1 !== dx2 || dy1 !== dy2;
      if (directionChanged) {
        const corner = toCanvas(current);
        ctx.lineTo(corner.centerX, corner.centerY);
      }

      prev = current;
      current = next;
    }

    const endPoint = toCanvas(path[path.length - 1]);
    ctx.lineTo(endPoint.centerX, endPoint.centerY);
  }
  
  ctx.stroke();
  ctx.restore();
}

function drawAnt(point, color, label = "") {
  const pos = toCanvas(point);
  const size = cellSize();
  ctx.save();
  ctx.beginPath();
  ctx.fillStyle = color;
  ctx.arc(pos.centerX, pos.centerY, size * 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#08111f";
  ctx.lineWidth = 2;
  ctx.stroke();
  if (label) {
    ctx.fillStyle = "#08111f";
    ctx.font = `${Math.max(10, size * 0.24)}px Inter, system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, pos.centerX, pos.centerY);
  }
  ctx.restore();
}

function renderFrame(ants, trails, bestPath = null, bestProgress = 0, options = {}) {
  const now = Date.now();
  const timeSinceLastFrame = now - lastFrameTime;
  
  // Frame rate throttling for performance
  if (timeSinceLastFrame < targetFrameTime * 0.8) {
    return;
  }
  lastFrameTime = now;
  
  const showTrails = options.showTrails !== false;
  const trailAlpha = options.trailAlpha ?? 0.22;
  const trailWidth = options.trailWidth ?? 5;
  const showAntLabels = options.showAntLabels !== false;
  const showBestPath = options.showBestPath !== false;
  const bestPathColor = options.bestPathColor ?? "#37d67a";

  drawMazeBase();

  if (showTrails) {
    trails.forEach((trail, index) => {
      drawTrail(trail, getExplorerAntColor(index), trailWidth, trailAlpha);
    });
  }

  if (showBestPath && bestPath && bestProgress > 1) {
    drawTrail(bestPath.slice(0, bestProgress), bestPathColor, 6, 0.9);
  }

  ants.forEach((ant, index) => drawAnt(ant, getExplorerAntColor(index), showAntLabels ? String(index + 1) : ""));
}

async function loadMaze() {
  mazeCacheValid = false; // Invalidate cache on new maze
  const res = await fetch(`/api/maze?complexity=${currentComplexity}`);
  if (!res.ok) throw new Error("Failed to load maze");
  maze = await res.json();
  foodPosEl.textContent = `(${maze.end.x}, ${maze.end.y})`;
  complexityLabelEl.textContent = `${maze.label} • ${maze.width}x${maze.height}`;
  await Promise.all([safeLoadAnalytics(), safeLoadLeaderboard(), safeLoadBenchmark(), safeLoadProofMetrics()]);
  drawMazeBase();
}

async function redeployMaze() {
  mazeCacheValid = false; // Invalidate cache on new maze
  const res = await fetch(`/api/reset?complexity=${currentComplexity}`);
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || "Failed to reset maze contract");
  }
  maze = await res.json();
  foodPosEl.textContent = `(${maze.end.x}, ${maze.end.y})`;
  complexityLabelEl.textContent = `${maze.label} • ${maze.width}x${maze.height}`;
  await Promise.all([safeLoadAnalytics(), safeLoadLeaderboard(), safeLoadBenchmark(), safeLoadProofMetrics()]);
  drawMazeBase();
  if (maze.contractAddress) {
    txEl.textContent = `fresh contract: ${maze.contractAddress}`;
  }
}

function resetMetrics() {
  bestResult = null;
  verifiedEl.textContent = "-";
  distanceEl.textContent = "-";
  distanceEl.style.color = "";
  shortestEl.textContent = "-";
  algoUsedEl.textContent = "-";
  solverLatencyEl.textContent = "-";
  proofModeUsedEl.textContent = "-";
  rewardEl.textContent = "-";
  balanceEl.textContent = "-";
  commitGasEl.textContent = "-";
  verifyGasEl.textContent = "-";
  totalGasEl.textContent = "-";
  txCostEl.textContent = "-";
  indexedRunsEl.textContent = "-";
  avgDistanceEl.textContent = "-";
  totalRewardsEl.textContent = "-";
  indexedCommitsEl.textContent = "-";
  modeMixEl.textContent = "-";
  leaderboardSizeEl.textContent = "-";
  benchGeneratedAtEl.textContent = "-";
  benchRangeEl.textContent = "-";
  benchAveragesEl.textContent = "-";
  benchHitRateEl.textContent = "-";
  tuneHitRateEl.textContent = "-";
  tuneLatencyEl.textContent = "-";
  stressSuccessRateEl.textContent = "-";
  stressOptimalRateEl.textContent = "-";
  stressAvgLatencyEl.textContent = "-";
  stressFailuresEl.textContent = "-";
  stressErrorsEl.textContent = "-";
  leaderboardEl.className = "leaderboard empty";
  leaderboardEl.textContent = "No verified runs yet.";
  renderCompetitionBoard();
  txEl.textContent = "";
}

function renderAnalytics(analytics) {
  indexedRunsEl.textContent = String(analytics.totalVerifiedRuns);
  avgDistanceEl.textContent = Number(analytics.avgVerifiedDistance).toFixed(2);
  totalRewardsEl.textContent = String(analytics.totalRewardsMinted);
  indexedCommitsEl.textContent = String(analytics.totalPathCommits);
  modeMixEl.textContent = `direct:${analytics.modeBreakdown.direct} | hash-zk:${analytics.modeBreakdown.hashZk} | groth16:${analytics.modeBreakdown.groth16}`;
}

function renderLeaderboard(leaderboard) {
  leaderboardSizeEl.textContent = String(leaderboard.totalAnts);

  if (!leaderboard.entries || leaderboard.entries.length === 0) {
    leaderboardEl.className = "leaderboard empty";
    leaderboardEl.textContent = "No verified runs yet.";
    return;
  }

  leaderboardEl.className = "leaderboard";
  leaderboardEl.innerHTML = leaderboard.entries
    .map((entry) => {
      const color = getIdentityColor(entry.ant);
      return `
        <article class="leaderboard-item">
          <div class="leaderboard-rank" style="background:${color}">#${entry.rank}</div>
          <div class="leaderboard-main">
            <div class="leaderboard-name">
              <span class="swatch" style="background:${color}"></span>
              <span>${shortAntName(entry.ant)}</span>
            </div>
            <div class="leaderboard-meta">
              <span>runs: ${entry.totalRuns}</span>
              <span>best: ${entry.bestDistance}</span>
              <span>avg: ${Number(entry.avgDistance).toFixed(2)}</span>
              <span>mode: ${entry.lastMode}</span>
              <span>rewards: ${formatReward(entry.totalRewards)}</span>
              <span>block: ${entry.lastBlockNumber}</span>
            </div>
          </div>
        </article>
      `;
    })
    .join("");
}

function renderBenchmark(benchmark) {
  const generatedAt = benchmark?.generatedAt
    ? new Date(benchmark.generatedAt).toLocaleString()
    : "-";
  const [minComplexity, maxComplexity] = benchmark?.complexityRange ?? ["-", "-"];

  benchGeneratedAtEl.textContent = generatedAt;
  benchRangeEl.textContent = `${minComplexity} → ${maxComplexity} • trials: ${benchmark?.trialsPerComplexity ?? "-"}`;
  benchAveragesEl.textContent =
    `BFS ${Number(benchmark.summary.bfsAvgMs).toFixed(2)}ms | ` +
    `A* ${Number(benchmark.summary.astarAvgMs).toFixed(2)}ms | ` +
    `ACO ${Number(benchmark.summary.acoAvgMs).toFixed(2)}ms`;
  benchHitRateEl.textContent = `${(Number(benchmark.summary.acoOptimalHitRate) * 100).toFixed(1)}%`;
}

async function loadAnalytics() {
  const res = await fetch(`/api/analytics?complexity=${currentComplexity}`);
  if (!res.ok) throw new Error("Failed to load analytics");

  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new Error("Analytics endpoint returned non-JSON response. Restart the demo server.");
  }

  const analytics = await res.json();
  renderAnalytics(analytics);
}

async function loadLeaderboard() {
  const res = await fetch(`/api/leaderboard?complexity=${currentComplexity}&limit=8`);
  if (!res.ok) throw new Error("Failed to load leaderboard");

  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new Error("Leaderboard endpoint returned non-JSON response. Restart the demo server.");
  }

  const leaderboard = await res.json();
  renderLeaderboard(leaderboard);
}

async function loadBenchmark() {
  const res = await fetch("/api/benchmark");
  if (!res.ok) {
    const payload = await res.json().catch(() => null);
    throw new Error(payload?.error || "Failed to load benchmark");
  }

  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new Error("Benchmark endpoint returned non-JSON response. Restart the demo server.");
  }

  const benchmark = await res.json();
  renderBenchmark(benchmark);
}

async function safeLoadAnalytics() {
  try {
    await loadAnalytics();
  } catch (error) {
    indexedRunsEl.textContent = "-";
    avgDistanceEl.textContent = "-";
    totalRewardsEl.textContent = "-";
    indexedCommitsEl.textContent = "-";
    modeMixEl.textContent = "-";
    console.warn(error);
  }
}

async function safeLoadLeaderboard() {
  try {
    await loadLeaderboard();
  } catch (error) {
    leaderboardSizeEl.textContent = "-";
    leaderboardEl.className = "leaderboard empty";
    leaderboardEl.textContent = "Leaderboard unavailable.";
    console.warn(error);
  }
}

async function safeLoadBenchmark() {
  try {
    await loadBenchmark();
  } catch (error) {
    benchGeneratedAtEl.textContent = "Unavailable";
    benchRangeEl.textContent = "Run npm run benchmark";
    benchAveragesEl.textContent = "-";
    benchHitRateEl.textContent = "-";
    console.warn(error);
  }
}

async function loadProofMetrics() {
  const res = await fetch("/api/proof-metrics");
  if (!res.ok) throw new Error("Failed to load proof metrics");

  const contentType = res.headers.get("content-type") || "";
  if (!contentType.includes("application/json")) {
    throw new Error("Proof metrics endpoint returned non-JSON response.");
  }

  const metrics = await res.json();
  renderProofMetrics(metrics);
}

function renderProofMetrics(metrics) {
  latestProofMetrics = metrics;
  document.getElementById("contractAddr").textContent = metrics.contractAddress || "-";
  document.getElementById("proofBackendStatus").textContent = `${metrics.activeBackend || "hash-zk"} (mode: ${metrics.proofMode || "auto"})`;
  document.getElementById("totalProofs").textContent = String(metrics.totalVerifiedRuns || 0);
  const hasGroth16Metrics = Number(metrics.totalProofsGenerated || 0) > 0;
  document.getElementById("avgSetupMs").textContent = hasGroth16Metrics
    ? `${metrics.averageSetupTimeMs}ms`
    : "-";
  document.getElementById("avgProveMs").textContent = hasGroth16Metrics
    ? `${metrics.averageProveTimeMs}ms`
    : "-";
  document.getElementById("avgVerifyMs").textContent = hasGroth16Metrics
    ? `${metrics.averageVerifyTimeMs}ms`
    : "-";
  document.getElementById("avgCalldataSize").textContent = hasGroth16Metrics
    ? `${metrics.averageCalldataSizeBytes} bytes`
    : "-";

  if (hasGroth16Metrics && metrics.averageCalldataSizeBytes > 0) {
    const rawLogEstimate = 500 * 1024; // 500KB estimate for raw path logs
    const compressionRatio = Math.round(rawLogEstimate / metrics.averageCalldataSizeBytes);
    document.getElementById("compressionRatio").textContent = `~${compressionRatio}:1 compression vs raw storage`;
  } else {
    const hashZkRuns = Number(metrics.hashZkRunsIndexed || 0);
    const directRuns = Number(metrics.directRunsIndexed || 0);
    if (hashZkRuns > 0 || directRuns > 0) {
      document.getElementById("compressionRatio").textContent = `Groth16 inactive (mode: ${metrics.proofMode || "auto"}); indexed non-Groth16 runs: ${hashZkRuns + directRuns}`;
    } else {
      document.getElementById("compressionRatio").textContent = "-";
    }
  }

  const gasUsedSample = Number(metrics.totalGasUsedSample || 0);
  if (gasUsedSample > 0) {
    document.getElementById("sampleGasCost").textContent = `${gasUsedSample.toLocaleString()} gas`;
  } else {
    document.getElementById("sampleGasCost").textContent = hasGroth16Metrics ? "0 gas" : "-";
  }

  const savingsPct = Number(metrics.groth16GasSavingsPct ?? 0);
  const savingsGas = Number(metrics.groth16GasSavingsPerRun ?? 0);
  if (savingsPct > 0 && savingsGas > 0) {
    groth16SavingsEl.textContent = `${savingsPct.toFixed(1)}% lower (~${Math.round(savingsGas).toLocaleString()} gas/run)`;
  } else if ((Number(metrics.hashZkAvgGas || 0) > 0) && (Number(metrics.groth16AvgGas || 0) === 0)) {
    groth16SavingsEl.textContent = "Need Groth16 runs to compute reduction";
  } else {
    groth16SavingsEl.textContent = "-";
  }
}

async function safeLoadProofMetrics() {
  try {
    await loadProofMetrics();
  } catch (error) {
    document.getElementById("contractAddr").textContent = "-";
    document.getElementById("proofBackendStatus").textContent = "-";
    document.getElementById("totalProofs").textContent = "0";
    document.getElementById("avgSetupMs").textContent = "-";
    document.getElementById("avgProveMs").textContent = "-";
    document.getElementById("avgVerifyMs").textContent = "-";
    document.getElementById("avgCalldataSize").textContent = "-";
    document.getElementById("sampleGasCost").textContent = "-";
    groth16SavingsEl.textContent = "-";
    document.getElementById("compressionRatio").textContent = "-";
    console.warn(error);
  }
}

async function runAcoTunePreview() {
  const params = buildAcoQueryParams();
  params.set("complexity", String(currentComplexity));
  params.set("trials", String(acoTrialsEl.value));

  const res = await fetch(`/api/aco/tune?${params.toString()}`);
  if (!res.ok) {
    const payload = await res.json().catch(() => null);
    throw new Error(payload?.error || "Failed to run ACO tuning preview");
  }

  const tune = await res.json();
  tuneHitRateEl.textContent = `${(Number(tune.hitRate) * 100).toFixed(1)}%`;
  tuneLatencyEl.textContent = `${Number(tune.avgSolveMs).toFixed(2)}ms (best ${Number(tune.bestSolveMs).toFixed(2)} / worst ${Number(tune.worstSolveMs).toFixed(2)})`;
}

async function runStressTest() {
  const params = buildAcoQueryParams();
  params.set("complexity", String(currentComplexity));
  params.set("algorithm", currentAlgorithmMode());
  params.set("iterations", String(stressIterationsEl.value));
  params.set("injectFailureEvery", String(stressInjectEveryEl.value));

  const res = await fetch(`/api/stress?${params.toString()}`);
  if (!res.ok) {
    const payload = await res.json().catch(() => null);
    throw new Error(payload?.error || "Stress test failed to run");
  }

  const stress = await res.json();
  stressSuccessRateEl.textContent = `${(Number(stress.successRate) * 100).toFixed(1)}% (${stress.succeeded}/${stress.iterations})`;
  stressOptimalRateEl.textContent = `${(Number(stress.optimalRate) * 100).toFixed(1)}%`;
  stressAvgLatencyEl.textContent = `${Number(stress.avgSolverMs).toFixed(2)}ms (best ${Number(stress.bestSolverMs).toFixed(2)} / worst ${Number(stress.worstSolverMs).toFixed(2)})`;
  stressFailuresEl.textContent = String(stress.failed);
  stressErrorsEl.textContent = stress.topErrors?.length
    ? stress.topErrors.map((entry) => `${entry.message} (${entry.count})`).join(" | ")
    : "None";
}

async function resetBoard(message = "Maze reset.") {
  resetMetrics();
  await redeployMaze();
  setStatus(message);
}

async function animateExploration(shortestVerifiedPath, algorithm = "aco") {
  if (algorithm !== "aco") {
    const label = String(algorithm).toUpperCase();
    const deterministicDelay = currentComplexity >= 6 ? 8 : 14;
    const deterministicStride = currentComplexity >= 6 ? 2 : 1;

    setStatus(`${label} is computing a deterministic shortest route...`);
    const singlePlan = shortestVerifiedPath.map(clonePoint);
    const singleTrail = [clonePoint(maze.start)];
    const singleAnt = [clonePoint(maze.start)];
    let singleLastIndex = 0;

    renderCompetitionBoard([
      {
        label: "1",
        name: `${label} Solver`,
        color: getExplorerAntColor(0),
        steps: 0,
        progress: 0,
        statusText: "solving",
        statusClass: "racing",
        finished: false,
        planLength: singlePlan.length
      }
    ]);

    for (let i = 1; i < singlePlan.length; i += deterministicStride) {
      singleLastIndex = appendPlanSegment(singleTrail, singlePlan, singleLastIndex, i);
      singleAnt[0] = clonePoint(singlePlan[singleLastIndex]);
      renderFrame(singleAnt, [singleTrail], singleTrail, singleTrail.length, {
        showTrails: true,
        trailWidth: 4,
        trailAlpha: 0.25,
        showAntLabels: false,
        showBestPath: false
      });
      await sleep(deterministicDelay);
    }

    if (singleLastIndex < singlePlan.length - 1) {
      singleLastIndex = appendPlanSegment(singleTrail, singlePlan, singleLastIndex, singlePlan.length - 1);
      singleAnt[0] = clonePoint(singlePlan[singleLastIndex]);
      renderFrame(singleAnt, [singleTrail], singleTrail, singleTrail.length, {
        showTrails: true,
        trailWidth: 4,
        trailAlpha: 0.25,
        showAntLabels: false,
        showBestPath: false
      });
    }

    renderCompetitionBoard([
      {
        label: "1",
        name: `${label} Solver`,
        color: getExplorerAntColor(0),
        steps: singlePlan.length - 1,
        progress: 100,
        statusText: "winner",
        statusClass: "winner",
        finished: true,
        planLength: singlePlan.length
      }
    ]);
    return;
  }

  const visualAntCount = getVisualAntCount();
  const plans = buildCompetitionPlans(shortestVerifiedPath, visualAntCount);
  const standings = buildCompetitionEntries(plans);

  const trails = plans.map(() => [clonePoint(maze.start)]);
  const ants = plans.map(() => clonePoint(maze.start));
  const lastStepByAnt = plans.map(() => 0);
  const maxSteps = Math.max(...plans.map((plan) => plan.length));
  const liteMode = currentComplexity >= 6 || visualAntCount >= 18 || (maze.width * maze.height > 1600);
  const frameStride = liteMode ? Math.max(1, Math.floor(currentComplexity / 3)) : 1;
  const explorationDelay = liteMode ? Math.max(10, 26 - currentComplexity) : Math.max(14, 48 - currentComplexity * 2);
  const winnerDelay = liteMode ? 10 : Math.max(14, 32 - currentComplexity);
  let winnerIndex = null;

  const modeSuffix = liteMode ? " (lite animation for stability)" : "";
  setStatus(`${visualAntCount}/${explorerAntCount} ants are racing to the food${modeSuffix}. Fastest legal route wins the colony reward...`);
  renderCompetitionBoard(standings);

  for (let step = 1; step < maxSteps; step += frameStride) {
    for (let antIndex = 0; antIndex < plans.length; antIndex++) {
      const plan = plans[antIndex];
      const targetStep = Math.min(step, plan.length - 1);
      lastStepByAnt[antIndex] = appendPlanSegment(trails[antIndex], plan, lastStepByAnt[antIndex], targetStep);
      ants[antIndex] = clonePoint(plan[lastStepByAnt[antIndex]]);

      const entry = standings[antIndex];
      const cappedSteps = lastStepByAnt[antIndex];
      entry.steps = cappedSteps;
      entry.progress = Math.max(0, Math.min(100, Math.round((cappedSteps / (plan.length - 1)) * 100)));

      if (cappedSteps >= plan.length - 1) {
        entry.finished = true;
        if (winnerIndex === null) {
          winnerIndex = antIndex;
          entry.statusText = "winner";
          entry.statusClass = "winner";
        } else {
          entry.statusText = "finished";
          entry.statusClass = "finished";
        }
      } else if (winnerIndex === null) {
        entry.statusText = "racing";
        entry.statusClass = "racing";
      } else {
        entry.statusText = "chasing";
        entry.statusClass = "chasing";
      }
    }

    if (!liteMode || step % frameStride === 0) {
      renderFrame(ants, trails, null, 0, {
        showTrails: true,
        trailWidth: liteMode ? 2.5 : 3.5,
        trailAlpha: liteMode ? 0.12 : 0.18,
        showAntLabels: false,
        showBestPath: false
      });
      renderCompetitionBoard(standings);
    }
    await sleep(explorationDelay);

    if (winnerIndex !== null) {
      break;
    }
  }

  if (winnerIndex !== null) {
    standings.forEach((entry, index) => {
      if (index !== winnerIndex && !entry.finished) {
        entry.statusText = "chasing";
        entry.statusClass = "chasing";
      }
    });
    renderCompetitionBoard(standings);
  }

  setStatus(`Ant ${(winnerIndex ?? 0) + 1} wins the race. Committing the best route hash and preparing proof...`);

  const leaderTrail = [clonePoint(maze.start)];
  const leaderAnts = ants.map(clonePoint);
  let leaderLastIndex = 0;
  const winnerStride = liteMode ? 2 : 1;
  const winnerColor = getExplorerAntColor(winnerIndex ?? 0);
  for (let i = 1; i < shortestVerifiedPath.length; i += winnerStride) {
    leaderLastIndex = appendPlanSegment(leaderTrail, shortestVerifiedPath, leaderLastIndex, i);
    leaderAnts[winnerIndex ?? 0] = clonePoint(shortestVerifiedPath[leaderLastIndex]);
    renderFrame(leaderAnts, trails, leaderTrail, leaderTrail.length, {
      showTrails: true,
      trailWidth: liteMode ? 2.5 : 3.5,
      trailAlpha: liteMode ? 0.1 : 0.16,
      showAntLabels: false,
      showBestPath: true,
      bestPathColor: winnerColor
    });
    await sleep(winnerDelay);
  }

  if (leaderLastIndex < shortestVerifiedPath.length - 1) {
    leaderLastIndex = appendPlanSegment(leaderTrail, shortestVerifiedPath, leaderLastIndex, shortestVerifiedPath.length - 1);
    leaderAnts[winnerIndex ?? 0] = clonePoint(shortestVerifiedPath[leaderLastIndex]);
    renderFrame(leaderAnts, trails, leaderTrail, leaderTrail.length, {
      showTrails: true,
      trailWidth: liteMode ? 2.5 : 3.5,
      trailAlpha: liteMode ? 0.1 : 0.16,
      showAntLabels: false,
      showBestPath: true,
      bestPathColor: winnerColor
    });
  }

  standings.forEach((entry, index) => {
    if (index === (winnerIndex ?? 0)) {
      entry.steps = shortestVerifiedPath.length - 1;
      entry.progress = 100;
      entry.statusText = "winner";
      entry.statusClass = "winner";
    } else if (!entry.finished) {
      entry.statusText = "outpaced";
      entry.statusClass = "finished";
    }
  });
  renderCompetitionBoard(standings);
}

async function runDemo() {
  if (!maze) {
    await loadMaze();
  }

  isRunning = true;
  setControlsDisabled(true);
  resetMetrics();

  try {
    if (
      costSafeModeEl?.checked &&
      currentComplexity > costSafeMaxComplexity &&
      latestProofMetrics?.activeBackend !== "groth16"
    ) {
      setStatus(
        `Cost-safe mode blocked run at complexity ${currentComplexity} on hash-zk. Lower to ≤${costSafeMaxComplexity} or switch to Groth16/L2.`,
        false
      );
      return;
    }

    plannedWinnerIndex = competitiveModeEl?.checked
      ? Math.floor(Math.random() * Math.max(1, getVisualAntCount()))
      : 0;

    const selectedAlgorithm = currentAlgorithmMode().toUpperCase();
    const safeEnabled = Boolean(costSafeModeEl?.checked);
    const effectiveComplexity = safeEnabled
      ? Math.min(currentComplexity, costSafeMaxComplexity)
      : currentComplexity;
    const safeSuffix = safeEnabled
      ? ` • cost-safe ON (effective complexity ${effectiveComplexity})`
      : "";
    setStatus(`Running ${selectedAlgorithm} solver and preparing proof${safeSuffix}...`);
    const responsePromise = fetch(`/api/run?${buildRunQueryParams().toString()}`).then(async (res) => {
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Maze run failed");
      }
      return res.json();
    });

    bestResult = await responsePromise;
    await animateExploration(bestResult.shortestPath, bestResult.algorithm || currentAlgorithmMode());

    verifiedEl.textContent = bestResult.verified ? "✅ Verified on-chain" : "❌";
    distanceEl.textContent = String(bestResult.distance);
    distanceEl.style.color = bestResult.solverOptimal ? "#37d67a" : "";
    shortestEl.textContent = bestResult.solverOptimal ? "✅ Yes — shortest maze route" : "⚠️ Not shortest";
    algoUsedEl.textContent = String(bestResult.algorithm || "-").toUpperCase();
    solverLatencyEl.textContent = `${Number(bestResult.solverMs ?? 0).toFixed(2)}ms`;
    proofModeUsedEl.textContent = String(bestResult.proofModeUsed || "-");
    rewardEl.textContent = bestResult.reward;
    balanceEl.textContent = bestResult.balance;
    commitGasEl.textContent = formatNumber(bestResult.commitGasUsed ?? "-");
    verifyGasEl.textContent = formatNumber(bestResult.verificationGasUsed ?? "-");
    totalGasEl.textContent = formatNumber(bestResult.totalGasUsed ?? "-");
    txCostEl.textContent = `${Number(bestResult.totalCostEth ?? 0).toFixed(6)} ETH`;
    txEl.textContent = `tx: ${bestResult.txHash} | block: ${bestResult.blockNumber} | contract: ${bestResult.contractAddress}`;
    await Promise.all([safeLoadAnalytics(), safeLoadLeaderboard(), safeLoadBenchmark(), safeLoadProofMetrics()]);
    setStatus("Success: shortest route found, anti-cheat proof verified, and reward minted.", true);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setStatus(`Error: ${message}`);
  } finally {
    isRunning = false;
    setControlsDisabled(false);
  }
}

async function increaseComplexity() {
  if (isRunning) return;
  currentComplexity += 1;
  await resetBoard(`Complexity increased to level ${currentComplexity}. Fresh maze deployed.`);
}

async function resetDemo() {
  if (isRunning) return;
  await resetBoard("Board reset. Ready for another run.");
}

runButton.addEventListener("click", runDemo);
complexityButton.addEventListener("click", () => {
  increaseComplexity().catch((error) => setStatus(`Error: ${error.message}`));
});
resetButton.addEventListener("click", () => {
  resetDemo().catch((error) => setStatus(`Error: ${error.message}`));
});
algorithmModeEl.addEventListener("change", () => {
  updateAcoControlsVisibility();
});
acoAntsEl.addEventListener("input", syncAcoSliderLabels);
acoGenerationsEl.addEventListener("input", syncAcoSliderLabels);
acoEvaporationEl.addEventListener("input", syncAcoSliderLabels);
acoTuneButton.addEventListener("click", async () => {
  try {
    setStatus("Running ACO tuning preview...");
    await runAcoTunePreview();
    setStatus("ACO tuning preview updated.", true);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setStatus(`Error: ${message}`);
  }
});
stressRunButton.addEventListener("click", async () => {
  try {
    setStatus(`Running stress test (${stressIterationsEl.value} iterations)...`);
    await runStressTest();
    const failed = Number(stressFailuresEl.textContent || 0);
    if (failed > 0) {
      setStatus(`Stress test completed with ${failed} failures. See stress errors.`, false);
    } else {
      setStatus("Stress test completed with zero failures.", true);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setStatus(`Error: ${message}`);
  }
});
renderAntLegend();
syncAcoSliderLabels();
updateAcoControlsVisibility();
loadMaze().catch((error) => setStatus(`Error: ${error.message}`));
