import { EventEmitter } from "events";

export interface WorkerTask {
  taskId: string;
  complexity: number;
  algorithm: "bfs" | "astar" | "aco";
  priority: number;
  timestamp: number;
  contractAddress: string;
  pathHash?: string;
  userId?: string;
}

export interface WorkerResult {
  taskId: string;
  success: boolean;
  distance?: number;
  gasUsed?: bigint;
  executionMs: number;
  error?: string;
}

/**
 * ACO-inspired Worker Pool
 * Uses pheromone-based task prioritization (Equations 1-3 from Sabbagh 2021)
 * to route tasks to workers that minimize deployment cost.
 */
export class ACOWorkerPool extends EventEmitter {
  private taskQueue: WorkerTask[] = [];
  private pheromone = new Map<string, number>(); // taskId → pheromone value
  private taskExecutionStats = new Map<string, { success: number; failed: number; totalGas: bigint }>();
  
  // ACO parameters (from paper: 100 ants, 0.2 initial pheromone, 500 iterations)
  private readonly evaporationRate = 0.85; // ρ (rho) - evaporation constant
  private readonly alpha = 1.0; // Controls pheromone influence
  private readonly beta = 2.0; // Controls heuristic (inverse distance) influence
  private readonly initialPheromone = 0.2;

  constructor() {
    super();
  }

  /**
   * Enqueue a new task for processing
   */
  enqueueTask(task: WorkerTask): void {
    if (!this.pheromone.has(task.taskId)) {
      this.pheromone.set(task.taskId, this.initialPheromone);
      this.taskExecutionStats.set(task.taskId, { success: 0, failed: 0, totalGas: 0n });
    }
    this.taskQueue.push(task);
    this.emit("taskEnqueued", task);
  }

  /**
   * Select next task using ACO probability (Equation 1 from paper)
   * P_ij(t) = (τ_ij(t)^α * η_ij^β) / Σ(τ_ik(t)^α * η_ik^β)
   * 
   * Where:
   * - τ_ij = pheromone value (inversely related to gas cost)
   * - η_ij = heuristic value (1 / complexity, simpler tasks preferred)
   * - α, β = weighing factors
   */
  selectTaskByACO(): WorkerTask | null {
    if (this.taskQueue.length === 0) return null;

    let totalWeight = 0;
    const weights: number[] = [];

    // Calculate weights for each task in queue
    for (const task of this.taskQueue) {
      const tau = this.pheromone.get(task.taskId) ?? this.initialPheromone;
      const eta = 1 / (task.complexity + 1); // Heuristic: simpler tasks = higher value
      
      // Equation (1): weight = τ^α * η^β
      const weight = Math.pow(tau, this.alpha) * Math.pow(eta, this.beta);
      weights.push(weight);
      totalWeight += weight;
    }

    if (totalWeight === 0) return null;

    // Roulette wheel selection based on weights
    let rnd = Math.random() * totalWeight;
    for (let i = 0; i < this.taskQueue.length; i++) {
      rnd -= weights[i];
      if (rnd <= 0) {
        const selected = this.taskQueue[i];
        this.taskQueue.splice(i, 1);
        return selected;
      }
    }

    return null;
  }

  /**
   * Update pheromone after task execution
   * Equations (2) & (3) from paper:
   * τ_ij(t+1) = ρ * τ_ij(t) + Δτ_ij(t, t+1)
   * Where Δτ = Σ(Q / L_k) for all ants k that traversed edge (i,j)
   */
  updatePheromone(taskId: string, result: WorkerResult): void {
    const stats = this.taskExecutionStats.get(taskId) || { success: 0, failed: 0, totalGas: 0n };
    
    if (result.success) {
      stats.success++;
      if (result.gasUsed) {
        stats.totalGas += result.gasUsed;
      }
    } else {
      stats.failed++;
    }
    
    this.taskExecutionStats.set(taskId, stats);

    // Current pheromone value
    const currentTau = this.pheromone.get(taskId) ?? this.initialPheromone;

    // Calculate delta tau (reward inversely proportional to gas cost)
    // Equation (4): Δτ_ij^k = Q / L_k where Q=1000, L_k = path cost (gas)
    let deltaTau = 0;
    if (result.success && result.gasUsed) {
      const Q = 1000; // Constant reward
      deltaTau = Q / Number(result.gasUsed > 0n ? result.gasUsed : 1n);
    }

    // Equation (2): τ(t+1) = ρ*τ(t) + Δτ
    const newTau = this.evaporationRate * currentTau + deltaTau;
    this.pheromone.set(taskId, newTau);

    this.emit("pheromoneUpdated", {
      taskId,
      oldTau: currentTau,
      newTau,
      deltaComputed: deltaTau,
      success: result.success,
      gasUsed: result.gasUsed?.toString()
    });
  }

  /**
   * Get current queue state
   */
  getQueueState() {
    return {
      queuedTasks: this.taskQueue.length,
      tasks: this.taskQueue.map((t) => {
        const stats = this.taskExecutionStats.get(t.taskId);
        return {
          taskId: t.taskId,
          complexity: t.complexity,
          algorithm: t.algorithm,
          pheromone: this.pheromone.get(t.taskId) ?? this.initialPheromone,
          stats: stats
            ? { success: stats.success, failed: stats.failed, totalGas: stats.totalGas.toString() }
            : null
        };
      })
    };
  }

  /**
   * Get pheromone statistics for a task
   */
  getPheromoneStats(taskId: string) {
    const stats = this.taskExecutionStats.get(taskId);
    return {
      pheromone: this.pheromone.get(taskId) ?? this.initialPheromone,
      executionStats: stats
        ? { success: stats.success, failed: stats.failed, totalGas: stats.totalGas.toString() }
        : { success: 0, failed: 0, totalGas: "0" }
    };
  }

  /**
   * Reset all pheromone values (for fresh start or testing)
   */
  resetPheromones(): void {
    this.pheromone.clear();
    this.taskExecutionStats.clear();
    this.taskQueue = [];
    this.emit("pheromonesReset");
  }

  /**
   * Get global pool statistics
   */
  getPoolStats() {
    let totalSuccess = 0;
    let totalFailed = 0;
    let totalGas = 0n;
    let taskCount = 0;

    for (const stats of this.taskExecutionStats.values()) {
      totalSuccess += stats.success;
      totalFailed += stats.failed;
      totalGas += stats.totalGas;
      taskCount++;
    }

    const avgGasPerTask = taskCount > 0 ? Number(totalGas) / taskCount : 0;

    return {
      totalTasksTracked: taskCount,
      totalSuccessful: totalSuccess,
      totalFailed: totalFailed,
      successRate: taskCount > 0 ? totalSuccess / (totalSuccess + totalFailed) : 0,
      totalGasSpentWei: totalGas.toString(),
      avgGasPerTask,
      queuedTasks: this.taskQueue.length,
      avgPheromoneLevel: this.getAveragePheromone()
    };
  }

  private getAveragePheromone(): number {
    if (this.pheromone.size === 0) return this.initialPheromone;
    const sum = Array.from(this.pheromone.values()).reduce((a, b) => a + b, 0);
    return sum / this.pheromone.size;
  }
}

export default ACOWorkerPool;
