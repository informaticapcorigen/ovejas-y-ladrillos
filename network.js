/* ============================================================================
 * network.js — Salas y sincronización en tiempo real
 * ----------------------------------------------------------------------------
 * Dos "almacenes" con la misma interfaz:
 *   · Firebase Realtime Database (si firebase-config.js está rellenado)
 *   · Modo local (localStorage, entre pestañas del mismo navegador) para pruebas
 *
 * Estructura en la base de datos:
 *   salas/CODIGO = {
 *     max, host, fase: 'lobby'|'juego', creada,
 *     jugadores: { pid: { n: nombre, c: color, t: orden } },
 *     juego_tipo: 'encargos' (solo si se juega con Encargos del valle),
 *     juego: "<estado de la partida serializado a JSON>"
 *   }
 * Cada acción de juego es una TRANSACCIÓN: se lee el estado, se aplica la regla
 * (game-rules.js) y se escribe; si dos jugadores actúan a la vez Firebase
 * reintenta, así que nunca se pierde un movimiento.
 * ========================================================================== */
import { firebaseConfig, FIREBASE_LISTO } from './firebase-config.js';
import { crearJuego, aplicar, ReglaError, COLORES } from './game-rules.js';

const FB_VER = '10.12.2';
const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
let modo = 'local';
let store = null;

export const esLocal = () => modo === 'local';

/** Identificador anónimo y persistente de este jugador/dispositivo. */
export function pid() {
  let p = localStorage.getItem('cdv_pid');
  if (!p) {
    p = 'p' + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
    localStorage.setItem('cdv_pid', p);
  }
  return p;
}

/* ------------------------------------------------------------- Almacén Firebase */
async function crearStoreFirebase() {
  // Sin conexión no se espera a Firebase: se juega en local al momento
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('Sin conexión');
  const limite = new Promise((_, ko) => setTimeout(() => ko(new Error('Firebase tarda demasiado')), 8000));
  const [{ initializeApp }, db] = await Promise.race([Promise.all([
    import(`https://www.gstatic.com/firebasejs/${FB_VER}/firebase-app.js`),
    import(`https://www.gstatic.com/firebasejs/${FB_VER}/firebase-database.js`),
  ]), limite]);
  const app = initializeApp(firebaseConfig);
  const base = db.getDatabase(app);
  const R = (code) => db.ref(base, 'salas/' + code);
  const retenidos = new Map(); // listeners "ancla" para que la caché local esté caliente
  return {
    async get(code) { return (await db.get(R(code))).val(); },
    async tx(code, fn) {
      // Firebase puede lanzar la primera pasada con la caché local vacía (cur === null) aunque la sala exista.
      // En ese caso NO abortamos: devolvemos null para que el servidor compare y reintente con el dato real.
      // Si de verdad no existe, la transacción termina con null y se lanza el error guardado.
      let error = null;
      const r = await db.runTransaction(R(code), (cur) => {
        error = null;
        const c = cur === undefined ? null : cur;
        try {
          const v = fn(c);
          return v === undefined && c === null ? null : v;
        } catch (e) { error = e; return c === null ? null : undefined; }
      });
      if (error) throw error;
      return r.snapshot.val();
    },
    listen(code, cb) { return db.onValue(R(code), (snap) => cb(snap.val())); },
    retener(code) { if (!retenidos.has(code)) retenidos.set(code, db.onValue(R(code), () => {})); },
    soltar(code) { const u = retenidos.get(code); if (u) { u(); retenidos.delete(code); } },
  };
}

/* ---------------------------------------------------------------- Almacén local */
function crearStoreLocal() {
  const KEY = 'cdv_local_db';
  const leer = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
  const escribir = (d) => localStorage.setItem(KEY, JSON.stringify(d));
  const oyentes = new Map(); // code -> Set(cb)
  const avisar = (code) => { (oyentes.get(code) || []).forEach((cb) => cb(leer()[code] ?? null)); };
  window.addEventListener('storage', (e) => { if (e.key === KEY) oyentes.forEach((_, code) => avisar(code)); });
  return {
    async get(code) { return leer()[code] ?? null; },
    async tx(code, fn) {
      const d = leer();
      const nuevo = fn(d[code] ?? null);
      if (nuevo === undefined) return d[code] ?? null;
      if (nuevo === null) delete d[code]; else d[code] = nuevo;
      escribir(d);
      avisar(code);
      return nuevo;
    },
    listen(code, cb) {
      if (!oyentes.has(code)) oyentes.set(code, new Set());
      oyentes.get(code).add(cb);
      setTimeout(() => cb(leer()[code] ?? null), 0);
      return () => oyentes.get(code).delete(cb);
    },
    retener() {}, soltar() {},
  };
}

let storeOnline = null, storeLocal = null, modoOnline = 'local';

