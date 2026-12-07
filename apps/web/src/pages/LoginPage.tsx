import { useEffect, useState, type FormEvent } from "react"
import { AlertCircle, Delete, KeyRound, Mail, PackageCheck } from "lucide-react"
import { api, ApiError } from "../lib/api"
import { useApp } from "../context/AppContext"

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("")
}

export function LoginPage() {
  const { loginWithUser, sessionNotice, clearSessionNotice } = useApp()
  const [mode, setMode] = useState<"pin" | "password">("pin")
  const [pinUsers, setPinUsers] = useState<Array<{ id: string; name: string }>>([])
  const [selectedUserId, setSelectedUserId] = useState<string>("")
  const [pin, setPin] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    api
      .listPinUsers()
      .then((res) => {
        setPinUsers(res.users)
        if (res.users.length === 1) {
          setSelectedUserId(res.users[0]!.id)
        } else if (res.users.length === 0) {
          setMode("password")
        }
      })
      .catch(() => setMode("password"))
  }, [])

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)
    clearSessionNotice()
    setSubmitting(true)
    try {
      const res = await api.login(email, password)
      loginWithUser(res.token, res.user)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Connexion impossible")
    } finally {
      setSubmitting(false)
    }
  }

  const handlePinSubmit = async (nextPin: string) => {
    if (!selectedUserId) {
      setError("Sélectionnez d'abord votre profil préparateur")
      return
    }
    setError(null)
    clearSessionNotice()
    setSubmitting(true)
    try {
      const res = await api.pinLogin(selectedUserId, nextPin)
      loginWithUser(res.token, res.user)
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Code PIN invalide")
      setPin("")
    } finally {
      setSubmitting(false)
    }
  }

  const appendDigit = (digit: string) => {
    if (pin.length >= 6 || submitting) return
    const next = pin + digit
    setPin(next)
    setError(null)
    if (next.length === 4 && selectedUserId) {
      void handlePinSubmit(next)
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0b1120] bg-[radial-gradient(ellipse_at_top,_rgba(56,189,248,0.16),_transparent_60%)] px-4 py-8">
      <div className="w-full max-w-md rounded-3xl bg-white p-6 sm:p-8 shadow-2xl shadow-black/40 ring-1 ring-white/10">
        {/* Brand Header */}
        <div className="flex items-center gap-3.5 mb-6">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-blue-600 text-white shadow-lg shadow-sky-500/25">
            <PackageCheck className="h-7 w-7" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-slate-950">Intercom</h1>
            <p className="text-xs font-medium text-slate-500">
              Préparation Medusa v2 & Impression Dymo 4XL
            </p>
          </div>
        </div>

        {/* Session Expired Notice */}
        {sessionNotice && (
          <div className="mb-5 flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">
            <AlertCircle className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
            <span>{sessionNotice}</span>
          </div>
        )}

        {/* Mode Switch */}
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-100 p-1.5 mb-6">
          <button
            type="button"
            onClick={() => {
              setMode("pin")
              setError(null)
            }}
            className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition cursor-pointer ${
              mode === "pin"
                ? "bg-white text-slate-950 shadow-sm"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            <KeyRound className="h-4 w-4" />
            <span>PIN Tablette</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode("password")
              setError(null)
            }}
            className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition cursor-pointer ${
              mode === "password"
                ? "bg-white text-slate-950 shadow-sm"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            <Mail className="h-4 w-4" />
            <span>Email</span>
          </button>
        </div>

        {error && (
          <div className="mb-5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
            {error}
          </div>
        )}

        {mode === "pin" ? (
          <div className="space-y-5">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                1. Profil préparateur
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                {pinUsers.map((u) => {
                  const selected = selectedUserId === u.id
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        setSelectedUserId(u.id)
                        setPin("")
                        setError(null)
                      }}
                      className={`flex items-center gap-2.5 rounded-2xl border-2 p-3 text-left transition cursor-pointer ${
                        selected
                          ? "border-sky-500 bg-sky-50/80 text-slate-950 shadow-sm"
                          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                      }`}
                    >
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-extrabold ${
                          selected
                            ? "bg-sky-500 text-white"
                            : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {initials(u.name)}
                      </div>
                      <span className="text-sm font-bold leading-tight truncate">{u.name}</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                2. Code PIN
              </label>
              <div className="flex items-center justify-center gap-4 py-3.5 mb-3 rounded-2xl bg-slate-100/90">
                {[0, 1, 2, 3].map((idx) => (
                  <div
                    key={idx}
                    className={`h-3.5 w-3.5 rounded-full transition-all duration-150 ${
                      pin.length > idx
                        ? "bg-sky-600 scale-125 shadow-[0_0_10px_rgba(2,132,199,0.45)]"
                        : "bg-slate-300"
                    }`}
                  />
                ))}
              </div>

              <div className="grid grid-cols-3 gap-2">
                {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((digit) => (
                  <button
                    key={digit}
                    type="button"
                    disabled={!selectedUserId || submitting}
                    onClick={() => appendDigit(digit)}
                    className="h-14 rounded-2xl bg-slate-100 text-2xl font-bold text-slate-900 active:scale-95 active:bg-sky-100 hover:bg-slate-200/80 disabled:opacity-40 transition cursor-pointer"
                  >
                    {digit}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setPin("")}
                  className="h-14 rounded-2xl bg-slate-50 text-xs font-bold uppercase tracking-wide text-slate-500 hover:bg-slate-200/80 cursor-pointer transition"
                >
                  Effacer
                </button>
                <button
                  type="button"
                  disabled={!selectedUserId || submitting}
                  onClick={() => appendDigit("0")}
                  className="h-14 rounded-2xl bg-slate-100 text-2xl font-bold text-slate-900 active:scale-95 active:bg-sky-100 hover:bg-slate-200/80 disabled:opacity-40 transition cursor-pointer"
                >
                  0
                </button>
                <button
                  type="button"
                  onClick={() => setPin((p) => p.slice(0, -1))}
                  className="h-14 flex items-center justify-center rounded-2xl bg-slate-50 text-slate-600 hover:bg-slate-200/80 cursor-pointer transition"
                  aria-label="Supprimer le dernier chiffre"
                >
                  <Delete className="h-5 w-5" />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={handlePasswordSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Adresse email
              </label>
              <input
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@intercom.local"
                className="w-full h-12 rounded-2xl border border-slate-200 bg-slate-50/60 px-4 text-sm font-medium outline-none focus:bg-white focus:border-sky-500 focus:ring-4 focus:ring-sky-500/10 transition"
              />
            </div>
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Mot de passe
              </label>
              <input
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full h-12 rounded-2xl border border-slate-200 bg-slate-50/60 px-4 text-sm font-medium outline-none focus:bg-white focus:border-sky-500 focus:ring-4 focus:ring-sky-500/10 transition"
              />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-13 rounded-2xl bg-slate-950 text-sm font-extrabold text-white shadow-lg shadow-slate-950/20 hover:bg-slate-800 disabled:opacity-50 transition cursor-pointer mt-2"
            >
              {submitting ? "Connexion en cours…" : "Se connecter"}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
