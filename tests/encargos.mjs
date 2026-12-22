/* Encargos del valle en Node:  node tests/encargos.mjs [partidas]
 * Comprueba cada regla por separado y luego juega partidas de bots vigilando que nunca se rompan. */
import assert from 'node:assert/strict';
import * as R from '../game-rules.js';
import * as B from '../bot.js';

const copia = (x) => JSON.parse(JSON.stringify(x));
const nueva = (n = 3, op = {}) => R.crearJuego(Array.from({ length: n }, (_, i) => ({ id: 'j' + i, nombre: 'J' + i, color: R.COLORES[i].id, bot: true, nivel: 3 })), Math.random, { puntos: 10, encargos: true, ...op });
const jugar = (s, hasta) => { while (!hasta(s)) { const q = B.quienActua(s); s = R.aplicar(s, B.decidir(s, q), q); } return s; };
/** Partida recién colocada, en el turno principal del jugador 0, con los encargos que se pidan a la vista. */
function mesa(ids, mano = {}) {
  const s = jugar(nueva(), (x) => x.fase !== 'setup');
  s.fase = 'principal'; s.turno = 0; s.hecho = {};
  s.encargos.vista = ids.map((id) => ({ id })); s.encargos.mazo = s.encargos.mazo.filter((x) => !ids.includes(x)); s.encargos.hecho = false;
  for (const r of R.RECURSOS) s.mano[0][r] = mano[r] || 0;
  s.dev[0] = { c: [], n: [], j: 0 }; s.medallas = [0, 0, 0];
  return s;
}
const falla = (f, re) => assert.throws(f, (e) => e instanceof R.ReglaError && re.test(e.message));
const E = R.ENCARGOS, ids = Object.keys(E), picaros = ids.filter((i) => E[i].picaro);
const casos = {
  'hay 21 encargos, 5 de pícaro'() { assert.equal(ids.length, 21); assert.equal(picaros.length, 5); },
  'sin la opción no existe nada'() {
    const s = jugar(nueva(3, { encargos: false }), (x) => x.fase !== 'setup');
    assert.equal(s.encargos, null); assert.equal(R.puntos(s, 0), 2);
  },
  'partidas guardadas antiguas siguen valiendo'() {
    let s = jugar(nueva(3, { encargos: false }), (x) => x.fase !== 'setup');
    delete s.encargos; delete s.medallas; delete s.hecho; delete s.opciones.encargos;
    s = jugar(s, (x) => x.fase === 'fin'); assert.ok(s.ganador !== null);
  },
  'salen 3 al acabar la colocación, no antes'() {
    const s0 = nueva(); assert.equal(s0.encargos.vista.length, 0);
    const v = jugar(s0, (x) => x.fase !== 'setup').encargos.vista;
    assert.equal(v.length, 3); assert.equal(v.filter((x) => E[x.id].picaro).length, 1);
  },
  'cada entrega cobra lo justo, da 1 punto y saca otro encargo'() {
    for (const id of ids.filter((i) => E[i].da)) {
      const s = mesa([id, 'biblioteca', 'regateo'], E[id].da), antes = R.puntos(s, 0), banco = copia(s.banco);
      const n = R.aplicar(s, { t: 'encargo', id }, 0);
      assert.equal(R.puntos(n, 0), antes + 1, id); assert.equal(R.totalMano(n, 0), 0, id);
      for (const r of R.RECURSOS) assert.equal(n.banco[r], banco[r] + (E[id].da[r] || 0));
      assert.equal(n.encargos.vista.length, 3); assert.ok(!n.encargos.vista.some((x) => x.id === id));
    }
  },
  'sin cartas suficientes, no'() { falla(() => R.aplicar(mesa(['jersey'], { lana: 3 }), { t: 'encargo', id: 'jersey' }, 0), /cumpl|requis/i); },
  'uno que no está a la vista, no'() { falla(() => R.aplicar(mesa(['pan'], { lana: 5, trigo: 5 }), { t: 'encargo', id: 'jersey' }, 0), /vista/); },
  'solo uno por turno, y al turno siguiente otra vez'() {
    let s = R.aplicar(mesa(['jersey', 'pan', 'cerca'], { lana: 5, trigo: 5, madera: 5 }), { t: 'encargo', id: 'jersey' }, 0);
    falla(() => R.aplicar(s, { t: 'encargo', id: 'pan' }, 0), /uno por turno/);
    s = R.aplicar(s, { t: 'terminarTurno' }, 0); assert.equal(s.encargos.hecho, false);
  },
  'ni antes de tirar ni en turno ajeno'() {
    const s = mesa(['jersey'], { lana: 3, trigo: 1 });
    falla(() => R.aplicar({ ...copia(s), fase: 'pre' }, { t: 'encargo', id: 'jersey' }, 0), /dados/);
    falla(() => R.aplicar(s, { t: 'encargo', id: 'jersey' }, 1), /turno/);
  },
  'hazaña: 2 carreteras pagadas; las gratis no cuentan'() {
    let s = mesa(['obra'], { madera: 2, arcilla: 2 });
    const via = () => { s = R.aplicar(s, { t: 'construir', tipo: 'carretera', id: R.lugaresValidos(s, 0, 'carretera')[0] }, 0); };
    via(); assert.ok(!R.puedeEncargo(s, 0, 'obra')); via(); assert.ok(R.puedeEncargo(s, 0, 'obra'));
    s = mesa(['obra']); s.dev[0].c = ['carreteras'];
    s = R.aplicar(s, { t: 'jugarDesarrollo', carta: 'carreteras' }, 0); via(); via();
    assert.equal(s.fase, 'principal'); assert.ok(!R.puedeEncargo(s, 0, 'obra'));
  },
  'hazaña: 2 cambios y 2 cartas; caducan al pasar turno'() {
    let s = mesa(['regateo', 'biblioteca'], { madera: 10, lana: 2, trigo: 2, mineral: 2 });
    const cambio = () => { s = R.aplicar(s, { t: 'banca', da: 'madera', recibe: 'arcilla' }, 0); };
    cambio(); assert.ok(!R.puedeEncargo(s, 0, 'regateo')); cambio(); assert.ok(R.puedeEncargo(s, 0, 'regateo'));
    s = R.aplicar(s, { t: 'comprarDesarrollo' }, 0); s = R.aplicar(s, { t: 'comprarDesarrollo' }, 0); assert.ok(R.puedeEncargo(s, 0, 'biblioteca'));
    s = R.aplicar(s, { t: 'terminarTurno' }, 0); assert.deepEqual(s.hecho, {});
  },
  'hazaña: 5 iguales, sin perderlas'() {
    const s = mesa(['granero'], { lana: 5 }); assert.ok(!R.puedeEncargo(mesa(['granero'], { lana: 4, trigo: 4 }), 0, 'granero'));
    assert.equal(R.aplicar(s, { t: 'encargo', id: 'granero' }, 0).mano[0].lana, 5);
  },
  'hazañas de lugar: costa, puerto y montaña'() {
    const geo = R.getGeo(); let vistos = { costa: 0, noCosta: 0, puerto: 0, noPuerto: 0, monte: 0, noMonte: 0 };
    for (let k = 0; k < 40; k++) for (const [tipo, coste] of [['poblado', R.COSTES.poblado], ['ciudad', R.COSTES.ciudad]]) {
      const s = mesa(['costa', 'puerto', 'monte'], coste);
      if (tipo === 'poblado') { const libre = geo.verts.filter((v) => !s.edif[v.id] && v.adj.every((w) => !s.edif[w])); const v = libre[k % libre.length]; s.carr[v.edges[0]] = 0; }
      const l = R.lugaresValidos(s, 0, tipo); if (!l.length) continue;
      const v = l[k % l.length], n = R.aplicar(s, { t: 'construir', tipo, id: v }, 0);
      const costa = tipo === 'poblado' && geo.verts[v].hexes.length < 3, puerto = s.tablero.puertos.some((p) => [geo.edges[p.e].a, geo.edges[p.e].b].includes(v)), monte = tipo === 'ciudad' && geo.verts[v].hexes.some((h) => s.tablero.hexes[h].t === 'mineral');
      assert.equal(R.puedeEncargo(n, 0, 'costa'), costa); assert.equal(R.puedeEncargo(n, 0, 'puerto'), puerto); assert.equal(R.puedeEncargo(n, 0, 'monte'), monte);
      vistos[costa ? 'costa' : 'noCosta']++; vistos[puerto ? 'puerto' : 'noPuerto']++; vistos[monte ? 'monte' : 'noMonte']++;
    }
    assert.ok(Object.values(vistos).every(Boolean), JSON.stringify(vistos));
  },
  'golpe maestro: alguacil y edificio en el mismo turno'() {
    const s = mesa(['golpe']); s.hecho = { alguacil: 1 }; assert.ok(!R.puedeEncargo(s, 0, 'golpe'));
    s.hecho = { alguacil: 1, ciudad: 1 }; assert.ok(R.puedeEncargo(s, 0, 'golpe'));
  },
  'robo: a quién se le puede quitar'() {
    // Puntos a la vista: todos empiezan con 2 de los poblados, más sus medallas
    const con = (m) => { const s = mesa(['contrabando'], E.contrabando.da); s.medallas = m; return R.robables(s, 0); };
    assert.deepEqual(con([0, 0, 0]), []);        // nadie tiene medallas
    assert.deepEqual(con([0, 1, 2]), [2]);       // solo al que más tiene
    assert.deepEqual(con([0, 1, 1]), [1, 2]);    // empate: se elige
    assert.deepEqual(con([2, 1, 1]), []);        // voy primero en solitario
    assert.deepEqual(con([2, 2, 1]), [1]);       // empatado en cabeza
  },
  'robo: los puntos ocultos no cuentan ni se delatan'() {
    const s = mesa(['contrabando'], E.contrabando.da); s.medallas = [1, 1, 1];
    s.dev[1].c = ['victoria', 'victoria']; assert.deepEqual(R.robables(s, 0), [1, 2]);
  },
  'robo: el líder sin medallas no protege a los demás que van por delante'() {
    const s = mesa(['contrabando'], E.contrabando.da); s.medallas = [0, 0, 1];
    s.ejercito = 1; assert.deepEqual(R.robables(s, 0), [2]);
  },
  'pícaro: +1 para mí, -1 para la víctima; en empate hay que elegir'() {
    const s = mesa(['contrabando'], E.contrabando.da); s.medallas = [0, 1, 1];
    falla(() => R.aplicar(s, { t: 'encargo', id: 'contrabando' }, 0), /quién/);
    const n = R.aplicar(s, { t: 'encargo', id: 'contrabando', victima: 2 }, 0);
    assert.deepEqual(n.medallas, [1, 1, 0]); assert.equal(n.log.findLast((l) => l.enc).victima, 2);
    falla(() => R.aplicar(s, { t: 'encargo', id: 'contrabando', victima: 0 }, 0), /quién/);
  },
  'pícaro sin nadie a quien robar: medalla del montón'() {
    const s = mesa(['contrabando'], E.contrabando.da); s.medallas = [2, 1, 0];
    assert.deepEqual(R.aplicar(s, { t: 'encargo', id: 'contrabando' }, 0).medallas, [3, 1, 0]);
  },
  'un encargo normal nunca roba'() {
    const s = mesa(['jersey'], E.jersey.da); s.medallas = [0, 3, 0];
    assert.deepEqual(R.aplicar(s, { t: 'encargo', id: 'jersey', victima: 1 }, 0).medallas, [1, 3, 0]);
  },
  'cumplir un encargo puede ganar la partida'() {
    const s = mesa(['jersey'], E.jersey.da); s.medallas = [7, 0, 0];
    assert.equal(R.aplicar(s, { t: 'encargo', id: 'jersey' }, 0).ganador, 0);
  },
  'tras 3 rondas sin cumplir ninguno se cambia el más antiguo'() {
    let s = mesa(['jersey', 'pan', 'cerca']); s.turnoN = 5; s.encargos.ultimo = 5;
    for (let k = 0; k < 9; k++) { assert.equal(s.encargos.vista[0].id, 'jersey'); s.fase = 'principal'; s = R.aplicar(s, { t: 'terminarTurno' }, s.turno); }
    assert.deepEqual(s.encargos.vista.slice(0, 2).map((x) => x.id), ['pan', 'cerca']); assert.equal(s.encargos.vista.length, 3); assert.equal(s.encargos.ultimo, 14);
  },
};
let mal = 0;
for (const [nombre, f] of Object.entries(casos)) try { f(); } catch (e) { mal++; console.log('✗', nombre, '\n   ', e.message.split('\n').slice(0, 4).join(' ')); }
console.log(`${Object.keys(casos).length - mal}/${Object.keys(casos).length} reglas bien`);

