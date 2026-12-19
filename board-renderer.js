/* ============================================================================
 * board-renderer.js — Tablero hexagonal en SVG con zoom/arrastre táctil
 * ----------------------------------------------------------------------------
 * · Carga las ilustraciones de /assets/ y, si falta alguna, dibuja un respaldo
 *   vectorial (colores + emojis) para que el juego siempre sea jugable.
 * · Pellizco para zoom, arrastre con un dedo, rueda del ratón, botones +/-.
 * ========================================================================== */
import { getGeo, EMOJI, colorHex, COLORES } from './game-rules.js';

const W = Math.sqrt(3);

/* ------------------------------------------------------------------- Assets */
const NOMBRES_ASSETS = [
  'hex_madera', 'hex_arcilla', 'hex_lana', 'hex_trigo', 'hex_mineral', 'hex_desierto', 'hex_mar',
  'res_madera', 'res_arcilla', 'res_lana', 'res_trigo', 'res_mineral',
  'ladron', 'puerto', 'poblado', 'ciudad', 'carretera',
  'poblado_rojo', 'poblado_azul', 'poblado_naranja', 'poblado_blanco',
  'carretera_rojo', 'carretera_azul', 'carretera_naranja', 'carretera_blanco',
  'ciudad_rojo', 'ciudad_azul', 'ciudad_naranja', 'ciudad_blanco',
  'card_caballero', 'card_victoria', 'card_carreteras', 'card_abundancia', 'card_monopolio',
];
export const assetsOk = {};
/** Subcarpeta de assets/ según el prefijo del nombre (la carpeta está organizada por tipo). */
function carpetaAsset(n) {
  if (n.startsWith('hex_')) return 'hex/';
  if (n.startsWith('card_')) return 'card/';
  if (n.startsWith('res_')) return 'resources/';
  if (/^(poblado|ciudad|carretera|puerto)/.test(n)) return 'piezas/';
  return ''; // ladron.png está en la raíz de assets/
}
export const urlAsset = (n) => new URL(`assets/${carpetaAsset(n)}${n}.png`, import.meta.url).href; // relativo a este módulo

/** Precarga las imágenes; llama a onCambio (con debounce) cuando alguna existe. */
export function precargarAssets(onCambio) {
  let t = null;
  NOMBRES_ASSETS.forEach((n) => {
    const im = new Image();
    im.onload = () => { assetsOk[n] = true; clearTimeout(t); t = setTimeout(() => onCambio && onCambio(), 60); };
    im.onerror = () => { assetsOk[n] = false; };
    im.src = urlAsset(n);
  });
}

const FONDO = { madera: '#2f6b34', arcilla: '#c4622d', lana: '#9fd36a', trigo: '#ecca4c', mineral: '#7d8590', desierto: '#e3cf9a', mar: '#2b6e9e' };
const GLIFO = { madera: '🌲', arcilla: '🧱', lana: '🐑', trigo: '🌾', mineral: '⛰️', desierto: '🏜️' };

/** HTML de un icono de recurso con respaldo en emoji. */
export function iconoRecurso(r, px = 28) {
  if (assetsOk['res_' + r]) return `<img class="ico" src="${urlAsset('res_' + r)}" width="${px}" height="${px}" alt="${r}">`;
  return `<span class="ico emo" style="font-size:${Math.round(px * 0.8)}px;width:${px}px;height:${px}px">${EMOJI[r]}</span>`;
}

/* ----------------------------------------------------------------- Utilidades */
const f = (n) => Math.round(n * 1000) / 1000;
function hexPuntos(cx, cy, r = 1) {
  const p = [];
  for (let k = 0; k < 6; k++) { const a = ((60 * k - 30) * Math.PI) / 180; p.push(`${f(cx + r * Math.cos(a))},${f(cy + r * Math.sin(a))}`); }
  return p.join(' ');
}
const ANILLO_MAR = (() => {
  const l = [];
  for (let r = -3; r <= 3; r++) for (let q = -3; q <= 3; q++) {
    if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) === 3) l.push({ x: W * (q + r / 2), y: 1.5 * r });
  }
  return l;
})();

