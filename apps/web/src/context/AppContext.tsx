import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react"
import { io, type Socket } from "socket.io-client"
import type {
  ClientToHubEvents,
  HubToClientEvents,
  PickerOrderDTO,
  PrinterSummaryDTO,
  StoreSummaryDTO,
  UserSummaryDTO,
} from "@intercom/shared"
import { api, getStoredToken, setStoredToken, setUnauthorizedHandler } from "../lib/api"
import {
  initAudioUnlock,
  isOrderSoundEnabled,
  playNewOrderChime,
  playUrgentOrderAlert,
  setOrderSoundEnabled,
} from "../lib/sound"

type AppSocket = Socket<HubToClientEvents, ClientToHubEvents>

interface AppContextValue {
  user: UserSummaryDTO | null
  loading: boolean
  stores: StoreSummaryDTO[]
  printers: PrinterSummaryDTO[]
  activePrinterId: string | null
  wsConnected: boolean
  socket: AppSocket | null
  sessionNotice: string | null
  soundEnabled: boolean
  incomingOrderAlert: PickerOrderDTO | null
  urgentOrderAlert: { order: PickerOrderDTO; elapsedHours: number } | null
  toggleSound: () => void
  testOrderSound: () => void
  dismissOrderAlert: () => void
  dismissUrgentAlert: () => void
  clearSessionNotice: () => void
  loginWithUser: (token: string, user: UserSummaryDTO) => void
  logout: () => Promise<void>
  refreshStores: () => Promise<void>
  refreshPrinters: () => Promise<void>
  selectPrinter: (printerId: string) => Promise<void>
}

const AppContext = createContext<AppContextValue | null>(null)

