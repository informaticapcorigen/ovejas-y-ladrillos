/* ============================================================================
 * voz.js — Locución del juego
 * ----------------------------------------------------------------------------
 * decir('poblado') reproduce assets/voces/poblado.mp3 mediante Web Audio (mezcla
 * con la música y los efectos, y no se bloquea en iPhone). Si el archivo no
 * existe y el respaldo está activado a mano, lee el texto de voces.json con la voz del dispositivo.
 * Mientras habla una voz, la música baja de volumen. Nunca suenan dos a la vez:
 * como mucho espera UNA frase, según su importancia, y caduca si llega tarde.
 * Los archivos se generan con tools/generar_voces.py (ElevenLabs).
 * ========================================================================== */
import { getCtx } from './audioctx.js';
import { atenuarMusica } from './musica.js';

const BASE = new URL('assets/voces/', import.meta.url).href;
const CATALOGO_URL = new URL('voces.json', import.meta.url).href;

let catalogo = {};
let variantes = {}; // 'robo' -> ['robo', 'robo_2', ...]
const catalogoListo = fetch(CATALOGO_URL).then((r) => r.json()).then((j) => {
  catalogo = j;
  variantes = {};
  for (const id of Object.keys(j)) {
    const m = id.match(/^(.*)_(\d+)$/);
    const base = m && j[m[1]] ? m[1] : id; // num_2 es un id propio, no una variante de «num»
    (variantes[base] = variantes[base] || []).push(id);
  }
}).catch(() => {});
/** Una de las variantes grabadas de la frase, al azar. */
const variante = (id) => { const l = variantes[id]; return l && l.length ? l[Math.floor(Math.random() * l.length)] : id; };

let activa = localStorage.getItem('cdv_voz') !== '0';
// La voz robótica del navegador solo se usa si se activa a mano (localStorage cdv_voz_navegador = 1): ya existen todos los audios grabados.
const RESPALDO_NAVEGADOR = localStorage.getItem('cdv_voz_navegador') === '1';
let espera = null;            // única frase pendiente: { id, p, t }
let tanda = 0;                // cambia al silenciar, para anular la cadena en curso
const buffers = new Map();    // id -> AudioBuffer ya decodificado
const sinArchivo = new Set(); // ids cuyo mp3 no existe: no se vuelve a intentar
let hablando = false;
let fuente = null;

export const vozActiva = () => activa;
export function activarVoz(v) {
  activa = !!v;
  localStorage.setItem('cdv_voz', activa ? '1' : '0');
  if (!activa) { espera = null; parar(); }
}

function parar() {
  try { if ('speechSynthesis' in window) speechSynthesis.cancel(); } catch (e) { /* nada */ }
  if (fuente) { try { fuente.stop(); } catch (e) { /* ya parada */ } fuente = null; }
  tanda++;
  hablando = false;
  atenuarMusica(false);
}

/** Importancia: 3 momentos clave, 2 útiles, 1 ambiente (solo suena si no hay nadie hablando). */
function importancia(id) {
  if (/^(victoria|siete|camino_largo|mayor_guardia|inicio|numeros)(_\d+)?$|^ev_|_gana$/.test(id)) return 3;
  if (/^(num_|robo|bandido|tu_turno)|_robado/.test(id)) return 2;
  return 1;
}
const CADUCA = { 2: 3500, 3: 9000 }; // ms que puede esperar antes de quedarse vieja
const PAUSA = 350;                   // silencio entre una frase y la siguiente

export function decir(id) {
  if (!activa || !id || document.hidden) return;
  id = variante(id);
  const p = importancia(id);
  if (!hablando) return hablar(id);
  if (p > 1 && (!espera || (!espera.id.startsWith('victoria') && p >= espera.p))) espera = { id, p, t: Date.now() };
}

async function hablar(id) {
  const mia = tanda;
  hablando = true;
  atenuarMusica(true);
  const ok = await reproducirArchivo(id);
  if (!ok && RESPALDO_NAVEGADOR && mia === tanda) await hablarTTS(id);
  await new Promise((r) => setTimeout(r, PAUSA));
  if (mia !== tanda) return; // se silenció mientras tanto
  const e = espera; espera = null;
  if (e && (e.id.startsWith('victoria') || Date.now() - e.t < CADUCA[e.p])) return hablar(e.id);
  hablando = false;
  atenuarMusica(false);
}

function decodificar(datos) {
  const c = getCtx();
  return new Promise((ok, ko) => { const p = c.decodeAudioData(datos, ok, ko); if (p && p.catch) p.catch(ko); });
}

/** Descarga y decodifica assets/voces/<id>.mp3 (una sola vez). */
async function cargar(id) {
  if (buffers.has(id)) return buffers.get(id);
  if (sinArchivo.has(id) || !getCtx()) return null;
  try {
    const r = await fetch(BASE + id + '.mp3');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const b = await decodificar(await r.arrayBuffer());
    buffers.set(id, b);
    return b;
  } catch (e) { sinArchivo.add(id); return null; }
}

/** Precarga todas las voces tras el primer toque, para que suenen sin retraso. */
export async function precargarVoces() {
  await catalogoListo;
  for (const id of Object.keys(catalogo)) { await cargar(id); await new Promise((r) => setTimeout(r, 30)); }
}

/** Reproduce la voz grabada. Devuelve true si sonó, false si no existe o falla. */
async function reproducirArchivo(id) {
  const b = await cargar(id);
  if (!b) return false;
  const c = getCtx();
  return new Promise((resolver) => {
    let fin = false;
    const acabar = (ok) => { if (fin) return; fin = true; clearTimeout(t); fuente = null; resolver(ok); };
    // seguro: nunca se queda colgado, y la corta para que no reaparezca encima de la siguiente
    const t = setTimeout(() => { try { if (fuente) fuente.stop(); } catch (e) { /* ya parada */ } acabar(true); }, (b.duration + 1.5) * 1000);
    try {
      const s = c.createBufferSource();
      s.buffer = b;
      s.connect(c.destination);
      s.onended = () => acabar(true);
      fuente = s;
      s.start();
    } catch (e) { acabar(false); }
  });
}

let vozElegida = null;
function elegirVoz() {
  if (vozElegida) return vozElegida;
  const vs = speechSynthesis.getVoices();
  if (!vs.length) return null;
  const es = vs.filter((v) => /^es([-_]|$)/i.test(v.lang));
  vozElegida = es.find((v) => /natural|neural|online/i.test(v.name) && /es[-_]ES/i.test(v.lang)) ||
    es.find((v) => /es[-_]ES/i.test(v.lang)) || es[0] || null;
  return vozElegida;
}
if ('speechSynthesis' in window) speechSynthesis.addEventListener('voiceschanged', () => { vozElegida = null; });

/** Respaldo: lee la frase con la voz del dispositivo. */
function hablarTTS(id) {
  return new Promise((resolver) => {
    const e = catalogo[id];
    const texto = e && (e.texto || e);
    if (!texto || !('speechSynthesis' in window)) return resolver();
    try {
      const u = new SpeechSynthesisUtterance(texto);
      const ladron = e && e.voz === 'bandido';
      u.lang = 'es-ES'; u.rate = ladron ? 1.1 : 1; u.pitch = ladron ? 0.6 : 1; u.volume = 1; // el bandido, más grave y rápido
      const v = elegirVoz(); if (v) u.voice = v;
      const t = setTimeout(resolver, 7000);
      u.onend = u.onerror = () => { clearTimeout(t); resolver(); };
      speechSynthesis.speak(u);
    } catch (err) { resolver(); }
  });
}
