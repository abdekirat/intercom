const SOUND_STORAGE_KEY = "intercom_order_sound_enabled"

let sharedAudioCtx: AudioContext | null = null
let lastChimeAt = 0
let lastUrgentAt = 0

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctx) return null
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx()
  }
  return sharedAudioCtx
}

/**
 * Unlocks Web Audio on the first user gesture (required by iOS Safari / Android Chrome
 * so background WebSocket order arrivals can play audio reliably).
 */
export function initAudioUnlock(): () => void {
  const unlock = () => {
    const ctx = getAudioContext()
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => {})
    }
  }
  window.addEventListener("pointerdown", unlock, { passive: true })
  window.addEventListener("keydown", unlock, { passive: true })
  return () => {
    window.removeEventListener("pointerdown", unlock)
    window.removeEventListener("keydown", unlock)
  }
}

export function isOrderSoundEnabled(): boolean {
  if (typeof window === "undefined") return true
  const raw = localStorage.getItem(SOUND_STORAGE_KEY)
  return raw === null ? true : raw === "true"
}

export function setOrderSoundEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return
  localStorage.setItem(SOUND_STORAGE_KEY, String(enabled))
}

/**
 * Plays a pleasant, clearly perceptible harmonic bell chime (C5 → E5 → G5 → C6)
 * designed for warehouse tablets & packing stations.
 */
export function playNewOrderChime(options?: { force?: boolean }): void {
  if (!options?.force && !isOrderSoundEnabled()) return

  const nowMs = Date.now()
  // Prevent overlapping chimes when multiple orders arrive in a bulk sync
  if (!options?.force && nowMs - lastChimeAt < 2500) return
  lastChimeAt = nowMs

  const ctx = getAudioContext()
  if (!ctx) return

  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => {})
  }

  const start = ctx.currentTime + 0.02
  // Bright major arpeggio: C5, E5, G5, C6
  const notes = [
    { freq: 523.25, delay: 0.0, duration: 0.34, gain: 0.22 },
    { freq: 659.25, delay: 0.11, duration: 0.36, gain: 0.24 },
    { freq: 783.99, delay: 0.22, duration: 0.42, gain: 0.26 },
    { freq: 1046.5, delay: 0.34, duration: 0.65, gain: 0.22 },
  ]

  for (const note of notes) {
    const t0 = start + note.delay
    const tEnd = t0 + note.duration

    // Warm fundamental (sine) + crisp bell overtone (triangle an octave higher)
    const oscMain = ctx.createOscillator()
    const oscBell = ctx.createOscillator()
    const env = ctx.createGain()
    const bellGain = ctx.createGain()

    oscMain.type = "sine"
    oscMain.frequency.setValueAtTime(note.freq, t0)

    oscBell.type = "triangle"
    oscBell.frequency.setValueAtTime(note.freq * 2, t0)
    bellGain.gain.setValueAtTime(0.18, t0)

    env.gain.setValueAtTime(0.0001, t0)
    env.gain.linearRampToValueAtTime(note.gain, t0 + 0.015)
    env.gain.exponentialRampToValueAtTime(0.0001, tEnd)

    oscMain.connect(env)
    oscBell.connect(bellGain)
    bellGain.connect(env)
    env.connect(ctx.destination)

    oscMain.start(t0)
    oscBell.start(t0)
    oscMain.stop(tEnd + 0.02)
    oscBell.stop(tEnd + 0.02)
  }
}

/**
 * Plays a distinct, unmistakable two-pulse urgent warehouse alert (A5 → F5 × 2)
 * when an open order crosses the 4-hour urgency threshold.
 */
export function playUrgentOrderAlert(options?: { force?: boolean }): void {
  if (!options?.force && !isOrderSoundEnabled()) return

  const nowMs = Date.now()
  if (!options?.force && nowMs - lastUrgentAt < 10_000) return
  lastUrgentAt = nowMs

  const ctx = getAudioContext()
  if (!ctx) return

  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => {})
  }

  const start = ctx.currentTime + 0.02
  const pulses = [
    { freq: 880, delay: 0.0, duration: 0.22 },
    { freq: 698.46, delay: 0.24, duration: 0.24 },
    { freq: 880, delay: 0.56, duration: 0.22 },
    { freq: 698.46, delay: 0.8, duration: 0.34 },
  ]

  for (const pulse of pulses) {
    const t0 = start + pulse.delay
    const tEnd = t0 + pulse.duration
    const osc = ctx.createOscillator()
    const env = ctx.createGain()

    osc.type = "triangle"
    osc.frequency.setValueAtTime(pulse.freq, t0)

    env.gain.setValueAtTime(0.0001, t0)
    env.gain.linearRampToValueAtTime(0.28, t0 + 0.015)
    env.gain.exponentialRampToValueAtTime(0.0001, tEnd)

    osc.connect(env)
    env.connect(ctx.destination)
    osc.start(t0)
    osc.stop(tEnd + 0.02)
  }
}
