type Point = { x: number; y: number }
type Rgb = [number, number, number]
type Rect = [number, number, number, number]

/** Lanterns alone, then the shells, then the star letters. */
export const BIRTHDAY_FIREWORKS_AT = 6
export const BIRTHDAY_STARS_AT = 11

export type CelebrationScene = {
  celebrating: boolean
  /** Shells wait until the lanterns have had time to leave the ground. */
  fireworks: boolean
  now: number
  /** 0 in daylight, 1 when the sky is dark enough for the lights to read. */
  darkness: number
  width: number
  height: number
  viewAz: number
  viewAlt: number
  skyline: (az: number) => number
  project: (az: number, alt: number) => Point | null
}

type Lantern = {
  az: number
  alt: number
  rise: number
  drift: number
  sway: number
  /** 0.7–1.35, so a few lanterns read as closer. */
  scale: number
}

type Spark = {
  az: number
  alt: number
  vaz: number
  valt: number
  age: number
  life: number
  trail: { az: number; alt: number }[]
}

type Shell = {
  az: number
  alt: number
  goal: number
  color: Rgb
  sparks: Spark[]
  burst: boolean
  trail: { az: number; alt: number }[]
}

const LANTERNS = 5
const MAX_SHELLS = 2
const SPARKS = 32
const TRAIL = 7
const LAUNCH_GAP_MS = 2200
const BURST_COLORS: Rgb[] = [
  [255, 228, 186],
  [255, 244, 220],
  [210, 224, 255],
]

const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')

function wrapAz(az: number) {
  return ((az % 360) + 360) % 360
}

function lantern(az: number, alt: number): Lantern {
  return {
    az,
    alt,
    rise: 2.6 + Math.random() * 1.6,
    drift: (Math.random() - 0.5) * 0.9,
    sway: Math.random() * Math.PI * 2,
    scale: 0.72 + Math.random() * 0.45,
  }
}

function burstColor(): Rgb {
  return BURST_COLORS[Math.floor(Math.random() * BURST_COLORS.length)]
}

