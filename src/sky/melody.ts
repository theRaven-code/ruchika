import waltzUrl from '../content/Waltz_no-2.mp3'

/** Quiet under the night. Gain, because phones ignore element volume. */
const SOFT = 0.18
const FADE_SECONDS = 0.08
const QUIET_AFTER_MS = FADE_SECONDS * 6 * 1000

/** Waltz No. 2, looping for the birthday night. Browsers may hold it until a tap. */
export function createMelody() {
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  let waltz: HTMLAudioElement | null = null
  let quietTimer = 0
  let attempt = 0
  let playing = false
  let armed = false

  function ensure() {
    if (ctx && master && waltz) return { ctx, master, waltz }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    const audio = new AudioCtx()
    const clip = new Audio(waltzUrl)
    clip.loop = true
    clip.preload = 'auto'
    const gain = audio.createGain()
    gain.gain.value = SOFT
    audio.createMediaElementSource(clip).connect(gain)
    gain.connect(audio.destination)
    ctx = audio
    master = gain
    waltz = clip
    return { ctx: audio, master: gain, waltz: clip }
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
    if (armed || playing) return
    armed = true
    window.addEventListener('pointerdown', resumeFromGesture)
    window.addEventListener('keydown', resumeFromGesture)
  }

  async function start() {
    const token = ++attempt
    const { ctx: audio, master: gain, waltz: clip } = ensure()
    window.clearTimeout(quietTimer)
    if (audio.state === 'suspended') {
      try {
        await audio.resume()
      } catch {
        if (token !== attempt) return
        arm()
        return
      }
    }
    if (token !== attempt) return
    if (audio.state !== 'running') {
      arm()
      return
    }
    gain.gain.cancelScheduledValues(audio.currentTime)
    gain.gain.setValueAtTime(SOFT, audio.currentTime)
    try {
      await clip.play()
    } catch {
      // Autoplay, or a pause that lands while play() is settling. A tap starts it.
      if (token !== attempt) return
      arm()
      return
    }
    if (token !== attempt) return
    disarm()
    playing = true
  }

  function stop() {
    attempt += 1
    playing = false
    disarm()
    window.clearTimeout(quietTimer)
    if (!ctx || !master || !waltz) return
    const audio = ctx
    const gain = master
    const clip = waltz
    gain.gain.cancelScheduledValues(audio.currentTime)
    gain.gain.setTargetAtTime(0.0001, audio.currentTime, FADE_SECONDS)
    quietTimer = window.setTimeout(() => {
      if (!playing) clip.pause()
    }, QUIET_AFTER_MS)
  }

  return {
    start,
    stop,
    on: () => playing && ctx?.state === 'running' && waltz !== null && !waltz.paused,
  }
}
