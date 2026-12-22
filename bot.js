/* ============================================================================
 * bot.js — Jugador automático de Sheeping Bricks (Ovejas y Ladrillos)
 * ----------------------------------------------------------------------------
 * decidir(estado, asiento) devuelve UNA acción legal (la misma forma que las
 * acciones de game-rules.js) o null si ese bot no tiene nada que hacer ahora.
 * quienActua(estado) dice qué bot debe moverse (o null).
 *
 * Estrategia (jugador "decente"): colocación inicial por producción y variedad,
 * construye ciudades y poblados cuando puede, usa banca/puertos para completar
 * lo que le falta para su objetivo, juega cartas de progreso con criterio,
 * descarta lo que menos necesita y bloquea con el bandido al rival más peligroso.
 * No negocia con jugadores (ignora los envíos de cartas).
 * ========================================================================== */
import * as R from './game-rules.js';
import { decidirExtremo, produccionDe } from './bot-extremo.js';

const rnd = () => Math.random();
const pts = (n) => (n ? 6 - Math.abs(7 - n) : 0); // puntos de probabilidad de una ficha
const G = () => R.getGeo();
const mejor = (lista, f) => lista.reduce((b, x) => (f(x) > f(b) ? x : b), lista[0]);

/* ----------------------------------------------------------------- dificultad
 * ruido     : cuánto se desvía al valorar dónde colocar (más = peor elige)
 * errar     : probabilidad de «despistarse» y pasar turno aunque pudiera hacer más
 * comercio  : probabilidad de aprovechar la banca/puertos
 * ladronAzar: probabilidad de mover al bandido sin criterio
 * estricto  : false = construye lo primero que puede (sin prioridades), descarta y roba al azar
 *             y casi no usa cartas de progreso                                        */
export const NIVELES = {
  1: { nombre: 'Fácil', ruido: 10, errar: 0.14, comercio: 0.25, ladronAzar: 0.85, estricto: false },
  2: { nombre: 'Normal', ruido: 3.5, errar: 0.1, comercio: 0.6, ladronAzar: 0.3, estricto: true },
  3: { nombre: 'Difícil', ruido: 0.8, errar: 0, comercio: 1, ladronAzar: 0, estricto: true },
  4: { nombre: 'Extremo', ruido: 0, errar: 0, comercio: 1, ladronAzar: 0, estricto: true, extremo: true }, // ver bot-extremo.js
};
let P = NIVELES[3]; // nivel del bot que está decidiendo (se fija en decidir())
const nivelDe = (s, seat) => NIVELES[(s.jugadores[seat] || {}).nivel] || NIVELES[3];

/* ------------------------------------------------------------------ valoración */
function recursosPropios(s, seat) {
  const set = new Set();
  for (const v in s.edif) {
    if (s.edif[v].o !== seat) continue;
    for (const hi of G().verts[v].hexes) { const t = s.tablero.hexes[hi].t; if (t !== 'desierto') set.add(t); }
  }
  return set;
}
/** Producción esperada de un vértice (suma de puntos de sus fichas, sin azar). */
function produccion(s, v) {
  let sum = 0;
  // Durante la colocación inicial los números están ocultos: el bot no puede usarlos (todos valen igual)
  for (const hi of G().verts[v].hexes) { const h = s.tablero.hexes[hi]; if (h.t !== 'desierto') sum += s.fase === 'setup' ? 3 : pts(h.n); }
  return sum;
}
/** Valor de colocar un poblado: producción + variedad + recursos nuevos + puerto (+ un poco de azar). */
function valorVertice(s, seat, v) {
  const tipos = new Set();
  for (const hi of G().verts[v].hexes) { const t = s.tablero.hexes[hi].t; if (t !== 'desierto') tipos.add(t); }
  const mios = recursosPropios(s, seat);
  let nuevos = 0; tipos.forEach((t) => { if (!mios.has(t)) nuevos++; });
  let puerto = 0;
  for (const p of s.tablero.puertos) { const e = G().edges[p.e]; if (e.a === v || e.b === v) puerto = p.t === 'any' ? 1.5 : 2; }
  return produccion(s, v) + tipos.size * 1.2 + nuevos * 1.6 + puerto + rnd() * P.ruido;
}
const distanciaOk = (s, v) => !s.edif[v] && G().verts[v].adj.every((w) => !s.edif[w]);

