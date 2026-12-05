export interface PrintNodeRequest {
  apiKey: string
  printerId: number
  title: string
  pdfBase64: string
  fetchFn?: typeof fetch
}

export async function sendPrintNodeJob(input: PrintNodeRequest): Promise<{ printNodeJobId: number }> {
  const fetchFn = input.fetchFn ?? fetch
  const auth = Buffer.from(`${input.apiKey}:`, "utf8").toString("base64")

  const response = await fetchFn("https://api.printnode.com/printjobs", {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      printerId: input.printerId,
      title: input.title,
      contentType: "pdf_base64",
      content: input.pdfBase64,
      source: "Intercom WMS",
      options: {
        fit_to_page: true,
        dpi: "300x300",
      },
    }),
  })

  if (!response.ok) {
    const err = await response.text().catch(() => "")
    throw new Error(`PrintNode API error (${response.status}): ${err.slice(0, 300)}`)
  }

  const jobId = (await response.json()) as number
  return { printNodeJobId: jobId }
}
