/* ============================================================================
 * game-rules.js — Reglas puras de Sheeping Bricks (Ovejas y Ladrillos)
 * ----------------------------------------------------------------------------
 * Sin DOM ni red: recibe un estado (JSON) + una acción y devuelve el nuevo estado.
 * Lo usa network.js dentro de una transacción de Firebase, y la interfaz para
 * calcular qué lugares están resaltados.
 *
 * Estado (todo serializable a JSON):
 *   n, jugadores[{id,nombre,color}], tablero{hexes[{t,n}],puertos[{e,t}]},
 *   edif{vertice:{o,c}}, carr{arista:seat}, mano[seat]{recurso:n},
 *   dev[seat]{c:[disponibles], n:[nuevas este turno], j:alguaciles llamados},
 *   mazo[], banco{}, fase, turno, ladron, ...
 * ========================================================================== */

export const RECURSOS = ['madera', 'arcilla', 'lana', 'trigo', 'mineral'];
export const EMOJI = { madera: '🌲', arcilla: '🧱', lana: '🐑', trigo: '🌾', mineral: '⛏️' };
export const NOMBRE = { madera: 'Madera', arcilla: 'Arcilla', lana: 'Lana', trigo: 'Trigo', mineral: 'Mineral' };
export const TERRENO_NOMBRE = { madera: 'Bosque', arcilla: 'Cerro', lana: 'Pasto', trigo: 'Sembrado', mineral: 'Montaña', desierto: 'Desierto' };

export const COSTES = {
  carretera: { madera: 1, arcilla: 1 },
  poblado: { madera: 1, arcilla: 1, lana: 1, trigo: 1 },
  ciudad: { trigo: 2, mineral: 3 },
  desarrollo: { lana: 1, trigo: 1, mineral: 1 },
};
export const LIMITES = { carretera: 15, poblado: 5, ciudad: 4 };

export const DEV_INFO = {
  caballero: { nombre: 'Alguacil', emoji: '⚔️', desc: 'Mueve al bandido y roba 1 carta. 3 jugados = Mayor Guardia.' },
  victoria: { nombre: 'Punto de Victoria', emoji: '🏆', desc: '+1 punto. Oculta hasta que ganes.' },
  carreteras: { nombre: 'Peones Camineros', emoji: '🛣️', desc: 'Construye 2 carreteras gratis.' },
  abundancia: { nombre: 'Buena Cosecha', emoji: '🎁', desc: 'Toma 2 recursos cualesquiera del banco.' },
  monopolio: { nombre: 'Acaparador', emoji: '👑', desc: 'Todos te entregan sus cartas de un recurso.' },
};

/** Turnos (tiradas) que dura cada evento antes de que salga el siguiente. */
export const TURNOS_EVENTO = 3;
/** Turnos que le quedan al evento activo, contando el actual. */
export const turnosEvento = (s) => (s.evento ? Math.max(1, TURNOS_EVENTO - (s.turnoN - s.evento.n)) : 0);

/** Eventos del valle (opcional): cada TURNOS_EVENTO turnos sale uno. 'inmediato' = actúa solo al salir; el resto dura mientras esté activo. */
export const EVENTOS = {
  bonanza_madera: { nombre: 'Leñadores incansables', emoji: '🌲', tipo: 'bueno', desc: 'Quien produzca madera cobra 1 madera extra.' },
  bonanza_arcilla: { nombre: 'Hornos encendidos', emoji: '🧱', tipo: 'bueno', desc: 'Quien produzca arcilla cobra 1 arcilla extra.' },
  bonanza_lana: { nombre: 'Esquileo generoso', emoji: '🐑', tipo: 'bueno', desc: 'Quien produzca lana cobra 1 lana extra.' },
  bonanza_trigo: { nombre: 'Cosecha generosa', emoji: '🌾', tipo: 'bueno', desc: 'Quien produzca trigo cobra 1 trigo extra.' },
  bonanza_mineral: { nombre: 'Filón rico', emoji: '⛏️', tipo: 'bueno', desc: 'Quien produzca mineral cobra 1 mineral extra.' },
  plaga_madera: { nombre: 'Incendio en el bosque', emoji: '🔥', tipo: 'malo', desc: 'Los bosques no producen madera.' },
  plaga_arcilla: { nombre: 'Inundación en los cerros', emoji: '🌊', tipo: 'malo', desc: 'Los cerros no producen arcilla.' },
  plaga_lana: { nombre: 'Epidemia en el rebaño', emoji: '🤒', tipo: 'malo', desc: 'Los pastos no producen lana.' },
  plaga_trigo: { nombre: 'Plaga de langosta', emoji: '🦗', tipo: 'malo', desc: 'Los sembrados no producen trigo.' },
  plaga_mineral: { nombre: 'Derrumbe en la mina', emoji: '🪨', tipo: 'malo', desc: 'Las montañas no producen mineral.' },
  feria: { nombre: 'Feria del valle', emoji: '🎪', tipo: 'bueno', desc: 'La banca cambia a 3:1 (o mejor si tienes puerto).' },
  impuestos: { nombre: 'Impuestos del señor', emoji: '💰', tipo: 'malo', desc: 'La banca cobra 1 carta más por cada cambio.' },
  bandidos: { nombre: 'Bandidos en el camino', emoji: '🗡️', tipo: 'malo', inmediato: true, desc: 'Quien más cartas tenga (3 o más) pierde 1 carta al azar.' },
  diezmo: { nombre: 'Diezmo del rey', emoji: '⚖️', tipo: 'malo', inmediato: true, desc: 'Quien tenga más de 6 cartas entrega 1 al azar.' },
  caridad: { nombre: 'Caridad del abad', emoji: '⛪', tipo: 'bueno', inmediato: true, desc: 'Quien menos puntos tenga recibe 1 carta al azar.' },
  fiesta: { nombre: 'Fiesta en las ciudades', emoji: '🎉', tipo: 'bueno', inmediato: true, desc: 'Cada jugador con alguna ciudad recibe 1 carta al azar.' },
  mercader: { nombre: 'Mercader ambulante', emoji: '🧳', tipo: 'bueno', inmediato: true, desc: 'Quien tiene el turno recibe 1 carta al azar.' },
  peregrinos: { nombre: 'Peregrinos en el valle', emoji: '🚶', tipo: 'bueno', inmediato: true, desc: 'Quien tenga menos de 3 cartas recibe 1 carta al azar.' },
  noche: { nombre: 'Noche oscura', emoji: '🌑', tipo: 'neutro', desc: 'El bandido no puede robar cartas.' },
  calma: { nombre: 'Día tranquilo', emoji: '☀️', tipo: 'neutro', desc: 'No pasa nada especial. ¡Aprovecha!' },
};