/** Mejor arista para expandirse: la que acerca a un buen vértice libre. */
function valorArista(s, seat, e) {
  const ed = G().edges[e];
  let best = 0;
  for (const x of [ed.a, ed.b]) {
    if (s.edif[x]) continue;
    if (distanciaOk(s, x)) best = Math.max(best, valorVertice(s, seat, x));
    for (const y of G().verts[x].adj) if (y !== ed.a && y !== ed.b && distanciaOk(s, y)) best = Math.max(best, valorVertice(s, seat, y) * 0.6);
  }
  return best + rnd() * P.ruido * 0.6;
}

/* ------------------------------------------------------------------- objetivos */
const faltaDe = (m, coste) => R.RECURSOS.reduce((a, r) => a + Math.max(0, (coste[r] || 0) - m[r]), 0);
const falta = (m, k) => faltaDe(m, R.COSTES[k]);
/** Cartas que pide un objetivo: una construcción, una carta o la entrega de un encargo. */
const costeDe = (obj) => obj.coste || R.COSTES[obj.k];

/** Encargos: a la vista, y la jugada para cumplir uno (a igual puntos, roba a la víctima con más cartas). */
const encargosVista = (s) => (s.encargos ? s.encargos.vista.map((x) => x.id) : []);
const pide = (s, id) => !!s.encargos && !s.encargos.hecho && encargosVista(s).includes(id);
export function jugadaEncargo(s, seat, id) {
  const l = R.ENCARGOS[id].picaro ? R.robables(s, seat) : [];
  return { t: 'encargo', id, ...(l.length ? { victima: mejor(l, (i) => R.totalMano(s, i)) } : {}) };
}
/** El mejor encargo que puede cumplir ya: primero las hazañas (gratis), luego robar, luego el que menos cartas cuesta. */
function encargoYa(s, seat, soloGratis = false) {
  const l = encargosVista(s).filter((id) => R.puedeEncargo(s, seat, id) && !(soloGratis && R.ENCARGOS[id].da));
  if (!l.length) return null;
  const coste = (id) => Object.values(R.ENCARGOS[id].da || {}).reduce((a, n) => a + n, 0);
  return jugadaEncargo(s, seat, mejor(l, (id) => (R.ENCARGOS[id].picaro && R.robables(s, seat).length ? 3 : 0) - coste(id)));
}

function objetivo(s, seat) {
  const m = s.mano[seat], c = R.contar(s, seat);
  const c1 = [];
  if (c.ciudades < 4 && c.poblados > 0) c1.push({ k: 'ciudad', f: falta(m, 'ciudad') - 0.5 });
  const spots = R.lugaresValidos(s, seat, 'poblado').length;
  if (c.poblados < 5 && spots > 0) c1.push({ k: 'poblado', f: falta(m, 'poblado') });
  if (spots === 0 && c.carreteras < 15 && R.lugaresValidos(s, seat, 'carretera').length) c1.push({ k: 'carretera', f: falta(m, 'carretera') });
  if (s.mazo.length) c1.push({ k: 'desarrollo', f: falta(m, 'desarrollo') + 0.5 });
  for (const id of encargosVista(s)) { const { da } = R.ENCARGOS[id]; if (da) c1.push({ k: 'encargo', coste: da, f: faltaDe(m, da) + 0.2 }); }
  c1.sort((a, b) => a.f - b.f);
  return c1[0] || null;
}

/* -------------------------------------------------------------- piezas por fase */
function colocarSetup(s, seat) {
  if (s.setup.paso === 'poblado') {
    const l = R.lugaresValidos(s, seat, 'poblado');
    return { t: 'construir', tipo: 'poblado', id: mejor(l, (v) => valorVertice(s, seat, v)) };
  }
  const l = R.lugaresValidos(s, seat, 'carretera');
  const ult = s.setup.ultimo;
  const lejano = (e) => { const ed = G().edges[e]; return ed.a === ult ? ed.b : ed.a; };
  return { t: 'construir', tipo: 'carretera', id: mejor(l, (e) => (s.edif[lejano(e)] ? -50 : valorVertice(s, seat, lejano(e)))) };
}

