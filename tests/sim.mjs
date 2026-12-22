/* Partidas de solo bots en Node:  node tests/sim.mjs [partidas]
 * Comprueba que terminan, que no hay errores de las reglas y que cada suceso del registro
 * tiene su voz grabada (los textos del registro y las frases de voces.json siguen casando). */
import fs from 'node:fs';
import * as R from '../game-rules.js';
import * as B from '../bot.js';

const raiz = new URL('../', import.meta.url);
const voces = JSON.parse(fs.readFileSync(new URL('voces.json', raiz), 'utf8'));
const hayMp3 = (id) => fs.existsSync(new URL(`assets/voces/${id}.mp3`, raiz));
const N = +process.argv[2] || 60;
const st = { terminadas: 0, atascadas: 0, errores: 0, sucesos: {}, sinVoz: new Set(), victimaNoEncontrada: 0 };
const ver = (id) => { st.sucesos[id] = (st.sucesos[id] || 0) + 1; if (!voces[id] || !hayMp3(id)) st.sinVoz.add(id); };

for (let g = 0; g < N; g++) {
  const n = 3 + (g % 2);
  let s = R.crearJuego(Array.from({ length: n }, (_, i) => ({ id: 'b' + i, nombre: 'Bot' + i, color: R.COLORES[i].id, bot: true })), Math.random, { puntos: 10, eventos: g % 2 === 0, encargos: g % 4 < 2 });
  let visto = s.nlog || 0, pasos = 0;
  while (s.fase !== 'fin' && pasos < 20000) {
    pasos++;
    const seat = B.quienActua(s);
    const a = B.decidir(s, seat);
    try { s = R.aplicar(s, a, seat); } catch (e) { if (!(e instanceof R.ReglaError)) throw e; st.errores++; s = R.aplicar(s, B.emergencia(s, seat), seat); }
    const nuevas = s.log.slice(-Math.min((s.nlog || 0) - visto, s.log.length)); visto = s.nlog || 0;
    for (const { m, ev, s: q } of nuevas) {
      if (ev) ver('ev_' + ev);
      else if (m.startsWith('🛣️') && /Camino más Largo/.test(m)) ver('camino_largo');
      else if (m.startsWith('⚔️') && /Mayor Guardia/.test(m)) ver('mayor_guardia');
      else if (m.startsWith('🛣️') && /Peones Camineros/.test(m)) ver('camineros');
      else if (m.startsWith('⚔️')) ver('alguacil');
      else if (m.startsWith('🎁')) ver('cosecha');
      else if (m.startsWith('👑')) ver('acaparador');
      else if (m.startsWith('🃏')) ver('carta');
      else if (s.fase !== 'setup' && m.startsWith('🏠')) ver(s.jugadores[q].color + '_poblado');
      else if (m.startsWith('🏰')) ver(s.jugadores[q].color + '_ciudad');
      else if (m.startsWith('🦹') && /roba/.test(m)) {
        const v = s.jugadores.findIndex((p) => m.endsWith(` a ${p.nombre}.`));
        if (v < 0) st.victimaNoEncontrada++; else ver(s.jugadores[v].color + '_robado');
      } else if (m.startsWith('🦹')) ver('bandido');
      else if (m.startsWith('🏆')) { ver('victoria'); ver(s.jugadores[q].color + '_gana'); }
    }
  }
  if (s.fase === 'fin') st.terminadas++; else st.atascadas++;
}
console.log(JSON.stringify({ partidas: N, terminadas: st.terminadas, atascadas: st.atascadas, erroresIA: st.errores, victimaNoEncontrada: st.victimaNoEncontrada, sinVoz: [...st.sinVoz], sucesos: st.sucesos }, null, 1));
if (st.atascadas || st.sinVoz.size || st.victimaNoEncontrada) process.exit(1);