export const COLORES = [
  { id: 'rojo', hex: '#d6402f', nombre: 'Rojo' },
  { id: 'azul', hex: '#2f6fd6', nombre: 'Azul' },
  { id: 'naranja', hex: '#ee9a1d', nombre: 'Naranja' },
  { id: 'blanco', hex: '#f4efe2', nombre: 'Blanco' },
];
export const colorHex = (id) => (COLORES.find((c) => c.id === id) || COLORES[0]).hex;
/* Encargos del valle (opcional): 3 a la vista. Cumplir uno da una medalla (1 punto); los de pícaro pueden robársela a quien va por delante.
 * da    : entrega (cartas que se pagan a la banca)
 * listo : hazaña; recibe lo hecho en este turno (s.hecho) y la mano. No cuesta nada.
 * corto : resumen para la barra */
export const RONDAS_ENCARGO = 3; // rondas sin cumplir ninguno tras las que se cambia el más antiguo
export const ENCARGOS = {
  jersey: { nombre: 'Jersey para el alcalde', emoji: '🧶', da: { lana: 3, trigo: 1 } },
  pan: { nombre: 'Pan para la fiesta', emoji: '🍞', da: { trigo: 3, madera: 1 } },
  molino: { nombre: 'Arreglar el molino', emoji: '⚙️', da: { madera: 2, mineral: 2 } },
  horno: { nombre: 'El horno del pueblo', emoji: '🔥', da: { arcilla: 3, madera: 1 } },
  herraduras: { nombre: 'Herraduras nuevas', emoji: '🐴', da: { mineral: 3, madera: 1 } },
  cerca: { nombre: 'La cerca del prado', emoji: '🚧', da: { madera: 3, lana: 1 } },
  merienda: { nombre: 'Merienda campestre', emoji: '🧺', da: { lana: 2, trigo: 2 } },
  establo: { nombre: 'El establo de la abuela', emoji: '🏚️', da: { arcilla: 2, lana: 2 } },
  cesta: { nombre: 'La cesta surtida', emoji: '🎁', da: { madera: 1, arcilla: 1, lana: 1, trigo: 1, mineral: 1 } },
  costa: { nombre: 'Casa con vistas', emoji: '🌊', corto: 'Poblado en la costa', desc: 'Construye un poblado en la costa.', listo: (h) => !!h.costa },
  puerto: { nombre: 'Gente de puerto', emoji: '⚓', corto: 'Construir en puerto', desc: 'Construye un poblado o una ciudad en un puerto.', listo: (h) => !!h.puerto },
  monte: { nombre: 'Aires de montaña', emoji: '⛰️', corto: 'Ciudad y montaña', desc: 'Construye una ciudad junto a una montaña.', listo: (h) => !!h.monte },
  obra: { nombre: 'Obra mayor', emoji: '🛣️', corto: '2 carreteras', desc: 'Construye 2 carreteras en el mismo turno (las gratis no cuentan).', listo: (h) => h.carretera >= 2 },
  regateo: { nombre: 'Buen regateo', emoji: '🏦', corto: '2 cambios', desc: 'Haz 2 cambios con la banca o los puertos en el mismo turno.', listo: (h) => h.banca >= 2 },
  biblioteca: { nombre: 'Ratón de biblioteca', emoji: '📚', corto: '2 cartas progreso', desc: 'Compra 2 cartas de progreso en el mismo turno.', listo: (h) => h.carta >= 2 },
  granero: { nombre: 'Granero lleno', emoji: '🌾', corto: '5 cartas iguales', desc: 'Enseña 5 cartas del mismo recurso. No las pierdes.', listo: (h, m) => RECURSOS.some((r) => m[r] >= 5) },
  ovejas: { nombre: 'Ovejas despistadas', emoji: '🐑', picaro: true, da: { lana: 3, madera: 2 } },
  contrabando: { nombre: 'Contrabando nocturno', emoji: '🌙', picaro: true, da: { mineral: 3, trigo: 2 } },
  ilegal: { nombre: 'Obra sin permiso', emoji: '🧱', picaro: true, da: { arcilla: 3, madera: 2 } },
  banquete: { nombre: 'Banquete sospechoso', emoji: '🍖', picaro: true, da: { lana: 2, trigo: 1, mineral: 2 } },
  golpe: { nombre: 'Golpe maestro', emoji: '🎭', picaro: true, corto: 'Alguacil y edificio', desc: 'Juega un Alguacil y construye un poblado o una ciudad en el mismo turno.', listo: (h) => !!(h.alguacil && (h.poblado || h.ciudad)) },
};

export class ReglaError extends Error {}
const err = (m) => { throw new ReglaError(m); };

