import { Fragment, useEffect, useRef, useState } from 'react'
import { loadSkyData } from './data'
import {
  canFollowDevice,
  DeviceAttitude,
  httpsUrlForSensors,
  keepScreenOn,
  type AttitudeStart,
} from './deviceAttitude'
import { HOLD_UP_ICON, LAYER_ICONS } from './icons'
import { OBSERVER } from './observer'
import { poyaOn } from './poya'
import { getBirthdayState } from '../countdown'
import {
  SkyEngine,
  type Dedication,
  type LayerKey,
  type LayerState,
  type SkyInfo,
} from './SkyEngine'
import { compassPoint, heightInSky, type Selection } from './skyFacts'
import {
  formatLocalDate,
  formatLocalTime,
  localDateValue,
  localHours,
  withLocalDate,
  withLocalHours,
  type TimePreset,
} from './time'
import './sky.css'

/** The sky opens on the explore screen, with these layers already on. */
const DEFAULT_LAYERS: LayerState = {
  name: true,
  constellations: false,
  art: false,
  azimuthal: false,
  equatorial: false,
  atmosphere: true,
  landscape: true,
  milkyway: true,
  labels: false,
}

const LAYER_LABELS: [LayerKey, string][] = [
  ['name', 'Name'],
  ['constellations', 'Constellations'],
  ['art', 'Constellation Art'],
  ['azimuthal', 'Azimuthal Grid'],
  ['equatorial', 'Equatorial Grid'],
  ['atmosphere', 'Atmosphere'],
  ['landscape', 'Landscape'],
  ['milkyway', 'Milky Way'],
  ['labels', 'Star Names'],
]

type Preset = TimePreset | 'now'

const PRESETS: [Preset, string][] = [
  ['dawn', 'Dawn'],
  ['morning', 'Morning'],
  ['night', 'Night'],
  ['now', 'Now'],
]

const SPEEDS: [number, string][] = [
  [1, '1×'],
  [60, '1 min/s'],
  [600, '10 min/s'],
  [3600, '1 h/s'],
]

const PRESET_VIEWS: Record<Preset, [number, number] | null> = {
  dawn: null,
  morning: null,
  night: [196, 38],
  poya: null,
  now: null,
}

/** Vertical field of view; portrait screens need more to show a useful width. */
const defaultFov = () => (window.innerWidth / window.innerHeight < 0.9 ? 125 : 100)

function pointingProblem(kind: Exclude<AttitudeStart, 'ready'>) {
  switch (kind) {
    case 'denied':
      return 'Motion access was declined. On iPhone: Settings → Safari → Motion & Orientation Access.'
    case 'insecure':
      return `Open ${httpsUrlForSensors() ?? 'https://this-page/'} — phones only share the compass over https. Accept the certificate warning once.`
    case 'unavailable':
      return 'The compass didn’t lock on. Tilt the phone in a figure-8 and try again.'
  }
}

/** Turns to the Poya moon, framed tighter than the open sky. It waits a frame for the Moon at the new time. */
const presentPoya = (engine: SkyEngine) => requestAnimationFrame(() => engine.presentPoya(defaultFov() / 2))

/** `?date=yyyy-mm-dd` opens the sky on that day instead of today, to preview a Poya day. */
function openingDate() {
  const date = new URLSearchParams(window.location.search).get('date')
  return date ? withLocalDate(new Date(), date) : new Date()
}

/** Tonight's sky. On her birthday the controls stay back until the letters are written. */
function showMainSky(engine: SkyEngine): { preset: Preset; presenting: boolean } {
  const [az, alt] = PRESET_VIEWS.night!
  const day = openingDate()
  const preset = poyaOn(day) ? 'poya' : 'night'
  engine.setTime(day)
  const when = engine.applyPreset(preset)
  engine.setSpeed(1)
  const presenting = preset !== 'poya' && getBirthdayState(when).kind === 'birthday'
  engine.setExploring(!presenting)
  if (presenting) engine.beginBirthdayNight(az, defaultFov())
  else {
    engine.lookAt(az, alt, defaultFov())
    if (preset === 'poya') presentPoya(engine)
  }
  return { preset, presenting }
}