// Partidas completas de bots: los invariantes no se rompen nunca
const N = +process.argv[2] || 60, st = { partidas: 0, cumplidos: {}, robos: 0, errores: 0 };
for (let g = 0; g < N && !mal; g++) {
  let s = nueva(3 + (g % 2), { puntos: g % 4 > 1 ? 12 : 10, eventos: g % 3 === 0 }); s.jugadores.forEach((j) => { j.nivel = 1 + (g % 3); });
  for (let p = 0; s.fase !== 'fin' && p < 20000; p++) {
    const q = B.quienActua(s), a = B.decidir(s, q), med = s.medallas;
    let n; try { n = R.aplicar(s, a, q); } catch (e) { if (!(e instanceof R.ReglaError)) throw e; st.errores++; n = R.aplicar(s, B.emergencia(s, q), q); }
    if (a.t === 'encargo') { st.cumplidos[a.id] = (st.cumplidos[a.id] || 0) + 1; if (n.medallas.some((x, i) => x < med[i])) st.robos++; }
    s = n;
    if (s.fase !== 'setup') {
      const v = s.encargos.vista.map((x) => x.id);
      assert.equal(new Set(v).size, 3); assert.equal(v.filter((x) => E[x].picaro).length, 1);
      assert.ok(s.medallas.every((x) => x >= 0)); assert.ok(!s.encargos.mazo.some((x) => v.includes(x)));
      for (const r of R.RECURSOS) assert.equal(s.banco[r] + s.mano.reduce((x, m) => x + m[r], 0), 19);
    }
  }
  if (s.fase === 'fin') st.partidas++;
}
if (!mal) console.log(JSON.stringify({ terminadas: `${st.partidas}/${N}`, robos: st.robos, errores: st.errores, nuncaCumplidos: ids.filter((i) => !st.cumplidos[i]), cumplidos: st.cumplidos }));
const fallo = mal || st.partidas !== N || st.errores;
console.log(fallo ? 'MAL' : 'BIEN'); process.exit(fallo ? 1 : 0);
