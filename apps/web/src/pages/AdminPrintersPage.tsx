import { useCallback, useEffect, useState, type FormEvent } from "react"
import { Copy, Download, KeyRound, Plus, Printer, RotateCcw, Send } from "lucide-react"

const WINDOWS_EXE_URL =
  "https://github.com/abdekirat/intercom/releases/download/print-agent-latest/intercom-print-agent-win-x64.exe"
import type {
  PrintJobSummaryDTO,
  PrintScaleMode,
  PrinterDriver,
  PrinterRole,
} from "@intercom/shared"
import { useApp } from "../context/AppContext"
import { api, ApiError } from "../lib/api"

const ROLE_LABELS: Record<PrinterRole, string> = {
  SHIPPING: "Colissimo 10×15",
  PRODUCT_LABEL: "Étiquettes Produits",
  RECEIPT: "Ticket Caisse 80mm",
  DOCUMENT_A4: "Documents A4",
  BOTH: "Polyvalente",
}

export function AdminPrintersPage() {
  const { printers, refreshPrinters, socket } = useApp()
  const [jobs, setJobs] = useState<PrintJobSummaryDTO[]>([])
  const [showCreate, setShowCreate] = useState(false)
  const [revealedToken, setRevealedToken] = useState<{ printerName: string; token: string } | null>(
    null
  )
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const [form, setForm] = useState({
    name: "",
    location: "Table d'emballage 1",
    driver: "AGENT_CUPS" as PrinterDriver,
    role: "SHIPPING" as PrinterRole,
    scaleMode: "FIT" as PrintScaleMode,
    cupsPrinterName: "DYMO LabelWriter 4XL",
    hotFolderPath: "C:\\Intercom\\PrimeraHotFolder",
    printNodePrinterId: "",
    printNodeApiKey: "",
  })

  const applyPreset = (
    preset: "dymo" | "primera_direct" | "primera_hotfolder" | "receipt" | "epson_a4"
  ) => {
    if (preset === "dymo") {
      setForm((f) => ({
        ...f,
        name: "Dymo 4XL — Poste 1",
        driver: "AGENT_CUPS",
        role: "SHIPPING",
        scaleMode: "FIT",
        cupsPrinterName: "DYMO LabelWriter 4XL",
      }))
    } else if (preset === "primera_direct") {
      setForm((f) => ({
        ...f,
        name: "Primera LX610e — Prédécoupé",
        driver: "AGENT_CUPS",
        role: "PRODUCT_LABEL",
        scaleMode: "NOSCALE",
        cupsPrinterName: "Primera LX610e",
      }))
    } else if (preset === "primera_hotfolder") {
      setForm((f) => ({
        ...f,
        name: "Primera LX610e — Découpe CutContour",
        driver: "AGENT_HOTFOLDER",
        role: "PRODUCT_LABEL",
        scaleMode: "NOSCALE",
        cupsPrinterName: "Primera LX610e",
        hotFolderPath: "C:\\Intercom\\PrimeraHotFolder",
      }))
    } else if (preset === "receipt") {
      setForm((f) => ({
        ...f,
        name: "Imprimante Caisse — Ticket 80mm",
        location: "Zone préparation",
        driver: "AGENT_CUPS",
        role: "RECEIPT",
        scaleMode: "FIT",
        cupsPrinterName: "POS-80",
      }))
    } else {
      setForm((f) => ({
        ...f,
        name: "Epson ET-2710 — Factures & A4",
        location: "Bureau / Entrepôt",
        driver: "AGENT_CUPS",
        role: "DOCUMENT_A4",
        scaleMode: "FIT",
        cupsPrinterName: "EPSON ET-2710 Series",
      }))
    }
  }

  const loadJobs = useCallback(async () => {
    const res = await api.listPrintJobs()
    setJobs(res.jobs)
  }, [])

  useEffect(() => {
    void loadJobs()
  }, [loadJobs])

  useEffect(() => {
    if (!socket) return
    const onPrintStatus = () => {
      void loadJobs()
    }
    socket.on("print:status", onPrintStatus)
    return () => {
      socket.off("print:status", onPrintStatus)
    }
  }, [socket, loadJobs])

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    try {
      const res = await api.createPrinter({
        name: form.name,
        location: form.location,
        driver: form.driver,
        role: form.role,
        scaleMode: form.scaleMode,
        cupsPrinterName: form.driver !== "PRINTNODE" ? form.cupsPrinterName : undefined,
        hotFolderPath: form.driver === "AGENT_HOTFOLDER" ? form.hotFolderPath : undefined,
        printNodePrinterId:
          form.driver === "PRINTNODE" ? Number(form.printNodePrinterId) : undefined,
        printNodeApiKey: form.driver === "PRINTNODE" ? form.printNodeApiKey : undefined,
      })
      if (res.agentToken) {
        setRevealedToken({ printerName: res.printer.name, token: res.agentToken })
      }
      setShowCreate(false)
      await refreshPrinters()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Création impossible")
    }
  }

  const handleTestPrint = async (printerId: string) => {
    setError(null)
    setNotice(null)
    try {
      const res = await api.testPrint(printerId)
      setNotice(`Étiquette de test 10×15 envoyée (statut : ${res.printJob.status}).`)
      await loadJobs()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Test échoué")
    }
  }

  const handleRotate = async (printerId: string) => {
    const res = await api.rotatePrinterToken(printerId)
    setRevealedToken({ printerName: res.printer.name, token: res.agentToken })
  }

  const handleToggleScale = async (printerId: string, current: PrintScaleMode) => {
    const next: PrintScaleMode = current === "NOSCALE" ? "FIT" : "NOSCALE"
    setError(null)
    try {
      await api.updatePrinter(printerId, { scaleMode: next })
      await refreshPrinters()
      setNotice(
        `Échelle mise à jour : ${next === "FIT" ? "Ajuster à l'étiquette (FIT)" : "Taille réelle 1:1 mm (NOSCALE)"}.`
      )
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Modification impossible")
    }
  }

  const handleRetry = async (jobId: string) => {
    await api.retryPrintJob(jobId)
    await loadJobs()
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black text-slate-950">
            Imprimantes (Dymo, Primera, Caisse 80mm & Epson A4)
          </h1>
          <p className="text-sm text-slate-500">
            Pilotez toutes vos imprimantes depuis un seul Agent Windows (IHM sur 127.0.0.1:4123) : Colissimo 10×15, étiquettes couleur LX610e, tickets caisse 80 mm et Epson ET-2710 A4.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <a
            href={WINDOWS_EXE_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-500 transition"
          >
            <Download className="h-4 w-4" />
            Agent Windows (.exe)
          </a>
          <button
            type="button"
            onClick={() => setShowCreate((v) => !v)}
            className="inline-flex items-center gap-2 rounded-2xl bg-slate-950 px-5 py-3 text-sm font-bold text-white cursor-pointer"
          >
            <Plus className="h-5 w-5" />
            Ajouter une imprimante
          </button>
        </div>
      </div>

      {notice && (
        <div className="rounded-2xl bg-emerald-50 p-4 text-sm font-bold text-emerald-800 ring-1 ring-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-2xl bg-rose-50 p-4 text-sm font-bold text-rose-800 ring-1 ring-rose-200">
          {error}
        </div>
      )}

      {revealedToken && (
        <div className="rounded-3xl bg-sky-50 p-5 ring-2 ring-sky-300 space-y-2">
          <h3 className="text-base font-extrabold text-sky-950">
            Token Print Agent pour « {revealedToken.printerName} » (affiché une seule fois)
          </h3>
          <div className="flex items-center justify-between gap-2 rounded-xl bg-white p-3 font-mono text-xs ring-1 ring-sky-200">
            <span className="truncate">PRINT_AGENT_TOKEN={revealedToken.token}</span>
            <button
              type="button"
              onClick={() => navigator.clipboard.writeText(revealedToken.token)}
              className="text-sky-700 hover:text-sky-900 cursor-pointer"
            >
              <Copy className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="rounded-3xl bg-white p-6 ring-1 ring-slate-200 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold text-slate-950">Nouvelle imprimante</h2>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => applyPreset("dymo")}
                className="rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
              >
                Pré-remplir Dymo 4XL
              </button>
              <button
                type="button"
                onClick={() => applyPreset("primera_direct")}
                className="rounded-xl bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
              >
                Primera LX610e (Prédécoupé 1:1)
              </button>
              <button
                type="button"
                onClick={() => applyPreset("primera_hotfolder")}
                className="rounded-xl bg-fuchsia-50 px-3 py-1.5 text-xs font-bold text-fuchsia-700 hover:bg-fuchsia-100 cursor-pointer"
              >
                Primera LX610e (Hot Folder CutContour)
              </button>
              <button
                type="button"
                onClick={() => applyPreset("receipt")}
                className="rounded-xl bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-800 hover:bg-amber-100 cursor-pointer"
              >
                Ticket Caisse (80 mm)
              </button>
              <button
                type="button"
                onClick={() => applyPreset("epson_a4")}
                className="rounded-xl bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-100 cursor-pointer"
              >
                Epson ET-2710 (Factures & A4)
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="space-y-1 text-sm font-semibold">
              <span>Nom du poste</span>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="Primera LX610e — Atelier"
                className="w-full h-11 rounded-xl border border-slate-300 px-3"
              />
            </label>
            <label className="space-y-1 text-sm font-semibold">
              <span>Emplacement</span>
              <input
                required
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                className="w-full h-11 rounded-xl border border-slate-300 px-3"
              />
            </label>
            <label className="space-y-1 text-sm font-semibold">
              <span>Type de pont d'impression</span>
              <select
                value={form.driver}
                onChange={(e) =>
                  setForm({ ...form, driver: e.target.value as PrinterDriver })
                }
                className="w-full h-11 rounded-xl border border-slate-300 px-3 bg-white"
              >
                <option value="AGENT_CUPS">Print Agent Direct (Windows / CUPS — 0 €/mois)</option>
                <option value="AGENT_HOTFOLDER">Print Agent Hot Folder (PTCreate Pro CutContour)</option>
                <option value="PRINTNODE">PrintNode Cloud API</option>
              </select>
            </label>

            <label className="space-y-1 text-sm font-semibold">
              <span>Usage principal</span>
              <select
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value as PrinterRole })}
                className="w-full h-11 rounded-xl border border-slate-300 px-3 bg-white"
              >
                <option value="SHIPPING">Étiquettes expédition (Colissimo 10×15)</option>
                <option value="PRODUCT_LABEL">Étiquettes produits (Primera LX610e)</option>
                <option value="RECEIPT">Imprimante de caisse thermique (Ticket 80 mm)</option>
                <option value="DOCUMENT_A4">Imprimante A4 (Epson ET-2710 — Factures & Docs)</option>
                <option value="BOTH">Polyvalente</option>
              </select>
            </label>

            <label className="space-y-1 text-sm font-semibold">
              <span>Échelle d'impression</span>
              <select
                value={form.scaleMode}
                onChange={(e) => setForm({ ...form, scaleMode: e.target.value as PrintScaleMode })}
                className="w-full h-11 rounded-xl border border-slate-300 px-3 bg-white"
              >
                <option value="FIT">Ajuster à la page (Dymo 10×15)</option>
                <option value="NOSCALE">Taille réelle 1:1 mm (Primera LX610e)</option>
              </select>
            </label>

            {form.driver === "AGENT_CUPS" ? (
              <label className="space-y-1 text-sm font-semibold">
                <span>Nom imprimante Windows / CUPS</span>
                <input
                  required
                  value={form.cupsPrinterName}
                  onChange={(e) => setForm({ ...form, cupsPrinterName: e.target.value })}
                  className="w-full h-11 rounded-xl border border-slate-300 px-3 font-mono"
                />
              </label>
            ) : form.driver === "AGENT_HOTFOLDER" ? (
              <label className="space-y-1 text-sm font-semibold">
                <span>Dossier Hot Folder (PTCreate Pro)</span>
                <input
                  required
                  value={form.hotFolderPath}
                  onChange={(e) => setForm({ ...form, hotFolderPath: e.target.value })}
                  placeholder="C:\Intercom\PrimeraHotFolder"
                  className="w-full h-11 rounded-xl border border-slate-300 px-3 font-mono"
                />
              </label>
            ) : (
              <>
                <label className="space-y-1 text-sm font-semibold">
                  <span>PrintNode Printer ID</span>
                  <input
                    required
                    type="number"
                    value={form.printNodePrinterId}
                    onChange={(e) => setForm({ ...form, printNodePrinterId: e.target.value })}
                    className="w-full h-11 rounded-xl border border-slate-300 px-3"
                  />
                </label>
                <label className="space-y-1 text-sm font-semibold md:col-span-2">
                  <span>Clé API PrintNode</span>
                  <input
                    required
                    type="password"
                    value={form.printNodeApiKey}
                    onChange={(e) => setForm({ ...form, printNodeApiKey: e.target.value })}
                    className="w-full h-11 rounded-xl border border-slate-300 px-3 font-mono"
                  />
                </label>
              </>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="rounded-xl px-4 py-2.5 text-sm font-bold text-slate-600 cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              className="rounded-xl bg-slate-950 px-6 py-2.5 text-sm font-bold text-white cursor-pointer"
            >
              Enregistrer
            </button>
          </div>
        </form>
      )}

      {/* Printers Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {printers.map((p) => (
          <div
            key={p.id}
            className="rounded-3xl bg-white p-5 ring-1 ring-slate-200 space-y-4 shadow-sm"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-sky-400">
                  <Printer className="h-6 w-6" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-lg font-black text-slate-950">{p.name}</h3>
                    <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-extrabold text-indigo-700">
                      {ROLE_LABELS[p.role ?? "SHIPPING"]}
                    </span>
                    {p.scaleMode === "NOSCALE" && (
                      <span className="rounded-md bg-fuchsia-50 px-2 py-0.5 text-[10px] font-extrabold text-fuchsia-700">
                        1:1 mm
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">
                    {p.location} ·{" "}
                    {p.driver === "AGENT_HOTFOLDER"
                      ? `Hot Folder (${p.hotFolderPath})`
                      : p.driver === "AGENT_CUPS"
                      ? `Agent (${p.cupsPrinterName})`
                      : `PrintNode #${p.printNodePrinterId}`}
                  </p>
                </div>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                  p.status === "ONLINE"
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-amber-100 text-amber-900"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    p.status === "ONLINE" ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
                {p.status === "ONLINE" ? "En ligne" : "Hors ligne"}
              </span>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleTestPrint(p.id)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-slate-950 px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 cursor-pointer"
              >
                <Send className="h-4 w-4" />
                Étiquette de test 10×15
              </button>
              {(p.driver === "AGENT_CUPS" || p.driver === "AGENT_HOTFOLDER") && (
                <>
                  <button
                    type="button"
                    onClick={() => void handleToggleScale(p.id, p.scaleMode ?? "FIT")}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-50 px-3.5 py-2.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                  >
                    Échelle : {p.scaleMode === "NOSCALE" ? "1:1 mm (Passer en Ajuster)" : "Ajuster FIT (Passer en 1:1)"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleRotate(p.id)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
                  >
                    <KeyRound className="h-4 w-4" />
                    Nouveau token Agent
                  </button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Print Jobs Table */}
      <div className="rounded-3xl bg-white p-5 ring-1 ring-slate-200">
        <h2 className="text-lg font-extrabold text-slate-950 mb-4">
          Historique récent des impressions
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs uppercase text-slate-400">
              <tr>
                <th className="py-2 pr-4">Commande</th>
                <th className="py-2 pr-4">Imprimante</th>
                <th className="py-2 pr-4">Statut</th>
                <th className="py-2 pr-4">Date</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {jobs.map((job) => (
                <tr key={job.id}>
                  <td className="py-3 pr-4 font-bold">#{job.orderDisplayId ?? "TEST"}</td>
                  <td className="py-3 pr-4 text-slate-700">{job.printerName}</td>
                  <td className="py-3 pr-4">
                    <span
                      className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        job.status === "PRINTED"
                          ? "bg-emerald-100 text-emerald-800"
                          : job.status === "FAILED"
                            ? "bg-rose-100 text-rose-800"
                            : "bg-sky-100 text-sky-800"
                      }`}
                    >
                      {job.status}
                    </span>
                    {job.errorMessage && (
                      <div className="text-xs text-rose-600 mt-0.5">{job.errorMessage}</div>
                    )}
                  </td>
                  <td className="py-3 pr-4 text-xs text-slate-500">
                    {new Date(job.createdAt).toLocaleString("fr-FR")}
                  </td>
                  <td className="py-3 text-right">
                    <button
                      type="button"
                      onClick={() => void handleRetry(job.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200 cursor-pointer"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Relancer
                    </button>
                  </td>
                </tr>
              ))}
              {jobs.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-sm text-slate-400">
                    Aucune impression enregistrée pour le moment.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