function SelectionCard({ selection, engine }: { selection: Selection; engine: SkyEngine }) {
  const { name, kind, constellation, about, facts } = selection
  return (
    <aside className="sky-selection" aria-live="polite">
      <button className="sky-selection__close" onClick={() => engine.select(null)} aria-label="Close">
        ×
      </button>
      <h2>{name}</h2>
      <p className="sky-selection__kind">
        {kind}
        {constellation && (
          <>
            {' in '}
            <button className="sky-selection__link" onClick={() => engine.select(constellation.target)}>
              {constellation.name}
            </button>
          </>
        )}
      </p>
      <div className="sky-selection__body">
        <dl>
          {facts.map(({ label, value, target }) => (
            <Fragment key={label}>
              <dt>{label}</dt>
              <dd>
                {target ? (
                  <button className="sky-selection__link" onClick={() => engine.select(target)}>
                    {value}
                  </button>
                ) : (
                  value
                )}
              </dd>
            </Fragment>
          ))}
        </dl>
        {about.map((paragraph) => (
          <p key={paragraph} className="sky-selection__about">
            {paragraph}
          </p>
        ))}
      </div>
      <button className="sky-back sky-selection__closer" onClick={() => engine.lookCloser()}>
        Look closer
      </button>
    </aside>
  )
}

type SkyViewerProps = {
  /** Must be referentially stable; it is read once when the sky loads. */
  dedication: Dedication
}