/* ---------------------------------------------------------------- Dibujo SVG */
function dibujarMar() {
  let h = '';
  for (const m of ANILLO_MAR) {
    h += `<polygon points="${hexPuntos(m.x, m.y)}" fill="${FONDO.mar}" stroke="#235a82" stroke-width=".03"/>`;
    if (assetsOk.hex_mar) h += `<image href="${urlAsset('hex_mar')}" x="${f(m.x - W / 2)}" y="${f(m.y - 1)}" width="${f(W)}" height="2"/>`;
  }
  return h;
}

function dibujarHex(hx, tipo) {
  let h = `<polygon points="${hexPuntos(hx.x, hx.y)}" fill="${FONDO[tipo]}" stroke="#5a4326" stroke-width=".05"/>`;
  if (assetsOk['hex_' + tipo]) {
    h += `<image href="${urlAsset('hex_' + tipo)}" x="${f(hx.x - W / 2)}" y="${f(hx.y - 1)}" width="${f(W)}" height="2"/>`;
  } else {
    const g = GLIFO[tipo];
    h += `<g opacity=".55" font-size=".55" text-anchor="middle">` +
      `<text x="${f(hx.x - 0.5)}" y="${f(hx.y - 0.35)}">${g}</text><text x="${f(hx.x + 0.5)}" y="${f(hx.y - 0.3)}">${g}</text>` +
      `<text x="${f(hx.x - 0.45)}" y="${f(hx.y + 0.8)}">${g}</text><text x="${f(hx.x + 0.45)}" y="${f(hx.y + 0.75)}">${g}</text></g>`;
  }
  return h;
}

function dibujarFicha(hx, n) {
  const cx = hx.x, cy = hx.y + 0.1;
  const rojo = n === 6 || n === 8;
  const pts = 6 - Math.abs(7 - n);
  let h = `<circle cx="${f(cx)}" cy="${f(cy)}" r=".34" fill="#f4e4b8" stroke="#6b4f2a" stroke-width=".04"/>`;
  h += `<text x="${f(cx)}" y="${f(cy + 0.07)}" text-anchor="middle" font-size=".34" font-weight="700" font-family="Georgia,serif" fill="${rojo ? '#c0201a' : '#2a1a0c'}">${n}</text>`;
  const x0 = cx - ((pts - 1) * 0.065) / 1;
  for (let i = 0; i < pts; i++) h += `<circle cx="${f(x0 + i * 0.13)}" cy="${f(cy + 0.19)}" r=".03" fill="${rojo ? '#c0201a' : '#2a1a0c'}"/>`;
  return h;
}

/** Ficha boca abajo: los números se ocultan hasta que termina la colocación inicial. */
function dibujarFichaOculta(hx) {
  const cx = hx.x, cy = hx.y + 0.1;
  return `<circle cx="${f(cx)}" cy="${f(cy)}" r=".34" fill="#cdb98a" stroke="#6b4f2a" stroke-width=".04"/>` +
    `<circle cx="${f(cx)}" cy="${f(cy)}" r=".26" fill="none" stroke="#6b4f2a" stroke-width=".02" stroke-dasharray=".05 .05" opacity=".7"/>` +
    `<text x="${f(cx)}" y="${f(cy + 0.11)}" text-anchor="middle" font-size=".36" font-weight="700" font-family="Georgia,serif" fill="#6b4f2a">?</text>`;
}

