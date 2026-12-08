import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { loadMultiAgentConfig } from "../config-store.js"
import { classifySystemPrinter } from "../discovery.js"
import { PrintAgentManager } from "../manager.js"
import {
  buildAlignmentTestPdf,
  buildSumatraPrintSettings,
  executePrintJob,
} from "../printer.js"
import { startAgentUiServer } from "../ui-server.js"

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

  it("builds valid SumatraPDF settings with scale, orientation, paper, and copies", () => {
    expect(
      buildSumatraPrintSettings({
        scale: "fit",
        orientation: "landscape",
        paperName: "70x45mm",
        copies: 10,
      })
    ).toBe("fit,landscape,paper=70x45mm,10x")

    expect(
      buildSumatraPrintSettings({
        scale: "noscale",
        orientation: "auto",
        paperName: "",
        copies: 1,
      })
    ).toBe("noscale")
  })

  it("generates a valid local alignment test PDF", () => {
    const pdf = buildAlignmentTestPdf(70, 45, "Primera LX610e")
    const text = pdf.toString("ascii")
    expect(text.startsWith("%PDF-1.4")).toBe(true)
    expect(text).toContain("MediaBox [0 0 198.43 127.56]")
    expect(text).toContain("Primera LX610e 70x45mm")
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

describe("Print Agent multi-printer config & local GUI server", () => {
  it("auto-classifies Dymo, Primera, Thermal Receipt, Epson A4 and virtual printers", () => {
    expect(classifySystemPrinter("DYMO LabelWriter 4XL")).toMatchObject({
      suggestedRole: "SHIPPING",
      isVirtual: false,
    })
    expect(classifySystemPrinter("Primera LX610e")).toMatchObject({
      suggestedRole: "PRODUCT_LABEL",
      isVirtual: false,
    })
    expect(classifySystemPrinter("POS-80 Thermal Receipt")).toMatchObject({
      suggestedRole: "RECEIPT",
      isVirtual: false,
    })
    expect(classifySystemPrinter("EPSON TM-T20III")).toMatchObject({
      suggestedRole: "RECEIPT",
      isVirtual: false,
    })
    expect(classifySystemPrinter("AURES ODP 333")).toMatchObject({
      suggestedRole: "RECEIPT",
      isVirtual: false,
    })
    expect(classifySystemPrinter("EPSON ET-2710 Series")).toMatchObject({
      suggestedRole: "DOCUMENT_A4",
      isVirtual: false,
    })
    expect(classifySystemPrinter("Microsoft Print to PDF")).toMatchObject({
      isVirtual: true,
    })
  })

  it("migrates legacy v1 intercom-agent.json into v2 multi-printer format", async () => {
    const dir = await mkdtemp(join(tmpdir(), "intercom-cfg-test-"))
    try {
      const cfgPath = join(dir, "intercom-agent.json")
      await writeFile(
        cfgPath,
        JSON.stringify({
          hubUrl: "http://141.94.246.150:8088",
          token: "pa_legacy_token_123456",
          printerName: "DYMO LabelWriter 4XL",
          dryRun: false,
        })
      )
      const loaded = loadMultiAgentConfig(cfgPath)
      expect(loaded.version).toBe(2)
      expect(loaded.printers).toHaveLength(1)
      expect(loaded.printers[0]?.printerName).toBe("DYMO LabelWriter 4XL")
      expect(loaded.printers[0]?.scaleOverride).toBe("auto")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it("serves local GUI HTML and CRUD endpoints on localhost", async () => {
    const dir = await mkdtemp(join(tmpdir(), "intercom-ui-test-"))
    const cfgPath = join(dir, "intercom-agent.json")
    const manager = new PrintAgentManager(
      { version: 2, uiPort: 4123, printers: [] },
      cfgPath
    )
    const { server } = await startAgentUiServer(manager, 0, () => {})
    const addr = server.address()
    const port = typeof addr === "object" && addr ? addr.port : 0

    try {
      const htmlRes = await fetch(`http://127.0.0.1:${port}/`)
      expect(htmlRes.status).toBe(200)
      const html = await htmlRes.text()
      expect(html).toContain("Intercom Print Agent")

      const pingRes = await fetch(`http://127.0.0.1:${port}/api/ping`)
      expect(await pingRes.json()).toEqual({ ok: true, app: "intercom-print-agent" })

      const createRes = await fetch(`http://127.0.0.1:${port}/api/printers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: "Primera Labo",
          hubUrl: "http://141.94.246.150:8088",
          token: "pa_test_token_12345678",
          printerName: "Primera LX610e",
          enabled: false,
          scaleOverride: "fit",
          orientation: "landscape",
        }),
      })
      expect(createRes.status).toBe(201)
      const created = (await createRes.json()) as { printer: { id: string } }
      expect(created.printer.id).toBeTruthy()

      // Immediately stop so no background socket stays open
      await fetch(`http://127.0.0.1:${port}/api/printers/${created.printer.id}/stop`, {
        method: "POST",
      })

      const stateRes = await fetch(`http://127.0.0.1:${port}/api/state`)
      const state = (await stateRes.json()) as {
        printers: Array<{ profile: { label: string; scaleOverride: string } }>
      }
      expect(state.printers).toHaveLength(1)
      expect(state.printers[0]?.profile.label).toBe("Primera Labo")
      expect(state.printers[0]?.profile.scaleOverride).toBe("fit")

      await fetch(`http://127.0.0.1:${port}/api/printers/${created.printer.id}`, {
        method: "DELETE",
      })
    } finally {
      manager.shutdownAll()
      server.close()
      await rm(dir, { recursive: true, force: true })
    }
  })
})
