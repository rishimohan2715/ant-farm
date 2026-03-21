import { mkdirSync } from "node:fs";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

function runCommand(command: string, args: string[]): void {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    shell: process.platform === "win32"
  });

  if (result.status !== 0) {
    throw new Error(`Command failed: ${command} ${args.join(" ")}`);
  }
}

function commandExists(command: string, args: string[] = ["--help"]): boolean {
  const result = spawnSync(command, args, {
    stdio: "ignore",
    shell: process.platform === "win32"
  });

  return result.status === 0;
}

function runSnarkjs(args: string[], localSnarkjsBin: string): void {
  if (existsSync(localSnarkjsBin)) {
    runCommand(localSnarkjsBin, args);
    return;
  }

  runCommand("npx", ["--yes", "snarkjs", ...args]);
}

function main(): void {
  const hasCircom = commandExists("circom", ["--version"]);
  const hasCircom2 = commandExists("npx", ["circom2", "--version"]);

  if (!hasCircom && !hasCircom2) {
    throw new Error(
      "Missing circom compiler. Install Circom 2.x or add npm package circom2 so `npx circom2` is available."
    );
  }

  const localSnarkjsBin = resolve(process.cwd(), "node_modules/.bin/snarkjs");
  const hasSnarkjs =
    existsSync(localSnarkjsBin) ||
    commandExists("snarkjs", ["--help"]) ||
    commandExists("npx", ["--yes", "snarkjs", "--help"]);

  if (!hasSnarkjs) {
    throw new Error("Missing snarkjs. Run `npm install` first so `npx snarkjs` is available.");
  }

  const root = process.cwd();
  const circuitFile = resolve(root, "circuits/PathCommitProof.circom");
  if (!existsSync(circuitFile)) {
    throw new Error(`Circuit file not found: ${circuitFile}`);
  }

  const artifactsDir = resolve(root, "zk-artifacts");
  const circuitDir = resolve(artifactsDir, "circuit");
  const ptauDir = resolve(artifactsDir, "ptau");
  const zkeyDir = resolve(artifactsDir, "zkey");

  mkdirSync(circuitDir, { recursive: true });
  mkdirSync(ptauDir, { recursive: true });
  mkdirSync(zkeyDir, { recursive: true });

  const r1csPath = resolve(circuitDir, "PathCommitProof.r1cs");
  const wasmPath = resolve(circuitDir, "PathCommitProof_js/PathCommitProof.wasm");
  const ptau0 = resolve(ptauDir, "pot12_0000.ptau");
  const ptau1 = resolve(ptauDir, "pot12_0001.ptau");
  const ptauFinal = resolve(ptauDir, "pot12_final.ptau");
  const zkey0 = resolve(zkeyDir, "path_0000.zkey");
  const zkeyFinal = resolve(zkeyDir, "path_final.zkey");
  const verificationKey = resolve(artifactsDir, "verification_key.json");
  const generatedVerifier = resolve(root, "src/PathCommitGroth16Verifier.sol");

  console.log("\n[1/7] Compile circom circuit");
  if (hasCircom) {
    runCommand("circom", [circuitFile, "--r1cs", "--wasm", "--sym", "-o", circuitDir]);
  } else {
    runCommand("npx", ["circom2", circuitFile, "--r1cs", "--wasm", "--sym", "-o", circuitDir]);
  }

  console.log("\n[2/7] Powers of Tau ceremony (dev)");
  runSnarkjs(["powersoftau", "new", "bn128", "12", ptau0, "-v"], localSnarkjsBin);
  runSnarkjs([
    "powersoftau",
    "contribute",
    ptau0,
    ptau1,
    "--name=ant-farm-dev",
    "-e=ant-farm-dev-entropy"
  ], localSnarkjsBin);
  runSnarkjs(["powersoftau", "prepare", "phase2", ptau1, ptauFinal, "-v"], localSnarkjsBin);

  console.log("\n[3/7] Groth16 setup");
  runSnarkjs(["groth16", "setup", r1csPath, ptauFinal, zkey0], localSnarkjsBin);

  console.log("\n[4/7] Contribute final zkey");
  runSnarkjs([
    "zkey",
    "contribute",
    zkey0,
    zkeyFinal,
    "--name=ant-farm-dev-final",
    "-e=ant-farm-dev-zkey"
  ], localSnarkjsBin);

  console.log("\n[5/7] Export verification key");
  runSnarkjs(["zkey", "export", "verificationkey", zkeyFinal, verificationKey], localSnarkjsBin);

  console.log("\n[6/7] Export Solidity verifier");
  runSnarkjs(["zkey", "export", "solidityverifier", zkeyFinal, generatedVerifier], localSnarkjsBin);

  console.log("\n[7/7] Sanity paths");
  console.log(`WASM: ${wasmPath}`);
  console.log(`ZKey: ${zkeyFinal}`);
  console.log(`Verification key: ${verificationKey}`);
  console.log(`Generated verifier: ${generatedVerifier}`);
  console.log("\nGroth16 setup complete.");
}

main();
