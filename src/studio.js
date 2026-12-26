// Procedural studio and sphere textures. No imagery or web fonts are fetched.
function canvas(w, h) {
  const el = document.createElement('canvas')
  el.width = w
  el.height = h
  return el.getContext('2d')
}
const clamp = (v) => Math.min(1, Math.max(0, v))
function random() {
  let n = 15419
  return () => (n = (Math.imul(1664525, n) + 1013904223) >>> 0) / 4294967296
}
function gradient(c, y, end, a, b) {
  const g = c.createLinearGradient(0, y, 0, end)
  g.addColorStop(0, a)
  g.addColorStop(1, b)
  return g
}
function glow(c, x, y, w, h, color) {
  c.save()
  c.translate(x, y)
  c.scale(w, h)
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1)
  g.addColorStop(0, color)
  g.addColorStop(1, 'transparent')
  c.fillStyle = g
  c.fillRect(-1, -1, 2, 2)
  c.restore()
}
function studio() {
  const c = canvas(1800, 1013),
    rand = random()
  c.scale(1.5, 1.5)
  function box(x, y, w, h, color) {
    c.fillStyle = color
    c.fillRect(x, y, w, h)
  }
  box(0, 0, 1200, 675, gradient(c, 0, 540, '#182537', '#0a1422'))
  // Powder-coated wall panels, inset windows and diffused skylight.
  for (let i = -1; i < 11; i++) {
    const x = 119 * i + 49
    box(x - 3, 0, 3, 511, '#080f19')
    box(x, 0, 1, 511, '#5f738332')
    for (let y = -28; y < 499; y += 92) {
      box(x, y, 115, 90, 'rgba(88,119,147,' + rand() * 0.05 + ')')
      box(x, y + 90, 116, 2, '#09111d66')
      box(x + 6, y + 5, 2, 2, '#8596a51c')
    }
    box(x - 1, 0, 5, 185, '#03091375')
    box(x + 4, 0, 105, 39, '#131e2e')
    for (let j = 0; j < 3; j++) box(x + 6 + 34 * j, -4, 31, 40, gradient(c, 0, 39, '#426079', '#1d3347'))
    box(x - 4, 39, 119, 5, '#0a1320')
    box(x - 4, 44, 119, 2, '#7e9db025')
  }
  for (const x of [98, 446, 794, 1142]) {
    box(x - 11, 0, 22, 503, '#0b1522')
    box(x - 11, 0, 4, 503, '#203143')
    box(x + 8, 0, 3, 503, '#223041')
    for (let j = 0; j < 10; j++) box(x - 3, 9 + j * 50, 6, 3, '#1c2d42')
    const g = c.createLinearGradient(x, 0, x - 130, 460)
    g.addColorStop(0, '#addfff15')
    g.addColorStop(1, '#9ec6e500')
    c.fillStyle = g
    c.beginPath()
    c.moveTo(x, 0)
    c.lineTo(x + 135, 0)
    c.lineTo(x - 10, 490)
    c.lineTo(x - 210, 490)
    c.fill()
    glow(c, x, 70, 240, 290, '#53819c28')
  }
  box(0, 330, 1200, 3, '#050d19')
  box(0, 333, 1200, 1, '#283c50')
  box(0, 354, 1200, 140, '#0a1523')
  for (let i = -1; i < 26; i++) {
    let x = i * 52 + 12
    box(x, 357, 49, 132, gradient(c, 355, 490, '#14273b', '#0d1928'))
    box(x + 1, 357, 47, 2, '#42506846')
    box(x, 359, 2, 128, '#68798a14')
    box(x + 47, 361, 2, 127, '#040c1888')
  }
  box(0, 491, 1200, 14, '#070f1a')
  box(0, 505, 1200, 170, gradient(c, 505, 675, '#5e5147', '#1d2028'))
  for (let i = 0; i < 30; i++) {
    const y = 505 + i * 1.8 + i * i * 0.16,
      dy = 1.8 + 0.32 * i
    box(0, y, 1200, dy, 'rgba(13,18,26,' + rand() * 0.28 + ')')
    box(0, y, 1200, 0.8, '#110e1469')
    for (let x = -300 + rand() * 220; x < 1200; x += 190 + rand() * 220) {
      box(x, y, 1, dy, '#100f1673')
      box(x, y, 185, dy, 'rgba(232,158,94,' + rand() * 0.07 + ')')
      for (let n = 0; n < 12; n++)
        box(x + rand() * 245, y + rand() * dy, 25 + rand() * 106, 0.6, '#e4b9810d')
    }
  }
  for (let x of [160, 560, 760, 1150]) {
    glow(c, x, 529, 188, 270, '#e2b6882b')
    glow(c, x, 515, 54, 130, '#ffd3a52c')
  }
  box(0, 505, 1200, 1.4, '#d9b18b77')
  box(0, 533, 1200, 2.2, '#e3d1ae65')
  box(0, 611, 1200, 5.5, '#dfc9ad53')
  c.lineWidth = 5
  c.strokeStyle = '#ffebce61'
  c.beginPath()
  c.ellipse(593, 651, 521, 102, 0, Math.PI, Math.PI * 2)
  c.stroke()
  for (const x of [110, 1090]) {
    c.beginPath()
    c.moveTo(x, 507)
    c.lineTo(600 + (x - 600) * 1.7, 670)
    c.lineWidth = 4
    c.stroke()
  }
  c.globalCompositeOperation = 'screen'
  glow(c, 497, 266, 690, 431, '#37607b26')
  glow(c, 20, 102, 588, 346, '#45839541')
  c.globalCompositeOperation = 'source-over'
  const vig = c.createRadialGradient(572, 320, 270, 600, 340, 711)
  vig.addColorStop(0, '#060c1511')
  vig.addColorStop(1, '#030711bd')
  box(0, 0, 1200, 675, vig)
  const img = c.getImageData(0, 0, 1800, 1013)
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rand() - 0.5) * 6
    for (let k = 0; k < 3; k++) img.data[i + k] += n
  }
  c.putImageData(img, 0, 0)
  return c.canvas
}
function sphere() {
  const c = canvas(256, 256),
    img = c.createImageData(256, 256),
    r = random()
  for (let j = 0; j < 256; j++)
    for (let i = 0; i < 256; i++) {
      const u = (i - 127.5) / 127,
        v = (j - 127.5) / 127,
        d = u * u + v * v
      if (d > 1) continue
      const z = Math.sqrt(1 - d),
        x = 0.97 * u - 0.243 * z,
        y = 0.97 * v + 0.243 * (0.243 * u + 0.97 * z),
        w = 0.97 * (0.243 * u + 0.97 * z) - 0.243 * v
      const seam = Math.min(Math.abs(x), Math.abs(y), Math.abs(Math.abs(x) - 0.71 + 0.44 * y * y))
      const groove = clamp((0.034 - seam) * 85)
      const grain =
        (Math.sin(x * 182) * Math.cos(y * 180) + Math.sin(w * 150)) * 0.026 + (r() - 0.5) * 0.11
      const l = 0.28 + 0.8 * clamp(0.52 - 0.37 * u - 0.58 * v + 0.23 * z) + grain
      const shine = clamp(-0.43 * u - 0.68 * v + 0.595 * z) ** 13 * 57
      const k = (j * 256 + i) * 4
      const rim = clamp((1 - z) ** 3) * 54
      const color = [246, 96, 19]
      for (let m = 0; m < 3; m++)
        img.data[k + m] =
          (color[m] * l + (m === 1 ? 1.3 : 1) * shine) * (1 - groove * 0.94) + groove * 10 + rim
      img.data[k + 3] = 255 * clamp((1 - d) * 80)
    }
  c.putImageData(img, 0, 0)
  return c.canvas
}
let room, ball
export function drawBall(c, x, y, r, angle, ghost = false) {
  ball ??= sphere()
  c.save()
  c.translate(x, y)
  c.rotate(angle)
  if (ghost) c.globalAlpha = 0.24
  c.drawImage(ball, -r, -r, 2 * r, 2 * r)
  c.restore()
}
export function paintDemo(c, run, t) {
  room ??= studio()
  c.drawImage(room, 0, 0, 1200, 675)
  const { x, y } = run.position(t),
    r = 34,
    ground = 575
  const k = clamp((ground - y - 34) / 420)
  glow(c, x, ground, 78 + 42 * k, 9 + k * 10, 'rgba(0,0,0,' + (0.86 - 0.45 * k) + ')')
  glow(c, x, ground + 24, 55, 73, 'rgba(250,111,37,' + (0.26 - 0.2 * k) + ')')
  const m = run.title
  if (m === 'pendulum' || m === 'spring') {
    c.lineWidth = 3
    c.strokeStyle = '#92a7ba'
    c.beginPath()
    c.moveTo(600, 82)
    if (m === 'spring') {
      for (let i = 0; i < 380; i++) {
        let f = i / 380
        c.lineTo(x + Math.sin(f * 22 * Math.PI) * 19, 82 + f * (y - 82) + 4 * Math.cos(f * 22 * Math.PI))
      }
    }
    c.lineTo(x, y)
    c.stroke()
    c.fillStyle = '#8899ae'
    c.fillRect(530, 65, 140, 12)
    c.fillStyle = '#1b2635'
    c.beginPath()
    c.arc(600, 82, 10, 0, 7)
    c.fill()
    c.stroke()
  }
  drawBall(c, x, y, r, t * 2.1 - 0.7)
  glow(c, x - 13, y - 18, 19, 11, '#fff1cb2c')
}
