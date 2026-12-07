import { mkdtemp, readdir, readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { executePrintJob } from "../printer.js"

describe("Print Agent executePrintJob", () => {
  it("writes a valid PDF file to the output directory in DRY_RUN mode", async () => {
    const dir = await mkdtemp(join(tmpdir(), "intercom-print-test-"))
    try {
      const fakePdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF", "ascii")
      const res = await executePrintJob(
        {
          jobId: "job_123",
          orderId: "ord_1",
          orderDisplayId: "1042",
          cupsPrinterName: "DYMO_LabelWriter_4XL",
          pdfBase64: fakePdf.toString("base64"),
          copies: 1,
        },
        {
          defaultCupsPrinter: "DYMO_LabelWriter_4XL",
          dryRun: true,
          outputDir: dir,
        }
      )

      expect(res.outputPath).toBeTruthy()
      const written = await readFile(res.outputPath!)
      expect(written.equals(fakePdf)).toBe(true)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it("drops numbered PDFs atomically into hotFolderPath for Primera PTCreate Pro", async () => {
    const hotDir = await mkdtemp(join(tmpdir(), "intercom-hotfolder-test-"))
    try {
      const fakePdf = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF", "ascii")
      const res = await executePrintJob(
        {
          jobId: "job_lx610",
          orderId: null,
          orderDisplayId: "ETQ-101",
          cupsPrinterName: "Primera LX610e",
          scaleMode: "NOSCALE",
          hotFolderPath: hotDir,
          pdfBase64: fakePdf.toString("base64"),
          copies: 3,
        },
        {
          defaultCupsPrinter: "Primera LX610e",
          dryRun: false,
          outputDir: tmpdir(),
        }
      )

      expect(res.stdout).toContain("3 PDF")
      const files = (await readdir(hotDir)).sort()
      expect(files).toEqual([
        "intercom-ETQ-101-job_lx610-001.pdf",
        "intercom-ETQ-101-job_lx610-002.pdf",
        "intercom-ETQ-101-job_lx610-003.pdf",
      ])
      const content = await readFile(join(hotDir, files[0]!))
      expect(content.equals(fakePdf)).toBe(true)
    } finally {
      await rm(hotDir, { recursive: true, force: true })
    }
  })

  it("rejects non-PDF payloads", async () => {
    await expect(
      executePrintJob(
        {
          jobId: "job_bad",
          orderId: null,
          orderDisplayId: "BAD",
          cupsPrinterName: "DYMO_LabelWriter_4XL",
          pdfBase64: Buffer.from("not a pdf").toString("base64"),
          copies: 1,
        },
        {
          defaultCupsPrinter: "DYMO_LabelWriter_4XL",
          dryRun: true,
          outputDir: tmpdir(),
        }
      )
    ).rejects.toThrow(/Invalid PDF payload/)
  })
})
