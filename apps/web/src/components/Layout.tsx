import { Link, useLocation, useNavigate } from "react-router-dom"
import {
  BellRing,
  BookOpen,
  LogOut,
  PackageCheck,
  Printer,
  Store,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from "lucide-react"
import { canManagePrinters } from "@intercom/shared"
import { useApp } from "../context/AppContext"

export function Layout({ children }: { children: React.ReactNode }) {
  const {
    user,
    printers,
    activePrinterId,
    selectPrinter,
    wsConnected,
    soundEnabled,
    incomingOrderAlert,
    toggleSound,
    testOrderSound,
    dismissOrderAlert,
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

  const navLinkClass = (path: string) =>
    `flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
      location.pathname === path || (path !== "/" && location.pathname.startsWith(path))
        ? "bg-sky-500 text-slate-950 shadow-sm"
        : "text-slate-300 hover:bg-slate-800 hover:text-white"
    }`

  return (
    <div className="min-h-screen flex flex-col bg-slate-100">
      <header className="sticky top-0 z-30 bg-slate-950 text-white shadow-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-4">
            <Link to="/" className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 ring-1 ring-sky-400/40">
                <PackageCheck className="h-6 w-6 text-sky-400" />
              </div>
              <div>
                <div className="text-base font-bold leading-tight tracking-tight">Intercom</div>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  {wsConnected ? (
                    <>
                      <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                      <span className="text-emerald-400 font-medium">Temps réel actif</span>
                    </>
                  ) : (
                    <>
                      <WifiOff className="h-3.5 w-3.5 text-amber-400" />
                      <span className="text-amber-400">Reconnexion…</span>
                    </>
                  )}
                </div>
              </div>
            </Link>

            <nav className="flex items-center gap-1.5">
              <Link to="/" className={navLinkClass("/")}>
                <PackageCheck className="h-4 w-4" />
                <span>Commandes</span>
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

          <div className="flex items-center gap-2.5">
            {/* Active Dymo Station Picker */}
            {printers.length > 0 && (
              <div className="flex items-center gap-2 rounded-xl bg-slate-900 px-3 py-2 ring-1 ring-slate-700">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    activePrinter?.status === "ONLINE"
                      ? "bg-emerald-400 shadow-[0_0_8px_#34d399]"
                      : "bg-amber-400"
                  }`}
                />
                <Printer className="h-4 w-4 text-slate-400" />
                <select
                  aria-label="Imprimante active"
                  value={activePrinterId ?? ""}
                  onChange={(e) => void selectPrinter(e.target.value)}
                  className="bg-transparent text-xs sm:text-sm font-medium text-white outline-none cursor-pointer"
                >
                  {printers.map((p) => (
                    <option key={p.id} value={p.id} className="bg-slate-900 text-white">
                      {p.name} ({p.status === "ONLINE" ? "En ligne" : "Hors ligne"})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* New-Order Sound Toggle + Test */}
            <div className="flex items-center rounded-xl bg-slate-900 ring-1 ring-slate-700 overflow-hidden">
              <button
                type="button"
                onClick={toggleSound}
                title={
                  soundEnabled
                    ? "Alerte sonore active (cliquer pour couper)"
                    : "Alerte sonore coupée (cliquer pour activer)"
                }
                className={`flex h-10 items-center gap-1.5 px-3 text-xs font-bold transition cursor-pointer ${
                  soundEnabled
                    ? "text-emerald-400 hover:bg-slate-800"
                    : "text-slate-400 hover:bg-slate-800"
                }`}
              >
                {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
                <span className="hidden lg:inline">{soundEnabled ? "Son actif" : "Muet"}</span>
              </button>
              {soundEnabled && (
                <button
                  type="button"
                  onClick={testOrderSound}
                  title="Tester le signal sonore"
                  className="flex h-10 items-center border-l border-slate-700 px-2.5 text-[11px] font-semibold text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
                >
                  Test
                </button>
              )}
            </div>

            <div className="hidden md:flex flex-col items-end text-right">
              <span className="text-sm font-semibold leading-tight">{user.name}</span>
              <span className="text-[11px] text-slate-400">
                {user.globalRole === "SUPER_ADMIN" ? "Super Admin" : "Équipe Entrepôt"}
              </span>
            </div>

            <button
              type="button"
              onClick={() => void logout()}
              title="Se déconnecter"
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-800 text-slate-300 hover:bg-rose-600 hover:text-white transition cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {incomingOrderAlert && (
        <div className="bg-sky-600 text-white shadow-md">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex items-center gap-3">
              <BellRing className="h-6 w-6 shrink-0 animate-bounce text-sky-100" />
              <div className="text-sm sm:text-base font-bold">
                Nouvelle commande{" "}
                <span className="font-black">#{incomingOrderAlert.displayId}</span> —{" "}
                {incomingOrderAlert.storeName} ({incomingOrderAlert.customerName})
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
                className="rounded-xl bg-white px-4 py-1.5 text-xs sm:text-sm font-extrabold text-sky-950 hover:bg-sky-50 cursor-pointer"
              >
                Ouvrir →
              </button>
              <button
                type="button"
                onClick={dismissOrderAlert}
                aria-label="Fermer la notification"
                className="rounded-xl p-1.5 text-sky-100 hover:bg-sky-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5">{children}</main>
    </div>
  )
}
