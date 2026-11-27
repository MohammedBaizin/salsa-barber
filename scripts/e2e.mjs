#!/usr/bin/env node
/**
 * npm run test:e2e [-- <playwright args>]
 * Imports website photos if the local gallery is empty, builds (online booking is the Settings switch in the local
 * database, on by default), then runs Playwright against that build
 * (playwright.config.ts sets up booking alerts with throwaway keys and a local stand-in push service).
 *
 * `next build` / `next start` also load `.env.production.local`, which may point at the PRODUCTION Supabase.
 * Real environment variables win over every .env file, so the Supabase settings from `.env.local` (the local stack)
 * are passed explicitly: the test build can never read or write the live database.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const local = parseEnv(readFileSync(".env.local", "utf8"));
const supabase = Object.fromEntries(Object.entries(local).filter(([k]) => /SUPABASE/.test(k)));
const host = new URL(supabase.NEXT_PUBLIC_SUPABASE_URL ?? "http://invalid").hostname;
if (!["127.0.0.1", "localhost", "host.docker.internal"].includes(host)) {
  console.error(`Refusing to run e2e tests: .env.local points at ${host}, not the local Supabase stack.`);
  process.exit(1);
}

// NEXT_DISABLE_SWC_WASM: if Next's native compiler fails to load (it happens now and then on Windows), Next quietly
// falls back to its WebAssembly build, which Turbopack can't use, so the build dies with a misleading "Turbopack is not
// supported on this platform". With the fallback off, the real load error is printed instead.
const env = { ...process.env, ...supabase, NEXT_PUBLIC_SHOW_PLACEHOLDERS: "false", NEXT_DISABLE_SWC_WASM: "1" };
const spawn = (cmd, args) => spawnSync(cmd, args, { stdio: "inherit", env, shell: process.platform === "win32" }).status;
const run = (cmd, args) => {
  const status = spawn(cmd, args);
  if (status !== 0) process.exit(status ?? 1);
};

run("node", ["scripts/photos-import.mts", "--if-empty"]);
// One retry: a failed native compiler load is usually a one-off.
if (spawn("npx", ["next", "build"]) !== 0) {
  console.warn("\nnext build failed; trying once more.\n");
  run("npx", ["next", "build"]);
}
run("npx", ["playwright", "test", ...process.argv.slice(2)]);