function dibujarPuerto(p, geo) {
  const ed = geo.edges[p.e];
  const A = geo.verts[ed.a], B = geo.verts[ed.b];
  const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
  const hx = geo.hexes[ed.hexes[0]];
  let dx = mx - hx.x, dy = my - hx.y;
  const l = Math.hypot(dx, dy); dx /= l; dy /= l;
  const px = mx + dx * 0.9, py = my + dy * 0.9;
  let h = `<g class="puerto">`;
  h += `<line x1="${f(A.x)}" y1="${f(A.y)}" x2="${f(px)}" y2="${f(py)}" stroke="#6b4f2a" stroke-width=".05" stroke-dasharray=".1 .08"/>`;
  h += `<line x1="${f(B.x)}" y1="${f(B.y)}" x2="${f(px)}" y2="${f(py)}" stroke="#6b4f2a" stroke-width=".05" stroke-dasharray=".1 .08"/>`;
  if (assetsOk.puerto) h += `<image href="${urlAsset('puerto')}" x="${f(px - 0.4)}" y="${f(py - 0.55)}" width=".8" height=".8"/>`;
  else h += `<text x="${f(px)}" y="${f(py - 0.05)}" text-anchor="middle" font-size=".62">⛵</text>`;
  const esp = p.t !== 'any';
  const txt = esp ? '2:1' : '3:1';
  const ancho = esp ? 0.95 : 0.6;
  h += `<rect x="${f(px - ancho / 2)}" y="${f(py + 0.14)}" width="${ancho}" height=".34" rx=".1" fill="#f4e4b8" stroke="#6b4f2a" stroke-width=".03"/>`;
  if (esp) {
    h += `<text x="${f(px - 0.2)}" y="${f(py + 0.395)}" text-anchor="middle" font-size=".26">${EMOJI[p.t]}</text>`;
    h += `<text x="${f(px + 0.18)}" y="${f(py + 0.39)}" text-anchor="middle" font-size=".24" font-weight="700" font-family="Georgia,serif" fill="#2a1a0c">${txt}</text>`;
  } else h += `<text x="${f(px)}" y="${f(py + 0.39)}" text-anchor="middle" font-size=".24" font-weight="700" font-family="Georgia,serif" fill="#2a1a0c">${txt}</text>`;
  return h + '</g>';
}

/** Ilustración a usar para una pieza: una por color (poblado_rojo.png) o una neutra que se tiñe (poblado.png). */
function spritePieza(base, colorId) {
  if (assetsOk[`${base}_${colorId}`]) return { href: urlAsset(`${base}_${colorId}`), filtro: '' };
  if (assetsOk[base]) return { href: urlAsset(base), filtro: ` filter="url(#tinte-${colorId})"` };
  return null;
}

function dibujarCarretera(A, B, color, colorId) {
  const sp = spritePieza('carretera', colorId);
  if (sp) { // tablón ilustrado (horizontal 4:1) girado según la arista, sobre un borde con el color del jugador
    const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
    const ang = (Math.atan2(B.y - A.y, B.x - A.x) * 180) / Math.PI;
    const largo = 0.95, alto = largo / 4;
    const dx = (B.x - A.x) / 2 * 0.86, dy = (B.y - A.y) / 2 * 0.86;
    return `<line x1="${f(mx - dx)}" y1="${f(my - dy)}" x2="${f(mx + dx)}" y2="${f(my + dy)}" stroke="#241608" stroke-width=".36" stroke-linecap="round"/>` +
      `<line x1="${f(mx - dx)}" y1="${f(my - dy)}" x2="${f(mx + dx)}" y2="${f(my + dy)}" stroke="${color}" stroke-width=".29" stroke-linecap="round"/>` +
      `<image href="${sp.href}"${sp.filtro} x="${f(mx - largo / 2)}" y="${f(my - alto / 2)}" width="${largo}" height="${f(alto)}" transform="rotate(${f(ang)} ${f(mx)} ${f(my)})"/>`;
  }
  return `<line x1="${f(A.x)}" y1="${f(A.y)}" x2="${f(B.x)}" y2="${f(B.y)}" stroke="#241608" stroke-width=".25" stroke-linecap="round"/>` +
    `<line x1="${f(A.x)}" y1="${f(A.y)}" x2="${f(B.x)}" y2="${f(B.y)}" stroke="${color}" stroke-width=".15" stroke-linecap="round"/>`;
}