function mejorCarretera(s, seat) {
  const l = R.lugaresValidos(s, seat, 'carretera');
  if (!l.length) return null;
  return { t: 'construir', tipo: 'carretera', id: mejor(l, (e) => valorArista(s, seat, e)) };
}

function elegirLadron(s, seat) {
  if (rnd() < P.ladronAzar) { const l = [...Array(19).keys()].filter((i) => i !== s.ladron); return { t: 'moverLadron', hex: l[Math.floor(rnd() * l.length)] }; }
  const vp = s.jugadores.map((_, i) => R.puntos(s, i));
  let mejorHex = -1, mejorVal = -1e9;
  s.tablero.hexes.forEach((h, i) => {
    if (i === s.ladron) return;
    let opp = 0, mio = 0;
    for (const v of G().hexes[i].v) {
      const b = s.edif[v]; if (!b) continue;
      const w = b.c ? 2 : 1;
      if (b.o === seat) mio += w; else opp += w * (1 + vp[b.o] * 0.35);
    }
    const val = (opp - mio * 1.6) * Math.max(1, pts(h.n)) + rnd() * 0.5 - (h.t === 'desierto' ? 0.2 : 0);
    if (val > mejorVal) { mejorVal = val; mejorHex = i; }
  });
  return { t: 'moverLadron', hex: mejorHex };
}

function descartar(s, seat) {
  if (!P.estricto) return emergencia(s, seat); // al azar
  const n = s.descarte[seat];
  const m = { ...s.mano[seat] };
  const obj = objetivo(s, seat);
  const need = obj ? costeDe(obj) : {};
  const cartas = Object.fromEntries(R.RECURSOS.map((r) => [r, 0]));
  for (let i = 0; i < n; i++) {
    const cand = R.RECURSOS.filter((r) => m[r] > 0);
    const r = mejor(cand, (x) => m[x] - (need[x] || 0) + rnd() * 0.1);
    m[r]--; cartas[r]++;
  }
  return { t: 'descartar', cartas };
}

/* ------------------------------------------------------------ cartas y comercio */
/** Cartas de cada recurso que tendrán los rivales, sin mirar sus manos: las que tienen, repartidas según lo que producen. */
function cartasEsperadas(s, seat) {
  const e = Object.fromEntries(R.RECURSOS.map((r) => [r, 0]));
  s.jugadores.forEach((_, i) => {
    if (i === seat) return;
    const p = produccionDe(s, i), n = R.totalMano(s, i), suma = R.RECURSOS.reduce((a, r) => a + p[r] + 0.01, 0);
    for (const r of R.RECURSOS) e[r] += (n * (p[r] + 0.01)) / suma;
  });
  return e;
}

function jugarCarta(s, seat, obj) {
  if (s.devJugada) return null;
  if (!P.estricto) return s.dev[seat].c.includes('caballero') && rnd() < 0.5 ? { t: 'jugarDesarrollo', carta: 'caballero' } : null;
  const d = s.dev[seat].c, m = s.mano[seat], c = R.contar(s, seat);
  if (d.includes('caballero')) return { t: 'jugarDesarrollo', carta: 'caballero' };
  if (d.includes('monopolio')) {
    const esperado = cartasEsperadas(s, seat);
    const r = mejor(R.RECURSOS, (x) => esperado[x]);
    if (esperado[r] >= 3) return { t: 'jugarDesarrollo', carta: 'monopolio', rec: r };
  }
  if (d.includes('abundancia')) {
    const need = obj ? costeDe(obj) : { trigo: 2, mineral: 3 };
    const faltan = [];
    for (const r of R.RECURSOS) for (let i = m[r]; i < (need[r] || 0); i++) faltan.push(r);
    const extra = ['mineral', 'trigo', 'lana', 'arcilla', 'madera'];
    const recs = [...faltan, ...extra].slice(0, 2);
    if (recs.every((r) => s.banco[r] >= recs.filter((x) => x === r).length)) return { t: 'jugarDesarrollo', carta: 'abundancia', recs };
  }
  if (d.includes('carreteras') && c.carreteras <= 13 && R.lugaresValidos(s, seat, 'carretera').length) return { t: 'jugarDesarrollo', carta: 'carreteras' };
  return null;
}

