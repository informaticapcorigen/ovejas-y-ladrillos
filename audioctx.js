/* ============================================================================
 * audioctx.js — Un único AudioContext compartido por efectos, música y voces
 * ----------------------------------------------------------------------------
 * Safari (iPhone) solo deja sonar un <audio> a la vez y solo desbloquea el audio
 * tras un toque. Con un contexto Web Audio compartido, efectos + música + voces
 * se mezclan sin cortarse, y un solo toque lo desbloquea todo.
 * Los móviles solo aceptan el desbloqueo al LEVANTAR el dedo (pointerup, touchend,
 * click), no al apoyarlo; y iOS puede dejar el contexto 'interrupted' (llamada,
 * bloqueo de pantalla), así que se reintenta en cada toque.
 * ========================================================================== */
let ctx = null;

export function getCtx() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  if (ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
  return ctx;
}
export const audioListo = () => !!ctx && ctx.state === 'running';

/** Toca una muestra de silencio dentro del gesto: es lo que de verdad desbloquea el audio en iOS. */
export function despertarAudio() {
  const c = getCtx();
  if (!c) return;
  try {
    const b = c.createBuffer(1, 1, 22050);
    const s = c.createBufferSource();
    s.buffer = b; s.connect(c.destination); s.start(0);
  } catch (e) { /* nada */ }
}

['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'].forEach((ev) =>
  document.addEventListener(ev, () => { if (!audioListo()) despertarAudio(); }, { capture: true, passive: true }));
document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx) getCtx(); });
