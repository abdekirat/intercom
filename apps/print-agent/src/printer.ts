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

/**
 * Executes a thermal 10x15 PDF print job either in DRY_RUN mode (saves the PDF
 * locally for verification) or through CUPS (`lp`) targeting the USB Dymo 4XL.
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
  const media = options.mediaOption || "w288h432"

  await writeFile(tempPath, pdfBuffer)
  try {
    const args = [
      "-d",
      targetPrinter,
      "-n",
      String(Math.max(1, job.copies || 1)),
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
