#!/usr/bin/env node
import { execFileSync } from "node:child_process"
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, resolve } from "node:path"

const require = createRequire(import.meta.url)
const agentDir = resolve(import.meta.dirname, "..")
const outDir = resolve(agentDir, "dist-exe")
mkdirSync(outDir, { recursive: true })

console.log("==> 1/3 Bundling @intercom/print-agent into single CJS bundle (esbuild)...")
const esbuild = require("esbuild")
await esbuild.build({
  entryPoints: [resolve(agentDir, "src/index.ts")],
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  outfile: resolve(outDir, "bundle.cjs"),
  external: ["pdf-to-printer"],
})

console.log("==> 2/3 Embedding SumatraPDF-3.4.6-32.exe for silent Windows printing...")
const pdfToPrinterEntry = require.resolve("pdf-to-printer")
const sumatraSrc = resolve(dirname(pdfToPrinterEntry), "SumatraPDF-3.4.6-32.exe")
if (!existsSync(sumatraSrc)) {
  throw new Error(`SumatraPDF-3.4.6-32.exe not found at ${sumatraSrc}`)
}
copyFileSync(sumatraSrc, resolve(outDir, "SumatraPDF-3.4.6-32.exe"))

const pkgConfigPath = resolve(outDir, "pkg.json")
writeFileSync(
  pkgConfigPath,
  JSON.stringify(
    {
      pkg: {
        assets: ["SumatraPDF-3.4.6-32.exe"],
      },
    },
    null,
    2
  )
)

console.log("==> 3/3 Packaging standalone Windows x64 executable (@yao-pkg/pkg)...")
const pkgBin = resolve(agentDir, "node_modules/.bin", process.platform === "win32" ? "pkg.cmd" : "pkg")
const exeOut = resolve(outDir, "intercom-print-agent-win-x64.exe")

execFileSync(
  pkgBin,
  [
    resolve(outDir, "bundle.cjs"),
    "--config",
    pkgConfigPath,
    "--targets",
    "node22-win-x64",
    "--output",
    exeOut,
    "--compress",
    "GZip",
  ],
  { stdio: "inherit", shell: process.platform === "win32" }
)

console.log(`\nStandalone Windows executable built: ${exeOut}`)
