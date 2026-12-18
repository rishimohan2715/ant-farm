# PoUW Ant Farm

Proof of Useful Work prototype:
- `src/AntJudge.sol`: on-chain verifier and reward logic.
- `script/antWorker.ts`: off-chain route finder and submitter.

## Architecture + Impact

### The Problem We're Solving

Autonomous agents (path-finders, decision-makers, schedulers) generate value off-chain, but settlement and reward distribution require **on-chain verification**. Traditional approaches store full execution traces on-chain, creating:

- **Cost explosion**: 500KB+ of path data → millions in gas fees
- **Privacy leakage**: All agent decisions become public record
- **Scalability bottleneck**: Cost grows with path length; unsuitable for production

**Ant Farm** solves this with **verifiable autonomy**: a contract that proves an off-chain agent executed correctly—without re-executing or storing the full trace.

### Architecture: Three-Layer Verification Stack

#### Layer 1: Commitment (On-Chain State)
```
Ant commits pathHash = keccak256(x[], y[], salt) at block N
└─ Prevents post-hoc tampering: changing any path element invalidates hash
```

#### Layer 2: Challenge (Block-Aware Entropy)
```
Challenge = (walletAddress, blockNumber, blockhash(N))
└─ Derived from on-chain state; server cannot predict pre-commitment
└─ Binds proof to a specific block and ant, preventing replay
```

#### Layer 3: Proof (Multi-Backend)
Two verification modes, chosen at runtime based on cost/security trade-off:

**Hash-ZK (Fast, Cost-Conscious)**
- Verifies path continuity and food hits on-chain, with the path passed as calldata
- The proof is a keccak256 check over the path, salt, and challenge
- Gas cost not yet measured

**Groth16 SNARK**
- Proof generated off-chain with circom and snarkjs; the contract verifies it with a Groth16 verifier
- Public signals: `[pathHash, challenge]`
- The proof is about 12KB; the path is still passed as calldata for the contract's continuity and food checks
- Gas cost not yet measured

#### Multi-Backend Selection
- **Auto mode** (default): Use Groth16 if available, fallback to hash-zk

### Data Flow

```
┌─────────────────────────────────────────────────────────────┐
│ Off-Chain Agent (ACO Path Finder)                          │
│ - Explores maze; finds shortest path via pheromone         │
│ - Outputs (x[], y[], salt)                                 │
└────────────────┬────────────────────────────────────────────┘
                 │
    ┌────────────▼────────────┐
    │ Hash & Commit (Server)  │
    │ pathHash = keccak256()   │
    └────────────┬────────────┘
                 │
    ┌────────────▼──────────────────────────────────────┐
    │ On-Chain Commitment                                │
    │ AntJudge.commitPath(pathHash) @ block N           │
    └────────────┬──────────────────────────────────────┘
                 │
    ┌────────────▼──────────────────────────────────────┐
    │ Derive Challenge (Deterministic)                  │
    │ challenge = (antAddr, blockNumber, blockHash(N))  │
    └────────────┬──────────────────────────────────────┘
                 │
        ┌────────┴─────────┐
        │                  │
    ┌───▼────────┐   ┌─────▼────────┐
    │ Hash-ZK    │   │ Groth16 SNARK│
    │ (Cheap)    │   │ (Proof)      │
    │            │   │              │
    │ Verify:    │   │ Generate:    │
    │ - Bounds   │   │ - Circuit    │
    │ - Contin.  │   │   proof for  │
    │ - Food     │   │   [hash,chal]│
    │   hits     │   │ - 12KB proof │
    └───┬────────┘   └─────┬────────┘
        │                  │
        └────────┬─────────┘
                 │
    ┌────────────▼──────────────────────────────────────┐
    │ On-Chain Verification + Reward                     │
    │ AntJudge.verifyPath*() → _verifyAndRewardPath()  │
    │ ✓ Path valid & shortest → mint reward ERC20       │
    │ ✗ Path invalid → revert (no loss, no reward)      │
    └──────────────────────────────────────────────────┘
```

### Impact: Measurable Efficiencies

**Problem**: Store a 500-node path on Ethereum mainnet.
- Raw path storage: 500 × 2 × 32 bytes = 32KB of coordinates. Estimated at ≈ 2.5M gas; not yet measured.
- Ant Farm Hash-ZK: the commitment is a 32-byte hash; verification passes the full path as calldata. Gas is not yet measured.
- Ant Farm Groth16: a 12KB proof plus the full path as calldata. Gas is not yet measured.