let _rng = Math.random;
function mezclar(arr, rng = _rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/* ------------------------------------------------------------------ Geometría */
let GEO = null;
/** Geometría fija del tablero (19 hexágonos, vértices, aristas). Idéntica en todos los clientes. */
export function getGeo() {
  if (GEO) return GEO;
  const W = Math.sqrt(3);
  const hexes = [];
  for (let r = -2; r <= 2; r++) for (let q = -2; q <= 2; q++) if (Math.abs(q + r) <= 2) hexes.push({ q, r });
  const verts = [], edges = [];
  const vmap = new Map(), emap = new Map();
  hexes.forEach((h, i) => {
    h.x = W * (h.q + h.r / 2);
    h.y = 1.5 * h.r;
    const ids = [];
    for (let k = 0; k < 6; k++) {
      const ang = ((60 * k - 30) * Math.PI) / 180;
      const x = h.x + Math.cos(ang), y = h.y + Math.sin(ang);
      const key = Math.round(x * 1000) + ',' + Math.round(y * 1000);
      let id = vmap.get(key);
      if (id === undefined) {
        id = verts.length;
        vmap.set(key, id);
        verts.push({ id, x, y, hexes: [], adj: [], edges: [] });
      }
      verts[id].hexes.push(i);
      ids.push(id);
    }
    h.v = ids;
    h.e = [];
    for (let k = 0; k < 6; k++) {
      const a = ids[k], b = ids[(k + 1) % 6];
      const key = Math.min(a, b) + ',' + Math.max(a, b);
      let eid = emap.get(key);
      if (eid === undefined) {
        eid = edges.length;
        emap.set(key, eid);
        edges.push({ id: eid, a, b, hexes: [] });
        verts[a].edges.push(eid); verts[b].edges.push(eid);
        verts[a].adj.push(b); verts[b].adj.push(a);
      }
      edges[eid].hexes.push(i);
      h.e.push(eid);
    }
  });
  // Vecinos entre hexágonos (comparten arista)
  hexes.forEach((h) => (h.vec = []));
  edges.forEach((e) => { if (e.hexes.length === 2) { hexes[e.hexes[0]].vec.push(e.hexes[1]); hexes[e.hexes[1]].vec.push(e.hexes[0]); } });
  // Aristas costeras ordenadas por ángulo (para repartir los 9 puertos)
  const costa = edges.filter((e) => e.hexes.length === 1).map((e) => {
    const A = verts[e.a], B = verts[e.b];
    const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
    return { id: e.id, ang: Math.atan2(my, mx) };
  }).sort((p, q) => p.ang - q.ang).map((p) => p.id);
  GEO = { hexes, verts, edges, costa };
  return GEO;
}

export const POSICIONES_PUERTOS = [0, 3, 6, 10, 13, 16, 20, 23, 26]; // huecos 3,3,4,3,3,4,3,3,4 sobre 30 aristas costeras

/* ----------------------------------------------------------------- Preparación */
export function crearTablero(rng = _rng) {
  const geo = getGeo();
  for (let intento = 0; intento < 500; intento++) {
    const tipos = mezclar([
      ...Array(4).fill('madera'), ...Array(4).fill('lana'), ...Array(4).fill('trigo'),
      ...Array(3).fill('arcilla'), ...Array(3).fill('mineral'), 'desierto',
    ], rng);
    const nums = mezclar([2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12], rng);
    let k = 0;
    const hexes = tipos.map((t) => ({ t, n: t === 'desierto' ? 0 : nums[k++] }));
    // Regla clásica: 6 y 8 nunca adyacentes
    let ok = true;
    hexes.forEach((h, i) => {
      if (h.n === 6 || h.n === 8) geo.hexes[i].vec.forEach((j) => { if (hexes[j].n === 6 || hexes[j].n === 8) ok = false; });
    });
    if (!ok) continue;
    const tp = mezclar(['any', 'any', 'any', 'any', ...RECURSOS], rng);
    const puertos = POSICIONES_PUERTOS.map((p, i) => ({ e: geo.costa[p], t: tp[i] }));
    return { hexes, puertos, ladron: tipos.indexOf('desierto') };
  }
  throw new Error('No se pudo generar el tablero');
}

/** Puntos de victoria necesarios para ganar (opción de la partida: 10 clásico, 12 o 15). */
export const PUNTOS_META = [10, 12, 15];
export const metaPuntos = (s) => (s.opciones && s.opciones.puntos) || 10;

export function crearJuego(jugadoresLobby, rng = Math.random, opciones = {}) {
  _rng = rng;
  const orden = mezclar(jugadoresLobby);
  const n = orden.length;
  const tab = crearTablero(rng);
  const mazo = mezclar([
    ...Array(14).fill('caballero'), ...Array(5).fill('victoria'),
    ...Array(2).fill('carreteras'), ...Array(2).fill('abundancia'), ...Array(2).fill('monopolio'),
  ]);
  const cero = () => Object.fromEntries(RECURSOS.map((r) => [r, 0]));
  const s = {
    n,
    opciones: { puntos: PUNTOS_META.includes(opciones.puntos) ? opciones.puntos : 10, eventos: !!opciones.eventos, encargos: !!opciones.encargos },
    jugadores: orden.map((j) => ({ id: j.id, nombre: j.nombre, color: j.color, bot: !!j.bot, nivel: j.nivel || 3, ...(j.local ? { local: 1 } : {}) })),
    tablero: { hexes: tab.hexes, puertos: tab.puertos },
    ladron: tab.ladron,
    edif: {}, carr: {},
    mano: orden.map(cero),
    dev: orden.map(() => ({ c: [], n: [], j: 0 })),
    mazo,
    banco: Object.fromEntries(RECURSOS.map((r) => [r, 19])),
    fase: 'setup',
    turno: 0,
    orden: [...Array(n).keys(), ...[...Array(n).keys()].reverse()],
    setup: { i: 0, paso: 'poblado', ultimo: null },
    dados: null, dadosN: 0,
    descarte: {}, victimas: [], volver: 'principal', carrerasLibres: 0, devJugada: false,
    rutaMax: null, rutaLen: Array(n).fill(0), ejercito: null,
    ganador: null, log: [], turnoN: 0,
    eventos: { mazo: opciones.eventos ? mezclar(Object.keys(EVENTOS), rng) : [] }, evento: null,
    encargos: opciones.encargos ? { vista: [], mazo: mezclar(Object.keys(ENCARGOS), rng), ultimo: 0, hecho: false } : null, // se descubren al acabar la colocación
    medallas: orden.map(() => 0), hecho: {}, // hecho: lo construido, cambiado y comprado en este turno
    firma: '', turnoProgreso: 0, // para detectar partidas bloqueadas (nadie puede avanzar)
  };
  s.turno = s.orden[0];
  anotar(s, null, '¡Comienza la partida! Cada jugador coloca un poblado y una carretera.');
  return s;
}

/* ------------------------------------------------------------------- Utilidades */
function anotar(s, seat, m, ev, extra) { // extra: datos para la interfaz
  s.log.push({ s: seat, m, ...(ev ? { ev } : {}), ...extra });
  s.nlog = (s.nlog || 0) + 1; // contador que no se recorta: permite saber qué entradas son nuevas
  if (s.log.length > 80) s.log.splice(0, s.log.length - 80);
}
const nom = (s, seat) => s.jugadores[seat].nombre;
export const totalMano = (s, seat) => RECURSOS.reduce((a, r) => a + s.mano[seat][r], 0);
export const puedePagar = (mano, coste) => Object.entries(coste).every(([r, n]) => (mano[r] || 0) >= n);
const otro = (e, v) => { const ed = getGeo().edges[e]; return ed.a === v ? ed.b : ed.a; };

function pagar(s, seat, coste) {
  if (!puedePagar(s.mano[seat], coste)) err('No tienes suficientes recursos');
  for (const [r, n] of Object.entries(coste)) { s.mano[seat][r] -= n; s.banco[r] += n; }
}
function dar(s, seat, r, n) { s.banco[r] -= n; s.mano[seat][r] += n; }

export function contar(s, seat) {
  let carreteras = 0, poblados = 0, ciudades = 0;
  for (const e in s.carr) if (s.carr[e] === seat) carreteras++;
  for (const v in s.edif) { const b = s.edif[v]; if (b.o === seat) { if (b.c) ciudades++; else poblados++; } }
  return { carreteras, poblados, ciudades };
}

export function puntos(s, seat, conOcultos = false) {
  let p = 0;
  for (const v in s.edif) { const b = s.edif[v]; if (b.o === seat) p += b.c ? 2 : 1; }
  if (s.rutaMax === seat) p += 2;
  if (s.ejercito === seat) p += 2;
  if (s.medallas) p += s.medallas[seat]; // encargos cumplidos
  if (conOcultos) p += [...s.dev[seat].c, ...s.dev[seat].n].filter((c) => c === 'victoria').length;
  return p;
}

/** ¿Está el vértice en un puerto? ¿Y junto a un hexágono de ese recurso? */
export const enPuerto = (s, v) => s.tablero.puertos.some((p) => { const e = getGeo().edges[p.e]; return e.a === v || e.b === v; });
export const juntoA = (s, v, res) => getGeo().verts[v].hexes.some((h) => s.tablero.hexes[h].t === res);

/** Tasa de intercambio con la banca para un recurso (4, 3 o 2). */
export function tasaBanca(s, seat, res) {
  let tasa = 4;
  const geo = getGeo();
  for (const p of s.tablero.puertos) {
    const ed = geo.edges[p.e];
    const mio = [ed.a, ed.b].some((v) => s.edif[v] && s.edif[v].o === seat);
    if (!mio) continue;
    if (p.t === 'any') tasa = Math.min(tasa, 3);
    else if (p.t === res) tasa = Math.min(tasa, 2);
  }
  const ev = s.evento && s.evento.id;
  if (ev === 'feria') tasa = Math.min(tasa, 3);
  else if (ev === 'impuestos') tasa += 1;
  return tasa;
}

/* ------------------------------------------------------------ Validación de lugares */
export function esValidoPoblado(s, seat, v, setup = false) {
  const geo = getGeo();
  if (!geo.verts[v] || s.edif[v]) return false;
  for (const w of geo.verts[v].adj) if (s.edif[w]) return false; // regla de distancia
  if (setup) return true;
  return geo.verts[v].edges.some((e) => s.carr[e] === seat);
}

export function esValidaCarretera(s, seat, e, ultimoSetup = null) {
  const geo = getGeo();
  const ed = geo.edges[e];
  if (!ed || s.carr[e] !== undefined) return false;
  if (ultimoSetup !== null && ultimoSetup !== undefined) return ed.a === ultimoSetup || ed.b === ultimoSetup;
  for (const v of [ed.a, ed.b]) {
    const b = s.edif[v];
    if (b) { if (b.o === seat) return true; continue; } // un poblado rival corta la conexión
    for (const e2 of geo.verts[v].edges) if (e2 !== e && s.carr[e2] === seat) return true;
  }
  return false;
}

/** Lista de ids válidos para colocar 'poblado' | 'carretera' | 'ciudad' (ignora coste). */
export function lugaresValidos(s, seat, tipo) {
  const geo = getGeo();
  const enSetup = s.fase === 'setup';
  if (tipo === 'poblado') return geo.verts.filter((v) => esValidoPoblado(s, seat, v.id, enSetup)).map((v) => v.id);
  if (tipo === 'carretera') {
    const ult = enSetup ? s.setup.ultimo : null;
    return geo.edges.filter((e) => esValidaCarretera(s, seat, e.id, ult)).map((e) => e.id);
  }
  if (tipo === 'ciudad') return geo.verts.filter((v) => s.edif[v.id] && s.edif[v.id].o === seat && !s.edif[v.id].c).map((v) => v.id);
  return [];
}

/* ----------------------------------------------------- Camino más Largo y Mayor Guardia */
export function longitudRuta(s, seat) {
  const geo = getGeo();
  let mejor = 0;
  const usadas = new Set();
  function dfs(v) {
    let m = 0;
    for (const e of geo.verts[v].edges) {
      if (s.carr[e] !== seat || usadas.has(e)) continue;
      usadas.add(e);
      const nx = otro(e, v);
      let l = 1;
      const bloqueado = s.edif[nx] && s.edif[nx].o !== seat;
      if (!bloqueado) l += dfs(nx);
      usadas.delete(e);
      if (l > m) m = l;
    }
    return m;
  }
  const inicios = new Set();
  for (const e in s.carr) if (s.carr[e] === seat) { inicios.add(geo.edges[e].a); inicios.add(geo.edges[e].b); }
  for (const v of inicios) mejor = Math.max(mejor, dfs(v));
  return mejor;
}

function recalcular(s) {
  const lens = s.jugadores.map((_, i) => longitudRuta(s, i));
  s.rutaLen = lens;
  const h = s.rutaMax;
  const maxOtros = (x) => Math.max(0, ...lens.filter((_, i) => i !== x));
  let nuevo;
  if (h !== null && lens[h] >= 5 && lens[h] >= maxOtros(h)) nuevo = h;
  else {
    const m = Math.max(...lens);
    const c = lens.map((l, i) => (l === m ? i : -1)).filter((i) => i >= 0);
    nuevo = m >= 5 && c.length === 1 ? c[0] : null;
  }
  if (nuevo !== s.rutaMax) {
    if (nuevo === null) anotar(s, null, '🛣️ Nadie tiene ahora el Camino más Largo.');
    else anotar(s, nuevo, `🛣️ ${nom(s, nuevo)} obtiene el Camino más Largo (${lens[nuevo]} tramos).`);
    s.rutaMax = nuevo;
  }
  // Mayor Guardia: solo cambia de manos si alguien supera estrictamente al poseedor
  let he = s.ejercito;
  s.dev.forEach((d, i) => { if (d.j >= 3 && (he === null || d.j > s.dev[he].j)) he = i; });
  if (he !== s.ejercito) {
    s.ejercito = he;
    anotar(s, he, `⚔️ ${nom(s, he)} obtiene la Mayor Guardia (${s.dev[he].j} alguaciles).`);
  }
}

/** Rondas seguidas sin ningún progreso tras las cuales la partida se da por bloqueada. */
export const RONDAS_BLOQUEO = 12;

/** Si nadie avanza (puntos, piezas, cartas) en 12 rondas, termina y gana quien más puntos tenga. */
function comprobarBloqueo(s) {
  if (s.ganador !== null) return;
  const firma = [s.jugadores.map((_, i) => puntos(s, i, true)).join(','), Object.keys(s.edif).length, Object.keys(s.carr).length, s.mazo.length].join('|');
  if (firma !== s.firma) { s.firma = firma; s.turnoProgreso = s.turnoN; return; }
  if (s.turnoN - s.turnoProgreso < RONDAS_BLOQUEO * s.n) return;
  let g = 0;
  const clave = (i) => { const c = contar(s, i); return puntos(s, i, true) * 1000 + c.ciudades * 100 + c.carreteras; };
  s.jugadores.forEach((_, i) => { if (clave(i) > clave(g)) g = i; });
  s.ganador = g; s.fase = 'fin'; s.finBloqueo = true;
  anotar(s, g, `⛔ Nadie puede avanzar desde hace ${RONDAS_BLOQUEO} rondas: la partida termina y gana ${nom(s, g)}, que es quien más puntos tiene (${puntos(s, g, true)}).`);
}

function comprobarVictoria(s) {
  if (s.ganador !== null || s.fase === 'setup') return;
  if (puntos(s, s.turno, true) >= metaPuntos(s)) {
    s.ganador = s.turno;
    s.fase = 'fin';
    anotar(s, s.turno, `🏆 ¡${nom(s, s.turno)} gana la partida con ${puntos(s, s.turno, true)} puntos!`);
  }
}

/* ------------------------------------------------------------------ Acciones */
/** Recurso que no produce este turno por un evento «plaga». */
function plagaDe(s) {
  const id = s.evento && s.evento.id;
  return id && id.startsWith('plaga_') ? id.slice(6) : null;
}

function producir(s, n) {
  const geo = getGeo();
  const dem = {};
  s.tablero.hexes.forEach((h, i) => {
    if (h.n !== n || i === s.ladron || h.t === 'desierto' || h.t === plagaDe(s)) return;
    for (const v of geo.hexes[i].v) {
      const b = s.edif[v];
      if (!b) continue;
      dem[h.t] = dem[h.t] || {};
      dem[h.t][b.o] = (dem[h.t][b.o] || 0) + (b.c ? 2 : 1);
    }
  });
  const ganado = {};
  for (const r of Object.keys(dem)) {
    const seats = Object.keys(dem[r]);
    const tot = seats.reduce((a, k) => a + dem[r][k], 0);
    const completo = tot <= s.banco[r];
    if (completo) seats.forEach((k) => { dar(s, +k, r, dem[r][k]); (ganado[k] = ganado[k] || []).push(`${dem[r][k]}${EMOJI[r]}`); });
    else if (seats.length === 1) { const k = seats[0]; const g = s.banco[r]; if (g > 0) { dar(s, +k, r, g); (ganado[k] = ganado[k] || []).push(`${g}${EMOJI[r]}`); } }
    else anotar(s, null, `El banco no tiene suficiente ${NOMBRE[r].toLowerCase()}: nadie la recibe.`);
    // Evento «bonanza»: 1 carta extra a cada productor de ese recurso (si el banco tiene)
    if (completo && s.evento && s.evento.id === 'bonanza_' + r) {
      seats.forEach((k) => { if (s.banco[r] > 0) { dar(s, +k, r, 1); (ganado[k] = ganado[k] || []).push(`+1${EMOJI[r]}`); } });
    }
  }
  const txt = Object.keys(ganado).map((k) => `${nom(s, +k)} ${ganado[k].join(' ')}`).join(' · ');
  anotar(s, null, txt ? `Producción: ${txt}` : 'Nadie produce recursos con este número.');
}

function robarCarta(s, ladron, victima) {
  if (s.evento && s.evento.id === 'noche') { anotar(s, ladron, '🌑 La noche oscura impide robar: nadie pierde ninguna carta.'); return; }
  const pool = [];
  RECURSOS.forEach((r) => { for (let i = 0; i < s.mano[victima][r]; i++) pool.push(r); });
  if (!pool.length) { anotar(s, ladron, `${nom(s, victima)} no tiene cartas que robar.`); return; }
  const r = pool[Math.floor(_rng() * pool.length)];
  s.mano[victima][r]--; s.mano[ladron][r]++;
  anotar(s, ladron, `🦹 ${nom(s, ladron)} roba una carta a ${nom(s, victima)}.`);
}

/* ------------------------------------------------------------------ Encargos */
/** Apunta algo hecho en este turno (para las hazañas). */
function apuntar(s, k) { if (s.encargos) s.hecho[k] = (s.hecho[k] || 0) + 1; }

/** Completa los 3 encargos a la vista: siempre uno de pícaro y dos normales. */
function reponerEncargos(s) {
  const E = s.encargos;
  while (E.vista.length < 3) {
    const falta = !E.vista.some((x) => ENCARGOS[x.id].picaro), vale = (id) => !!ENCARGOS[id].picaro === falta;
    if (!E.mazo.some(vale)) E.mazo = mezclar(Object.keys(ENCARGOS).filter((id) => !E.vista.some((x) => x.id === id)));
    let i = E.mazo.length - 1;
    while (!vale(E.mazo[i])) i--;
    E.vista.push({ id: E.mazo.splice(i, 1)[0] });
  }
}

/** ¿Cumple ya `seat` lo que pide el encargo? (Sin mirar si es su turno.) */
export const encargoListo = (s, seat, id) => (ENCARGOS[id].da ? puedePagar(s.mano[seat], ENCARGOS[id].da) : ENCARGOS[id].listo(s.hecho, s.mano[seat]));
/** ¿Puede cumplirlo ahora mismo? */
export const puedeEncargo = (s, seat, id) => !!s.encargos && s.turno === seat && s.fase === 'principal' && !s.encargos.hecho && s.encargos.vista.some((x) => x.id === id) && encargoListo(s, seat, id);

/** A quién se le puede robar una medalla: de quienes tienen alguna y van por delante o empatados contigo, el que más puntos a la vista tenga (varios si empatan). */
export function robables(s, seat) {
  const l = s.jugadores.map((_, i) => i).filter((i) => i !== seat && s.medallas[i] > 0 && puntos(s, i) >= puntos(s, seat));
  const max = Math.max(...l.map((i) => puntos(s, i)));
  return l.filter((i) => puntos(s, i) === max);
}

/** Saca un evento nuevo (si la sala los tiene activados) y aplica los efectos inmediatos. */
function sacarEvento(s) {
  if (!s.opciones || !s.opciones.eventos) return;
  if (!s.eventos.mazo.length) s.eventos.mazo = mezclar(Object.keys(EVENTOS));
  const id = s.eventos.mazo.pop();
  const e = EVENTOS[id];
  s.evento = { id, n: s.turnoN };
  anotar(s, null, `📜 Evento del valle: ${e.nombre}. ${e.desc}`, id);
  if (!e.inmediato) return;
  const azar = (l) => l[Math.floor(_rng() * l.length)];
  const quitar = (i) => { const l = RECURSOS.filter((r) => s.mano[i][r] > 0); if (!l.length) return false; const r = azar(l); s.mano[i][r]--; s.banco[r]++; return true; };
  const dar1 = (i) => { const l = RECURSOS.filter((r) => s.banco[r] > 0); if (!l.length) return false; dar(s, i, azar(l), 1); return true; };
  const afectados = (f) => s.jugadores.map((_, i) => i).filter(f);
  const tot = (i) => totalMano(s, i);
  if (id === 'bandidos') { const max = Math.max(...s.jugadores.map((_, i) => tot(i))); if (max >= 3) afectados((i) => tot(i) === max).forEach((i) => { if (quitar(i)) anotar(s, i, `   • ${nom(s, i)} pierde 1 carta.`); }); }
  else if (id === 'diezmo') afectados((i) => tot(i) > 6).forEach((i) => { if (quitar(i)) anotar(s, i, `   • ${nom(s, i)} entrega 1 carta.`); });
  else if (id === 'caridad') { const min = Math.min(...s.jugadores.map((_, i) => puntos(s, i))); afectados((i) => puntos(s, i) === min).forEach((i) => { if (dar1(i)) anotar(s, i, `   • ${nom(s, i)} recibe 1 carta.`); }); }
  else if (id === 'fiesta') afectados((i) => Object.values(s.edif).some((b) => b.o === i && b.c)).forEach((i) => { if (dar1(i)) anotar(s, i, `   • ${nom(s, i)} recibe 1 carta.`); });
  else if (id === 'mercader') { if (dar1(s.turno)) anotar(s, s.turno, `   • ${nom(s, s.turno)} recibe 1 carta.`); }
  else if (id === 'peregrinos') afectados((i) => tot(i) < 3).forEach((i) => { if (dar1(i)) anotar(s, i, `   • ${nom(s, i)} recibe 1 carta.`); });
}

function iniciarSiete(s) {
  s.descarte = {};
  s.jugadores.forEach((_, i) => { const t = totalMano(s, i); if (t > 7) s.descarte[i] = Math.floor(t / 2); });
  s.fase = Object.keys(s.descarte).length ? 'descarte' : 'ladron';
  anotar(s, null, s.fase === 'descarte' ? '¡Sale un 7! Quien tenga más de 7 cartas debe descartar la mitad.' : '¡Sale un 7! Nadie descarta; mueve al bandido.');
}

const ACC = {
  construir(s, a, seat) {
    if (seat !== s.turno) err('No es tu turno');
    if (s.fase === 'setup') return construirSetup(s, a, seat);
    if (s.fase !== 'principal' && s.fase !== 'carreteras') err('No puedes construir ahora');
    const c = contar(s, seat);
    const t = a.tipo;
    if (s.fase === 'carreteras' && t !== 'carretera') err('Termina de colocar tus carreteras gratis');
    if (t === 'carretera') {
      if (c.carreteras >= LIMITES.carretera) err('Ya tienes las 15 carreteras');
      if (!esValidaCarretera(s, seat, a.id)) err('La carretera debe conectar con tu red');
      if (s.fase !== 'carreteras') { pagar(s, seat, COSTES.carretera); apuntar(s, 'carretera'); }
      s.carr[a.id] = seat;
      anotar(s, seat, `🛣️ ${nom(s, seat)} construye una carretera.`);
      if (s.fase === 'carreteras') {
        s.carrerasLibres--;
        if (s.carrerasLibres <= 0 || c.carreteras + 1 >= LIMITES.carretera || !lugaresValidos(s, seat, 'carretera').length) { s.carrerasLibres = 0; s.fase = 'principal'; }
      }
    } else if (t === 'poblado') {
      if (c.poblados >= LIMITES.poblado) err('Ya tienes los 5 poblados');
      if (!esValidoPoblado(s, seat, a.id)) err('Lugar no válido (distancia mínima de 2 aristas y conexión por carretera)');
      pagar(s, seat, COSTES.poblado);
      s.edif[a.id] = { o: seat, c: 0 };
      anotar(s, seat, `🏠 ${nom(s, seat)} construye un poblado.`);
      apuntar(s, 'poblado');
      if (getGeo().verts[a.id].hexes.length < 3) apuntar(s, 'costa');
      if (enPuerto(s, a.id)) apuntar(s, 'puerto');
    } else if (t === 'ciudad') {
      if (c.ciudades >= LIMITES.ciudad) err('Ya tienes las 4 ciudades');
      const b = s.edif[a.id];
      if (!b || b.o !== seat || b.c) err('Solo puedes mejorar un poblado propio');
      pagar(s, seat, COSTES.ciudad);
      b.c = 1;
      anotar(s, seat, `🏰 ${nom(s, seat)} mejora un poblado a ciudad.`);
      apuntar(s, 'ciudad');
      if (enPuerto(s, a.id)) apuntar(s, 'puerto');
      if (juntoA(s, a.id, 'mineral')) apuntar(s, 'monte');
    } else err('Construcción desconocida');
  },

  tirar(s, a, seat) {
    if (seat !== s.turno) err('No es tu turno');
    if (s.fase !== 'pre') err('Ya tiraste los dados');
    const d = [1 + Math.floor(_rng() * 6), 1 + Math.floor(_rng() * 6)];
    s.dados = d; s.dadosN++;
    const total = d[0] + d[1];
    anotar(s, seat, `🎲 ${nom(s, seat)} saca ${d[0]} + ${d[1]} = ${total}.`);
    if (total === 7) { s.volver = 'principal'; iniciarSiete(s); }
    else { producir(s, total); s.fase = 'principal'; }
  },

  descartar(s, a, seat) {
    if (s.fase !== 'descarte' || !s.descarte[seat]) err('No tienes que descartar');
    const need = s.descarte[seat];
    let tot = 0;
    for (const r of RECURSOS) {
      const n = (a.cartas && a.cartas[r]) | 0;
      if (n < 0 || n > s.mano[seat][r]) err('Cartas inválidas');
      tot += n;
    }
    if (tot !== need) err(`Debes descartar exactamente ${need} cartas`);
    for (const r of RECURSOS) { const n = (a.cartas[r]) | 0; s.mano[seat][r] -= n; s.banco[r] += n; }
    delete s.descarte[seat];
    anotar(s, seat, `🗑️ ${nom(s, seat)} descarta ${need} cartas.`);
    if (!Object.keys(s.descarte).length) s.fase = 'ladron';
  },

  moverLadron(s, a, seat) {
    if (seat !== s.turno) err('No es tu turno');
    if (s.fase !== 'ladron') err('No puedes mover al bandido ahora');
    if (!(a.hex >= 0 && a.hex < 19) || a.hex === s.ladron) err('Debes mover al bandido a otro hexágono');
    s.ladron = a.hex;
    anotar(s, seat, `🦹 ${nom(s, seat)} mueve al bandido.`);
    const geo = getGeo();
    const vic = new Set();
    for (const v of geo.hexes[a.hex].v) { const b = s.edif[v]; if (b && b.o !== seat && totalMano(s, b.o) > 0) vic.add(b.o); }
    const lista = [...vic];
    if (lista.length === 0) s.fase = s.volver;
    else if (lista.length === 1) { robarCarta(s, seat, lista[0]); s.fase = s.volver; }
    else { s.victimas = lista; s.fase = 'robar'; }
  },

  robar(s, a, seat) {
    if (seat !== s.turno) err('No es tu turno');
    if (s.fase !== 'robar' || !s.victimas.includes(a.victima)) err('Víctima no válida');
    robarCarta(s, seat, a.victima);
    s.victimas = [];
    s.fase = s.volver;
  },

  comprarDesarrollo(s, a, seat) {
    if (seat !== s.turno) err('No es tu turno');
    if (s.fase !== 'principal') err('Solo puedes comprar tras tirar los dados');
    if (!s.mazo.length) err('El mazo está vacío');
    pagar(s, seat, COSTES.desarrollo);
    s.dev[seat].n.push(s.mazo.pop());
    anotar(s, seat, `🃏 ${nom(s, seat)} compra una carta de progreso.`);
    apuntar(s, 'carta');
  },

  jugarDesarrollo(s, a, seat) {
    if (seat !== s.turno) err('No es tu turno');
    const tipo = a.carta;
    if (!['caballero', 'carreteras', 'abundancia', 'monopolio'].includes(tipo)) err('Esa carta no se puede jugar');
    if (s.devJugada) err('Solo puedes jugar 1 carta de progreso por turno');
    const d = s.dev[seat];
    const i = d.c.indexOf(tipo);
    if (i < 0) err('No tienes esa carta disponible (las compradas este turno no se juegan hasta el siguiente)');
    if (tipo === 'caballero') { if (s.fase !== 'pre' && s.fase !== 'principal') err('No puedes jugarla ahora'); }
    else if (s.fase !== 'principal') err('Esta carta se juega después de tirar los dados');
    if (tipo === 'carreteras') {
      if (contar(s, seat).carreteras >= LIMITES.carretera) err('Ya tienes las 15 carreteras');
      if (!lugaresValidos(s, seat, 'carretera').length) err('No tienes dónde construir carreteras');
    }
    if (tipo === 'abundancia') {
      const rs = a.recs;
      if (!Array.isArray(rs) || rs.length !== 2 || rs.some((r) => !RECURSOS.includes(r))) err('Elige 2 recursos');
      const need = {}; rs.forEach((r) => (need[r] = (need[r] || 0) + 1));
      for (const r in need) if (s.banco[r] < need[r]) err('El banco no tiene ese recurso');
    }
    if (tipo === 'monopolio' && !RECURSOS.includes(a.rec)) err('Elige un recurso');

    d.c.splice(i, 1);
    s.devJugada = true;
    if (tipo === 'caballero') {
      d.j++;
      s.volver = s.fase; s.fase = 'ladron';
      apuntar(s, 'alguacil');
      anotar(s, seat, `⚔️ ${nom(s, seat)} llama a un Alguacil.`);
    } else if (tipo === 'carreteras') {
      s.carrerasLibres = Math.min(2, LIMITES.carretera - contar(s, seat).carreteras);
      s.fase = 'carreteras';
      anotar(s, seat, `🛣️ ${nom(s, seat)} juega Peones Camineros.`);
    } else if (tipo === 'abundancia') {
      a.recs.forEach((r) => dar(s, seat, r, 1));
      anotar(s, seat, `🎁 ${nom(s, seat)} juega Buena Cosecha y toma ${a.recs.map((r) => EMOJI[r]).join(' ')}.`);
    } else {
      const pierde = s.jugadores.map((_, i2) => (i2 === seat ? 0 : s.mano[i2][a.rec])), tot = pierde.reduce((x, n) => x + n, 0);
      pierde.forEach((n, i2) => { s.mano[i2][a.rec] -= n; });
      s.mano[seat][a.rec] += tot;
      anotar(s, seat, `👑 ${nom(s, seat)} juega Acaparador de ${NOMBRE[a.rec].toLowerCase()} y recibe ${tot} ${EMOJI[a.rec]}.`, null, { rec: a.rec, pierde });
    }
  },

  /** Envío directo de cartas (la negociación real ocurre por voz/WhatsApp). */
  enviar(s, a, seat) {
    if (s.fase !== 'pre' && s.fase !== 'principal') err('No se puede comerciar ahora');
    const dest = a.a;
    if (!(dest >= 0 && dest < s.n) || dest === seat) err('Destinatario no válido');
    if (seat !== s.turno && dest !== s.turno) err('Solo puedes enviar cartas al jugador activo (o recibirlas de él)');
    let tot = 0;
    for (const r of RECURSOS) {
      const n = (a.cartas && a.cartas[r]) | 0;
      if (n < 0 || n > s.mano[seat][r]) err('No tienes esas cartas');
      tot += n;
    }
    if (!tot) err('Selecciona al menos una carta');
    const txt = [];
    for (const r of RECURSOS) { const n = (a.cartas[r]) | 0; if (n) { s.mano[seat][r] -= n; s.mano[dest][r] += n; txt.push(`${n}${EMOJI[r]}`); } }
    anotar(s, seat, `🤝 ${nom(s, seat)} envía ${txt.join(' ')} a ${nom(s, dest)}.`);
  },

  banca(s, a, seat) {
    if (seat !== s.turno) err('No es tu turno');
    if (s.fase !== 'pre' && s.fase !== 'principal') err('No puedes comerciar con la banca ahora');
    if (!RECURSOS.includes(a.da) || !RECURSOS.includes(a.recibe) || a.da === a.recibe) err('Intercambio no válido');
    const tasa = tasaBanca(s, seat, a.da);
    if (s.mano[seat][a.da] < tasa) err(`Necesitas ${tasa} de ${NOMBRE[a.da].toLowerCase()}`);
    if (s.banco[a.recibe] < 1) err('El banco no tiene ese recurso');
    s.mano[seat][a.da] -= tasa; s.banco[a.da] += tasa;
    dar(s, seat, a.recibe, 1);
    anotar(s, seat, `🏦 ${nom(s, seat)} cambia ${tasa}${EMOJI[a.da]} por 1${EMOJI[a.recibe]} (${tasa}:1).`);
    apuntar(s, 'banca');
  },

  /** Cumplir un encargo a la vista. En los de pícaro, `victima` elige a quién robar si hay varios empatados. */
  encargo(s, a, seat) {
    if (seat !== s.turno) err('No es tu turno');
    if (!s.encargos) err('Esta partida no tiene encargos');
    if (s.fase !== 'principal') err('Los encargos se cumplen después de tirar los dados');
    if (s.encargos.hecho) err('Solo puedes cumplir uno por turno');
    const i = s.encargos.vista.findIndex((x) => x.id === a.id);
    if (i < 0) err('Ese encargo no está a la vista');
    const e = ENCARGOS[a.id];
    if (!encargoListo(s, seat, a.id)) err('Aún no cumples ese encargo');
    let victima = null;
    if (e.picaro) {
      const l = robables(s, seat);
      if (l.length === 1) victima = l[0];
      else if (l.length > 1) { if (!l.includes(a.victima)) err('Elige a quién robarle la medalla'); victima = a.victima; }
    }
    if (e.da) pagar(s, seat, e.da);
    s.medallas[seat]++;
    if (victima !== null) s.medallas[victima]--;
    if (victima !== null) anotar(s, seat, `🦊 ${nom(s, seat)} cumple «${e.nombre}» y le roba una medalla a ${nom(s, victima)}.`, null, { enc: a.id, victima });
    else anotar(s, seat, `🏅 ${nom(s, seat)} cumple «${e.nombre}» y gana una medalla.`, null, { enc: a.id });
    s.encargos.vista.splice(i, 1);
    s.encargos.hecho = true; s.encargos.ultimo = s.turnoN;
    reponerEncargos(s);
  },

  terminarTurno(s, a, seat) {
    if (seat !== s.turno) err('No es tu turno');
    if (s.fase !== 'principal') err('Debes tirar los dados y resolver el turno antes de pasar');
    const d = s.dev[seat];
    d.c.push(...d.n); d.n = [];
    s.devJugada = false; s.hecho = {};
    s.turno = (s.turno + 1) % s.n;
    s.turnoN++;
    s.fase = 'pre';
    anotar(s, s.turno, `Turno de ${nom(s, s.turno)}.`);
    if (s.turnoN >= s.n && (!s.evento || s.turnoN - s.evento.n >= TURNOS_EVENTO)) sacarEvento(s); // el primero, tras la primera ronda
    if (s.encargos) {
      s.encargos.hecho = false;
      if (s.turnoN - s.encargos.ultimo >= RONDAS_ENCARGO * s.n) {
        const fuera = ENCARGOS[s.encargos.vista.shift().id];
        s.encargos.ultimo = s.turnoN;
        reponerEncargos(s);
        anotar(s, null, `📌 Nadie cumple «${fuera.nombre}»: llega otro encargo.`);
      }
    }
    comprobarBloqueo(s);
  },
};

function construirSetup(s, a, seat) {
  const st = s.setup;
  if (st.paso === 'poblado') {
    if (a.tipo !== 'poblado') err('Coloca primero un poblado');
    if (!esValidoPoblado(s, seat, a.id, true)) err('Lugar no válido para el poblado');
    s.edif[a.id] = { o: seat, c: 0 };
    st.ultimo = a.id; st.paso = 'carretera';
    anotar(s, seat, `🏠 ${nom(s, seat)} coloca un poblado.`);
    if (st.i >= s.n) { // segundo poblado: recursos iniciales
      const txt = [];
      for (const hi of getGeo().verts[a.id].hexes) {
        const t = s.tablero.hexes[hi].t;
        if (t !== 'desierto' && s.banco[t] > 0) { dar(s, seat, t, 1); txt.push(EMOJI[t]); }
      }
      if (txt.length) anotar(s, seat, `${nom(s, seat)} recibe ${txt.join(' ')}.`);
    }
  } else {
    if (a.tipo !== 'carretera') err('Ahora coloca una carretera junto a tu poblado');
    if (!esValidaCarretera(s, seat, a.id, st.ultimo)) err('La carretera debe tocar tu poblado recién colocado');
    s.carr[a.id] = seat;
    anotar(s, seat, `🛣️ ${nom(s, seat)} coloca una carretera.`);
    st.i++; st.paso = 'poblado'; st.ultimo = null;
    if (st.i >= 2 * s.n) { s.fase = 'pre'; s.turno = 0; if (s.encargos) reponerEncargos(s); anotar(s, null, '🔢 ¡Se revelan las fichas de número!'); anotar(s, 0, `¡Fin de la colocación! Turno de ${nom(s, 0)}.`); } // sin evento en la primera ronda
    else s.turno = s.orden[st.i];
  }
}

/** Aplica una acción de `seat` y devuelve un NUEVO estado. Lanza ReglaError si es ilegal. */
/** `enSitio` modifica el propio estado, sin copiarlo (solo para las simulaciones del bot, que ya usan una copia). */
export function aplicar(estado, accion, seat, rng = Math.random, enSitio = false) {
  _rng = rng;
  const s = enSitio ? estado : JSON.parse(JSON.stringify(estado));
  if (s.ganador !== null) err('La partida ya terminó');
  const fn = ACC[accion.t];
  if (!fn) err('Acción desconocida');
  if (!(seat >= 0 && seat < s.n)) err('Jugador no válido');
  fn(s, accion, seat);
  if (!enSitio || accion.t === 'construir' || accion.t === 'jugarDesarrollo') recalcular(s); // lo demás no cambia ruta ni ejército
  comprobarVictoria(s);
  return s;
}
