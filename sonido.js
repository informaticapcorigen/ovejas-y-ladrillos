/* ============================================================================
 * sonido.js — Efectos de sonido generados con Web Audio (sin archivos de audio)
 * ----------------------------------------------------------------------------
 * sonar('dados' | 'poblado' | 'ciudad' | 'carretera' | 'ladron' | 'robo' | 'carta' | 'banca' |
 *        'envio' | 'cobrar' | 'turno' | 'siete' | 'descarte' | 'victoria' | 'bonus' | 'error')
 * El navegador exige un toque del usuario antes de emitir sonido: app.js llama a
 * desbloquear() en el primer toque.
 * ========================================================================== */
import { getCtx } from './audioctx.js';
let ctx = null;
let activo = localStorage.getItem('cdv_sonido') !== '0';
let maestro = null;

export const sonidoActivo = () => activo;
export function activarSonido(v) { activo = !!v; localStorage.setItem('cdv_sonido', activo ? '1' : '0'); }

function ac() {
  const c = getCtx();
  if (!c) return null;
  if (c !== ctx) { // primera vez (o contexto nuevo): crea el volumen maestro de los efectos
    ctx = c;
    maestro = ctx.createGain();
    maestro.gain.value = 0.7;
    maestro.connect(ctx.destination);
  }
  return ctx;
}
export function desbloquear() { ac(); }

/** Tono con envolvente; f2 hace un deslizamiento de frecuencia. */
function tono(t0, f, dur, { tipo = 'sine', vol = 0.2, f2 = null, ataque = 0.005 } = {}) {
  const c = ctx, o = c.createOscillator(), g = c.createGain();
  o.type = tipo;
  o.frequency.setValueAtTime(f, t0);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + ataque);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(maestro);
  o.start(t0); o.stop(t0 + dur + 0.02);
}

/** Ráfaga de ruido filtrado (golpes, papel, dados…). */
function ruido(t0, dur, { vol = 0.25, freq = 1500, q = 1, tipo = 'bandpass' } = {}) {
  const c = ctx, n = Math.max(1, Math.floor(c.sampleRate * dur));
  const buf = c.createBuffer(1, n, c.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = buf; f.type = tipo; f.frequency.value = freq; f.Q.value = q;
  g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(f); f.connect(g); g.connect(maestro);
  s.start(t0);
}

const golpe = (t, f = 160, vol = 0.35) => { tono(t, f, 0.12, { tipo: 'triangle', vol, f2: f * 0.5 }); ruido(t, 0.05, { vol: vol * 0.7, freq: 900, q: 0.8 }); };
const moneda = (t, f = 1800, vol = 0.12) => { tono(t, f, 0.18, { tipo: 'sine', vol }); tono(t, f * 1.5, 0.12, { tipo: 'sine', vol: vol * 0.5 }); };

const SONIDOS = {
  dados(t) { for (let i = 0; i < 7; i++) { const x = t + i * 0.075 + Math.random() * 0.02; ruido(x, 0.04, { vol: 0.28, freq: 1200 + Math.random() * 1800, q: 2 }); tono(x, 220 + Math.random() * 160, 0.05, { tipo: 'square', vol: 0.04 }); } golpe(t + 0.62, 140, 0.3); },
  poblado(t) { golpe(t, 180); golpe(t + 0.09, 220, 0.28); tono(t + 0.2, 523, 0.25, { tipo: 'triangle', vol: 0.12 }); tono(t + 0.26, 659, 0.3, { tipo: 'triangle', vol: 0.12 }); },
  ciudad(t) { golpe(t, 120, 0.4); golpe(t + 0.1, 150, 0.32); [392, 494, 587, 784].forEach((f, i) => tono(t + 0.22 + i * 0.1, f, 0.45, { tipo: 'triangle', vol: 0.13 })); tono(t + 0.25, 98, 0.8, { tipo: 'sine', vol: 0.12 }); },
  carretera(t) { golpe(t, 200, 0.28); golpe(t + 0.11, 240, 0.24); },
  ladron(t) { tono(t, 220, 0.6, { tipo: 'sawtooth', vol: 0.12, f2: 55 }); tono(t + 0.05, 110, 0.7, { tipo: 'sine', vol: 0.22, f2: 40 }); },
  robo(t) { ruido(t, 0.25, { vol: 0.18, freq: 600, q: 0.6 }); tono(t + 0.05, 700, 0.25, { tipo: 'triangle', vol: 0.1, f2: 220 }); tono(t + 0.28, 330, 0.2, { tipo: 'square', vol: 0.05, f2: 260 }); },
  carta(t) { ruido(t, 0.16, { vol: 0.22, freq: 3500, q: 0.7, tipo: 'highpass' }); ruido(t + 0.1, 0.1, { vol: 0.14, freq: 4500, q: 0.7, tipo: 'highpass' }); tono(t + 0.16, 880, 0.1, { tipo: 'sine', vol: 0.06 }); },
  banca(t) { moneda(t, 1760); moneda(t + 0.09, 2093); moneda(t + 0.19, 1568, 0.1); },
  envio(t) { moneda(t, 1319, 0.1); moneda(t + 0.12, 1760, 0.1); },
  cobrar(t) { [1568, 1976, 2349].forEach((f, i) => moneda(t + i * 0.07, f, 0.07)); },
  turno(t) { tono(t, 784, 0.28, { tipo: 'sine', vol: 0.16 }); tono(t + 0.14, 1175, 0.45, { tipo: 'sine', vol: 0.16 }); },
  siete(t) { tono(t, 196, 0.5, { tipo: 'sawtooth', vol: 0.12, f2: 185 }); tono(t + 0.3, 147, 0.7, { tipo: 'sawtooth', vol: 0.14, f2: 138 }); tono(t, 73, 1.0, { tipo: 'sine', vol: 0.2 }); },
  descarte(t) { ruido(t, 0.3, { vol: 0.2, freq: 900, q: 0.5 }); tono(t + 0.05, 300, 0.3, { tipo: 'triangle', vol: 0.08, f2: 120 }); },
  victoria(t) { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tono(t + i * 0.14, f, 0.5, { tipo: 'triangle', vol: 0.16 })); [262, 330, 392].forEach((f) => tono(t + 0.9, f, 1.2, { tipo: 'sine', vol: 0.12 })); },
  bonus(t) { [659, 880, 1175].forEach((f, i) => tono(t + i * 0.1, f, 0.35, { tipo: 'triangle', vol: 0.14 })); },
  error(t) { tono(t, 180, 0.18, { tipo: 'square', vol: 0.07, f2: 140 }); },
};

export function sonar(nombre, retraso = 0) {
  if (!activo) return;
  const f = SONIDOS[nombre];
  if (!f) return;
  const c = ac();
  if (!c) return;
  try { f(c.currentTime + 0.02 + retraso); } catch (e) { /* sin audio: no pasa nada */ }
}
