/* ============================================================================
 * bot-extremo.js — Nivel «Extremo»
 * ----------------------------------------------------------------------------
 * Sin trampas: solo usa información que un jugador ve (su mano, la mesa, cuántas
 * cartas tiene cada rival y los puntos a la vista). No mira manos ajenas, el mazo,
 * el próximo evento ni los dados. Cómo juega:
 *   1. Antes de cada jugada simula las 2 rondas siguientes con cada opción
 *      (repartiendo al azar las cartas que no ve) y se queda con la que da más
 *      probabilidad de ganar. Esa probabilidad sale de un modelo ajustado con
 *      16.000 partidas entre bots (PESOS y COLOCAR).
 *   2. Bandido: simula las 5 mejores casillas contra quien va ganando.
 *   3. Remate: busca la combinación de jugadas que gana en ese mismo turno.
 * Se mide con tests/extremo.html.
 * ========================================================================== */
import * as R from './game-rules.js';
import { decidir, quienActua, emergencia, jugadaEncargo } from './bot.js';

const G = () => R.getGeo();
const pts = (n) => (n ? 6 - Math.abs(7 - n) : 0);
const mejor = (l, f) => l.reduce((b, x) => (f(x) > f(b) ? x : b), l[0]);
const total = (m) => R.RECURSOS.reduce((a, r) => a + m[r], 0);
const cero = () => Object.fromEntries(R.RECURSOS.map((r) => [r, 0]));
const copia = (x) => JSON.parse(JSON.stringify(x));
const sumar = (a, b, k = 1) => { const c = { ...a }; for (const [r, n] of Object.entries(b)) c[r] = (c[r] || 0) + n * k; return c; };

/** Cartas de cada recurso que un jugador espera por tirada (la mesa es pública). */
export function produccionDe(s, seat, bloqueado = 0.5) {
  const p = cero();
  for (const v in s.edif) {
    const b = s.edif[v]; if (b.o !== seat) continue;
    for (const hi of G().verts[v].hexes) {
      const h = s.tablero.hexes[hi];
      if (h.t !== 'desierto') p[h.t] += (pts(h.n) / 36) * (b.c ? 2 : 1) * (hi === s.ladron ? bloqueado : 1);
    }
  }
  return p;
}

const valorHexes = (s, v) => G().verts[v].hexes.reduce((a, hi) => a + (s.tablero.hexes[hi].t === 'desierto' ? 0 : pts(s.tablero.hexes[hi].n)), 0);

/* ------------------------------------------------------------------ 1. el plan */
/** Turnos propios estimados hasta poder pagar `coste` (contando cambios con la banca). */
function espera(s, mano, coste, prod, tasas) {
  for (let t = 0; t <= 30; t += 0.5) {
    let falta = 0, cambios = 0;
    for (const r of R.RECURSOS) {
      const d = mano[r] + t * s.n * prod[r] - (coste[r] || 0);
      if (d < 0) falta -= d; else cambios += t === 0 ? Math.floor(d / tasas[r]) : d / tasas[r];
    }
    if (falta <= cambios + 1e-9) return t;
  }
  return 30;
}

/** Vértices donde podría poblar construyendo 0, 1 o 2 carreteras. */
function sitios(s, seat, todos = false) { // todos: aunque no queden poblados por colocar
  const geo = G(), c = R.contar(s, seat), res = [], visto = new Map();
  if (c.poblados >= 5 && !todos) return res;
  const rival = (v) => s.edif[v] && s.edif[v].o !== seat;
  let frente = [];
  for (const V of geo.verts) {
    const mio = (s.edif[V.id] && s.edif[V.id].o === seat) || V.edges.some((e) => s.carr[e] === seat);
    if (mio && !rival(V.id)) { visto.set(V.id, []); frente.push(V.id); }
  }
  for (let k = 1; k <= 2; k++) {
    const sig = [];
    for (const v of frente) for (const e of geo.verts[v].edges) {
      if (s.carr[e] !== undefined) continue;
      const ed = geo.edges[e], w = ed.a === v ? ed.b : ed.a;
      if (visto.has(w) || rival(w) || c.carreteras + k > 15) continue;
      visto.set(w, [...visto.get(v), e]); sig.push(w);
    }
    frente = sig;
  }
  visto.forEach((camino, v) => { if (!s.edif[v] && geo.verts[v].adj.every((w) => !s.edif[w])) res.push({ v, camino }); });
  return res;
}