export function SkyViewer({ dedication }: SkyViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [engine, setEngine] = useState<SkyEngine | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [info, setInfo] = useState<SkyInfo | null>(null)
  const [layers, setLayers] = useState<LayerState>(DEFAULT_LAYERS)
  const [preset, setPreset] = useState<Preset | null>('night')
  const [exploring, setExploring] = useState(true)
  const [curtain, setCurtain] = useState(false)
  const [showCredits, setShowCredits] = useState(false)
  const [canPoint] = useState(() => canFollowDevice())
  const [pointing, setPointing] = useState<'off' | 'starting' | 'on'>('off')
  const [notice, setNotice] = useState<string | null>(null)
  const heldUp = pointing !== 'off'
  const phone = useRef<{ attitude: DeviceAttitude; release: () => void } | null>(null)

  function releasePhone() {
    phone.current?.attitude.stop()
    phone.current?.release()
    phone.current = null
  }

  useEffect(() => {
    let created: SkyEngine | null = null
    let cancelled = false
    loadSkyData()
      .then((data) => {
        if (cancelled || !containerRef.current) return
        created = new SkyEngine(containerRef.current, data)
        created.onInfo = setInfo
        created.setLayers(DEFAULT_LAYERS)
        created.setDedication(dedication)
        const opened = showMainSky(created)
        setPreset(opened.preset)
        setExploring(!opened.presenting)
        setEngine(created)
        setStatus('ready')
      })
      .catch((error) => {
        console.error(error)
        if (!cancelled) setStatus('error')
      })
    return () => {
      cancelled = true
      releasePhone()
      created?.dispose()
      setEngine(null)
    }
  }, [dedication])

  useEffect(() => {
    engine?.setLayers(layers)
  }, [engine, layers])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 5000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const time = info?.time ?? new Date()
  const poya = poyaOn(time)
  const presets: [Preset, string][] = poya ? [...PRESETS, ['poya', `${poya.name} Poya`]] : PRESETS
  const viewWhere = info
    ? `${compassPoint(info.az)}, ${info.alt < 0 ? 'below the horizon' : heightInSky(info.alt)}`
    : 'Finding north…'

  function choosePreset(next: Preset) {
    if (!engine) return
    engine.applyPreset(next)
    const view = PRESET_VIEWS[next]
    if (view) engine.lookAt(...view, defaultFov())
    else if (next === 'poya') presentPoya(engine)
    else if (next !== 'now') requestAnimationFrame(() => engine.lookAtSky(defaultFov() + 10))
    setPreset(next)
  }

  function toggleLayer(key: LayerKey) {
    setLayers((current) => ({ ...current, [key]: !current[key] }))
  }

  /** The sky follows the phone, at the real time. */
  async function holdUpToSky() {
    if (!engine || pointing !== 'off') return
    const attitude = new DeviceAttitude()
    // iOS only shows the motion prompt, and grants the wake lock, during the tap itself.
    const started = attitude.start()
    const release = keepScreenOn()
    setNotice(null)
    setPointing('starting')
    const result = await started
    if (result !== 'ready') {
      release()
      setPointing('off')
      setNotice(pointingProblem(result))
      return
    }
    phone.current = { attitude, release }
    engine.setExploring(false)
    setExploring(false)
    setShowCredits(false)
    setPreset('now')
    setCurtain(true)
    window.setTimeout(() => {
      engine.followDevice(attitude, Math.min(defaultFov(), 100))
      setPointing('on')
      setCurtain(false)
    }, 380)
  }

  function putPhoneDown() {
    if (!engine) return
    setCurtain(true)
    window.setTimeout(() => {
      releasePhone()
      engine.stopFollowingDevice()
      setPointing('off')
      setShowCredits(false)
      const opened = showMainSky(engine)
      setPreset(opened.preset)
      setExploring(!opened.presenting)
      setCurtain(false)
    }, 380)
  }

  function startExploring() {
    if (!engine) return
    engine.setExploring(true)
    setExploring(true)
  }

  const festive = info ? getBirthdayState(info.time).kind === 'birthday' : false
  const presenting = festive && !exploring

  return (
    <div className={['sky-viewer', festive ? 'is-birthday' : '', presenting ? 'is-presenting' : ''].filter(Boolean).join(' ')}>
      <div ref={containerRef} className="sky-stage" />
      <div className={curtain ? 'sky-curtain is-down' : 'sky-curtain'} aria-hidden="true" />

      {status !== 'ready' && (
        <div className="sky-loading" role="status">
          {status === 'loading' ? 'Loading the sky over Kamand…' : 'The sky data could not be loaded.'}
        </div>
      )}

      {festive && (
        <button
          type="button"
          className={info?.melodyOn ? 'sky-sound is-on' : 'sky-sound'}
          onClick={() => engine?.toggleMelody()}
          aria-pressed={info?.melodyOn ?? false}
        >
          {info?.melodyOn ? 'Melody on' : 'Play melody'}
        </button>
      )}

      {!presenting && (
      <header className="sky-location" aria-label="Observer location">
        <span className="sky-location__pin" aria-hidden="true" />
        <div>
          <strong>{OBSERVER.name}</strong>
          <span>
            {OBSERVER.place} · {OBSERVER.latitude.toFixed(2)}°N {OBSERVER.longitude.toFixed(2)}°E
          </span>
        </div>
      </header>
      )}

      {status === 'ready' && exploring && !heldUp && canPoint && (
        <div className="sky-top-left">
          <button className="sky-back sky-hold-mini" onClick={holdUpToSky}>
            {HOLD_UP_ICON}
            Hold the phone up
          </button>
        </div>
      )}

      {heldUp && (
        <div className="sky-pointing" aria-live="polite">
          <p className="sky-pointing__headline">The sky is following your phone.</p>
          <p className="sky-pointing__where">{viewWhere}</p>
          <button onClick={putPhoneDown}>Put the phone down</button>
        </div>
      )}

      {notice && (
        <div className="sky-notice" role="status">
          {notice}
        </div>
      )}

      {info?.selection && engine && !heldUp && <SelectionCard selection={info.selection} engine={engine} />}

      {presenting && info?.birthdayCard && (
        <div className="sky-intro">
          <div className="sky-intro__row">
            <span className="sky-intro__hint">Drag to look around</span>
            <button className="sky-intro__explore" onClick={startExploring}>
              Explore the sky
            </button>
          </div>
        </div>
      )}

      {status === 'ready' && exploring && !heldUp && (
        <footer className="sky-dock">
          <div className="sky-zoom">
            <button onClick={() => engine?.zoom(0.8)} aria-label="Zoom in">
              +
            </button>
            <button onClick={() => engine?.zoom(1.25)} aria-label="Zoom out">
              −
            </button>
            {info && (
              <span className="sky-zoom__readout">
                FOV {info.fov.toFixed(info.fov < 10 ? 1 : 0)}° · Az {info.az.toFixed(0)}° · Alt {info.alt.toFixed(0)}°
              </span>
            )}
          </div>

          <nav className="sky-toolbar" aria-label="Sky layers">
            {LAYER_LABELS.filter(([key]) => key !== 'name').map(([key, label]) => (
              <button
                key={key}
                className={layers[key] ? 'is-on' : ''}
                aria-pressed={layers[key]}
                onClick={() => toggleLayer(key)}
                title={label}
              >
                {LAYER_ICONS[key]}
                <span>{label}</span>
              </button>
            ))}
          </nav>

          <section className="sky-time" aria-label="Time">
            <div className="sky-time__now">
              <strong>{formatLocalTime(time)}</strong>
              <span>{formatLocalDate(time)}</span>
            </div>
            <div className="sky-time__presets" role="group" aria-label="Time presets">
              {presets.map(([key, label]) => (
                <button key={key} className={preset === key ? 'is-on' : ''} onClick={() => choosePreset(key)}>
                  {label}
                </button>
              ))}
            </div>
            <input
              className="sky-time__slider"
              type="range"
              min={0}
              max={24}
              step={1 / 60}
              value={localHours(time)}
              aria-label="Time of day"
              onChange={(e) => {
                engine?.setTime(withLocalHours(time, Number(e.target.value)))
                setPreset(null)
              }}
            />
            <div className="sky-time__row">
              <input
                type="date"
                value={localDateValue(time)}
                aria-label="Date"
                onChange={(e) => {
                  engine?.setTime(withLocalDate(time, e.target.value))
                  setPreset(null)
                }}
              />
              <div className="sky-time__speeds" role="group" aria-label="Time speed">
                <button
                  className={info?.speed === 0 ? 'is-on' : ''}
                  onClick={() => engine?.setSpeed(0)}
                  aria-label="Pause time"
                >
                  ❚❚
                </button>
                {SPEEDS.map(([speed, label]) => (
                  <button key={speed} className={info?.speed === speed ? 'is-on' : ''} onClick={() => engine?.setSpeed(speed)}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </section>
        </footer>
      )}

      {!heldUp && !presenting && (
        <button className="sky-credits-toggle" onClick={() => setShowCredits((v) => !v)} aria-expanded={showCredits}>
          Data credits
        </button>
      )}
      {showCredits && !heldUp && !presenting && (
        <div className="sky-credits" role="dialog" aria-label="Data credits">
          <p>
            Stars: <a href="https://codeberg.org/astronexus/hyg">HYG Database v4.4</a> (CC BY-SA 4.0). Constellation
            lines, names and stories: <a href="https://github.com/Stellarium/stellarium">Stellarium</a> (CC BY-SA 4.0).
            Constellation art: <a href="https://johanmeuris.eu/work/stellarium-constellation-art/">Johan Meuris</a>{' '}
            (Free Art License). Milky Way: <a href="https://svs.gsfc.nasa.gov/4851">NASA/Goddard SVS Deep Star Maps 2020</a>,
            Gaia DR2 ESA/Gaia/DPAC. Moon: Gregory H. Revera (CC BY-SA 3.0). Terrain around IIT Mandi:{' '}
            <a href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</a> (SRTM). Ephemerides:{' '}
            <a href="https://github.com/cosinekitty/astronomy">Astronomy Engine</a>.
          </p>
        </div>
      )}
    </div>
  )
}
