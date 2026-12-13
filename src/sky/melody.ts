import waltzUrl from '../content/Waltz_no-2.mp3'

/** Quiet under the night. Gain, because phones ignore element volume. */
const SOFT = 0.18
const FADE_SECONDS = 0.08
const QUIET_AFTER_MS = FADE_SECONDS * 6 * 1000

/** Waltz No. 2 for the birthday night. The switch starts on; a browser may hold the sound until a tap. */
export function createMelody() {
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  let waltz: HTMLAudioElement | null = null
  let routed = false
  let quietTimer = 0
  let attempt = 0
  let playing = false
  let wanted = false
  let armed = false

  function clip() {
    if (waltz) return waltz
    waltz = new Audio(waltzUrl)
    waltz.loop = true
    waltz.preload = 'auto'
    waltz.volume = SOFT
    return waltz
  }

  function context() {
    if (ctx && master) return ctx
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const audio = new AudioCtx()
    const gain = audio.createGain()
    gain.gain.value = SOFT
    ctx = audio
    master = gain
    return audio
  }

  /** A suspended context would swallow the element, so the waltz stays on the speakers until the context is running. */
  function route(audio: AudioContext) {
    if (routed || !waltz || !master || audio.state !== 'running') return
    audio.createMediaElementSource(waltz).connect(master)
    master.connect(audio.destination)
    waltz.volume = 1
    routed = true
  }

  function disarm() {
    if (!armed) return
    armed = false
    window.removeEventListener('pointerdown', resumeFromGesture)
    window.removeEventListener('keydown', resumeFromGesture)
  }

  function resumeFromGesture(event: Event) {
    const target = event.target
    if (target instanceof Element && target.closest('.sky-sound')) return
    disarm()
    void start()
  }

  function arm() {
    if (armed || playing || !wanted) return
    armed = true
    window.addEventListener('pointerdown', resumeFromGesture)
    window.addEventListener('keydown', resumeFromGesture)
  }

  async function start() {
    const token = ++attempt
    wanted = true
    const audio = context()
    const media = clip()
    window.clearTimeout(quietTimer)
    if (!routed) media.volume = SOFT
    master?.gain.cancelScheduledValues(audio.currentTime)
    master?.gain.setValueAtTime(SOFT, audio.currentTime)
    // play() has to be called in this turn, before the first await, or a tap no longer counts.
    const resumed = audio.resume()
    const started = media.play()
    try {
      await Promise.all([resumed, started])
    } catch {
      if (token !== attempt) return
      arm()
      return
    }
    if (token !== attempt) return
    if (audio.state === 'running') route(audio)
    playing = !media.paused
    if (playing) disarm()
    else arm()
  }

  function stop() {
    attempt += 1
    wanted = false
    playing = false
    disarm()
    window.clearTimeout(quietTimer)
    const media = waltz
    if (!media) return
    if (routed && ctx && master) {
      master.gain.cancelScheduledValues(ctx.currentTime)
      master.gain.setTargetAtTime(0.0001, ctx.currentTime, FADE_SECONDS)
      quietTimer = window.setTimeout(() => {
        if (!wanted) media.pause()
      }, QUIET_AFTER_MS)
      return
    }
    const from = media.volume
    const started = performance.now()
    const fade = () => {
      if (wanted) return
      const along = Math.min(1, (performance.now() - started) / QUIET_AFTER_MS)
      media.volume = from * (1 - along)
      if (along < 1) {
        requestAnimationFrame(fade)
        return
      }
      media.pause()
      media.volume = SOFT
    }
    fade()
  }

  return {
    start,
    stop,
    /** Samples are actually coming out. */
    on: () => playing && !!waltz && !waltz.paused,
    /** The birthday switch. On until someone turns it off. */
    wanted: () => wanted,
  }
}
