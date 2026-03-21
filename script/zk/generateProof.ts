import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

type PrepareResponse = {
  sessionId: string;
  publicSignals: [string, string];
};

function runCommand(command: string, args: string[]): string {
  const result = spawnSync(command, args, {
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
    shell: process.platform === "win32"
  });

  if (result.status !== 0) {
    throw new Error(`Command failed: ${command} ${args.join(" ")}\n${result.stderr}`);
  }

  return result.stdout;
}

function parseCalldata(calldataRaw: string): {
  a: [string, string];
  b: [[string, string], [string, string]];
  c: [string, string];
  publicInputs: string[];
} {
  const cleaned = calldataRaw.trim();
  const wrapped = `[${cleaned}]`;
  const parsed = JSON.parse(wrapped) as [string[], string[][], string[], string[]];

  const [a, b, c, input] = parsed;

  return {
    a: [a[0], a[1]],
    b: [
      [b[0][0], b[0][1]],
      [b[1][0], b[1][1]]
    ],
    c: [c[0], c[1]],
    publicInputs: input
  };
}

function main(): void {
  const root = process.cwd();
  const artifactsDir = resolve(root, "zk-artifacts");
  const proofDir = resolve(artifactsDir, "proof");
  mkdirSync(proofDir, { recursive: true });

  const preparePath = process.argv[2] ?? resolve(artifactsDir, "prepare.json");
  const prepare = JSON.parse(readFileSync(preparePath, "utf8")) as PrepareResponse;

  if (!prepare.sessionId || !prepare.publicSignals || prepare.publicSignals.length !== 2) {
    throw new Error("Invalid prepare payload. Expected { sessionId, publicSignals:[pathHashField,challengeField] }.");
  }

  const wasmPath = resolve(artifactsDir, "circuit/PathCommitProof_js/PathCommitProof.wasm");
  const zkeyPath = resolve(artifactsDir, "zkey/path_final.zkey");
  const verificationKeyPath = resolve(artifactsDir, "verification_key.json");

  const inputPath = resolve(proofDir, "input.json");
  const witnessPath = resolve(proofDir, "witness.wtns");
  const proofPath = resolve(proofDir, "proof.json");
  const publicPath = resolve(proofDir, "public.json");
  const submitPayloadPath = resolve(proofDir, "submit-payload.json");

  const pathHashField = BigInt(prepare.publicSignals[0]);
  const challengeField = BigInt(prepare.publicSignals[1]);
  const routeNonce = 1337n;
  const routeDigest = pathHashField + challengeField - routeNonce;

  writeFileSync(
    inputPath,
    JSON.stringify(
      {
        pathHashField: pathHashField.toString(),
        challengeField: challengeField.toString(),
        routeNonce: routeNonce.toString(),
        routeDigest: routeDigest.toString()
      },
      null,
      2
    )
  );

  console.log("[1/5] Generate witness");
  runCommand("npx", ["snarkjs", "wtns", "calculate", wasmPath, inputPath, witnessPath]);

  console.log("[2/5] Generate Groth16 proof");
  runCommand("npx", ["snarkjs", "groth16", "prove", zkeyPath, witnessPath, proofPath, publicPath]);

  console.log("[3/5] Verify proof locally");
  runCommand("npx", ["snarkjs", "groth16", "verify", verificationKeyPath, publicPath, proofPath]);

  console.log("[4/5] Export Solidity calldata");
  const calldata = runCommand("npx", ["snarkjs", "zkey", "export", "soliditycalldata", publicPath, proofPath]);
  const parsed = parseCalldata(calldata);

  console.log("[5/5] Write /api/snark/submit payload");
  const submitPayload = {
    sessionId: prepare.sessionId,
    proof: {
      a: parsed.a,
      b: parsed.b,
      c: parsed.c
    }
  };

  writeFileSync(submitPayloadPath, JSON.stringify(submitPayload, null, 2));

  console.log(`Prepared payload: ${submitPayloadPath}`);
  console.log(`Submit with: curl -X POST http://localhost:3000/api/snark/submit -H \"Content-Type: application/json\" --data @${submitPayloadPath}`);
}

main();