/** Birthday lights drawn in the real sky: lanterns off the ridges, shells above them. */
export function createCelebration() {
  let lanterns: Lantern[] = []
  let shells: Shell[] = []
  let nextLaunch = 0
  let last = 0
  let reduceMotion = motionQuery.matches
  motionQuery.addEventListener('change', () => {
    reduceMotion = motionQuery.matches
  })

  function seed(skyline: (az: number) => number) {
    lanterns = Array.from({ length: LANTERNS }, (_, i) => {
      const az = (i / LANTERNS) * 360 + Math.random() * 6
      return lantern(az, skyline(az) + Math.random() * 46)
    })
    shells = []
    nextLaunch = 0
    last = 0
  }

  function launch(now: number, skyline: (az: number) => number, viewAz: number) {
    if (shells.length >= MAX_SHELLS) return
    const az = wrapAz(viewAz + (Math.random() - 0.5) * 70)
    const floor = skyline(az)
    shells.push({
      az,
      alt: floor + 1,
      goal: 28 + Math.random() * 32,
      color: burstColor(),
      sparks: [],
      burst: false,
      trail: [],
    })
    nextLaunch = now + LAUNCH_GAP_MS * (0.75 + Math.random() * 0.7)
  }

  function ignite(shell: Shell) {
    shell.burst = true
    shell.trail = []
    const ring = SPARKS - 8
    shell.sparks = Array.from({ length: SPARKS }, (_, i) => {
      const outer = i < ring
      const angle = outer ? (i / ring) * Math.PI * 2 + (Math.random() - 0.5) * 0.08 : Math.random() * Math.PI * 2
      const speed = outer ? 7.5 + Math.random() * 2.2 : 2.4 + Math.random() * 2.4
      return {
        az: shell.az,
        alt: shell.alt,
        vaz: Math.cos(angle) * speed,
        valt: Math.sin(angle) * speed,
        age: 0,
        life: 1.45 + Math.random() * 0.35,
        trail: [],
      }
    })
  }

  function step(dt: number, now: number, skyline: (az: number) => number, viewAz: number, fireworks: boolean) {
    for (const each of lanterns) {
      each.alt += each.rise * dt
      each.az = wrapAz(each.az + each.drift * dt)
      each.sway += dt * 1.7
      if (each.alt > 78) {
        const az = Math.random() * 360
        const fresh = lantern(az, skyline(az))
        each.az = fresh.az
        each.alt = fresh.alt
        each.rise = fresh.rise
        each.drift = fresh.drift
        each.sway = fresh.sway
        each.scale = fresh.scale
      }
    }

    if (fireworks && now >= nextLaunch) launch(now, skyline, viewAz)
    for (const shell of shells) {
      if (!shell.burst) {
        shell.trail.push({ az: shell.az, alt: shell.alt })
        if (shell.trail.length > TRAIL) shell.trail.shift()
        shell.alt += 22 * dt
        if (shell.alt >= shell.goal) ignite(shell)
        continue
      }
      for (const spark of shell.sparks) {
        spark.trail.push({ az: spark.az, alt: spark.alt })
        if (spark.trail.length > TRAIL) spark.trail.shift()
        spark.age += dt
        spark.az = wrapAz(spark.az + spark.vaz * dt)
        spark.alt += spark.valt * dt
        spark.vaz *= 0.992
        spark.valt = spark.valt * 0.992 - 6.5 * dt
      }
      shell.sparks = shell.sparks.filter((spark) => spark.age < spark.life && spark.alt > -5)
    }
    shells = shells.filter((shell) => !shell.burst || shell.sparks.length > 0)
  }

  function glow(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, color: Rgb, alpha: number) {
    const [r, g, b] = color
    const paint = ctx.createRadialGradient(x, y, 0, x, y, radius)
    paint.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha})`)
    paint.addColorStop(0.35, `rgba(${r}, ${g}, ${b}, ${alpha * 0.45})`)
    paint.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`)
    ctx.fillStyle = paint
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, Math.PI * 2)
    ctx.fill()
  }

  function paintLantern(ctx: CanvasRenderingContext2D, scene: CelebrationScene, paper: Lantern, alpha: number) {
    const swayAz = paper.az + Math.sin(paper.sway) * 0.22
    const at = scene.project(swayAz, paper.alt)
    if (!at) return
    const fade = Math.min(1, paper.alt / 9) * (1 - Math.min(1, Math.max(0, (paper.alt - 68) / 8)))
    const flicker = 0.9 + 0.1 * Math.sin(paper.sway * 2.4)
    const scale = paper.scale * Math.max(0.75, scene.height / 1100)
    const light = alpha * fade * flicker
    if (light < 0.04) return

    ctx.save()
    ctx.translate(at.x, at.y)
    ctx.scale(scale, scale * 1.45)
    ctx.globalCompositeOperation = 'lighter'

    const halo = ctx.createRadialGradient(0, 2, 0, 0, 2, 14)
    halo.addColorStop(0, `rgba(255, 214, 160, ${0.5 * light})`)
    halo.addColorStop(1, 'rgba(255, 160, 70, 0)')
    ctx.fillStyle = halo
    ctx.beginPath()
    ctx.arc(0, 2, 14, 0, Math.PI * 2)
    ctx.fill()

    ctx.fillStyle = `rgba(255, 248, 232, ${0.9 * light})`
    ctx.beginPath()
    ctx.arc(0, -1, 1.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }

  function paintShell(ctx: CanvasRenderingContext2D, scene: CelebrationScene, shell: Shell, alpha: number) {
    const [r, g, b] = shell.color
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 1.15
    if (!shell.burst) {
      const points = shell.trail.flatMap((step) => {
        const at = scene.project(step.az, step.alt)
        return at ? [at] : []
      })
      const head = scene.project(shell.az, shell.alt)
      if (head) points.push(head)
      for (let i = 1; i < points.length; i++) {
        const along = i / (points.length - 1)
        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha * along * 0.45})`
        ctx.beginPath()
        ctx.moveTo(points[i - 1].x, points[i - 1].y)
        ctx.lineTo(points[i].x, points[i].y)
        ctx.stroke()
      }
      if (head) glow(ctx, head.x, head.y, 3, shell.color, alpha * 0.4)
      return
    }
    const flash = shell.sparks[0] ? 1 - shell.sparks[0].age / 0.22 : 0
    if (flash > 0) {
      const at = scene.project(shell.az, shell.alt)
      if (at) glow(ctx, at.x, at.y, 8, shell.color, alpha * 0.28 * flash)
    }
    for (const spark of shell.sparks) {
      const points = spark.trail.flatMap((step) => {
        const at = scene.project(step.az, step.alt)
        return at ? [at] : []
      })
      const head = scene.project(spark.az, spark.alt)
      if (head) points.push(head)
      if (points.length < 2) continue
      const life = 1 - spark.age / spark.life
      for (let i = 1; i < points.length; i++) {
        const along = i / (points.length - 1)
        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${alpha * life * along * 0.5})`
        ctx.beginPath()
        ctx.moveTo(points[i - 1].x, points[i - 1].y)
        ctx.lineTo(points[i].x, points[i].y)
        ctx.stroke()
      }
    }
  }

  return {
    restart() {
      lanterns = []
      shells = []
      last = 0
      nextLaunch = 0
    },
    draw(ctx: CanvasRenderingContext2D, scene: CelebrationScene): Rect[] {
      if (!scene.celebrating) {
        lanterns = []
        shells = []
        last = 0
        return []
      }
      if (lanterns.length === 0) seed(scene.skyline)
      const dt = last === 0 ? 0 : Math.min(0.05, (scene.now - last) / 1000)
      last = scene.now
      if (!reduceMotion) step(dt, scene.now, scene.skyline, scene.viewAz, scene.fireworks)

      const alpha = Math.min(1, Math.max(0, scene.darkness))
      if (alpha < 0.08) return []
      if (reduceMotion) return []
      ctx.save()
      for (const shell of shells) paintShell(ctx, scene, shell, alpha)
      for (const paper of lanterns) paintLantern(ctx, scene, paper, alpha)
      ctx.restore()
      return []
    },
  }
}