function planes(s, seat) {
  const prod = produccionDe(s, seat), c = R.contar(s, seat);
  const tasas = Object.fromEntries(R.RECURSOS.map((r) => [r, R.tasaBanca(s, seat, r)]));
  const l = [];
  const anadir = (p) => { p.t = espera(s, s.mano[seat], p.coste, prod, tasas); p.nota = p.valor / (p.t + 4); l.push(p); };
  if (c.ciudades < 4) for (const v in s.edif) if (s.edif[v].o === seat && !s.edif[v].c) anadir({ k: 'ciudad', id: +v, coste: R.COSTES.ciudad, valor: 10 + valorHexes(s, v) });
  for (const { v, camino } of sitios(s, seat)) {
    let nuevos = 0, puerto = 0;
    for (const hi of G().verts[v].hexes) { const t = s.tablero.hexes[hi].t; if (t !== 'desierto' && !prod[t]) nuevos++; }
    for (const p of s.tablero.puertos) { const e = G().edges[p.e]; if (e.a === v || e.b === v) puerto = p.t === 'any' ? 1.5 : 1 + prod[p.t] * 12; }
    anadir({ k: 'poblado', id: v, camino, coste: sumar(R.COSTES.poblado, R.COSTES.carretera, camino.length), valor: 10 + valorHexes(s, v) * 1.2 + nuevos * 2 + puerto });
  }
  if (s.mazo.length) anadir({ k: 'desarrollo', coste: R.COSTES.desarrollo, valor: 8 + (s.ejercito !== seat && s.dev[seat].j >= 1 ? 4 : 0) });
  if (s.encargos) for (const { id } of s.encargos.vista) if (R.ENCARGOS[id].da) anadir({ k: 'encargo', id, coste: R.ENCARGOS[id].da, valor: 9 });
  l.sort((a, b) => b.nota - a.nota);
  return { plan: l[0] || null, prod, tasas };
}

/** Encargos que puede cumplir ahora mismo. */
const encargos = (s, seat) => (s.encargos ? s.encargos.vista.filter((x) => R.puedeEncargo(s, seat, x.id)).map((x) => jugadaEncargo(s, seat, x.id)) : []);

/* ---------------------------------------------------------------- 3. el remate */
/** Primera acción de una secuencia que gana en este turno, o null. No compra cartas: eso sería mirar el mazo. */
function remate(s0, seat) {
  if (R.puntos(s0, seat, true) < R.metaPuntos(s0) - 4) return null;
  let nodos = 0;
  const vistos = new Set();
  function acciones(s) {
    const l = [], m = s.mano[seat], c = R.contar(s, seat), d = s.dev[seat].c;
    const obra = (k) => R.lugaresValidos(s, seat, k).forEach((id) => l.push({ t: 'construir', tipo: k, id }));
    if (s.fase === 'carreteras') { obra('carretera'); return l; }
    if (s.fase !== 'principal') return l;
    l.push(...encargos(s, seat));
    if (c.ciudades < 4 && R.puedePagar(m, R.COSTES.ciudad)) obra('ciudad');
    if (c.poblados < 5 && R.puedePagar(m, R.COSTES.poblado)) obra('poblado');
    if (!s.devJugada && d.includes('caballero')) l.push({ t: 'jugarDesarrollo', carta: 'caballero' });
    if (c.carreteras < 15 && R.puedePagar(m, R.COSTES.carretera)) obra('carretera');
    if (!s.devJugada && d.includes('carreteras')) l.push({ t: 'jugarDesarrollo', carta: 'carreteras' });
    if (!s.devJugada && d.includes('abundancia')) R.RECURSOS.forEach((a, i) => R.RECURSOS.slice(i).forEach((b) => l.push({ t: 'jugarDesarrollo', carta: 'abundancia', recs: [a, b] })));
    for (const da of R.RECURSOS) if (m[da] >= R.tasaBanca(s, seat, da)) for (const recibe of R.RECURSOS) if (recibe !== da && s.banco[recibe] > 0 && m[recibe] < 3) l.push({ t: 'banca', da, recibe });
    return l;
  }
  function dfs(s, prof) {
    for (const a of acciones(s)) {
      if (++nodos > 2500) return null;
      let s2;
      try { s2 = R.aplicar(s, a, seat, () => 0); } catch (e) { continue; }
      if (s2.ganador === seat) return a;
      if (prof <= 1) continue;
      const clave = JSON.stringify([s2.mano[seat], s2.edif, s2.carr, s2.fase, s2.dev[seat].c, s2.hecho, s2.medallas]);
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      if (dfs(s2, prof - 1)) return a;
    }
    return null;
  }
  return dfs(s0, 7);
}

