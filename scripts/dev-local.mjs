#!/usr/bin/env node
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { resolve } from "node:path"
import EmbeddedPostgres from "embedded-postgres"

const ROOT = resolve(import.meta.dirname, "..")
const PG_DIR = resolve(ROOT, ".pgdata")
const PG_PORT = Number(process.env.POSTGRES_PORT || 5432)
const PG_USER = "intercom"
const PG_PASS = "intercom"
const PG_DB = "intercom"

const DATABASE_URL = `postgresql://${PG_USER}:${PG_PASS}@127.0.0.1:${PG_PORT}/${PG_DB}?schema=public`

const sharedEnv = {
  ...process.env,
  DATABASE_URL,
  PORT: process.env.PORT || "4000",
  HOST: "0.0.0.0",
  NODE_ENV: "development",
  CORS_ORIGIN: "*",
  HUB_PUBLIC_URL: process.env.HUB_PUBLIC_URL || "http://localhost:4000",
  JWT_SECRET:
    process.env.JWT_SECRET || "dev-intercom-jwt-secret-change-me-in-production-64-chars",
  ENCRYPTION_KEY:
    process.env.ENCRYPTION_KEY ||
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  PRINT_AGENT_HUB_URL: "http://127.0.0.1:4000",
  PRINT_AGENT_TOKEN: process.env.PRINT_AGENT_TOKEN || "pa_dev_dymo_4xl_token_intercom_01",
  PRINT_AGENT_CUPS_PRINTER: process.env.PRINT_AGENT_CUPS_PRINTER || "DYMO_LabelWriter_4XL",
  PRINT_AGENT_DRY_RUN: "true",
  PRINT_AGENT_OUTPUT_DIR: resolve(ROOT, "printed-labels"),
}

function runOnce(cmd, args, label) {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(cmd, args, {
      cwd: ROOT,
      env: sharedEnv,
      stdio: "inherit",
    })
    child.on("exit", (code) => {
      if (code === 0) resolvePromise()
      else rejectPromise(new Error(`${label} exited with code ${code}`))
    })
    child.on("error", rejectPromise)
  })
}

async function waitForHealth(url, timeoutMs = 30_000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url)
      if (res.ok) return
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400))
  }
  throw new Error(`Timed out waiting for ${url}`)
}

async function main() {
  console.log("==> 1/4 Démarrage de PostgreSQL local embarqué (.pgdata)...")
  const pg = new EmbeddedPostgres({
    databaseDir: PG_DIR,
    user: PG_USER,
    password: PG_PASS,
    port: PG_PORT,
    persistent: true,
    autoRehydrateSymlinks: true,
    onLog: () => {},
  })

  if (!existsSync(resolve(PG_DIR, "PG_VERSION"))) {
    await pg.initialise()
  }
  await pg.start()

  try {
    await pg.createDatabase(PG_DB)
  } catch {
    // Database already exists
  }

  console.log("==> 2/4 Synchronisation schéma Prisma & Seed de démo...")
  await runOnce("pnpm", ["--filter", "@intercom/api", "db:push"], "prisma db:push")
  await runOnce("pnpm", ["--filter", "@intercom/api", "db:seed"], "prisma db:seed")

  const children = []
  let stopping = false

  const shutdown = async () => {
    if (stopping) return
    stopping = true
    console.log("\n==> Arrêt d'Intercom...")
    for (const child of children) {
      child.kill("SIGTERM")
    }
    await pg.stop().catch(() => {})
    process.exit(0)
  }

  process.on("SIGINT", shutdown)
  process.on("SIGTERM", shutdown)

  console.log("==> 3/4 Démarrage du Hub API (http://localhost:4000)...")
  const apiProc = spawn("pnpm", ["--filter", "@intercom/api", "dev"], {
    cwd: ROOT,
    env: sharedEnv,
    stdio: "inherit",
  })
  children.push(apiProc)

  await waitForHealth("http://127.0.0.1:4000/health")

  console.log("==> 4/4 Démarrage de la PWA (http://localhost:5173) et du Print Agent (DRY_RUN)...")
  const webProc = spawn(
    "pnpm",
    ["--filter", "@intercom/web", "dev", "--", "--host", "0.0.0.0"],
    {
      cwd: ROOT,
      env: sharedEnv,
      stdio: "inherit",
    }
  )
  const agentProc = spawn("pnpm", ["--filter", "@intercom/print-agent", "dev"], {
    cwd: ROOT,
    env: sharedEnv,
    stdio: "inherit",
  })
  children.push(webProc, agentProc)

  console.log("\n==============================================================")
  console.log("  Intercom WMS est prêt en local !")
  console.log("  - Interface PWA (PC/Tablette) : http://localhost:5173")
  console.log("  - Hub API                     : http://localhost:4000")
  console.log("  - Étiquettes PDF 10x15        : ./printed-labels/")
  console.log("  - Connexion PIN rapide        : Admin=1234 | Lucas=1111 | Sarah=2222")
  console.log("==============================================================\n")

  for (const child of children) {
    child.on("exit", (code) => {
      if (!stopping && code && code !== 0) {
        console.error(`Un service s'est arrêté avec le code ${code}`)
      }
    })
  }
}

main().catch((err) => {
  console.error("Erreur dev:local:", err)
  process.exit(1)
})
