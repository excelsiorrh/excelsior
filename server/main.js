#!/usr/bin/env node
// Excelsior Cloud node.
//   node server/main.js                          serve the API
//   node server/main.js credit <account> <USDC>  add funds to an account (operator only, runs against the local ledger)
//   node server/main.js account <account>        show an account
// Config (env): EXCELSIOR_HOST 127.0.0.1, EXCELSIOR_PORT 8787, EXCELSIOR_DATA ./data, EXCELSIOR_RATE 0.0004,
//   EXCELSIOR_RUNNER docker|process, EXCELSIOR_NETWORK none, EXCELSIOR_MEMORY 512m, EXCELSIOR_CPUS 1,
//   EXCELSIOR_PIDS 256, EXCELSIOR_DOCKER_RUNTIME (e.g. runsc for gVisor), EXCELSIOR_MAX_SESSIONS 20, EXCELSIOR_MAX_PER_ACCOUNT 3, EXCELSIOR_IDLE 300, EXCELSIOR_MAX_BUDGET 10, EXCELSIOR_CURRENCY USDC
// On-chain deposits (all four to enable): EXCELSIOR_CHAIN_RPC, EXCELSIOR_CHAIN_ID, EXCELSIOR_VAULT, EXCELSIOR_VAULT_FROM (deploy block),
//   plus EXCELSIOR_TOKEN (shown to depositors) and EXCELSIOR_CONFIRMATIONS (default 3)
import { join, resolve } from "node:path";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { nodeKey } from "../src/receipt.js";
import { toMicro, fromMicro } from "../src/index.js";
import { openLedger } from "./ledger.js";
import { dockerRunner, processRunner } from "./runner.js";
import { createApp } from "./app.js";
import { watchDeposits } from "./deposits.js";

const env = process.env;
const data = resolve(env.EXCELSIOR_DATA || "data");
const ledger = openLedger(join(data, "ledger.db"));
const [cmd, ...args] = process.argv.slice(2);
// Private mode (EXCELSIOR_PRIVATE=1): only accounts listed in data/allow.txt may open sessions; edit it with allow/deny.
const ALLOW = join(data, "allow.txt");
const readAllow = () => new Set((existsSync(ALLOW) ? readFileSync(ALLOW, "utf8") : "").split(/\s+/).filter((x) => /^0x[0-9a-f]{40}$/.test(x)));
if (cmd === "allow" || cmd === "deny") {
  const acct = (args[0] ?? "").toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(acct)) { console.error(`usage: ${cmd} <account 0x…40 hex>`); process.exit(2); }
  const set = readAllow(); cmd === "allow" ? set.add(acct) : set.delete(acct);
  writeFileSync(ALLOW, [...set].join("\n") + "\n", { mode: 0o600 });
  console.log(`${cmd === "allow" ? "allowed" : "removed"} ${acct} · ${set.size} account(s) on the list`);
  process.exit(0);
}

if (cmd === "credit") {
  const [account, amount, ...note] = args;
  if (!/^0x[0-9a-f]{40}$/.test(account ?? "") || !amount) { console.error("usage: credit <account 0x…40 hex> <USDC> [note]"); process.exit(2); }
  const a = ledger.credit(account, toMicro(amount), note.join(" "));
  const cur = env.EXCELSIOR_CURRENCY || "USDC";
  console.log(`credited ${amount} ${cur} · ${a.id} balance ${fromMicro(a.balance, 6)} ${cur}`);
  process.exit(0);
}
if (cmd === "account") {
  const a = ledger.account(args[0] ?? "");
  if (!a) { console.error("no such account"); process.exit(1); }
  const cur = env.EXCELSIOR_CURRENCY || "USDC";
  console.log(`${a.id}\nbalance ${fromMicro(a.balance, 6)} ${cur}\nheld    ${fromMicro(a.held, 6)} ${cur}`);
  process.exit(0);
}
if (cmd) { console.error(`unknown command "${cmd}"`); process.exit(2); }

const host = env.EXCELSIOR_HOST || "127.0.0.1", port = Number(env.EXCELSIOR_PORT || 8787);
const kind = env.EXCELSIOR_RUNNER || "docker";
if (kind === "process" && !["127.0.0.1", "::1", "localhost"].includes(host)) {
  console.error("refusing to start: the process runner has no isolation and may only listen on localhost");
  process.exit(1);
}
const runner = kind === "process" ? processRunner()
  : dockerRunner({ network: env.EXCELSIOR_NETWORK || "none", memory: env.EXCELSIOR_MEMORY || "512m", cpus: env.EXCELSIOR_CPUS || "1",
    pids: Number(env.EXCELSIOR_PIDS || 256), runtime: env.EXCELSIOR_DOCKER_RUNTIME || "" });
const key = nodeKey(data);
const currency = env.EXCELSIOR_CURRENCY || "USDG";
const deposit = env.EXCELSIOR_VAULT && env.EXCELSIOR_CHAIN_RPC ? {
  chainId: Number(env.EXCELSIOR_CHAIN_ID || 4663), vault: env.EXCELSIOR_VAULT, token: env.EXCELSIOR_TOKEN || null, currency,
  decimals: 6, confirmations: Number(env.EXCELSIOR_CONFIRMATIONS || 3), method: "deposit(bytes20 account, uint256 amount)",
  fundUrl: env.EXCELSIOR_FUND_URL || null } : null;
const app = createApp({
  ledger, runner, key, rate: env.EXCELSIOR_RATE || "0.0004",
  maxSessions: Number(env.EXCELSIOR_MAX_SESSIONS || 20), maxPerAccount: Number(env.EXCELSIOR_MAX_PER_ACCOUNT || 3),
  idleSeconds: Number(env.EXCELSIOR_IDLE || 300), maxBudget: env.EXCELSIOR_MAX_BUDGET || "10", currency, deposit,
  allowed: env.EXCELSIOR_PRIVATE === "1" ? (a) => readAllow().has(a) : null,
  log: (s) => console.log(new Date().toISOString(), s),
});
const rec = await app.recover();
if (rec.swept || rec.refunded) console.log(`recovered: removed ${rec.swept} stray sandboxes, refunded ${rec.refunded} interrupted sessions`);
let watcher = null;
if (deposit) {
  watcher = watchDeposits({ ledger, rpc: env.EXCELSIOR_CHAIN_RPC, vault: deposit.vault, from: Number(env.EXCELSIOR_VAULT_FROM || 0),
    confirmations: deposit.confirmations, log: (s) => console.log(new Date().toISOString(), s) }).start();
  console.log(`watching deposits on chain ${deposit.chainId} vault ${deposit.vault}`);
}
app.server.listen(port, host, () => console.log(`excelsior node ${key.id} · ${kind} runner · ${env.EXCELSIOR_PRIVATE === "1" ? "private" : "public"} · http://${host}:${port}`));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, async () => {
  console.log("shutting down, closing open sessions");
  app.server.close();
  watcher?.stop();
  await app.shutdown();
  ledger.close();
  process.exit(0);
});
