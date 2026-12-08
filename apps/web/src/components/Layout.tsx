import { Link, useLocation, useNavigate } from "react-router-dom"
import {
  AlertTriangle,
  BellRing,
  BookOpen,
  FileText,
  LogOut,
  PackageCheck,
  Printer,
  Store,
  Tag,
  Volume2,
  VolumeX,
  X,
} from "lucide-react"
import { canManagePrinters } from "@intercom/shared"
import { useApp } from "../context/AppContext"

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("")
}

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    user,
    printers,
    activePrinterId,
    selectPrinter,
    wsConnected,
    soundEnabled,
    incomingOrderAlert,
    urgentOrderAlert,
    toggleSound,
    testOrderSound,
    dismissOrderAlert,
    dismissUrgentAlert,
    logout,
  } = useApp()
  const location = useLocation()
  const navigate = useNavigate()

  if (!user) return <>{children}</>

  const showAdminLinks =
    user.globalRole === "SUPER_ADMIN" ||
    user.memberships.some((m) => m.role === "STORE_ADMIN" || m.role === "MANAGER")
  const showPrintersLink = canManagePrinters(user.globalRole, user.memberships)
  const activePrinter = printers.find((p) => p.id === activePrinterId)

  const navLinkClass = (path: string) => {
    const active =
      path === "/"
        ? location.pathname === "/" || location.pathname.startsWith("/orders/")
        : location.pathname.startsWith(path)
    return `flex items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition-all ${
      active
        ? "bg-white/15 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] ring-1 ring-white/15"
        : "text-slate-400 hover:bg-white/5 hover:text-slate-100"
    }`
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#f3f5f9]">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#0b1120]/95 backdrop-blur-md text-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5">
          {/* Left: Brand + Primary Navigation */}
          <div className="flex items-center gap-4">
            <Link to="/" className="flex items-center gap-2.5 group">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-md shadow-sky-500/20 group-hover:scale-[1.03] transition">
                <PackageCheck className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-base font-extrabold tracking-tight text-white">
                    Intercom
                  </span>
                  <span
                    title={wsConnected ? "Temps réel WebSocket actif" : "Reconnexion en cours"}
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                      wsConnected
                        ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30"
                        : "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        wsConnected ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
                      }`}
                    />
                    {wsConnected ? "Live" : "Sync…"}
                  </span>
                </div>
                <div className="text-[11px] font-medium text-slate-400 leading-none mt-0.5">
                  Hub Logistique
                </div>
              </div>
            </Link>

            <nav className="flex items-center gap-1">
              <Link to="/" className={navLinkClass("/")}>
                <PackageCheck className="h-4 w-4" />
                <span>Commandes</span>
              </Link>
              <Link to="/labels" className={navLinkClass("/labels")}>
                <Tag className="h-4 w-4" />
                <span>Étiquettes</span>
              </Link>
              <Link to="/documents" className={navLinkClass("/documents")}>
                <FileText className="h-4 w-4" />
                <span className="hidden sm:inline">Documents A4</span>
              </Link>
              {showAdminLinks && (
                <Link to="/admin/stores" className={navLinkClass("/admin/stores")}>
                  <Store className="h-4 w-4" />
                  <span className="hidden sm:inline">Projets</span>
                </Link>
              )}
              {showPrintersLink && (
                <Link to="/admin/printers" className={navLinkClass("/admin/printers")}>
                  <Printer className="h-4 w-4" />
                  <span className="hidden sm:inline">Imprimantes</span>
                </Link>
              )}
              <Link to="/guide" className={navLinkClass("/guide")}>
                <BookOpen className="h-4 w-4" />
                <span className="hidden sm:inline">Guide</span>
              </Link>
            </nav>
          </div>

          {/* Right: Printer Station + Sound + Profile */}
          <div className="flex items-center gap-2">
            {printers.length > 0 && (
              <div className="flex items-center gap-2 rounded-xl bg-slate-900/90 px-3 py-2 ring-1 ring-slate-700/80 hover:ring-slate-600 transition">
                <span
                  className={`h-2 w-2 rounded-full shrink-0 ${
                    activePrinter?.status === "ONLINE"
                      ? "bg-emerald-400 shadow-[0_0_8px_#34d399]"
                      : "bg-amber-400"
                  }`}
                />
                <Printer className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                <select
                  aria-label="Imprimante active"
                  value={activePrinterId ?? ""}
                  onChange={(e) => void selectPrinter(e.target.value)}
                  className="bg-transparent text-xs font-semibold text-slate-100 outline-none cursor-pointer max-w-[175px] truncate"
                >
                  {printers.map((p) => (
                    <option key={p.id} value={p.id} className="bg-slate-900 text-white">
                      {p.name} ({p.status === "ONLINE" ? "En ligne" : "Hors ligne"})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Sound Toggle + Test */}
            <div className="flex items-center rounded-xl bg-slate-900/90 ring-1 ring-slate-700/80 overflow-hidden">
              <button
                type="button"
                onClick={toggleSound}
                title={
                  soundEnabled
                    ? "Alerte sonore active (cliquer pour couper)"
                    : "Alerte sonore coupée (cliquer pour activer)"
                }
                className={`flex h-9 items-center gap-1.5 px-2.5 text-xs font-semibold transition cursor-pointer ${
                  soundEnabled
                    ? "text-emerald-400 hover:bg-slate-800"
                    : "text-slate-400 hover:bg-slate-800"
                }`}
              >
                {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
              {soundEnabled && (
                <button
                  type="button"
                  onClick={testOrderSound}
                  title="Tester le carillon"
                  className="flex h-9 items-center border-l border-slate-700/80 px-2.5 text-[11px] font-semibold text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
                >
                  Test
                </button>
              )}
            </div>

            {/* User Avatar Chip */}
            <div className="hidden md:flex items-center gap-2.5 pl-2 ml-1 border-l border-slate-800">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-800 text-xs font-extrabold text-sky-300 ring-1 ring-slate-700">
                {getInitials(user.name)}
              </div>
              <div className="text-left">
                <div className="text-xs font-bold text-white leading-tight">{user.name}</div>
                <div className="text-[10px] font-medium text-slate-400 leading-tight">
                  {user.globalRole === "SUPER_ADMIN" ? "Super Admin" : "Équipe Entrepôt"}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => void logout()}
              title="Se déconnecter"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900/90 text-slate-400 ring-1 ring-slate-700/80 hover:bg-rose-600 hover:text-white hover:ring-rose-500 transition cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {urgentOrderAlert && (
        <div className="animate-slide-down bg-gradient-to-r from-rose-600 to-red-600 text-white shadow-lg">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15">
                <AlertTriangle className="h-5 w-5 animate-pulse text-white" />
              </div>
              <div className="text-sm sm:text-base font-bold">
                URGENT (&gt; 4h) — Commande{" "}
                <span className="font-black">#{urgentOrderAlert.order.displayId}</span>
                <span className="mx-1.5 opacity-60">·</span>
                <span>{urgentOrderAlert.order.storeName}</span>
                <span className="mx-1.5 opacity-60">·</span>
                <span className="text-rose-100">
                  en attente depuis {Math.round(urgentOrderAlert.elapsedHours * 10) / 10} h
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const id = urgentOrderAlert.order.id
                  dismissUrgentAlert()
                  navigate(`/orders/${id}`)
                }}
                className="rounded-xl bg-white px-4 py-2 text-xs sm:text-sm font-extrabold text-rose-950 shadow-sm hover:bg-rose-50 cursor-pointer transition"
              >
                Traiter en urgence →
              </button>
              <button
                type="button"
                onClick={dismissUrgentAlert}
                aria-label="Fermer l'alerte d'urgence"
                className="rounded-xl p-2 text-white/80 hover:bg-white/15 hover:text-white cursor-pointer transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {incomingOrderAlert && (
        <div className="animate-slide-down bg-gradient-to-r from-sky-600 to-blue-600 text-white shadow-lg">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15">
                <BellRing className="h-5 w-5 animate-bounce text-white" />
              </div>
              <div className="text-sm sm:text-base font-semibold">
                Nouvelle commande{" "}
                <span className="font-extrabold">#{incomingOrderAlert.displayId}</span>
                <span className="mx-1.5 opacity-60">·</span>
                <span>{incomingOrderAlert.storeName}</span>
                <span className="mx-1.5 opacity-60">·</span>
                <span className="text-sky-100">{incomingOrderAlert.customerName}</span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const id = incomingOrderAlert.id
                  dismissOrderAlert()
                  navigate(`/orders/${id}`)
                }}
                className="rounded-xl bg-white px-4 py-2 text-xs sm:text-sm font-extrabold text-slate-950 shadow-sm hover:bg-sky-50 cursor-pointer transition"
              >
                Préparer maintenant →
              </button>
              <button
                type="button"
                onClick={dismissOrderAlert}
                aria-label="Fermer la notification"
                className="rounded-xl p-2 text-white/80 hover:bg-white/15 hover:text-white cursor-pointer transition"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-6">{children}</main>
    </div>
  )
}