/** Arranca la red. Devuelve 'firebase' o 'local' (si Firebase no está configurado o falla). */
export async function iniciarRed() {
  if (!storeLocal) storeLocal = crearStoreLocal();
  if (!storeOnline) {
    if (FIREBASE_LISTO) {
      try { storeOnline = await crearStoreFirebase(); modoOnline = 'firebase'; }
      catch (e) { console.error('Firebase no disponible, usando modo local', e); storeOnline = storeLocal; modoOnline = 'local'; }
    } else { storeOnline = storeLocal; modoOnline = 'local'; }
  }
  return usarOnline();
}
/** Partida en solitario contra bots: usa el almacén local (sin Firebase ni compartir enlace). */
export function usarLocal() { store = storeLocal; modo = 'local'; return modo; }
/** Partida con amigos: Firebase (o local si no está configurado). */
export function usarOnline() { store = storeOnline; modo = modoOnline; return modo; }
export const firebaseActivo = () => modoOnline === 'firebase';

/* ------------------------------------------------------------------ Salas */
const limpiar = (t) => String(t || '').replace(/[<>]/g, '').trim().slice(0, 14);
export const normalizarCodigo = (c) => String(c || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);

function hidratar(v) {
  if (!v) return null;
  return { ...v, jugadores: v.jugadores || {}, juego: v.juego ? JSON.parse(v.juego) : null };
}

/* Los encargos se guardan en juego_tipo, un campo que ya admiten las reglas publicadas en Firebase. */
const CON_ENCARGOS = 'encargos';
export const conEncargos = (sala) => sala.juego_tipo === CON_ENCARGOS;

export async function crearSala({ nombre, color, max, puntos, eventos, encargos }) {
  nombre = limpiar(nombre);
  if (!nombre) throw new Error('Escribe tu nombre');
  for (let i = 0; i < 12; i++) {
    let code = '';
    for (let k = 0; k < 4; k++) code += LETRAS[Math.floor(Math.random() * LETRAS.length)];
    let creada = false;
    await store.tx(code, (cur) => {
      if (cur) return undefined;
      creada = true;
      return { max: max === 3 ? 3 : 4, puntos: [10, 12, 15].includes(puntos) ? puntos : 10, eventos: !!eventos, ...(encargos ? { juego_tipo: CON_ENCARGOS } : {}), host: pid(), fase: 'lobby', creada: Date.now(), jugadores: { [pid()]: { n: nombre, c: color, t: Date.now() } } };
    });
    if (creada) { store.retener(code); return code; }
  }
  throw new Error('No se pudo crear la sala, inténtalo de nuevo');
}

export async function unirseSala(code, { nombre, color }) {
  code = normalizarCodigo(code);
  nombre = limpiar(nombre);
  if (!nombre) throw new Error('Escribe tu nombre');
  if (code.length < 4) throw new Error('Código de sala no válido');
  const existe = await store.get(code);
  if (!existe) throw new Error('No existe ninguna sala con ese código');
  store.retener(code);
  try {
    await store.tx(code, (sala) => {
      if (!sala) throw new Error('No existe ninguna sala con ese código');
      const js = sala.jugadores || {};
      const yo = pid();
      if (js[yo]) return undefined; // ya estaba dentro: reconectar
      if (sala.fase !== 'lobby') throw new Error('Esa partida ya ha comenzado');
      if (Object.keys(js).length >= sala.max) throw new Error('La sala está llena');
      // Si el color elegido ya lo tiene otro jugador, se asigna el primero libre (se puede cambiar en el lobby)
      const usados = new Set(Object.values(js).map((j) => j.c));
      const libre = usados.has(color) ? (COLORES.find((c) => !usados.has(c.id)) || COLORES[0]).id : color;
      js[yo] = { n: nombre, c: libre, t: Date.now() };
      sala.jugadores = js;
      return sala;
    });
  } catch (e) { store.soltar(code); throw e; }
  return code;
}

export function suscribir(code, cb) {
  return store.listen(code, (v) => cb(hidratar(v)));
}

/** El anfitrión cambia los puntos para ganar mientras está en el lobby. */
export async function cambiarPuntos(code, puntos) {
  await store.tx(code, (sala) => {
    if (!sala || sala.fase !== 'lobby' || sala.host !== pid()) return undefined;
    if (![10, 12, 15].includes(puntos)) throw new Error('Puntos no válidos');
    sala.puntos = puntos;
    return sala;
  });
}

/** El anfitrión activa o desactiva los Eventos del valle mientras está en el lobby. */
export async function cambiarEventos(code, activos) {
  await store.tx(code, (sala) => {
    if (!sala || sala.fase !== 'lobby' || sala.host !== pid()) return undefined;
    sala.eventos = !!activos;
    return sala;
  });
}

/** El anfitrión activa o desactiva los Encargos del valle mientras está en el lobby. */
export async function cambiarEncargos(code, activos) {
  await store.tx(code, (sala) => {
    if (!sala || sala.fase !== 'lobby' || sala.host !== pid()) return undefined;
    if (activos) sala.juego_tipo = CON_ENCARGOS; else delete sala.juego_tipo;
    return sala;
  });
}