function dibujarEdificio(v, b, color, colorId) {
  const x = v.x, y = v.y;
  const sp = spritePieza(b.c ? 'ciudad' : 'poblado', colorId);
  if (sp) { // ilustración (128x128): la base apoya en el vértice
    const tam = b.c ? 1.35 : 1.0;
    return `<image href="${sp.href}"${sp.filtro} x="${f(x - tam / 2)}" y="${f(y - tam * 0.74)}" width="${tam}" height="${tam}"/>`;
  }
  if (!b.c) {
    return `<polygon points="${f(x - 0.2)},${f(y + 0.16)} ${f(x - 0.2)},${f(y - 0.06)} ${f(x)},${f(y - 0.26)} ${f(x + 0.2)},${f(y - 0.06)} ${f(x + 0.2)},${f(y + 0.16)}" fill="${color}" stroke="#241608" stroke-width=".05" stroke-linejoin="round"/>`;
  }
  return `<polygon points="${f(x - 0.3)},${f(y + 0.2)} ${f(x - 0.3)},${f(y - 0.08)} ${f(x - 0.1)},${f(y - 0.08)} ${f(x - 0.1)},${f(y - 0.28)} ${f(x + 0.05)},${f(y - 0.4)} ${f(x + 0.2)},${f(y - 0.28)} ${f(x + 0.2)},${f(y - 0.08)} ${f(x + 0.3)},${f(y - 0.08)} ${f(x + 0.3)},${f(y + 0.2)}" fill="${color}" stroke="#241608" stroke-width=".05" stroke-linejoin="round"/>` +
    `<rect x="${f(x - 0.03)}" y="${f(y - 0.2)}" width=".1" height=".1" fill="#241608" opacity=".55"/>`;
}

function dibujarLadron(hx) {
  const x = hx.x, y = hx.y - 0.32;
  if (assetsOk.ladron) return `<image href="${urlAsset('ladron')}" x="${f(x - 0.45)}" y="${f(y - 0.55)}" width=".9" height=".9"/>`;
  return `<g stroke="#000" stroke-width=".04"><ellipse cx="${f(x)}" cy="${f(y + 0.28)}" rx=".26" ry=".08" fill="#000" opacity=".35" stroke="none"/>` +
    `<path d="M${f(x - 0.24)},${f(y + 0.28)} Q${f(x - 0.2)},${f(y - 0.05)} ${f(x)},${f(y - 0.08)} Q${f(x + 0.2)},${f(y - 0.05)} ${f(x + 0.24)},${f(y + 0.28)} Z" fill="#2b2b33"/>` +
    `<circle cx="${f(x)}" cy="${f(y - 0.2)}" r=".15" fill="#3a3a44"/><path d="M${f(x - 0.17)},${f(y - 0.22)} L${f(x)},${f(y - 0.42)} L${f(x + 0.17)},${f(y - 0.22)} Z" fill="#1c1c22"/></g>`;
}