/* -------------------------------------------------------------------- jugadas */
/** Carretera que quita a otro (o consigue) la Gran Ruta. */
function carreteraGranRuta(s, seat) {
  if (s.rutaMax === seat || R.contar(s, seat).carreteras >= 15) return null;
  const otros = Math.max(4, ...s.jugadores.map((_, i) => (i === seat ? 0 : R.longitudRuta(s, i))));
  if (R.longitudRuta(s, seat) + 2 <= otros) return null;
  for (const e of R.lugaresValidos(s, seat, 'carretera')) {
    const s2 = { ...s, carr: { ...s.carr, [e]: seat } };
    if (R.longitudRuta(s2, seat) > otros) return e;
  }
  return null;
}

function carreteraHacia(s, seat, plan) {
  const l = R.lugaresValidos(s, seat, 'carretera');
  if (!l.length) return null;
  const gr = carreteraGranRuta(s, seat);
  let p = plan && plan.k === 'poblado' && plan.camino.length ? plan : null;
  if (!p) { const op = sitios(s, seat).filter((x) => x.camino.length); if (op.length) p = mejor(op, (x) => G().verts[x.v].hexes.reduce((a, hi) => a + pts(s.tablero.hexes[hi].n), 0) - x.camino.length * 3); }
  const e = p ? p.camino.find((x) => l.includes(x)) : undefined;
  return gr !== null ? gr : e !== undefined ? e : mejor(l, (x) => { const s2 = { ...s, carr: { ...s.carr, [x]: seat } }; return R.longitudRuta(s2, seat); });
}

/* ------------------------------------------------------ anticipar (simulando) */
/** Jugadas que merece la pena comparar en la fase principal. */
function candidatas(s, seat) {
  const m = s.mano[seat], c = R.contar(s, seat), l = [{ t: 'terminarTurno' }, ...encargos(s, seat)];
  const obra = (k, ids) => ids.forEach((id) => l.push({ t: 'construir', tipo: k, id }));
  if (c.ciudades < 4 && R.puedePagar(m, R.COSTES.ciudad)) obra('ciudad', R.lugaresValidos(s, seat, 'ciudad'));
  if (c.poblados < 5 && R.puedePagar(m, R.COSTES.poblado)) obra('poblado', R.lugaresValidos(s, seat, 'poblado'));
  const { plan, prod, tasas } = planes(s, seat);
  if (c.carreteras < 15 && R.puedePagar(m, R.COSTES.carretera)) {
    const ids = new Set();
    const gr = carreteraGranRuta(s, seat); if (gr !== null) ids.add(gr);
    const hacia = carreteraHacia(s, seat, plan); if (hacia !== null) ids.add(hacia);
    sitios(s, seat).filter((x) => x.camino.length).forEach((x) => { if (ids.size < 6) ids.add(x.camino[0]); });
    obra('carretera', [...ids].filter((e) => R.lugaresValidos(s, seat, 'carretera').includes(e)));
  }
  if (s.mazo.length && R.puedePagar(m, R.COSTES.desarrollo)) l.push({ t: 'comprarDesarrollo' });
  if (!s.devJugada) {
    const d = s.dev[seat].c;
    if (d.includes('caballero')) l.push({ t: 'jugarDesarrollo', carta: 'caballero' });
    if (d.includes('monopolio')) R.RECURSOS.forEach((rec) => l.push({ t: 'jugarDesarrollo', carta: 'monopolio', rec }));
    if (d.includes('carreteras') && c.carreteras <= 13 && R.lugaresValidos(s, seat, 'carretera').length) l.push({ t: 'jugarDesarrollo', carta: 'carreteras' });
    if (d.includes('abundancia')) for (const k of ['ciudad', 'poblado', 'desarrollo']) {
      const f = []; for (const r of R.RECURSOS) for (let i = m[r]; i < (R.COSTES[k][r] || 0); i++) f.push(r);
      const recs = [...f, 'mineral', 'trigo'].slice(0, 2);
      if (f.length && recs.every((r) => s.banco[r] >= 2)) l.push({ t: 'jugarDesarrollo', carta: 'abundancia', recs });
    }
  }
  const tratos = [];
  for (const da of R.RECURSOS) {
    if (m[da] < tasas[da]) continue;
    for (const recibe of R.RECURSOS) {
      if (recibe === da || s.banco[recibe] < 1 || !plan || m[recibe] >= (plan.coste[recibe] || 0)) continue;
      const m2 = { ...m, [da]: m[da] - tasas[da], [recibe]: m[recibe] + 1 };
      tratos.push({ a: { t: 'banca', da, recibe }, t: espera(s, m2, plan.coste, prod, tasas) });
    }
  }
  tratos.sort((x, y) => x.t - y.t).slice(0, 4).forEach((x) => l.push(x.a));
  return l;
}