export async function cambiarColor(code, color) {
  await store.tx(code, (sala) => {
    if (!sala || sala.fase !== 'lobby' || !sala.jugadores[pid()]) return undefined;
    if (Object.entries(sala.jugadores).some(([k, j]) => k !== pid() && j.c === color)) throw new Error('Ese color ya está ocupado');
    sala.jugadores[pid()].c = color;
    return sala;
  });
}

export async function salirSala(code) {
  try {
    await store.tx(code, (sala) => {
      if (!sala || sala.fase !== 'lobby') return undefined;
      delete sala.jugadores[pid()];
      const resto = Object.entries(sala.jugadores).sort((a, b) => a[1].t - b[1].t);
      if (!resto.length) return null; // sala vacía: se borra
      if (sala.host === pid()) sala.host = resto[0][0];
      return sala;
    });
  } catch (e) { /* sin conexión: da igual */ }
  store.soltar(code);
}

/** Borra una sala (solo se usa para abandonar una partida en solitario contra bots). */
export async function abandonarSala(code) {
  try { await store.tx(code, () => null); } catch (e) { /* ya no existe */ }
  store.soltar(code);
}

export async function iniciarPartida(code) {
  await store.tx(code, (sala) => {
    if (!sala) throw new Error('La sala no existe');
    if (sala.fase !== 'lobby') return undefined;
    if (sala.host !== pid()) throw new Error('Solo el anfitrión puede empezar');
    const js = Object.entries(sala.jugadores).sort((a, b) => a[1].t - b[1].t);
    if (js.length < 3) throw new Error('Hacen falta al menos 3 jugadores');
    const estado = crearJuego(js.map(([id, j]) => ({ id, nombre: j.n, color: j.c, bot: !!j.bot, local: !!j.loc, nivel: j.niv || 2 })), Math.random, { puntos: sala.puntos, eventos: !!sala.eventos, encargos: conEncargos(sala) });
    sala.fase = 'juego';
    sala.juego = JSON.stringify(estado);
    return sala;
  });
}

/** Envía una acción de juego. `seat` = asiento que actúa. Lanza Error con mensaje legible. */
export async function accion(code, acc, seat) {
  await store.tx(code, (sala) => {
    if (!sala || sala.fase !== 'juego') throw new Error('La partida no está en curso');
    const s = JSON.parse(sala.juego);
    const j = s.jugadores[seat];
    if (!j || (!j.bot && !j.local && j.id !== pid())) throw new Error('No eres ese jugador');
    sala.juego = JSON.stringify(aplicar(s, acc, seat));
    return sala;
  });
}

const NOMBRES_BOT = ['Aldric', 'Brenna', 'Corwin', 'Dalia'];

/** Añade un bot (jugador automático) a la sala. Lo ejecuta el navegador del anfitrión. */
export async function anadirBot(code, nivel = 2) {
  await store.tx(code, (sala) => {
    if (!sala || sala.fase !== 'lobby') return undefined;
    if (sala.host !== pid()) throw new Error('Solo el anfitrión puede añadir bots');
    const js = sala.jugadores;
    if (Object.keys(js).length >= sala.max) throw new Error('La sala está llena');
    const usados = new Set(Object.values(js).map((j) => j.c));
    const color = (COLORES.find((c) => !usados.has(c.id)) || COLORES[0]).id;
    const nombres = new Set(Object.values(js).map((j) => j.n));
    const nombre = 'Bot ' + (NOMBRES_BOT.find((x) => !nombres.has('Bot ' + x)) || 'X' + Date.now() % 100);
    const id = 'bot' + Math.random().toString(36).slice(2, 7);
    js[id] = { n: nombre, c: color, t: Date.now(), bot: 1, niv: nivel };
    return sala;
  });
}

/** Segundo jugador humano que comparte este dispositivo (solo en partidas locales). */
export async function anadirLocal(code, nombre) {
  await store.tx(code, (sala) => {
    if (!sala || sala.fase !== 'lobby') return undefined;
    if (sala.host !== pid()) throw new Error('Solo el anfitrión puede añadir jugadores');
    const js = sala.jugadores;
    if (Object.keys(js).length >= sala.max) throw new Error('La sala está llena');
    const usados = new Set(Object.values(js).map((j) => j.c));
    const color = (COLORES.find((c) => !usados.has(c.id)) || COLORES[0]).id;
    js['loc' + Math.random().toString(36).slice(2, 7)] = { n: nombre, c: color, t: Date.now(), loc: 1 };
    return sala;
  });
}

export async function quitarBot(code, botId) {
  await store.tx(code, (sala) => {
    if (!sala || sala.fase !== 'lobby' || sala.host !== pid()) return undefined;
    if (sala.jugadores[botId] && sala.jugadores[botId].bot) delete sala.jugadores[botId];
    return sala;
  });
}

export { ReglaError };