function comerciarBanca(s, seat, obj) {
  if (!obj || rnd() > P.comercio) return null;
  const m = s.mano[seat], need = costeDe(obj);
  const faltan = R.RECURSOS.filter((r) => m[r] < (need[r] || 0));
  const total = R.RECURSOS.reduce((a, r) => a + m[r], 0);
  const sobrantes = R.RECURSOS.filter((r) => faltan.indexOf(r) < 0 && m[r] - (need[r] || 0) >= R.tasaBanca(s, seat, r));
  if (faltan.length && sobrantes.length) {
    const da = mejor(sobrantes, (r) => m[r] - (need[r] || 0) - R.tasaBanca(s, seat, r) * 0.1);
    const recibe = faltan.find((r) => s.banco[r] > 0);
    if (recibe) return { t: 'banca', da, recibe };
  }
  // Mano muy llena (riesgo del 7): cambia el recurso más abundante por el más escaso
  if (total >= 8) {
    const da = mejor(R.RECURSOS, (r) => m[r]);
    if (m[da] >= R.tasaBanca(s, seat, da)) {
      const recibe = R.RECURSOS.filter((r) => r !== da && s.banco[r] > 0).sort((a, b) => m[a] - m[b])[0];
      if (recibe) return { t: 'banca', da, recibe };
    }
  }
  return null;
}

/** Prima por construir donde pide un encargo a la vista. */
function extraLugar(s, v, tipo) {
  if ((tipo === 'poblado' && pide(s, 'costa') && G().verts[v].hexes.length < 3) || (pide(s, 'puerto') && R.enPuerto(s, v)) || (tipo === 'ciudad' && pide(s, 'monte') && R.juntoA(s, v, 'mineral'))) return 5;
  return 0;
}

function turnoPrincipal(s, seat) {
  const m = s.mano[seat], c = R.contar(s, seat);
  const puede = (k) => R.puedePagar(m, R.COSTES[k]);
  if (rnd() < P.errar) return { t: 'terminarTurno' }; // se despista
  const gratis = (P.estricto || rnd() < 0.5) && encargoYa(s, seat, P.estricto); if (gratis) return gratis;
  if (!P.estricto) { // sin prioridades: construye cualquier cosa que pueda pagar
    const al = (l) => l[Math.floor(rnd() * l.length)];
    const op = [];
    if (c.ciudades < 4 && puede('ciudad')) { const l = R.lugaresValidos(s, seat, 'ciudad'); if (l.length) op.push({ t: 'construir', tipo: 'ciudad', id: al(l) }); }
    if (c.poblados < 5 && puede('poblado')) { const l = R.lugaresValidos(s, seat, 'poblado'); if (l.length) op.push({ t: 'construir', tipo: 'poblado', id: al(l) }); }
    if (c.carreteras < 15 && puede('carretera')) { const l = R.lugaresValidos(s, seat, 'carretera'); if (l.length) op.push({ t: 'construir', tipo: 'carretera', id: al(l) }); }
    if (op.length) return al(op);
  }
  if (c.ciudades < 4 && puede('ciudad')) {
    const l = R.lugaresValidos(s, seat, 'ciudad');
    if (l.length) return { t: 'construir', tipo: 'ciudad', id: mejor(l, (v) => produccion(s, v) + extraLugar(s, v, 'ciudad')) };
  }
  if (c.poblados < 5 && puede('poblado')) {
    const l = R.lugaresValidos(s, seat, 'poblado');
    if (l.length) return { t: 'construir', tipo: 'poblado', id: mejor(l, (v) => valorVertice(s, seat, v) + extraLugar(s, v, 'poblado')) };
  }
  const entrega = encargoYa(s, seat); if (entrega) return entrega;
  // «Obra mayor»: remata la segunda carretera, o empieza si le llega para las dos
  if (pide(s, 'obra') && c.carreteras < 15 - (s.hecho.carretera ? 0 : 1) && puede('carretera') && (s.hecho.carretera || (m.madera >= 2 && m.arcilla >= 2))) {
    const r = mejorCarretera(s, seat); if (r) return r;
  }
  const obj = objetivo(s, seat);
  if (c.carreteras < 15 && puede('carretera') && ((obj && obj.k === 'carretera') || (m.madera >= 3 && m.arcilla >= 3))) {
    const r = mejorCarretera(s, seat); if (r) return r;
  }
  const carta = jugarCarta(s, seat, obj); if (carta) return carta;
  const total = R.RECURSOS.reduce((a, r) => a + m[r], 0);
  if (s.mazo.length && puede('desarrollo') && ((obj && (obj.k === 'desarrollo' || obj.f >= 3)) || total >= 7)) return { t: 'comprarDesarrollo' };
  const trato = comerciarBanca(s, seat, obj); if (trato) return trato;
  return { t: 'terminarTurno' };
}

