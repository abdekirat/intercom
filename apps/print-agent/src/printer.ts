import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { copyFile, mkdir, rename, unlink, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { tmpdir } from "node:os"
import { promisify } from "node:util"
import type { PrintJobDispatchPayload } from "@intercom/shared"
import type { OrientationOverride, ScaleOverride } from "./config-store.js"

const execFileAsync = promisify(execFile)

export interface PrintExecutionOptions {
  defaultCupsPrinter: string
  dryRun: boolean
  outputDir: string
  mediaOption?: string
  scaleOverride?: ScaleOverride
  orientation?: OrientationOverride
  paperName?: string
}

export interface PrintExecutionResult {
  outputPath?: string
  stdout?: string
  commandSummary?: string
}

/**
 * Generates a lightweight, zero-dependency 1:1 millimeter alignment test PDF
 * with an outer border and center crosshair to verify framing on Primera LX610e / Dymo 4XL.
 */
export function buildAlignmentTestPdf(widthMm: number, heightMm: number, title = "INTERCOM TEST"): Buffer {
  const ptPerMm = 72 / 25.4
  const w = Number((Math.max(15, widthMm) * ptPerMm).toFixed(2))
  const h = Number((Math.max(15, heightMm) * ptPerMm).toFixed(2))
  const m = Number((2 * ptPerMm).toFixed(2))
  const safeTitle = `${title} ${widthMm}x${heightMm}mm`.replace(/[()\\]/g, "")

  const stream = [
    "q",
    "0.8 w",
    "0 0 0 RG",
    `${m} ${m} ${(w - m * 2).toFixed(2)} ${(h - m * 2).toFixed(2)} re S`,
    "0.3 w",
    `${m} ${m} m ${(w - m).toFixed(2)} ${(h - m).toFixed(2)} l S`,
    `${m} ${(h - m).toFixed(2)} m ${(w - m).toFixed(2)} ${m} l S`,
    "BT",
    "/F1 9 Tf",
    `${(m + 4).toFixed(2)} ${(h / 2).toFixed(2)} Td`,
    `(${safeTitle}) Tj`,
    "ET",
    "Q",
  ].join("\n")

  const objects = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`,
    "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n",
    `5 0 obj\n<< /Length ${Buffer.byteLength(stream, "ascii")} >>\nstream\n${stream}\nendstream\nendobj\n`,
  ]

  let pdf = "%PDF-1.4\n"
  const offsets: number[] = [0]
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, "ascii"))
    pdf += obj
  }
  const xrefPos = Buffer.byteLength(pdf, "ascii")
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, "0")} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`
  return Buffer.from(pdf, "ascii")
}

/**
 * Builds the SumatraPDF `-print-settings` argument combining scale, orientation,
 * optional Windows paper size name, and copy count.
 */
export function buildSumatraPrintSettings(params: {
  scale: "fit" | "shrink" | "noscale"
  orientation?: OrientationOverride
  paperName?: string
  copies: number
}): string {
  const parts: string[] = [params.scale]
  if (params.orientation === "portrait" || params.orientation === "landscape") {
    parts.push(params.orientation)
  }
  if (params.paperName?.trim()) {
    parts.push(`paper=${params.paperName.trim()}`)
  }
  if (params.copies > 1) {
    parts.push(`${params.copies}x`)
  }
  return parts.join(",")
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

  // Resolve effective scale: local Agent override wins over Hub scaleMode
  const resolvedScale: "fit" | "shrink" | "noscale" =
    options.scaleOverride && options.scaleOverride !== "auto"
      ? options.scaleOverride
      : scaleMode === "NOSCALE"
      ? "noscale"
      : "fit"

  await writeFile(tempPath, pdfBuffer)
  try {
    if (process.platform === "win32") {
      const sumatraExe = await resolveWindowsSumatraExe()
      if (sumatraExe) {
        const settings = buildSumatraPrintSettings({
          scale: resolvedScale,
          orientation: options.orientation,
          paperName: options.paperName,
          copies,
        })
        await execFileAsync(
          sumatraExe,
          ["-print-to", targetPrinter, "-print-settings", settings, "-silent", tempPath],
          { timeout: 25_000 }
        )
        return {
          stdout: `Sent via SumatraPDF to "${targetPrinter}" [${settings}]`,
          commandSummary: `SumatraPDF -print-to "${targetPrinter}" -print-settings "${settings}"`,
        }
      }

      const pdfToPrinter = await import("pdf-to-printer")
      await pdfToPrinter.print(tempPath, {
        printer: targetPrinter,
        scale: resolvedScale,
        orientation:
          options.orientation && options.orientation !== "auto" ? options.orientation : undefined,
        paperSize: options.paperName?.trim() || undefined,
        copies,
      })
      return {
        stdout: `Sent via pdf-to-printer to "${targetPrinter}" (${resolvedScale}, ${copies} copy)`,
        commandSummary: `pdf-to-printer "${targetPrinter}" (${resolvedScale})`,
      }
    }

    const args = ["-d", targetPrinter, "-n", String(copies)]
    if (resolvedScale !== "noscale") {
      const media = options.mediaOption || "w288h432"
      args.push("-o", `media=${media}`, "-o", "fit-to-page")
    }
    if (options.orientation === "landscape") {
      args.push("-o", "landscape")
    }
    args.push(tempPath)

    const { stdout } = await execFileAsync("lp", args, { timeout: 20_000 })
    return {
      stdout: stdout.trim(),
      commandSummary: `lp ${args.slice(0, -1).join(" ")}`,
    }
  } finally {
    await unlink(tempPath).catch(() => {})
  }
}