export function AppProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserSummaryDTO | null>(null)
  const [loading, setLoading] = useState(true)
  const [stores, setStores] = useState<StoreSummaryDTO[]>([])
  const [printers, setPrinters] = useState<PrinterSummaryDTO[]>([])
  const [socket, setSocket] = useState<AppSocket | null>(null)
  const [wsConnected, setWsConnected] = useState(false)
  const [sessionNotice, setSessionNotice] = useState<string | null>(null)
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isOrderSoundEnabled())
  const [incomingOrderAlert, setIncomingOrderAlert] = useState<PickerOrderDTO | null>(null)
  const [urgentOrderAlert, setUrgentOrderAlert] = useState<{
    order: PickerOrderDTO
    elapsedHours: number
  } | null>(null)

  useEffect(() => initAudioUnlock(), [])

  // Global 401 handler: immediately clears session and routes back to LoginPage with notice
  useEffect(() => {
    setUnauthorizedHandler((reason) => {
      setUser((prev) => {
        if (prev) {
          setSessionNotice(reason)
        }
        return null
      })
    })
    return () => setUnauthorizedHandler(null)
  }, [])

  const refreshStores = useCallback(async () => {
    const res = await api.listStores()
    setStores(res.stores)
  }, [])

  const refreshPrinters = useCallback(async () => {
    const res = await api.listPrinters()
    setPrinters(res.printers)
  }, [])

  // Restore existing session on load (and slide token expiration forward)
  useEffect(() => {
    let active = true
    api
      .me()
      .then((res) => {
        if (active) {
          if (res.token) setStoredToken(res.token)
          setUser(res.user)
        }
      })
      .catch(() => {
        if (active) {
          setStoredToken(null)
          setUser(null)
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  // Periodic sliding session refresh every 6 hours while tablet stays open
  useEffect(() => {
    if (!user) return
    const timer = window.setInterval(() => {
      api
        .me()
        .then((res) => {
          if (res.token) setStoredToken(res.token)
        })
        .catch(() => {
          // 401 is handled automatically by global unauthorizedHandler
        })
    }, 6 * 60 * 60 * 1000)
    return () => window.clearInterval(timer)
  }, [user?.id])

  // Load stores, printers, and open real-time Socket.IO connection once authenticated
  useEffect(() => {
    if (!user) {
      setStores([])
      setPrinters([])
      setSocket((prev) => {
        prev?.disconnect()
        return null
      })
      setWsConnected(false)
      return
    }

    void refreshStores()
    void refreshPrinters()

    const wsUrl = (import.meta.env.VITE_API_URL as string | undefined) || window.location.origin
    const token = getStoredToken()
    const nextSocket: AppSocket = io(wsUrl, {
      auth: token ? { token } : undefined,
      withCredentials: true,
      transports: ["websocket", "polling"],
    })

    nextSocket.on("connect", () => setWsConnected(true))
    nextSocket.on("disconnect", () => setWsConnected(false))
    nextSocket.on("connect_error", (err) => {
      setWsConnected(false)
      if (/unauthorized|expired|jwt/i.test(err.message)) {
        setStoredToken(null)
        setSessionNotice("Votre session a expiré. Veuillez vous reconnecter.")
        setUser(null)
      }
    })
    nextSocket.on("printer:status", ({ printerId, status, lastSeenAt }) => {
      setPrinters((prev) =>
        prev.map((p) => (p.id === printerId ? { ...p, status, lastSeenAt } : p))
      )
    })
    nextSocket.on("order:created", ({ order }) => {
      if (order.status === "PENDING" || order.status === "PICKING") {
        playNewOrderChime()
        setIncomingOrderAlert(order)
      }
    })
    nextSocket.on("order:urgent", ({ order, elapsedHours }) => {
      playUrgentOrderAlert()
      setUrgentOrderAlert({ order, elapsedHours })
    })

    setSocket(nextSocket)
    return () => {
      nextSocket.disconnect()
    }
  }, [user?.id, refreshStores, refreshPrinters])

  // Keep Socket.IO room subscriptions in sync whenever stores are added/updated
  useEffect(() => {
    if (socket && wsConnected && stores.length > 0) {
      socket.emit(
        "stores:subscribe",
        stores.map((s) => s.id)
      )
    }
  }, [socket, wsConnected, stores])

  const loginWithUser = useCallback((token: string, nextUser: UserSummaryDTO) => {
    setStoredToken(token)
    setSessionNotice(null)
    setUser(nextUser)
  }, [])

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null)
  }, [])

  const logout = useCallback(async () => {
    await api.logout().catch(() => {})
    setStoredToken(null)
    setSessionNotice(null)
    setUser(null)
  }, [])

  const selectPrinter = useCallback(async (printerId: string) => {
    const res = await api.setMyPrinter(printerId)
    setUser(res.user)
  }, [])

  const toggleSound = useCallback(() => {
    setSoundEnabled((prev) => {
      const next = !prev
      setOrderSoundEnabled(next)
      if (next) {
        playNewOrderChime({ force: true })
      }
      return next
    })
  }, [])

  const testOrderSound = useCallback(() => {
    playNewOrderChime({ force: true })
  }, [])

  const dismissOrderAlert = useCallback(() => {
    setIncomingOrderAlert(null)
  }, [])

  const dismissUrgentAlert = useCallback(() => {
    setUrgentOrderAlert(null)
  }, [])

  const activePrinterId =
    user?.defaultPrinterId && printers.some((p) => p.id === user.defaultPrinterId)
      ? user.defaultPrinterId
      : printers[0]?.id ?? null

  return (
    <AppContext.Provider
      value={{
        user,
        loading,
        stores,
        printers,
        activePrinterId,
        wsConnected,
        socket,
        sessionNotice,
        soundEnabled,
        incomingOrderAlert,
        urgentOrderAlert,
        toggleSound,
        testOrderSound,
        dismissOrderAlert,
        dismissUrgentAlert,
        clearSessionNotice,
        loginWithUser,
        logout,
        refreshStores,
        refreshPrinters,
        selectPrinter,
      }}
    >
      {children}
    </AppContext.Provider>
  )
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error("useApp must be used inside AppProvider")
  return ctx
}
