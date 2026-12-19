/* ============================================================================
 * musica.js — Música de fondo en bucle
 * ----------------------------------------------------------------------------
 * Reproduce assets/audio/musica.mp3 en bucle. Si el archivo no existe no pasa nada
 * (no da error y musicaDisponible() devuelve false).
 * El navegador solo permite sonar tras un toque del usuario: app.js llama a
 * iniciarMusica() en el primer toque. Se pausa sola al cambiar de pestaña.
 * ========================================================================== */
import { getCtx } from './audioctx.js';
const RUTA = new URL('assets/audio/musica.mp3', import.meta.url).href;
const VOLUMEN = 0.28; // más bajo que los efectos de sonido

let audio = null;
let disponible = null; // null = aún no se sabe, true/false cuando carga o falla
let activa = localStorage.getItem('cdv_musica') !== '0';
let iniciada = false;
let ganancia = null; // volumen de la música dentro del grafo de Web Audio
let bajada = false;

export const musicaActiva = () => activa;
/** false solo si se ha comprobado que el archivo no existe. */
export const musicaDisponible = () => disponible !== false;

function crear() {
  if (audio) return audio;
  audio = new Audio();
  audio.loop = true;
  audio.volume = VOLUMEN;
  audio.preload = 'auto';
  audio.addEventListener('canplay', () => { disponible = true; });
  audio.addEventListener('error', () => { disponible = false; iniciada = false; });
  audio.src = RUTA;
  // La música pasa por el mismo contexto Web Audio que efectos y voces: así no se corta cuando suena otra cosa (Safari)
  const c = getCtx();
  if (c) {
    try {
      const fuente = c.createMediaElementSource(audio);
      ganancia = c.createGain();
      ganancia.gain.value = bajada ? VOLUMEN * 0.35 : VOLUMEN;
      fuente.connect(ganancia); ganancia.connect(c.destination);
      audio.volume = 1;
    } catch (e) { ganancia = null; audio.volume = VOLUMEN; }
  }
  return audio;
}

/** Baja la música mientras habla una voz y la sube al terminar. */
export function atenuarMusica(si) {
  bajada = !!si;
  const objetivo = si ? VOLUMEN * 0.35 : VOLUMEN;
  if (ganancia) { const c = getCtx(); ganancia.gain.setTargetAtTime(objetivo, c.currentTime, 0.15); }
  else if (audio) audio.volume = objetivo;
}

export function iniciarMusica() {
  if (!activa) return;
  iniciada = true;
  crear().play().catch(() => { /* bloqueado hasta el próximo toque */ });
}

export function activarMusica(v) {
  activa = !!v;
  localStorage.setItem('cdv_musica', activa ? '1' : '0');
  if (activa) iniciarMusica(); else if (audio) audio.pause();
}

// Pausa al cambiar de pestaña / bloquear el móvil, y reanuda al volver
document.addEventListener('visibilitychange', () => {
  if (!audio) return;
  if (document.hidden) audio.pause();
  else if (activa && iniciada) audio.play().catch(() => {});
});
