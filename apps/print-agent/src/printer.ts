import { execFile } from "node:child_process"
import { mkdir, unlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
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

export async function listSystemPrinters(): Promise<string[]> {
  if (process.platform === "win32") {
    const pdfToPrinter = await import("pdf-to-printer")
    const printers = await pdfToPrinter.getPrinters()
    return printers.map((p) => p.name)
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
 * Executes a thermal 10x15 PDF print job:
 * - DRY_RUN mode: writes the PDF locally for testing without hardware
 * - Windows (`win32`): silent print via `pdf-to-printer` (bundled SumatraPDF → Windows Spooler)
 * - Linux / macOS / Raspberry Pi: silent print via CUPS (`lp`) targeting the USB Dymo 4XL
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

  if (options.dryRun) {
    await mkdir(options.outputDir, { recursive: true })
    const outputPath = join(
      options.outputDir,
      `label-${safeDisplayId || "order"}-${safeJobId}.pdf`
    )
    await writeFile(outputPath, pdfBuffer)
    return { outputPath }
  }

  const targetPrinter = job.cupsPrinterName || options.defaultCupsPrinter
  const tempPath = join(tmpdir(), `intercom-label-${safeJobId}.pdf`)
  const copies = Math.max(1, job.copies || 1)

  await writeFile(tempPath, pdfBuffer)
  try {
    if (process.platform === "win32") {
      const pdfToPrinter = await import("pdf-to-printer")
      await pdfToPrinter.print(tempPath, {
        printer: targetPrinter,
        scale: "fit",
        copies,
      })
      return { stdout: `Sent to Windows printer "${targetPrinter}" (${copies} copy)` }
    }

    const media = options.mediaOption || "w288h432"
    const args = [
      "-d",
      targetPrinter,
      "-n",
      String(copies),
      "-o",
      `media=${media}`,
      "-o",
      "fit-to-page",
      tempPath,
    ]
    const { stdout } = await execFileAsync("lp", args, { timeout: 20_000 })
    return { stdout: stdout.trim() }
  } finally {
    await unlink(tempPath).catch(() => {})
  }
}