/* ----------------------------------------------------------------- API pública */
/** Devuelve el asiento del bot que debe actuar ahora, o null. */
export function quienActua(s) {
  if (!s || s.ganador !== null) return null;
  if (s.fase === 'descarte') {
    const k = Object.keys(s.descarte).map(Number).find((i) => s.jugadores[i].bot);
    return k === undefined ? null : k;
  }
  return s.jugadores[s.turno] && s.jugadores[s.turno].bot ? s.turno : null;
}

export function decidir(s, seat) {
  P = nivelDe(s, seat);
  if (P.extremo) { const a = decidirExtremo(s, seat); if (a !== undefined) return a; P = nivelDe(s, seat); }
  switch (s.fase) {
    case 'setup': return s.turno === seat ? colocarSetup(s, seat) : null;
    case 'descarte': return s.descarte[seat] ? descartar(s, seat) : null;
    case 'pre': {
      if (s.turno !== seat) return null;
      const d = s.dev[seat].c;
      const bloqueado = G().hexes[s.ladron].v.some((v) => s.edif[v] && s.edif[v].o === seat);
      if (bloqueado && d.includes('caballero') && !s.devJugada) return { t: 'jugarDesarrollo', carta: 'caballero' };
      return { t: 'tirar' };
    }
    case 'principal': return s.turno === seat ? turnoPrincipal(s, seat) : null;
    case 'ladron': return s.turno === seat ? elegirLadron(s, seat) : null;
    case 'robar': {
      if (s.turno !== seat) return null;
      const v = P.estricto ? mejor(s.victimas, (i) => R.puntos(s, i) * 10 + R.totalMano(s, i)) : s.victimas[Math.floor(rnd() * s.victimas.length)];
      return { t: 'robar', victima: v };
    }
    case 'carreteras': return s.turno === seat ? mejorCarretera(s, seat) : null;
  }
  return null;
}

/** Acción de emergencia, válida casi siempre, para no bloquear la partida si la elegida falla. */
export function emergencia(s, seat) {
  const al = (a) => a[Math.floor(rnd() * a.length)];
  switch (s.fase) {
    case 'setup': { const l = R.lugaresValidos(s, seat, s.setup.paso); return { t: 'construir', tipo: s.setup.paso, id: al(l) }; }
    case 'pre': return { t: 'tirar' };
    case 'principal': return { t: 'terminarTurno' };
    case 'ladron': return { t: 'moverLadron', hex: al([...Array(19).keys()].filter((i) => i !== s.ladron)) };
    case 'robar': return { t: 'robar', victima: s.victimas[0] };
    case 'carreteras': { const l = R.lugaresValidos(s, seat, 'carretera'); return l.length ? { t: 'construir', tipo: 'carretera', id: al(l) } : { t: 'terminarTurno' }; }
    case 'descarte': {
      const n = s.descarte[seat], m = { ...s.mano[seat] }, cartas = Object.fromEntries(R.RECURSOS.map((r) => [r, 0]));
      for (let i = 0; i < n; i++) { const r = al(R.RECURSOS.filter((x) => m[x] > 0)); m[r]--; cartas[r]++; }
      return { t: 'descartar', cartas };
    }
  }
  return null;
}