**Problem**: Agent needs privacy (don't leak path, decisions, strategies).
- Raw logs: All path coordinates are public in transaction calldata.
- Hash-ZK: The path is passed as calldata at verification, so it becomes public when the path is submitted.
- Groth16: The path is also passed as calldata (`verifyCommittedPathWithGroth16` takes `x[]` and `y[]`), so the path is public. The proof hides nothing about the path; it shows the path matches the commitment. Removing the path from calldata is listed under Future Scope.

**Problem**: Scaling to 1000s of agents/day.
- Per-agent on-chain cost drops from *millions* (raw storage) to *thousands* (proof + verification)
- Enables production use on: Ethereum mainnet (if batched), Polygon, Optimism, Arbitrum

### Project Scope & Technical Achievements

**What's Implemented:**
- Commit-reveal architecture: a path hash is committed on-chain, then the path is revealed and verified
- ACO path solver, benchmarked against BFS and A* (75% optimal-hit rate over 24 benchmark runs)
- Two proof backends: a hash-based check and a Groth16 zk-SNARK circuit (circom + snarkjs)
- 9 Foundry tests for the Solidity contract, run in GitHub Actions CI on every push

**What's Next (Future Scope):**
- Groth16 compact verifier (move continuity checks into circuit; skip x[]/y[] calldata)
- Batch/epoch settlement (aggregate rewards; amortize storage)
- L2 deployment + USD cost modeling (Arbitrum, Optimism, Polygon gas profiles)
- Circuit-enforced validity (prove path properties inside the ZK proof, not on-chain)

## Requirements
- Foundry (`forge`, `anvil`)
- Node.js 20+

## Setup
1. Install JS deps:
   - `npm install`
2. Copy environment:
   - `cp .env.example .env`
3. Start local chain:
   - `anvil`
4. Run Solidity tests:
   - `npm run test:sol`

## CI
- GitHub Actions workflow: `.github/workflows/ci.yml`
- Runs on every push and pull request:
   - `npm run build`
   - `npm run test:sol`

## Benchmarking suite
- Run benchmark suite:
   - `npm run benchmark`

Outputs:
- `benchmark/results.json` with per-run metrics and summary stats.

What is benchmarked:
- `BFS` shortest-path baseline
- `A*` heuristic baseline
- `ACO` colony solver used by the demo

Key metrics:
- Average runtime per algorithm
- Path distance comparisons
- ACO optimal-hit rate (how often ACO matches shortest baseline)

## Compile and deploy contract
- Compile: `forge build`
- Deploy via Foundry script (uses `PRIVATE_KEY` from env):
   - `PRIVATE_KEY=<anvil_key> forge script script/DeployAntJudge.s.sol:DeployAntJudge --rpc-url http://127.0.0.1:8545 --broadcast`

Deployed address is printed in output and also written to:
- `broadcast/DeployAntJudge.s.sol/31337/run-latest.json`

## Run worker
- `RPC_URL=http://127.0.0.1:8545 PRIVATE_KEY=<anvil_key> ANT_JUDGE_ADDRESS=<deployed_address> npm run worker`

If `ANT_JUDGE_ADDRESS` is omitted, the worker auto-reads the latest deployment from:
- `broadcast/DeployAntJudge.s.sol/31337/run-latest.json`

## Local end-to-end dry run
1. `anvil`
2. `forge build`
3. `PRIVATE_KEY=<anvil_key> forge script script/DeployAntJudge.s.sol:DeployAntJudge --rpc-url http://127.0.0.1:8545 --broadcast`
4. `RPC_URL=http://127.0.0.1:8545 PRIVATE_KEY=<anvil_key> ANT_JUDGE_ADDRESS=<deployed_address> npm run worker`

## Visual demo UI (layman mode)
1. Start chain: `anvil`
2. Deploy contract:
   - `PRIVATE_KEY=<anvil_key> forge script script/DeployMazeJudge.s.sol:DeployMazeJudge --rpc-url http://127.0.0.1:8545 --broadcast`
3. Start UI server:
   - `RPC_URL=http://127.0.0.1:8545 PRIVATE_KEY=<anvil_key> npm run demo:ui`
4. Open: `http://localhost:3000`
5. Click **Run Maze Simulation**

What the UI confirms:
- Five ants visibly explore dead-end branches first.
- The winning shortest maze route is highlighted after trial and error.
- Contract verification succeeds (on-chain tx hash + block).
- The final shortest route to the food is shown with clear visual confirmation.
- Analytics panel shows indexed on-chain run statistics.

## Subgraph-style analytics dashboard
The demo server includes a lightweight local indexer that scans contract events and serves analytics:

- `GET /api/analytics?complexity=<n>`
- `GET /api/subgraph/overview?complexity=<n>`

Returned metrics include:
- Total verified runs
- Path commits indexed
- Total rewards minted
- Average verified distance
- Mode breakdown (`direct`, `hash-zk`, `groth16`)
- Recent indexed runs

## Anti-cheat + shortest-path guarantees
- The simulation uses an ACO loop (pheromone + heuristic generations) to discover candidate routes.
- The maze judge deploys with a strict threshold equal to `shortestPathNodes`, which only accepts routes whose edge distance is strictly less than that value (i.e., exact shortest distance).
- Verification now uses commit-challenge-reveal:
   1. Commit `pathHash` on-chain.
   2. Derive challenge from `(antAddress, commitBlock, blockhash(commitBlock))`.
   3. Reveal path + salt with proof `keccak256(pathHash, challenge)`.
- This prevents post-commit route tampering and proof replay.

## Real zkSNARK (Groth16) integration
- `AntJudge` now supports a real Groth16 verifier contract through `setGroth16Verifier(...)` and `verifyCommittedPathWithGroth16(...)`.
- Included verifier contract: `src/Groth16PathVerifier.sol` (BN254 pairing precompile based verifier with configurable verification key).
- SNARK public signals expected by on-chain verification:
   1. `pathHashField = uint256(pathHash) mod r`
   2. `challengeField = uint256(challenge) mod r`
   where `r` is the BN254 scalar field.

### Server SNARK API flow
1. Configure verifier on deploy/reset (optional env):
    - `GROTH16_VERIFIER_ADDRESS=<deployed_verifier_address>`
2. Prepare a SNARK session (runs ACO, commits path hash, returns challenge + public signals):
    - `POST /api/snark/prepare`
    - body example: `{ "complexity": 2 }`
3. Generate Groth16 proof off-chain against returned public signals.
4. Submit proof for on-chain verification and reward:
    - `POST /api/snark/submit`
    - body example:
       ```json
       {
          "sessionId": "<session-id>",
          "proof": {
             "a": ["<a0>", "<a1>"],
             "b": [["<b00>", "<b01>"], ["<b10>", "<b11>"]],
             "c": ["<c0>", "<c1>"]
          }
       }
       ```

### Notes
- Existing `/api/run` remains available for hash-based commit/reveal demo mode.
- Groth16 mode is the real zkSNARK path and is exposed through the `/api/snark/*` endpoints.

### Production proof mode on `/api/run`
- Runtime proof selection is controlled by `PROOF_MODE`:
   - `PROOF_MODE=groth16`: strictly use Groth16 (fails if verifier/artifacts are missing).
   - `PROOF_MODE=hash-zk`: force hash-based commit/reveal proof.
   - `PROOF_MODE=auto` (default): use Groth16 when verifier + artifacts exist, otherwise fallback to hash-zk.
- To run Groth16 in production:
   1. Generate artifacts: `npm run zk:setup`
   2. Deploy verifier and set `GROTH16_VERIFIER_ADDRESS`
   3. Set `PROOF_MODE=groth16`
   4. Start demo server and call `/api/run`

## Ready-to-run Circom + snarkjs pipeline
### Prereqs
- `circom` 2.x installed and available in PATH.
- Node deps installed (`npm install`).

### 1) Generate Groth16 artifacts
- `npm run zk:setup`

This creates:
- Circuit artifacts in `zk-artifacts/circuit/`
- Ceremony files in `zk-artifacts/ptau/`
- Final proving key in `zk-artifacts/zkey/path_final.zkey`
- Verification key in `zk-artifacts/verification_key.json`
- Solidity verifier contract in `src/PathCommitGroth16Verifier.sol`

### 2) Deploy verifier and wire judge
1. Deploy generated verifier contract (`src/PathCommitGroth16Verifier.sol`) to your chain.
2. Set `GROTH16_VERIFIER_ADDRESS=<deployed_verifier_address>` in env.
3. Start or reset demo server so it calls `setGroth16Verifier(...)` during judge deployment.

### 3) Prepare session + generate proof + submit
1. Prepare challenge/public signals:
   - `curl -s -X POST http://localhost:3000/api/snark/prepare -H "Content-Type: application/json" --data '{"complexity":2}' > zk-artifacts/prepare.json`
2. Generate proof payload:
   - `npm run zk:proof -- zk-artifacts/prepare.json`
3. Submit proof:
   - `curl -s -X POST http://localhost:3000/api/snark/submit -H "Content-Type: application/json" --data @zk-artifacts/proof/submit-payload.json`

The final submit call returns verified route, tx hash, reward, and updated pheromone balance.

## Security Model & Threat Analysis

### Design Goals
1. **Verifiable Agent Behavior**: On-chain settlement proves the off-chain path finder acted correctly.
2. **Anti-Cheat**: Commit-reveal-prove prevents both server tampering and proof replay.
3. **Proof Size**: Groth16 proofs are about 12KB, versus 500KB+ for raw path logs. Gas savings have not been measured.

### Threat Model

#### Actor: Malicious Server
**Attack**: Server generates a fake "shortest path" after seeing on-chain commitment.
**Defense**: Commit-challenge-reveal.
- Server commits `pathHash = keccak256(pathX, pathY, salt)` on-chain at block N.
- Challenge is derived from `(walletAddress, blockNumber, blockhash(N))`.
- Challenge includes on-chain state (block hash), so server cannot predict it pre-commitment.
- Server must reveal the exact path + salt that hashes to the committed value; any deviation fails keccak256 check.

#### Attack: Proof Replay
**Attack**: Attacker submits a valid proof multiple times to drain pheromone balance.
**Defense**: Session binding and replay protection via `usedProofs`. Contract-level nonce tracking is still on the hardening checklist.
- Each proof session is bound to a `userId` and `sessionId` (UUID).
- Sessions expire after 5 minutes (configurable `SNARK_SESSION_TTL_MS`).
- Once a proof is submitted, the session is deleted; re-submission gets "session not found".
- Smart contract `_nonces` or EIP-2612 style counter (future) can prevent double-spending at contract level.

#### Attack: Proof Generation Tampering
**Attack**: Attacker modifies SNARK artifacts (`.wasm`, `.zkey`) to generate valid-looking but fake proofs.
**Defense**: Artifact integrity checks + optional SHA256 validation.
- Server computes SHA256 of SNARK wasm and zkey files on startup (if `GROTH16_WASM_SHA256` env var is set).
- If hashes don't match, Groth16 mode is disabled, falling back to hash-zk.
- Production deployments can ship pre-computed hashes in CI/CD to detect artifact tampering.

#### Attack: On-Chain State Manipulation
**Attack**: Attacker calls `setGroth16Verifier(fakeAddress)` to point to attacker-controlled verifier.
**Defense**: Owner-gated setter + deployment ceremony.
- `setGroth16Verifier(...)` is `onlyOwner` in `AntJudge`.
- Only the deployer (owned by governance or multi-sig) can change the verifier.
- Production: use time-lock governance or multi-sig for safe upgrades.

### Proof Efficiency Metrics

Run `/api/proof-metrics` to see:
- **Setup Time**: Constructing the proof (e.g., ~200ms on modern hardware).
- **Prove Time**: Generating the SNARK witness (e.g., ~800ms).
- **Verify Time**: Submitting and verifying on-chain (gas + network latency).
- **Calldata Size**: Actual proof encoding (typically 10-15KB for BN254 Groth16).

#### Proof Size vs. Raw Logs
| Method           | Proof Size   | Gas per Verify   | Replay Protected?  |
|------------------|--------------|------------------|--------------------|
| Hash-ZK          | 32-byte hash | Not yet measured | Yes (`usedProofs`) |
| Groth16          | 12KB         | Not yet measured | Yes (`usedProofs`) |
| Raw path logs    | 500KB+       | N/A              | No                 |

The 12KB Groth16 proof is roughly 40x smaller than the raw 500KB path. Gas per verify still needs measuring, and the path itself is still passed as calldata.

### Production Hardening Checklist
- [ ] Deploy verifier to mainnet and set `GROTH16_VERIFIER_ADDRESS` in contract.
- [ ] Generate SNARK artifacts with `npm run zk:setup` and store hashes (`GROTH16_WASM_SHA256`, `GROTH16_ZKEY_SHA256`).
- [ ] Enable rate-limiting on `/api/snark/prepare` and `/api/snark/submit` endpoints.
- [ ] Set `SNARK_SESSION_TTL_MS` to 5-10 minutes depending on expected prove time + network.
- [ ] Use multi-sig or time-lock governance for `setGroth16Verifier(...)` calls.
- [ ] Monitor `/api/proof-metrics` to detect proof generation anomalies (sudden spikes in prove time).
- [ ] Implement nonce tracking at smart contract level (EIP-2612 or custom).
- [ ] Test against fuzzing inputs and edge cases (very long paths, degenerate mazes).