/* ------------------------------------------------------------ Vista interactiva */
export function crearTableroVista(svg, { onVertice, onArista, onHex }) {
  const geo = getGeo();
  svg.setAttribute('viewBox', '-5.5 -5.2 11 10.4');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  // Un filtro por color de jugador: multiplica la ilustración neutra (blanca/gris clara) por el color y conserva su silueta.
  const filtros = COLORES.map((c) => `<filter id="tinte-${c.id}" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">` +
    `<feFlood flood-color="${c.hex}" result="c"/><feBlend in="SourceGraphic" in2="c" mode="multiply" result="m"/>` +
    `<feComposite in="m" in2="SourceGraphic" operator="in"/></filter>`).join('');
  svg.innerHTML = `<defs>${filtros}</defs><g id="mundo"><g id="capa"><g id="c-fija"></g><g id="c-fichas"></g><g id="c-carr"></g><g id="c-rs1"></g><g id="c-edif"></g><g id="c-rs2"></g><g id="c-ladron"></g></g></g>`;
  const mundo = svg.querySelector('#mundo');
  const capa = svg.querySelector('#capa');
  let k = 1, tx = 0, ty = 0;
  let ultimo = null; // última llamada a render(), para repintar tras cargar imágenes

  const aplicarT = () => mundo.setAttribute('transform', `translate(${f(tx)} ${f(ty)}) scale(${f(k)})`);
  const aSvg = (cx, cy) => {
    const pt = svg.createSVGPoint(); pt.x = cx; pt.y = cy;
    const m = svg.getScreenCTM();
    return m ? pt.matrixTransform(m.inverse()) : { x: 0, y: 0 };
  };
  function zoomEn(p, nk) {
    nk = Math.max(0.8, Math.min(4, nk));
    tx = p.x - (p.x - tx) * (nk / k); ty = p.y - (p.y - ty) * (nk / k); k = nk;
    limitar(); aplicarT();
  }
  function limitar() { // evita perder el tablero fuera de la vista
    const mx = 5.5 * k * 0.9, my = 5.2 * k * 0.9;
    tx = Math.max(-mx, Math.min(mx, tx)); ty = Math.max(-my, Math.min(my, ty));
  }

  /* --- gestos --- */
  const ptrs = new Map();
  let tap = null, pinch = null;
  svg.addEventListener('pointerdown', (e) => {
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) {
      tap = { id: e.pointerId, x0: e.clientX, y0: e.clientY, target: e.target, moved: false, s0: aSvg(e.clientX, e.clientY), tx0: tx, ty0: ty };
    } else if (ptrs.size === 2) {
      tap = null;
      const [a, b] = [...ptrs.values()];
      const m = aSvg((a.x + b.x) / 2, (a.y + b.y) / 2);
      pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, k0: k, tx0: tx, ty0: ty, m0: m };
    }
  });
  svg.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const nk = Math.max(0.8, Math.min(4, pinch.k0 * (d / pinch.d0)));
      const m = aSvg((a.x + b.x) / 2, (a.y + b.y) / 2);
      const wx = (pinch.m0.x - pinch.tx0) / pinch.k0, wy = (pinch.m0.y - pinch.ty0) / pinch.k0;
      k = nk; tx = m.x - wx * nk; ty = m.y - wy * nk;
      limitar(); aplicarT();
    } else if (tap && tap.id === e.pointerId) {
      if (!tap.moved && Math.hypot(e.clientX - tap.x0, e.clientY - tap.y0) > 8) tap.moved = true;
      if (tap.moved) {
        const s = aSvg(e.clientX, e.clientY);
        tx = tap.tx0 + (s.x - tap.s0.x); ty = tap.ty0 + (s.y - tap.s0.y);
        limitar(); aplicarT();
      }
    }
  });
  const fin = (e) => {
    const eraTap = tap && tap.id === e.pointerId && !tap.moved && ptrs.size === 1 && e.type === 'pointerup';
    const objetivo = eraTap ? tap.target : null;
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch = null;
    if (ptrs.size === 0) tap = null;
    if (objetivo && objetivo.closest) {
      const el = objetivo.closest('[data-v],[data-e],[data-h]');
      if (!el) return;
      if (el.dataset.v !== undefined) onVertice && onVertice(+el.dataset.v);
      else if (el.dataset.e !== undefined) onArista && onArista(+el.dataset.e);
      else if (el.dataset.h !== undefined) onHex && onHex(+el.dataset.h);
    }
  };
  svg.addEventListener('pointerup', fin);
  svg.addEventListener('pointercancel', fin);
  svg.addEventListener('wheel', (e) => { e.preventDefault(); zoomEn(aSvg(e.clientX, e.clientY), k * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); }, { passive: false });

  /* --- render --- */
  const capas = {};
  ['fija', 'fichas', 'carr', 'rs1', 'edif', 'rs2', 'ladron'].forEach((k) => (capas[k] = svg.querySelector('#c-' + k)));
  const cache = {};
  /** Repinta una capa solo si su contenido ha cambiado (así las imágenes no se vuelven a crear ni decodificar). */
  const poner = (k, firma, fn) => { if (cache[k] !== firma) { cache[k] = firma; capas[k].innerHTML = fn(); } };

  function render(s, ui = {}) {
    ultimo = [s, ui];
    const col = (seat) => colorHex(s.jugadores[seat].color);
    const A = Object.values(assetsOk).filter(Boolean).length + '/' + Object.keys(assetsOk).length; // cambia al cargar imágenes
    const colores = s.jugadores.map((p) => p.color).join();

    // Capas que casi nunca cambian
    poner('fija', [A, s.tablero.hexes.map((h) => h.t).join(), s.tablero.puertos.map((p) => p.e + p.t).join()].join('|'), () => {
      let h = dibujarMar();
      s.tablero.hexes.forEach((hx, i) => { h += dibujarHex(geo.hexes[i], hx.t); });
      s.tablero.puertos.forEach((p) => { h += dibujarPuerto(p, geo); });
      return h;
    });
    poner('fichas', (s.fase === 'setup' ? 'oculto' : 'visible') + s.tablero.hexes.map((h) => h.n).join(), () =>
      s.tablero.hexes.map((hx, i) => (hx.n ? (s.fase === 'setup' ? dibujarFichaOculta(geo.hexes[i]) : dibujarFicha(geo.hexes[i], hx.n)) : '')).join(''));
    poner('carr', [A, colores, JSON.stringify(s.carr)].join('|'), () => {
      let h = '';
      for (const e in s.carr) { const ed = geo.edges[e]; h += dibujarCarretera(geo.verts[ed.a], geo.verts[ed.b], col(s.carr[e]), s.jugadores[s.carr[e]].color); }
      return h;
    });
    // Resaltados (vectoriales, cambian a menudo)
    let r1 = '';
    (ui.hexes || []).forEach((i) => { r1 += `<polygon class="hl-hex" data-h="${i}" points="${hexPuntos(geo.hexes[i].x, geo.hexes[i].y, 0.97)}"/>`; });
    (ui.aristas || []).forEach((e) => {
      const ed = geo.edges[e], A1 = geo.verts[ed.a], B1 = geo.verts[ed.b];
      r1 += `<g data-e="${e}"><line class="hl-arista" x1="${f(A1.x)}" y1="${f(A1.y)}" x2="${f(B1.x)}" y2="${f(B1.y)}"/>` +
        `<line x1="${f(A1.x)}" y1="${f(A1.y)}" x2="${f(B1.x)}" y2="${f(B1.y)}" stroke="transparent" stroke-width=".6" stroke-linecap="round"/></g>`;
    });
    capas.rs1.innerHTML = r1;
    poner('edif', [A, colores, JSON.stringify(s.edif)].join('|'), () => {
      let h = '';
      for (const v in s.edif) h += dibujarEdificio(geo.verts[v], s.edif[v], col(s.edif[v].o), s.jugadores[s.edif[v].o].color);
      return h;
    });
    let r2 = '';
    (ui.vertices || []).forEach((v) => {
      const V = geo.verts[v];
      r2 += `<g data-v="${v}"><circle class="hl-vertice" cx="${f(V.x)}" cy="${f(V.y)}" r=".2"/><circle cx="${f(V.x)}" cy="${f(V.y)}" r=".42" fill="transparent"/></g>`;
    });
    capas.rs2.innerHTML = r2;
    poner('ladron', A + '|' + s.ladron, () => dibujarLadron(geo.hexes[s.ladron]));
  }

  return {
    render,
    repintar() { if (ultimo) render(...ultimo); },
    zoom(factor) { zoomEn({ x: 0, y: 0 }, k * factor); },
    reset() { k = 1; tx = 0; ty = 0; aplicarT(); },
  };
}
