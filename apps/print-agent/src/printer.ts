import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { copyFile, mkdir, rename, unlink, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { tmpdir } from "node:os"
import { promisify } from "node:util"
import type { PrintJobDispatchPayload } from "@intercom/shared"

const execFileAsync = promisify(execFile)

export interface PrintExecutionOptions {
  defaultCupsPrinter: string
  dryRun: boolean
  outputDir: string
  mediaOption?: string
}

export interface PrintExecutionResult {
  outputPath?: string
  stdout?: string
}

/**
 * Lists installed printers on Windows (via native PowerShell Get-Printer)
 * or Linux/macOS (via CUPS lpstat). Works both in dev and inside packaged .exe.
 */
export async function listSystemPrinters(): Promise<string[]> {
  if (process.platform === "win32") {
    try {
      const { stdout } = await execFileAsync(
        "powershell.exe",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          "Get-Printer | Select-Object -ExpandProperty Name",
        ],
        { timeout: 10_000 }
      )
      return stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
    } catch {
      try {
        const pdfToPrinter = await import("pdf-to-printer")
        const printers = await pdfToPrinter.getPrinters()
        return printers.map((p) => p.name)
      } catch {
        return []
      }
    }
  }

  try {
    const { stdout } = await execFileAsync("lpstat", ["-a"], { timeout: 5_000 })
    return stdout
      .split("\n")
      .map((line) => line.split(" ")[0]?.trim())
      .filter((name): name is string => Boolean(name))
  } catch {
    return []
  }
}

/**
 * Resolves SumatraPDF binary path on Windows.
 * When packaged inside a single .exe (pkg snapshot), extracts the embedded
 * SumatraPDF-3.4.6-32.exe once to %LOCALAPPDATA%\IntercomPrintAgent\.
 */
async function resolveWindowsSumatraExe(): Promise<string | null> {
  if (process.env.PRINT_AGENT_SUMATRA_PATH && existsSync(process.env.PRINT_AGENT_SUMATRA_PATH)) {
    return process.env.PRINT_AGENT_SUMATRA_PATH
  }

  const cacheDir = join(
    process.env.LOCALAPPDATA || tmpdir(),
    "IntercomPrintAgent"
  )
  const extractedPath = join(cacheDir, "SumatraPDF-3.4.6-32.exe")

  // Candidate paths: alongside CJS bundle / pkg snapshot / exe directory
  const candidates = [
    join(typeof __dirname !== "undefined" ? __dirname : process.cwd(), "SumatraPDF-3.4.6-32.exe"),
    join(dirname(process.execPath), "SumatraPDF-3.4.6-32.exe"),
  ]

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      const isPkgSnapshot = Boolean((process as unknown as { pkg?: unknown }).pkg)
      if (!isPkgSnapshot) {
        return candidate
      }
      if (!existsSync(extractedPath)) {
        await mkdir(cacheDir, { recursive: true })
        await copyFile(candidate, extractedPath)
      }
      return extractedPath
    }
  }

  return null
}

/**
 * Executes a PDF print job:
 * - DRY_RUN mode: writes the PDF locally for testing without hardware
 * - HOT FOLDER mode (`job.hotFolderPath`): writes PDF atomically (.tmp -> .pdf) into
 *   the watched folder (e.g. Primera PTCreate Pro Hot Folder for continuous CutContour rolls)
 * - Windows (`win32`): silent print via embedded SumatraPDF (supports FIT and NOSCALE 1:1 mm)
 * - Linux / macOS / Raspberry Pi: silent print via CUPS (`lp`)
 */
export async function executePrintJob(
  job: PrintJobDispatchPayload,
  options: PrintExecutionOptions
): Promise<PrintExecutionResult> {
  const pdfBuffer = Buffer.from(job.pdfBase64, "base64")
  if (pdfBuffer.length < 10 || pdfBuffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("Invalid PDF payload received by Print Agent")
  }

  const safeDisplayId = job.orderDisplayId.replace(/[^a-zA-Z0-9_-]/g, "")
  const safeJobId = job.jobId.replace(/[^a-zA-Z0-9_-]/g, "")
  const copies = Math.max(1, job.copies || 1)
  const scaleMode = job.scaleMode === "NOSCALE" ? "NOSCALE" : "FIT"

  if (options.dryRun) {
    await mkdir(options.outputDir, { recursive: true })
    const outputPath = join(
      options.outputDir,
      `label-${safeDisplayId || "order"}-${safeJobId}.pdf`
    )
    await writeFile(outputPath, pdfBuffer)
    return { outputPath }
  }

  // Hot Folder mode (e.g. Primera LX610e continuous roll + PTCreate Pro CutContour)
  if (job.hotFolderPath && job.hotFolderPath.trim()) {
    const targetDir = job.hotFolderPath.trim()
    await mkdir(targetDir, { recursive: true })
    const writtenPaths: string[] = []

    for (let i = 1; i <= copies; i++) {
      const suffix = copies > 1 ? `-${String(i).padStart(3, "0")}` : ""
      const baseName = `intercom-${safeDisplayId || "label"}-${safeJobId}${suffix}`
      const tmpPath = join(targetDir, `.${baseName}.tmp`)
      const finalPath = join(targetDir, `${baseName}.pdf`)
      await writeFile(tmpPath, pdfBuffer)
      await rename(tmpPath, finalPath)
      writtenPaths.push(finalPath)
    }

    return {
      outputPath: writtenPaths[0],
      stdout: `Dropped ${copies} PDF file(s) into Hot Folder "${targetDir}"`,
    }
  }

  const targetPrinter = job.cupsPrinterName || options.defaultCupsPrinter
  const tempPath = join(tmpdir(), `intercom-label-${safeJobId}.pdf`)

  await writeFile(tempPath, pdfBuffer)
  try {
    if (process.platform === "win32") {
      const sumatraScale = scaleMode === "NOSCALE" ? "noscale" : "fit"
      const sumatraExe = await resolveWindowsSumatraExe()
      if (sumatraExe) {
        const settings = copies > 1 ? `${sumatraScale},${copies}x` : sumatraScale
        await execFileAsync(
          sumatraExe,
          ["-print-to", targetPrinter, "-print-settings", settings, "-silent", tempPath],
          { timeout: 25_000 }
        )
        return {
          stdout: `Sent via SumatraPDF to "${targetPrinter}" (${scaleMode}, ${copies} copy)`,
        }
      }

      const pdfToPrinter = await import("pdf-to-printer")
      await pdfToPrinter.print(tempPath, {
        printer: targetPrinter,
        scale: sumatraScale,
        copies,
      })
      return {
        stdout: `Sent via pdf-to-printer to "${targetPrinter}" (${scaleMode}, ${copies} copy)`,
      }
    }

    const args = ["-d", targetPrinter, "-n", String(copies)]
    if (scaleMode !== "NOSCALE") {
      const media = options.mediaOption || "w288h432"
      args.push("-o", `media=${media}`, "-o", "fit-to-page")
    }
    args.push(tempPath)

    const { stdout } = await execFileAsync("lp", args, { timeout: 20_000 })
    return { stdout: stdout.trim() }
  } finally {
    await unlink(tempPath).catch(() => {})
  }
}
