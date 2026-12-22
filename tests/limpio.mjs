/* Juego limpio de los bots en Node:  node tests/limpio.mjs [situaciones]
 *   1. Normal y Difícil eligen el recurso del Acaparador sin mirar las manos ajenas.
 *   2. Extremo no sabe qué evento del valle saldrá después.
 *      Ni qué encargo saldrá después.
 *   3. El Acaparador anota cuántas cartas pierde cada uno (app.js lo usa para avisar). */
import * as R from '../game-rules.js';
import * as B from '../bot.js';

const N = +process.argv[2] || 60;
globalThis.__N = 12; globalThis.__T = 1e9; // simulación corta y sin tope de tiempo: resultados repetibles
const azarReal = Math.random;
const semilla = (a) => () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const copia = (x) => JSON.parse(JSON.stringify(x));
/** Qué decide el asiento q tras preparar el estado, siempre con el mismo azar. */
function decision(s, q, nivel, preparar) {
  const c = copia(s); c.jugadores[q].nivel = nivel; preparar(c);
  Math.random = semilla(77);
  try { return JSON.stringify(B.decidir(c, q)); } finally { Math.random = azarReal; }
}
/** Junta situaciones de turno principal en partidas de bots Difícil. */
function situaciones(eventos, vale, encargos = false) {
  const l = [];
  while (l.length < N) {
    let s = R.crearJuego([0, 1, 2].map((i) => ({ id: 'j' + i, nombre: 'J' + i, color: R.COLORES[i].id, bot: true, nivel: 3 })), azarReal, { puntos: 10, eventos, encargos });
    for (let p = 0; s.fase !== 'fin' && p < 5000 && l.length < N; p++) {
      const q = B.quienActua(s);
      if (s.fase === 'principal' && azarReal() < 0.1 && vale(s, q)) l.push({ s: copia(s), q });
      s = R.aplicar(s, B.decidir(s, q), q);
    }
  }
  return l;
}
const res = { situaciones: N };

for (const nivel of [2, 3]) {
  let cambia = 0, juega = 0;
  for (const { s, q } of situaciones(false, () => true)) {
    // Las mismas 5 cartas a la vista de un rival, pero cada vez de un recurso distinto
    const d = R.RECURSOS.map((r) => decision(s, q, nivel, (c) => { c.dev[q].c = ['monopolio']; c.devJugada = false; const h = (q + 1) % 3; for (const x of R.RECURSOS) c.mano[h][x] = x === r ? 5 : 0; }));
    if (new Set(d).size > 1) cambia++;
    if (d.some((x) => x.includes('monopolio'))) juega++;
  }
  res['nivel' + nivel] = { cambiaSegunManoOculta: cambia, juegaAcaparador: juega };
}

let cambiaEv = 0;
for (const { s, q } of situaciones(true, (s, q) => s.eventos.mazo.length > 3 && R.totalMano(s, q) >= 5)) {
  const d = s.eventos.mazo.slice(0, 5).map((ev) => decision(s, q, 4, (c) => { c.eventos.mazo = [...c.eventos.mazo.filter((x) => x !== ev), ev]; }));
  if (new Set(d).size > 1) cambiaEv++;
}
res.extremoCambiaSegunProximoEvento = cambiaEv;

let cambiaEnc = 0;
for (const { s, q } of situaciones(false, (s, q) => s.encargos.mazo.length > 5 && R.totalMano(s, q) >= 5, true)) {
  const d = s.encargos.mazo.slice(0, 5).map((id) => decision(s, q, 4, (c) => { c.encargos.mazo = [...c.encargos.mazo.filter((x) => x !== id), id]; }));
  if (new Set(d).size > 1) cambiaEnc++;
}
res.extremoCambiaSegunProximoEncargo = cambiaEnc;

let sinAnotar = 0;
for (const { s, q } of situaciones(false, () => true)) {
  s.dev[q].c = ['monopolio']; s.devJugada = false;
  for (const rec of R.RECURSOS) {
    const antes = s.mano.map((m) => m[rec]), n = R.aplicar(copia(s), { t: 'jugarDesarrollo', carta: 'monopolio', rec }, q);
    const e = n.log.findLast((x) => x.m.startsWith('👑'));
    if (e.rec !== rec || !antes.every((x, i) => (i === q ? 0 : x) === (e.pierde || [])[i])) sinAnotar++;
  }
}
res.acaparadorSinAnotarPerdidas = sinAnotar;

console.log(JSON.stringify(res, null, 1));
const mal = res.nivel2.cambiaSegunManoOculta || res.nivel3.cambiaSegunManoOculta || cambiaEv || cambiaEnc || sinAnotar;
const vacio = !res.nivel2.juegaAcaparador || !res.nivel3.juegaAcaparador; // si nunca la juega, la prueba no demuestra nada
console.log(mal || vacio ? 'MAL' : 'BIEN');
process.exit(mal || vacio ? 1 : 0);