function azarCon(semilla) { // generador reproducible: las mismas tiradas para todas las opciones
  let a = semilla >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Rellena lo que no se ve (manos rivales y mazo) con un reparto verosímil. */
function imaginar(s, seat, azar) {
  const w = copia(s);
  w.jugadores = w.jugadores.map((j) => ({ ...j, bot: true, nivel: 3 }));
  w.mano = w.mano.map((m, i) => {
    if (i === seat) return m;
    const p = produccionDe(s, i), n = total(m), h = cero(), sp = total(p);
    for (let k = 0; k < n; k++) {
      let x = azar() * (sp + 0.05), r = R.RECURSOS[0];
      for (const q of R.RECURSOS) { x -= p[q] + 0.01; if (x <= 0) { r = q; break; } }
      h[r]++;
    }
    return h;
  });
  const vistas = { caballero: 14, victoria: 5, carreteras: 2, abundancia: 2, monopolio: 2 };
  s.dev.forEach((d) => { vistas.caballero -= d.j; });
  [...s.dev[seat].c, ...s.dev[seat].n].forEach((x) => { vistas[x]--; });
  const bolsa = Object.entries(vistas).flatMap(([k, n]) => Array(Math.max(0, n)).fill(k));
  for (let i = bolsa.length - 1; i > 0; i--) { const j = Math.floor(azar() * (i + 1)); [bolsa[i], bolsa[j]] = [bolsa[j], bolsa[i]]; }
  w.mazo = bolsa.slice(0, s.mazo.length);
  // Eventos: se sabe cuáles quedan (los demás ya han salido), pero no en qué orden
  // Los encargos, igual: se sabe cuáles quedan, no cuál sale después
  for (const ev of [w.eventos.mazo, w.encargos ? w.encargos.mazo : []]) for (let i = ev.length - 1; i > 0; i--) { const j = Math.floor(azar() * (i + 1)); [ev[i], ev[j]] = [ev[j], ev[i]]; }
  return w;
}

/* Pesos aprendidos de 16.000 partidas entre bots: cuánto acerca cada rasgo a la victoria.
 * Orden: el de rasgos(). Se rehacen ajustando un modelo logístico «quién gana» sobre esos rasgos. */
const PESOS = [-0.013, 0.157, 0.628, -2.56, -2.72, -2.214, -1.14, -1.686, 4.747, -0.425, 0.044, -0.081, -0.079, -0.107, 0.481, 0.118, 0.188, 0.134, -0.019, 0.034, 0.024, 0.02, 0.053, 0.412, 0.845, -0.144, 0.074];

function rasgos(s, i) {
  const geo = G(), m = s.mano[i], c = R.contar(s, i), pt = R.puntos(s, i, true), meta = R.metaPuntos(s), n = total(m), h = 10 / meta;
  const p = produccionDe(s, i, 0.7);
  const falta = (k) => R.RECURSOS.reduce((a, r) => a + Math.max(0, (R.COSTES[k][r] || 0) - m[r]), 0);
  let any = 0, rec = 0;
  for (const q of s.tablero.puertos) {
    const e = geo.edges[q.e];
    if (![e.a, e.b].some((v) => s.edif[v] && s.edif[v].o === i)) continue;
    if (q.t === 'any') any = 1; else rec += p[q.t];
  }
  // Sitios libres para poblar a 0, 1 y 2 carreteras: el mejor de cada distancia y cuántos hay (aquí pesa el que te corten el paso)
  const libre = [0, 0, 0], l = sitios(s, i, true);
  for (const { v, camino } of l) libre[camino.length] = Math.max(libre[camino.length], valorHexes(s, v));
  return [pt * h, (pt * h) ** 2 / 10, Math.max(0, pt - meta + 3), ...R.RECURSOS.map((r) => p[r]), R.RECURSOS.reduce((a, r) => a + Math.sqrt(p[r]), 0),
    R.RECURSOS.filter((r) => p[r] > 0).length, Math.min(n, 7), Math.max(0, n - 7), c.poblados && c.ciudades < 4 ? falta('ciudad') : 5, falta('poblado'),
    s.dev[i].c.length + s.dev[i].n.length, s.dev[i].j, s.ejercito === i ? 1 : 0, s.rutaLen[i], s.rutaMax === i ? 1 : 0, ...libre, l.length, any, rec,
    ((i - s.turno + s.n) % s.n) / s.n, c.poblados];
}

/** Probabilidad estimada (0–1) de que `seat` gane desde esta posición. */
function evaluar(s, seat) {
  if (s.ganador !== null) return s.ganador === seat ? 1 : 0;
  const u = s.jugadores.map((_, i) => rasgos(s, i).reduce((a, x, k) => a + x * PESOS[k], 0));
  return 1 / u.reduce((a, x) => a + Math.exp(x - u[seat]), 0);
}

/** Juega cada opción varias veces durante unas rondas (todos como «Difícil») y elige la que más acerca a ganar. */
function anticipar(s, seat, ops) {
  if (ops.length === 1) return ops[0];
  const veces = globalThis.__N || 60, rondas = globalThis.__H || 2, limite = Date.now() + (globalThis.__T || 800); // tope para móviles lentos
  const base = Math.floor(Math.random() * 1e9);
  let vivas = ops.map((op) => ({ op, suma: 0 }));
  for (let k = 0; k < veces && vivas.length > 1 && (k < 6 || Date.now() < limite); k++) {
    for (const x of vivas) {
      const azar = azarCon(base + k);
      try {
        const w = imaginar(s, seat, azar);
        R.aplicar(w, x.op, seat, azar, true);
        const fin = s.turnoN + rondas * s.n;
        for (let paso = 0; paso < 300 && w.ganador === null && w.turnoN < fin; paso++) {
          const q = quienActua(w);
          try { R.aplicar(w, decidir(w, q), q, azar, true); } catch (e) { R.aplicar(w, emergencia(w, q), q, azar, true); }
        }
        x.suma += evaluar(w, seat);
      } catch (e) { x.suma -= 10; }
    }
    // Las que van claramente peor se descartan pronto, para repasar más las buenas
    if (k === 9 || k === 24) { vivas.sort((a, b) => b.suma - a.suma); vivas = vivas.slice(0, Math.max(2, Math.ceil(vivas.length / 2))); }
  }
  return vivas.reduce((a, b) => (b.suma > a.suma ? b : a)).op;
}

/* -------------------------------------------------------- colocación inicial */
/* Valor de cada hexágono por recurso, y de tener al menos uno (también aprendidos: los números no se ven). */
const COLOCAR = { uno: { madera: 0.645, arcilla: 0.666, lana: 0.637, trigo: 0.854, mineral: 0.795 }, hay: { madera: 0.541, arcilla: 0.635, lana: 0.604, trigo: 0.614, mineral: 0.25 }, any: 0.756, rec: 0.409 };
function valorColocacion(s, vs) {
  const c = cero(); let v = 0, any = 0;
  vs.forEach((x) => G().verts[x].hexes.forEach((h) => { const t = s.tablero.hexes[h].t; if (t !== 'desierto') c[t]++; }));
  for (const r of R.RECURSOS) v += c[r] * COLOCAR.uno[r] + (c[r] ? COLOCAR.hay[r] : 0);
  for (const p of s.tablero.puertos) { const e = G().edges[p.e]; if (!vs.some((x) => x === e.a || x === e.b)) continue; if (p.t === 'any') any = COLOCAR.any; else v += COLOCAR.rec * (0.3 + c[p.t]); }
  return v + any;
}
function colocar(s, seat) {
  const mios = Object.keys(s.edif).filter((v) => s.edif[v].o === seat).map(Number);
  if (s.setup.paso === 'poblado') return { t: 'construir', tipo: 'poblado', id: mejor(R.lugaresValidos(s, seat, 'poblado'), (v) => valorColocacion(s, [...mios, v])) };
  // Carretera: hacia donde quede el mejor sitio libre a dos pasos
  const geo = G(), ult = s.setup.ultimo;
  const valor = (e) => {
    const ed = geo.edges[e], w = ed.a === ult ? ed.b : ed.a;
    const l = geo.verts[w].adj.filter((x) => x !== ult && !s.edif[x] && geo.verts[x].adj.every((y) => !s.edif[y])).map((x) => valorColocacion(s, [...mios, x])).sort((a, b) => b - a);
    return (l[0] || 0) + (l[1] || 0) * 0.2;
  };
  return { t: 'construir', tipo: 'carretera', id: mejor(R.lugaresValidos(s, seat, 'carretera'), valor) };
}

/* --------------------------------------------------------------- 2. el bandido */
/** Cuánto preocupa un rival (solo por lo que está a la vista). */
function amenaza(s, i) {
  const p = R.puntos(s, i);
  return 1 + p * p * 0.12 + (p >= R.metaPuntos(s) - 3 ? 4 : 0);
}

function elegirBandido(s, seat) {
  const prods = s.jugadores.map((_, i) => produccionDe({ ...s, ladron: -1 }, i));
  const val = (i) => {
    const h = s.tablero.hexes[i];
    if (h.t === 'desierto') return -0.1;
    let v = 0;
    for (const x of G().hexes[i].v) {
      const b = s.edif[x]; if (!b) continue;
      const w = (b.c ? 2 : 1) * pts(h.n);
      if (b.o === seat) { v -= w * 6; continue; }
      const parte = prods[b.o][h.t] ? Math.min(1, ((pts(h.n) / 36) * (b.c ? 2 : 1)) / prods[b.o][h.t]) : 0; // cuánto depende de este hexágono
      v += w * amenaza(s, b.o) * (1 + parte * 0.8) + (R.totalMano(s, b.o) ? amenaza(s, b.o) * 0.5 : 0);
    }
    return v;
  };
  const l = [...Array(19).keys()].filter((i) => i !== s.ladron).map((hex) => ({ hex, v: val(hex) })).sort((a, b) => b.v - a.v);
  return anticipar(s, seat, l.slice(0, 5).map((x) => ({ t: 'moverLadron', hex: x.hex })));
}

function descartar(s, seat) {
  const { plan } = planes(s, seat), need = plan ? plan.coste : {};
  const m = { ...s.mano[seat] }, cartas = cero();
  for (let i = 0; i < s.descarte[seat]; i++) {
    const r = mejor(R.RECURSOS.filter((x) => m[x] > 0), (x) => m[x] - (need[x] || 0));
    m[r]--; cartas[r]++;
  }
  return { t: 'descartar', cartas };
}

/** Decide en las fases propias del nivel Extremo; undefined = que lo haga bot.js. */
export function decidirExtremo(original, seat) {
  // Red de seguridad contra trampas: trabaja sobre una copia sin las manos, cartas, mazo ni orden de los eventos
  const s = copia(original);
  s.mano = s.mano.map((m, i) => (i === seat ? m : { ...cero(), madera: R.totalMano(original, i) }));
  s.dev = s.dev.map((d, i) => (i === seat ? d : { c: [], n: [], j: d.j }));
  s.mazo = s.mazo.map(() => 'caballero');
  s.eventos.mazo.sort(); // quita el orden real: el próximo evento no se conoce
  if (s.encargos) s.encargos.mazo.sort(); // ni el próximo encargo
  s.log = [];
  switch (s.fase) {
    case 'setup': return s.turno === seat ? colocar(s, seat) : null;
    case 'pre': {
      if (s.turno !== seat) return null;
      const cab = { t: 'jugarDesarrollo', carta: 'caballero' };
      return s.dev[seat].c.includes('caballero') && !s.devJugada ? anticipar(s, seat, [{ t: 'tirar' }, cab]) : { t: 'tirar' };
    }
    case 'principal': return s.turno === seat ? remate(s, seat) || anticipar(s, seat, candidatas(s, seat)) : null;
    case 'ladron': return s.turno === seat ? elegirBandido(s, seat) : null;
    case 'robar': return s.turno === seat ? { t: 'robar', victima: mejor(s.victimas, (i) => amenaza(s, i) * 10 + R.totalMano(s, i)) } : null;
    case 'carreteras': {
      if (s.turno !== seat) return null;
      const e = carreteraHacia(s, seat, planes(s, seat).plan);
      return e === null ? null : { t: 'construir', tipo: 'carretera', id: e };
    }
    case 'descarte': return s.descarte[seat] ? descartar(s, seat) : null;
  }
  return undefined;
}
