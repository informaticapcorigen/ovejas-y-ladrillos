import * as R from '../game-rules.js';
import * as B from '../bot.js';
onmessage = ({ data: { desde, hasta, n, meta, N, H } }) => {
  globalThis.__N = N; globalThis.__H = H;
  for (let g = desde; g < hasta; g++) {
    let s = R.crearJuego(Array.from({ length: n }, (_, i) => ({ id: i ? 'd' + i : 'x', nombre: i ? 'D' + i : 'X', color: R.COLORES[i].id, bot: true, nivel: i ? 3 : 4 })), Math.random, { puntos: meta, eventos: g % 2 === 1 });
    let pasos = 0, errores = 0, lento = 0;
    while (s.fase !== 'fin' && pasos++ < 30000) {
      const seat = B.quienActua(s), t0 = performance.now(), a = B.decidir(s, seat);
      if (s.jugadores[seat].nivel === 4) lento = Math.max(lento, performance.now() - t0);
      try { s = R.aplicar(s, a, seat); } catch (e) { if (!(e instanceof R.ReglaError)) throw e; errores++; s = R.aplicar(s, B.emergencia(s, seat), seat); }
    }
    postMessage({ gana: s.fase === 'fin' && s.jugadores[s.ganador].id === 'x', fin: s.fase === 'fin', bloqueo: !!s.finBloqueo, errores, lento });
  }
};
