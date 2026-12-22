/* ============================================================================
 * app.js — Interfaz y flujo de Sheeping Bricks (Ovejas y Ladrillos)
 * ========================================================================== */
import * as R from './game-rules.js';
import * as N from './network.js';
import * as BOT from './bot.js';
import { sonar, desbloquear, sonidoActivo, activarSonido } from './sonido.js';
import { decir, vozActiva, activarVoz, precargarVoces } from './voz.js';
import { audioListo } from './audioctx.js';
import { iniciarMusica, musicaActiva, activarMusica, musicaDisponible } from './musica.js';
import { crearTableroVista, precargarAssets, assetsOk, iconoRecurso, urlAsset } from './board-renderer.js';

const $ = (s) => document.querySelector(s);
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DADOS = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const FASES = {
  setup: 'Colocación inicial', pre: 'Negociación previa', principal: 'Comercio y construcción',
  descarte: 'Descarte por el 7', ladron: 'Mover al bandido', robar: 'Robar una carta',
  carreteras: 'Carreteras gratis', fin: 'Fin de la partida',
};

const app = {
  puntos: +(localStorage.getItem('cdv_puntos') || 10), eventos: localStorage.getItem('cdv_eventos') === '1', encargos: localStorage.getItem('cdv_encargos') === '1', nivel: +(localStorage.getItem('cdv_nivel') || 2), pid: null, nombre: '', color: 'rojo', sala: null, room: null, juego: null, unsub: null, solo: false, vista: null, botT: null, botFallos: 0,
  ui: { nlog: null, colocando: null, modalKey: null, modalFn: null, desc: {}, dadosN: null, animando: false, pendiente: false },
  board: null, modo: 'local',
};

/* ================================================================ Utilidades UI */
let toastT = null;
function toast(msg, mal = false, aviso = false) { // aviso: grande y más rato, para lo que no debe pasar desapercibido
  const t = $('#toast');
  t.textContent = msg; t.className = 'ver' + (mal ? ' mal' : '') + (aviso ? ' aviso' : '');
  if (mal) sonar('error');
  clearTimeout(toastT); toastT = setTimeout(() => (t.className = ''), aviso ? 6000 : mal ? 3200 : 2000);
}
function mostrar(id) {
  ['inicio', 'lobby', 'juego'].forEach((p) => ($('#pantalla-' + p).hidden = p !== id));
}
function abrirModal(html, { cerrable = true, key = null, refrescar = null } = {}) {
  const m = $('#modal');
  m.innerHTML = html;
  $('#modal-fondo').hidden = false;
  app.ui.modalKey = key; app.ui.modalFn = refrescar; app.ui.cerrable = cerrable;
  const x = m.querySelector('.m-x');
  if (x) x.onclick = cerrarModal;
}
function cerrarModal() {
  $('#modal-fondo').hidden = true; $('#modal').innerHTML = '';
  app.ui.modalKey = null; app.ui.modalFn = null;
}
$('#modal-fondo').addEventListener('click', (e) => { if (e.target.id === 'modal-fondo' && app.ui.cerrable) cerrarModal(); });
const cab = (t, cerrable = true) => `<div class="m-tit"><h3>${t}</h3>${cerrable ? '<button class="m-x" aria-label="Cerrar">✕</button>' : ''}</div>`;
const AVISO_VOZ = '<p class="nota-voz">💬 Recuerda conectar por WhatsApp o Discord de voz para negociar los intercambios.</p>';

function costeHtml(coste, tam = 20) {
  return Object.entries(coste).map(([r, n]) => `<span>${n}${iconoRecurso(r, tam)}</span>`).join('');
}
function manoHtml(c) { // "2🌲 1🧱"
  return R.RECURSOS.filter((r) => c[r]).map((r) => `${c[r]}${R.EMOJI[r]}`).join(' ');
}

/* ================================================================== Estado local */
function guardarPrefs() {
  localStorage.setItem('cdv_nombre', app.nombre); localStorage.setItem('cdv_color', app.color);
}
function seatReal() {
  const s = app.juego;
  return s ? s.jugadores.findIndex((p) => p.id === app.pid) : -1;
}
/* Partida local con 2 personas: el asiento «activo» cambia según de quién sea el turno (o el descarte). */
const hayLocal = () => !!(app.juego && app.juego.jugadores.some((p) => p.local));
const esHumanoLocal = (s, i) => !s.jugadores[i].bot && (s.jugadores[i].local || s.jugadores[i].id === app.pid);
const miSeat = () => (hayLocal() && app.vista !== null && app.vista !== undefined ? app.vista : seatReal());
function seatNecesario(s) {
  if (s.fase === 'descarte') {
    const k = Object.keys(s.descarte).map(Number).find((i) => esHumanoLocal(s, i));
    if (k !== undefined) return k;
  }
  if (esHumanoLocal(s, s.turno)) return s.turno;
  return app.vista !== null && app.vista !== undefined && esHumanoLocal(s, app.vista) ? app.vista : seatReal();
}
/** Si cambia la persona que tiene que jugar, muestra la pantalla de relevo (no hace falta durante la colocación inicial). */
function actualizarVista(s) {
  if (!s.jugadores.some((p) => p.local)) { app.vista = null; return; }
  const nuevo = seatNecesario(s), antes = app.vista;
  if (nuevo === antes) return;
  app.vista = nuevo;
  if (s.fase === 'setup' || s.ganador !== null) return;
  const j = s.jugadores[nuevo];
  app.ui.cubierto = true;
  $('#pasa-ico').innerHTML = `<span class="pt-dot" style="display:inline-block;width:46px;height:46px;border-radius:50%;background:${R.colorHex(j.color)}"></span>`;
  $('#pasa-tit').textContent = `Pasa el dispositivo a ${j.nombre}`;
  $('#pasa-ok').textContent = `Soy ${j.nombre}`;
  $('#pasa').hidden = false;
}
$('#pasa-ok').onclick = () => { app.ui.cubierto = false; $('#pasa').hidden = true; programarBots(); };
/* Velocidad del juego: ritmo de los bots y duración de la animación de los dados */
const VEL = {
  normal: { setup: 1700, principal: 2300, otro: 2500, dados: 1300, pausa: 800 },
  alta: { setup: 650, principal: 1000, otro: 1200, dados: 720, pausa: 150 },
};
app.vel = localStorage.getItem('cdv_velocidad') === 'alta' ? 'alta' : 'normal';
const NOMBRE_VEL = { normal: 'Normal', alta: 'Alta' };
function cambiarVelocidad() {
  app.vel = app.vel === 'alta' ? 'normal' : 'alta';
  localStorage.setItem('cdv_velocidad', app.vel);
}
function pintarBtnVel() {
  const b = $('#btn-vel-inicio');
  if (b) b.textContent = '⏱️ Velocidad del juego: ' + NOMBRE_VEL[app.vel];
}
const NIV = { 1: 'Fácil', 2: 'Normal', 3: 'Difícil', 4: 'Extremo' };
const NIV_DESC = { 1: 'Fácil: se despista, casi no comercia y mueve al bandido sin criterio.', 2: 'Normal: juega bien, pero a veces falla y no aprovecha todo.', 3: 'Difícil: juega a fondo, sin errores.', 4: 'Extremo: prueba cada jugada varias rondas por delante y va a por quien va ganando. No hace trampas.' };
/** Interruptores de Eventos y Encargos del valle (inicio y lobby; en el lobby solo los cambia el anfitrión). */
function pintarEventos() {
  pintarInterruptor('eventos', '📜', !!(app.room || {}).eventos, N.cambiarEventos);
  pintarInterruptor('encargos', '🏅', !!app.room && N.conEncargos(app.room), N.cambiarEncargos);
}
function pintarInterruptor(op, ico, enSala, cambiar) {
  const enLobby = app.room && app.room.fase === 'lobby';
  const actual = enLobby ? enSala : app[op];
  const soyHost = !enLobby || app.room.host === app.pid;
  document.querySelectorAll(`.${op}-chips`).forEach((c) => {
    const lobby = !!c.closest('#lobby-' + op);
    if (lobby && !soyHost) { c.innerHTML = `<b>${actual ? ico + ' Activados' : 'Desactivados'}</b>`; return; }
    c.innerHTML = [[false, `Sin ${op}`], [true, `${ico} Con ${op}`]].map(([v, t]) => `<button type="button" class="chip ${actual === v ? 'sel' : ''}" data-e="${v ? 1 : 0}">${t}</button>`).join('');
    c.querySelectorAll('[data-e]').forEach((b) => (b.onclick = () => {
      const v = b.dataset.e === '1';
      if (lobby) cambiar(app.sala, v).catch((e) => toast(e.message, true));
      else { app[op] = v; localStorage.setItem('cdv_' + op, v ? '1' : '0'); pintarEventos(); }
    }));
  });
}
/** Selector de puntos para ganar. En el lobby solo lo cambia el anfitrión; los demás ven el valor. */
function pintarPuntos() {
  const enLobby = app.room && app.room.fase === 'lobby';
  const actual = enLobby ? (app.room.puntos || 10) : app.puntos;
  const soyHost = !enLobby || app.room.host === app.pid;
  document.querySelectorAll('.puntos-chips').forEach((c) => {
    const lobby = !!c.closest('#lobby-puntos');
    if (lobby && !soyHost) { c.innerHTML = `<b style="font-size:20px">${actual} ⭐</b>`; return; }
    c.innerHTML = R.PUNTOS_META.map((n) => `<button type="button" class="chip ${actual === n ? 'sel' : ''}" data-p="${n}">${n}${n === 10 ? ' (clásico)' : ''}</button>`).join('');
    c.querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => {
      const n = +b.dataset.p;
      if (lobby) N.cambiarPuntos(app.sala, n).catch((e) => toast(e.message, true));
      else { app.puntos = n; localStorage.setItem('cdv_puntos', n); pintarPuntos(); }
    }));
  });
}
/** Selector de dificultad (en el inicio y en el lobby). */
function pintarNivel() {
  document.querySelectorAll('.nivel-chips').forEach((c) => {
    c.innerHTML = [1, 2, 3, 4].map((n) => `<button type="button" class="chip ${app.nivel === n ? 'sel' : ''}" data-n="${n}">${NIV[n]}</button>`).join('');
    c.querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => { app.nivel = +b.dataset.n; localStorage.setItem('cdv_nivel', app.nivel); pintarNivel(); const bb = $('#btn-bot'); if (bb) bb.textContent = '🤖 Añadir bot (' + NIV[app.nivel] + ')'; }));
  });
  document.querySelectorAll('.nivel-desc').forEach((d) => (d.textContent = NIV_DESC[app.nivel]));
}
const nombreJ = (p) => (p.bot ? '🤖 ' : '') + esc(p.nombre);

/* ====================================================================== INICIO */
function pintarColores(contenedor, elegido, ocupados, onElige) {
  contenedor.innerHTML = R.COLORES.map((c) => {
    const oc = ocupados.includes(c.id) && c.id !== elegido;
    return `<button type="button" class="color-op ${c.id === elegido ? 'sel' : ''} ${oc ? 'ocupado' : ''}" data-c="${c.id}" style="background:${c.hex}" aria-label="${c.nombre}" ${oc ? 'disabled' : ''}></button>`;
  }).join('');
  contenedor.querySelectorAll('.color-op').forEach((b) => (b.onclick = () => onElige(b.dataset.c)));
}

/** Aviso de novedades en la portada: sale hasta que se cierra. Para anunciar otra cosa, cambiar el texto y NOVEDAD. */
const NOVEDAD = 'encargos-1';
function pintarNovedades(invitado) {
  const c = $('#novedades');
  if (!c) return; // index.html antiguo en la caché del navegador
  c.hidden = localStorage.getItem('cdv_novedad') === NOVEDAD;
  if (c.hidden) return;
  c.innerHTML = `<b class="nov-tit">✨ ¡Novedades!</b>
    <p>El juego estrena nombre: ahora es <b>Sheeping Bricks</b>.</p>
    <p>🏅 <b>Encargos del valle</b> (opcional): siempre hay 3 encargos a la vista. Cumple uno y ganas una medalla de 1 punto. Con los de pícaro 🦊 ¡se la robas a quien va por delante!</p>
    <p><small>Si no los activas, se juega como siempre.</small></p>
    <div class="fila2"><button type="button" class="btn" id="nov-ok">Entendido</button>${invitado ? '' : '<button type="button" class="btn primario" id="nov-probar">🏅 Activarlos</button>'}</div>`;
  const cerrar = () => { localStorage.setItem('cdv_novedad', NOVEDAD); c.hidden = true; };
  $('#nov-ok').onclick = cerrar;
  if (!invitado) $('#nov-probar').onclick = () => {
    app.encargos = true; localStorage.setItem('cdv_encargos', '1');
    cerrar(); pintarEventos();
    $('#bloque-encargos').scrollIntoView({ behavior: 'smooth', block: 'center' });
    toast('🏅 Encargos activados. Mejor a 12 puntos');
  };
}

function renderInicio() {
  mostrar('inicio');
  const params = new URLSearchParams(location.search);
  const codInv = N.normalizarCodigo(params.get('sala'));
  $('#in-nombre').value = app.nombre;
  const pc = () => pintarColores($('#colores'), app.color, [], (c) => { app.color = c; pc(); });
  pc();
  pintarNivel();
  pintarPuntos();
  pintarEventos();
  pintarBtnVel();
  pintarNovedades(!!codInv);
  const aviso = $('#aviso-modo');
  if (!N.firebaseActivo()) {
    aviso.hidden = false;
    aviso.textContent = navigator.onLine === false
      ? '📴 Sin conexión: puedes jugar contra bots o 2 personas en este móvil. Las salas con amigos vuelven en cuanto haya internet.'
      : '⚠️ Sin conexión con el servidor de salas: las salas con amigos no funcionan desde aquí. Contra bots y con 2 personas en el mismo móvil se juega igual.';
  } else aviso.hidden = true;
  if (codInv) {
    $('#bloque-crear').hidden = true;
    $('#inicio-sub').textContent = `Te han invitado a la sala ${codInv}`;
    $('#in-codigo').value = codInv; $('#in-codigo').readOnly = true;
    $('#btn-unir').textContent = 'Entrar a la sala';
  } else {
    $('#bloque-crear').hidden = false; $('#in-codigo').readOnly = false;
    $('#inicio-sub').textContent = 'Construye, comercia y pide ovejas a tus amigos';
    $('#btn-unir').textContent = 'Entrar';
  }
}

function leerNombre() {
  const n = $('#in-nombre').value.trim();
  if (!n) { toast('Escribe tu nombre', true); $('#in-nombre').focus(); return null; }
  app.nombre = n; guardarPrefs();
  return n;
}
async function crear(max) {
  const nombre = leerNombre(); if (!nombre) return;
  try { const code = await N.crearSala({ nombre, color: app.color, max, puntos: app.puntos, eventos: app.eventos, encargos: app.encargos }); entrarEnSala(code); }
  catch (e) { toast(e.message, true); }
}
async function unirse() {
  const nombre = leerNombre(); if (!nombre) return;
  try { const code = await N.unirseSala($('#in-codigo').value, { nombre, color: app.color }); entrarEnSala(code); }
  catch (e) { toast(e.message, true); }
}
async function jugarSolo(nBots, local = false) {
  const nombre = leerNombre(); if (!nombre) return;
  let nombre2 = '';
  if (local) {
    nombre2 = $('#in-nombre2').value.trim();
    if (!nombre2) { toast('Escribe el nombre del 2.º jugador', true); $('#in-nombre2').focus(); return; }
    if (nombre2.toLowerCase() === nombre.toLowerCase()) { toast('Los dos nombres deben ser distintos', true); return; }
    localStorage.setItem('cdv_nombre2', nombre2);
  }
  try {
    N.usarLocal(); app.pid = N.pid(); app.solo = true; app.vista = null;
    const code = await N.crearSala({ nombre, color: app.color, max: nBots + 1 + (local ? 1 : 0), puntos: app.puntos, eventos: app.eventos, encargos: app.encargos });
    if (local) await N.anadirLocal(code, nombre2);
    for (let i = 0; i < nBots; i++) await N.anadirBot(code, app.nivel);
    await N.iniciarPartida(code);
    entrarEnSala(code);
  } catch (e) { N.usarOnline(); app.pid = N.pid(); app.solo = false; toast(e.message, true); }
}
$('#btn-ayuda-inicio').onclick = modalAyuda;
function pintarBtnMusica() {
  const b = $('#btn-musica-inicio');
  b.hidden = !musicaDisponible();
  b.textContent = musicaActiva() ? '🎵 Música: activada' : '🔇 Música: desactivada';
}
$('#btn-vel-inicio').onclick = () => { cambiarVelocidad(); pintarBtnVel(); };
$('#btn-musica-inicio').onclick = () => { activarMusica(!musicaActiva()); pintarBtnMusica(); };
setTimeout(pintarBtnMusica, 1500); // da tiempo a saber si existe el archivo
$('#btn-solo2').onclick = () => jugarSolo(2);
$('#btn-solo3').onclick = () => jugarSolo(3);
$('#btn-local3').onclick = () => jugarSolo(1, true);
$('#btn-local4').onclick = () => jugarSolo(2, true);
$('#in-nombre2').value = localStorage.getItem('cdv_nombre2') || '';
$('#btn-crear3').onclick = () => crear(3);
$('#btn-crear4').onclick = () => crear(4);
$('#btn-unir').onclick = unirse;
$('#in-codigo').addEventListener('keydown', (e) => { if (e.key === 'Enter') unirse(); });

function entrarEnSala(code) {
  app.sala = code;
  localStorage.setItem('cdv_sala', code);
  localStorage.setItem('cdv_modo', app.solo ? 'solo' : 'online');
  if (app.unsub) app.unsub();
  app.ui.dadosN = null; app.ui.nlog = null; app.ui.colocando = null; app.botFallos = 0; app.ui.revelando = false; app.ultimoEstado = null;
  app.unsub = N.suscribir(code, onSala);
}
function salirAlInicio(msg) {
  if (app.unsub) { app.unsub(); app.unsub = null; }
  clearTimeout(app.botT);
  localStorage.removeItem('cdv_sala'); localStorage.removeItem('cdv_modo');
  if (app.solo) { N.usarOnline(); app.pid = N.pid(); app.solo = false; }
  app.sala = null; app.room = null; app.juego = null; app.vista = null; app.ui.cubierto = false; $('#pasa').hidden = true; app.ui.revelando = false; app.ultimoEstado = null;
  cerrarModal();
  history.replaceState(null, '', location.pathname);
  renderInicio();
  if (msg) toast(msg, true);
}

/* ======================================================================= LOBBY */
const urlInvitacion = () => `${location.origin}${location.pathname}?sala=${app.sala}`;

function onSala(room) {
  if (!app.sala) return;
  if (!room) return salirAlInicio('La sala ya no existe');
  app.room = room;
  if (!room.jugadores[app.pid]) return salirAlInicio('Ya no estás en esa sala');
  if (room.fase === 'lobby') { app.juego = null; renderLobby(); }
  else {
    const nuevo = room.juego;
    app.ultimoEstado = nuevo;
    if (app.ui.revelando) return; // se mostrará cuando acabe la animación de los dados
    if (app.juego && nuevo.dadosN > app.juego.dadosN) { iniciarRevelado(nuevo); return; }
    app.juego = nuevo; onJuego();
  }
}

/** Tirada nueva: los dados ruedan y el resultado (cartas repartidas, 7, etc.) no se muestra hasta que terminan. */
function iniciarRevelado(nuevo) {
  const V = VEL[app.vel];
  app.ui.revelando = true;
  clearTimeout(app.botT);
  $('#panel').classList.add('ocupado');
  sonar('dados');
  animarDados(nuevo.dados, V.dados, () => {
    const total = nuevo.dados[0] + nuevo.dados[1];
    decir('num_' + total);
    if (total === 7) decir('siete'); // el narrador canta el número y el bandido se burla
    setTimeout(() => {
      app.ui.revelando = false;
      app.juego = app.ultimoEstado || nuevo;
      onJuego();
    }, V.pausa);
  });
}

function renderLobby() {
  mostrar('lobby');
  const r = app.room;
  $('#lobby-codigo').textContent = app.sala;
  const url = urlInvitacion();
  $('#btn-whatsapp').href = 'https://wa.me/?text=' + encodeURIComponent(`¡Juega conmigo a Sheeping Bricks (Ovejas y Ladrillos)! Entra aquí: ${url}`);
  const js = Object.entries(r.jugadores).sort((a, b) => a[1].t - b[1].t);
  const soyHost0 = r.host === app.pid;
  let h = js.map(([id, j]) => `<div class="lj"><span class="pt" style="background:${R.colorHex(j.c)}"></span>${j.bot ? '🤖 ' : ''}${esc(j.n)}${j.bot ? ` <small style="opacity:.7">(${NIV[j.niv || 2]})</small>` : ''}${id === app.pid ? ' (tú)' : ''}${id === r.host ? '<small>👑 anfitrión</small>' : ''}${j.bot && soyHost0 ? `<button class="chip" style="min-height:30px;padding:0 10px;margin-left:auto" data-quitar="${id}">Quitar</button>` : ''}</div>`).join('');
  for (let i = js.length; i < r.max; i++) h += '<div class="lj vacio"><span class="pt" style="background:#ccc"></span>Esperando jugador…</div>';
  $('#lobby-jugadores').innerHTML = h;
  $('#lobby-jugadores').querySelectorAll('[data-quitar]').forEach((b) => (b.onclick = () => N.quitarBot(app.sala, b.dataset.quitar).catch((e) => toast(e.message, true))));
  const ocup = js.filter(([id]) => id !== app.pid).map(([, j]) => j.c);
  const mio = r.jugadores[app.pid].c;
  pintarColores($('#lobby-colores'), mio, ocup, async (c) => { try { await N.cambiarColor(app.sala, c); app.color = c; } catch (e) { toast(e.message, true); } });
  const soyHost = r.host === app.pid;
  const btn = $('#btn-empezar');
  btn.hidden = !soyHost; btn.disabled = js.length < 3;
  btn.textContent = js.length < 3 ? `Faltan jugadores (${js.length}/${r.max})` : `Empezar partida (${js.length} jugadores)`;
  $('#lobby-estado').textContent = soyHost ? 'Cuando estéis todos, pulsa «Empezar partida».' : 'Esperando a que el anfitrión empiece la partida…';
  $('#btn-bot').hidden = !soyHost || js.length >= r.max;
  $('#btn-bot').textContent = '🤖 Añadir bot (' + NIV[app.nivel] + ')';
  $('#lobby-nivel').hidden = $('#btn-bot').hidden;
  pintarNivel();
  pintarPuntos();
  pintarEventos();
}
$('#btn-copiar').onclick = async () => {
  const url = urlInvitacion();
  try { await navigator.clipboard.writeText(url); toast('Enlace copiado: ¡pégalo en WhatsApp!'); }
  catch { const t = document.createElement('textarea'); t.value = url; document.body.appendChild(t); t.select(); try { document.execCommand('copy'); toast('Enlace copiado'); } catch { prompt('Copia este enlace:', url); } t.remove(); }
};
$('#btn-empezar').onclick = async () => { try { await N.iniciarPartida(app.sala); } catch (e) { toast(e.message, true); } };
$('#btn-bot').onclick = async () => { try { await N.anadirBot(app.sala, app.nivel); } catch (e) { toast(e.message, true); } };
$('#btn-salir-lobby').onclick = async () => { const c = app.sala; salirAlInicio(); await N.salirSala(c); };

/* ======================================================================= JUEGO */
function onJuego() {
  const s = app.juego;
  actualizarVista(s);
  mostrar('juego');
  if (!app.board) {
    app.board = crearTableroVista($('#tablero'), { onVertice: tapVertice, onArista: tapArista, onHex: tapHex });
    $('#z-menu').onclick = modalMenu;
    $('#z-ayuda').onclick = modalAyuda;
    $('#z-mas').onclick = () => app.board.zoom(1.3);
    $('#z-menos').onclick = () => app.board.zoom(1 / 1.3);
    $('#z-reset').onclick = () => app.board.reset();
  }
  // Sonidos según las entradas nuevas del registro (la primera carga no suena)
  const n = s.nlog || 0;
  if (app.ui.nlog === null && s.fase === 'setup' && n <= 1) decir('inicio');
  if (app.ui.nlog === null) app.ui.nlog = n;
  else if (n > app.ui.nlog) { const nuevas = s.log.slice(-Math.min(n - app.ui.nlog, s.log.length)); app.ui.nlog = n; sonidosDe(nuevas, s); avisarPerdidas(nuevas, s); }
  renderJuego();
  programarBots();
}

/** Si un Acaparador te quita cartas (o un pícaro, una medalla), lo dice bien claro (con dos personas en el dispositivo, a cada una por su nombre). */
function avisarPerdidas(entradas, s) {
  const local = hayLocal(), me = miSeat();
  for (const { s: seat, rec, pierde, victima } of entradas) {
    if (victima !== undefined && (local ? esHumanoLocal(s, victima) : victima === me)) toast(`🦊 ${s.jugadores[seat].nombre} ${local ? `le roba una medalla a ${s.jugadores[victima].nombre}` : 'te roba una medalla'}: −1 punto`, false, true);
    if (!pierde) continue;
    const partes = pierde.map((n, i) => (n && (local ? esHumanoLocal(s, i) : i === me) ? `${local ? s.jugadores[i].nombre + ' pierde' : 'pierdes'} ${n}\u00a0${R.EMOJI[rec]}` : null)).filter(Boolean);
    if (partes.length) toast(`👑 ${s.jugadores[seat].nombre} juega Acaparador: ${partes.join(' · ')}`, false, true);
  }
}

/** Frase de locución (id de voces.json) para una entrada del registro, o null. */
/* Voces: el pregonero anuncia (dados, cartas, eventos), el bandido se burla, y cada vecino
 * habla con la voz de su color (rojo andaluz, azul abuela, naranja gruñón, blanco andaluza). */
function vozDe(m, s, me, ev, seat) {
  if (ev) return 'ev_' + ev;
  const vecino = (i, suceso) => { const p = s.jugadores[i]; return p ? `${p.color}_${suceso}` : null; };
  // En la colocación inicial hay 12 piezas seguidas: sin locución para no cansar
  if (s.fase === 'setup' && (m.startsWith('🏠') || m.startsWith('🛣️'))) return null;
  if (m.startsWith('🏆')) return 'victoria';
  if (m.startsWith('🛣️') && /Camino más Largo/.test(m)) return 'camino_largo';
  if (m.startsWith('⚔️') && /Mayor Guardia/.test(m)) return 'mayor_guardia';
  if (m.startsWith('🔢')) return 'numeros';
  if (m.startsWith('🏰')) return vecino(seat, 'ciudad');
  if (m.startsWith('🏠')) return vecino(seat, 'poblado');
  if (m.startsWith('🛣️') && /Peones Camineros/.test(m)) return 'camineros';
  if (m.startsWith('🛣️')) return Math.random() < 0.5 ? vecino(seat, 'carretera') : null; // hay muchas: solo a veces
  if (m.startsWith('⚔️')) return 'alguacil';
  if (m.startsWith('🦹') && /roba/.test(m)) {
    // mitad de las veces se queja la víctima, la otra mitad se ríe el bandido
    const v = s.jugadores.findIndex((p) => m.endsWith(` a ${p.nombre}.`));
    return v >= 0 && Math.random() < 0.5 ? vecino(v, 'robado') : 'robo';
  }
  if (m.startsWith('🦹')) return 'bandido';
  if (m.startsWith('🎁')) return 'cosecha';
  if (m.startsWith('👑')) return 'acaparador';
  if (m.startsWith('🃏')) return 'carta';
  if ((m.startsWith('Turno de') || m.startsWith('¡Fin de la colocación')) && s.turno === me) return 'tu_turno';
  return null;
}

/** Elige un sonido por cada entrada nueva del registro y los escalona para que no se pisen. */
function sonidosDe(entradas, s) {
  const me = miSeat();
  const lista = [];
  for (const { m } of entradas) {
    let k = null;
    if (m.startsWith('🎲')) k = / = 7\./.test(m) ? 'siete' : null; // el traqueteo suena al empezar a rodar los dados
    else if (m.startsWith('Producción')) k = 'cobrar';
    else if (m.startsWith('🏠')) k = 'poblado';
    else if (m.startsWith('🏰')) k = 'ciudad';
    else if (m.startsWith('🛣️') && /Camino más Largo/.test(m)) k = 'bonus';
    else if (m.startsWith('⚔️') && /Mayor Guardia/.test(m)) k = 'bonus';
    else if (m.startsWith('🛣️')) k = 'carretera';
    else if (m.startsWith('🦹') && /roba/.test(m)) k = 'robo';
    else if (m.startsWith('🦹') || m.startsWith('⚔️')) k = 'ladron';
    else if (m.startsWith('🃏') || m.startsWith('🎁') || m.startsWith('👑') || m.startsWith('📜')) k = 'carta';
    else if (m.startsWith('🏦')) k = 'banca';
    else if (m.startsWith('🤝')) k = 'envio';
    else if (m.startsWith('🗑️')) k = 'descarte';
    else if (m.startsWith('🏆')) k = 'victoria';
    else if (m.startsWith('🔢') || m.startsWith('🏅')) k = 'bonus';
    else if (m.startsWith('🦊')) k = 'robo';
    else if (m.startsWith('📌')) k = 'carta';
    else if ((m.startsWith('Turno de') || m.startsWith('¡Fin de la colocación')) && s.turno === me) k = 'turno';
    if (k && lista[lista.length - 1] !== k) lista.push(k);
  }
  lista.slice(-3).forEach((k, i) => sonar(k, i * 0.55)); // como mucho 3 seguidos
  const frases = entradas.map(({ m, ev, s: seat }) => vozDe(m, s, me, ev, seat)).filter(Boolean);
  if (frases[frases.length - 1] === 'victoria' && s.ganador !== null) frases.push(`${s.jugadores[s.ganador].color}_gana`); // y lo celebra el ganador
  frases.slice(-2).forEach((f) => decir(f)); // como mucho 2: por ejemplo «es tu turno» + el evento
}

/* Los bots los mueve el navegador del anfitrión: elige una acción, espera un poco y la envía. */
function programarBots() {
  clearTimeout(app.botT);
  const s = app.juego;
  if (!s || s.ganador !== null || !app.room || app.room.host !== app.pid) return;
  const seat = BOT.quienActua(s);
  if (seat === null || app.botFallos > 8 || app.ui.revelando || app.ui.cubierto) return;
  const V = VEL[app.vel];
  const retraso = s.fase === 'setup' ? V.setup : s.fase === 'principal' ? V.principal : V.otro;
  app.botT = setTimeout(async () => {
    if (app.juego !== s) return; // llegó un estado nuevo: ya se reprogramó
    const a = app.botFallos >= 2 ? BOT.emergencia(s, seat) : BOT.decidir(s, seat);
    if (!a) return;
    try { await N.accion(app.sala, a, seat); app.botFallos = 0; }
    catch (e) { app.botFallos++; console.warn('Bot:', e.message, a); programarBots(); }
  }, retraso);
}

function modoColocar() {
  const s = app.juego, me = miSeat();
  if (!s || me < 0 || s.turno !== me) return null;
  if (s.fase === 'setup') return s.setup.paso === 'poblado' ? 'poblado' : 'carretera';
  if (s.fase === 'ladron') return 'ladron';
  if (s.fase === 'carreteras') return 'carretera';
  if (s.fase === 'principal' && app.ui.colocando) return app.ui.colocando;
  return null;
}

function renderJuego() {
  const s = app.juego, me = miSeat();
  // Si ya no procede el modo manual de colocación, se limpia
  if (!(s.fase === 'principal' && s.turno === me)) app.ui.colocando = null;
  const modo = modoColocar();
  const ui = {};
  if (modo === 'poblado' || modo === 'ciudad') ui.vertices = R.lugaresValidos(s, me, modo);
  else if (modo === 'carretera') ui.aristas = R.lugaresValidos(s, me, 'carretera');
  else if (modo === 'ladron') ui.hexes = s.tablero.hexes.map((_, i) => i).filter((i) => i !== s.ladron);
  app.board.render(s, ui);
  renderBarra();
  renderPanel(modo);
  gestionarModales();
  if (app.ui.modalFn) app.ui.modalFn();
}

function textoFase(s, me) {
  const t = s.turno, nm = esc(s.jugadores[t].nombre), mio = t === me;
  switch (s.fase) {
    case 'setup': return mio ? (s.setup.paso === 'poblado' ? '🏠 Toca un vértice resaltado para colocar tu poblado (los números están ocultos)' : '🛣️ Toca una arista resaltada junto a tu poblado') : `${nm} coloca sus piezas iniciales…`;
    case 'pre': return mio ? '1️⃣ Negociación previa: comercia con quien quieras o tira los dados' : `${nm} puede negociar antes de tirar los dados`;
    case 'principal': return mio ? '3️⃣ Comercia, construye, compra o juega una carta y pasa turno' : `${nm} comercia y construye. Puedes enviarle cartas.`;
    case 'descarte': { const p = Object.keys(s.descarte).map((k) => esc(s.jugadores[k].nombre)).join(', '); return s.descarte[me] ? `Debes descartar ${s.descarte[me]} cartas` : `Esperando descartes: ${p}`; }
    case 'ladron': return mio ? '🦹 Toca el hexágono donde quieres mover al bandido' : `${nm} mueve al bandido…`;
    case 'robar': return mio ? 'Elige a quién robar una carta' : `${nm} elige a quién robar…`;
    case 'carreteras': return mio ? `🛣️ Coloca ${s.carrerasLibres} carretera(s) gratis` : `${nm} construye carreteras gratis`;
    case 'fin': return '🏆 Partida terminada';
  }
  return '';
}

function renderBarra() {
  const s = app.juego, me = miSeat();
  const act = s.jugadores[s.turno];
  $('#turno-info').innerHTML = `<b><span class="pt-dot" style="background:${R.colorHex(act.color)}"></span>${s.turno === me ? 'Tu turno' : 'Turno de ' + nombreJ(act)}</b><small>${FASES[s.fase]} · Meta ${R.metaPuntos(s)} ⭐</small>`;
  // evento del valle (si la partida los tiene)
  const eb = $('#evento-banner');
  if (s.opciones && s.opciones.eventos && s.evento && R.EVENTOS[s.evento.id]) {
    const e = R.EVENTOS[s.evento.id];
    const clave = s.evento.id + ':' + s.evento.n;
    eb.hidden = false;
    eb.className = 'evento-banner ' + (e.tipo || '') + (app.ui.eventoVisto !== undefined && app.ui.eventoVisto !== clave ? ' nuevo' : '');
    const q = R.turnosEvento(s);
    eb.innerHTML = `${e.emoji} <b>${esc(e.nombre)}</b> · ${esc(e.desc)} <small>(${e.inmediato ? 'nuevo evento en' : 'dura'} ${q} ${q === 1 ? 'turno' : 'turnos'})</small>`;
    app.ui.eventoVisto = clave;
  } else { eb.hidden = true; app.ui.eventoVisto = undefined; }
  pintarEncargos(s, me);
  // dados
  const btn = $('#btn-dados');
  if (!app.ui.animando) {
    const d = s.dados;
    btn.innerHTML = `<span class="dado ${d ? '' : 'vacio'}">${d ? DADOS[d[0]] : '🎲'}</span><span class="dado ${d ? '' : 'vacio'}">${d ? DADOS[d[1]] : '🎲'}</span>`;
    btn.classList.toggle('listo', s.fase === 'pre' && s.turno === me);
  }
  const ult = s.log[s.log.length - 1];
  $('#log-ultimo').textContent = ult ? ult.m.replace(/^[^\wÁ-ú¡¿]+/u, '').slice(0, 24) : '';
  // jugadores
  $('#jugadores').innerHTML = s.jugadores.map((p, i) => {
    const vp = R.puntos(s, i, i === me || s.ganador !== null);
    const cartas = R.totalMano(s, i);
    const dv = s.dev[i].c.length + s.dev[i].n.length;
    return `<div class="jug ${i === s.turno ? 'activo' : ''} ${i === me ? 'yo' : ''}">
      <span class="jn"><span class="pt-dot" style="background:${R.colorHex(p.color)}"></span>${nombreJ(p)}</span>
      <span class="jv"><span class="vp">⭐${vp}</span><span class="ins" title="Cartas de recurso">🂠${cartas}</span>${dv ? `<span class="ins" title="Cartas de progreso">🃏${dv}</span>` : ''}${s.encargos && s.medallas[i] ? `<span class="ins" title="Medallas de encargos">🏅${s.medallas[i]}</span>` : ''}</span>
      <span class="jv">${s.rutaMax === i ? `<span class="ins oro" title="Camino más Largo">🛣️${s.rutaLen[i]}</span>` : `<span class="ins" title="Ruta más larga">🛣️${s.rutaLen[i]}</span>`}${s.ejercito === i ? `<span class="ins oro" title="Mayor Guardia">⚔️${s.dev[i].j}</span>` : `<span class="ins" title="Alguaciles jugados">⚔️${s.dev[i].j}</span>`}</span>
    </div>`;
  }).join('');
}

/** Los 3 encargos a la vista, en una fila; en verde los que puedes cumplir ya. */
const pideHtml = (e, t = 14) => (e.da ? costeHtml(e.da, t) : `<i>${esc(e.corto)}</i>`);
function pintarEncargos(s, me) {
  const c = $('#encargos');
  if (!c) return; // index.html antiguo en la caché del navegador
  c.hidden = !s.encargos || !s.encargos.vista.length;
  if (c.hidden) return;
  c.innerHTML = s.encargos.vista.map(({ id }) => { const e = R.ENCARGOS[id]; return `<button class="enc ${e.picaro ? 'picaro' : ''} ${me >= 0 && R.puedeEncargo(s, me, id) ? 'listo' : ''}" aria-label="${esc(e.nombre)}"><span class="enc-e">${e.picaro ? '🦊' : ''}${e.emoji}</span><span class="enc-p">${pideHtml(e)}</span></button>`; }).join('');
  c.querySelectorAll('.enc').forEach((b) => (b.onclick = modalEncargos));
}

function animarDados(d, dur, fin) {
  const btn = $('#btn-dados');
  app.ui.animando = true; btn.classList.add('rodando'); btn.classList.remove('listo');
  const t0 = Date.now();
  const iv = setInterval(() => {
    if (Date.now() - t0 >= dur) {
      clearInterval(iv);
      btn.innerHTML = `<span class="dado">${DADOS[d[0]]}</span><span class="dado">${DADOS[d[1]]}</span>`; // resultado a la vista
      btn.classList.remove('rodando'); app.ui.animando = false;
      if (fin) fin();
      return;
    }
    const x = 1 + Math.floor(Math.random() * 6), y = 1 + Math.floor(Math.random() * 6);
    btn.innerHTML = `<span class="dado">${DADOS[x]}</span><span class="dado">${DADOS[y]}</span>`;
  }, 90);
}

function renderPanel(modo) {
  const s = app.juego, me = miSeat();
  $('#panel').classList.toggle('ocupado', !!app.ui.revelando);
  $('#log-pc').innerHTML = s.log.slice(-14).reverse().map((l) => `<div style="border-left-color:${l.s === null ? '#8a6d34' : R.colorHex(s.jugadores[l.s].color)}">${esc(l.m)}</div>`).join('');
  const ins = $('#instruccion');
  ins.innerHTML = `<span>${textoFase(s, me)}</span>${app.ui.colocando ? '<button class="btn" id="btn-cancelar">✖ Cancelar</button>' : ''}`;
  const cc = $('#btn-cancelar'); if (cc) cc.onclick = () => { app.ui.colocando = null; renderJuego(); };
  if (me < 0) { $('#mano').innerHTML = ''; $('#acciones').innerHTML = '<span class="m-sub">Eres espectador.</span>'; return; }
  // mano
  const m = s.mano[me];
  $('#mano').innerHTML = R.RECURSOS.map((r) => `<div class="carta res-${r} ${m[r] ? '' : 'cero'}">${iconoRecurso(r, 30)}<span class="n">${m[r]}</span><small>${R.NOMBRE[r]}</small></div>`).join('');
  const d = s.dev[me];
  const cuenta = (arr) => arr.reduce((a, c) => ((a[c] = (a[c] || 0) + 1), a), {});
  const cs = cuenta(d.c), ns = cuenta(d.n);
  $('#dev-resumen').innerHTML = Object.entries(cs).map(([k, n]) => `<span class="dev-chip">${R.DEV_INFO[k].emoji} ${R.DEV_INFO[k].nombre} ×${n}</span>`).join('') +
    Object.entries(ns).map(([k, n]) => `<span class="dev-chip nueva">${R.DEV_INFO[k].emoji} ${R.DEV_INFO[k].nombre} ×${n} (nueva)</span>`).join('');
  // acciones
  const mio = s.turno === me, f = s.fase;
  const puedeComerciar = f === 'pre' || f === 'principal';
  const bloqueo = !!modo;
  const botones = [
    { id: 'construir', e: '🔨', t: 'Construir', ok: mio && f === 'principal' },
    { id: 'enviar', e: '🤝', t: 'Enviar cartas', ok: puedeComerciar && !bloqueo },
    { id: 'banca', e: '🏦', t: 'Banca / Puerto', ok: mio && puedeComerciar },
    { id: 'desarrollo', e: '🃏', t: 'Progreso', ok: mio && (f === 'principal' || f === 'pre') || (!mio && (d.c.length + d.n.length) > 0) },
  ];
  let h = botones.map((b) => `<button class="btn" data-act="${b.id}" ${b.ok ? '' : 'disabled'}><span class="e">${b.e}</span>${b.t}</button>`).join('');
  let prim;
  if (s.fase === 'fin') prim = { id: 'resultado', t: '🏆 Ver resultado', ok: true, cls: 'primario' };
  else if (mio && f === 'pre') prim = { id: 'tirar', t: '🎲 Tirar los dados', ok: true, cls: 'primario' };
  else if (mio && f === 'principal') prim = { id: 'pasar', t: '⏭ Pasar turno', ok: true, cls: '' };
  else prim = { id: 'x', t: mio ? 'Resuelve la acción pendiente' : `Esperando a ${s.jugadores[s.turno].nombre}…`, ok: false, cls: '' };
  h += `<button class="btn principal ${prim.cls}" data-act="${prim.id}" ${prim.ok ? '' : 'disabled'}>${esc(prim.t)}</button>`;
  $('#acciones').innerHTML = h;
  $('#acciones').querySelectorAll('[data-act]').forEach((b) => (b.onclick = () => accionUI(b.dataset.act)));
}

$('#btn-dados').onclick = () => {
  const s = app.juego; if (!s || app.ui.revelando) return;
  if (s.fase === 'pre' && s.turno === miSeat()) enviar({ t: 'tirar' });
};
$('#btn-log').onclick = abrirLog;
$('#evento-banner').onclick = () => {
  const s = app.juego; if (!s || !s.evento) return;
  const e = R.EVENTOS[s.evento.id];
  abrirModal(`${cab('📜 Evento del valle')}<div class="ev-tarjeta"><div class="gr">${e.emoji}</div><h4>${esc(e.nombre)}</h4><p>${esc(e.desc)}</p></div>
    <p class="m-sub">Cada ${R.TURNOS_EVENTO} turnos sale un evento nuevo. Los inmediatos actúan una sola vez al salir; el resto (plagas, bonanzas, feria…) dura esos ${R.TURNOS_EVENTO} turnos. A este le quedan ${R.turnosEvento(s)}.</p>`);
};

async function enviar(accion) {
  if (app.ui.pendiente) return false;
  app.ui.pendiente = true;
  try { await N.accion(app.sala, accion, miSeat()); return true; }
  catch (e) { toast(e.message || 'Acción no permitida', true); return false; }
  finally { app.ui.pendiente = false; }
}

/* ---- toques en el tablero ---- */
function tapVertice(v) {
  const modo = modoColocar();
  if (modo === 'poblado' || modo === 'ciudad') { app.ui.colocando = null; enviar({ t: 'construir', tipo: modo, id: v }); }
}
function tapArista(e) {
  if (modoColocar() === 'carretera') { app.ui.colocando = null; enviar({ t: 'construir', tipo: 'carretera', id: e }); }
}
function tapHex(h) {
  if (modoColocar() === 'ladron') enviar({ t: 'moverLadron', hex: h });
}

/* ---- botones de acción ---- */
function accionUI(id) {
  const s = app.juego;
  if (id === 'tirar') enviar({ t: 'tirar' });
  else if (id === 'pasar') confirmarPasar();
  else if (id === 'construir') modalConstruir();
  else if (id === 'enviar') modalEnviar();
  else if (id === 'banca') modalBanca();
  else if (id === 'desarrollo') modalDesarrollo();
  else if (id === 'resultado') modalVictoria(true);
}

function confirmarPasar() {
  const s = app.juego, listos = s.encargos ? s.encargos.vista.filter((x) => R.puedeEncargo(s, miSeat(), x.id)) : [];
  abrirModal(`${cab('¿Pasar turno?')}${listos.length ? `<div class="resumen">🏅 ¡Puedes cumplir <b>${listos.map((x) => esc(R.ENCARGOS[x.id].nombre)).join('</b> o <b>')}</b>!<br><button class="btn primario" id="ver-enc" style="margin-top:8px">Ver encargos</button></div>` : ''}<p class="m-sub">Las cartas de progreso compradas este turno quedarán disponibles para el próximo.</p>
    <div class="fila2"><button class="btn" id="no">Seguir jugando</button><button class="btn primario" id="si">⏭ Pasar turno</button></div>`);
  $('#no').onclick = cerrarModal;
  if (listos.length) $('#ver-enc').onclick = modalEncargos;
  $('#si').onclick = async () => { cerrarModal(); await enviar({ t: 'terminarTurno' }); };
}

/* ---- construir ---- */
function modalConstruir() {
  const hacer = () => {
    const s = app.juego, me = miSeat();
    const c = R.contar(s, me);
    const defs = [
      { tipo: 'carretera', e: '🛣️', n: 'Carretera', rest: R.LIMITES.carretera - c.carreteras },
      { tipo: 'poblado', e: '🏠', n: 'Poblado (1 punto)', rest: R.LIMITES.poblado - c.poblados },
      { tipo: 'ciudad', e: '🏰', n: 'Ciudad (2 puntos)', rest: R.LIMITES.ciudad - c.ciudades },
    ];
    const items = defs.map((d) => {
      const paga = R.puedePagar(s.mano[me], R.COSTES[d.tipo]);
      const sitios = R.lugaresValidos(s, me, d.tipo).length;
      const ok = paga && d.rest > 0 && sitios > 0;
      const motivo = d.rest <= 0 ? 'Sin piezas disponibles' : !paga ? 'Te faltan recursos' : !sitios ? 'No hay lugar válido' : `Quedan ${d.rest} piezas`;
      return `<button class="opc" data-t="${d.tipo}" ${ok ? '' : 'disabled'}><span style="font-size:28px">${d.e}</span><span class="t">${d.n}<small>${motivo}</small></span><span class="costes">${costeHtml(R.COSTES[d.tipo])}</span></button>`;
    }).join('');
    abrirModal(`${cab('🔨 Construir')}<div class="opciones">${items}</div>`, { key: 'construir', refrescar: null });
    $('#modal').querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => {
      app.ui.colocando = b.dataset.t; cerrarModal(); renderJuego(); toast('Toca un lugar resaltado del tablero');
    }));
  };
  hacer();
}

/* ---- enviar cartas (negociación por voz, entrega por app) ---- */
function modalEnviar() {
  const s0 = app.juego, me = miSeat();
  const act = s0.turno;
  const destinos = (me === act ? s0.jugadores.map((_, i) => i).filter((i) => i !== me) : [act]).filter((i) => !s0.jugadores[i].bot);
  if (!destinos.length) { toast('Los bots no negocian: usa la banca o los puertos', true); return; }
  const est = { a: destinos[0], cartas: Object.fromEntries(R.RECURSOS.map((r) => [r, 0])), paso: 1 };
  const total = () => R.RECURSOS.reduce((a, r) => a + est.cartas[r], 0);
  const pintar = () => {
    const s = app.juego;
    const mano = s.mano[me];
    if (est.paso === 1) {
      const chips = destinos.map((i) => `<button class="chip ${est.a === i ? 'sel' : ''}" data-d="${i}"><span class="pt-dot" style="background:${R.colorHex(s.jugadores[i].color)}"></span>${esc(s.jugadores[i].nombre)}</button>`).join('');
      const filas = R.RECURSOS.map((r) => `<div class="stepper-fila"><span class="nm">${iconoRecurso(r, 30)}${R.NOMBRE[r]} <span class="tengo">(tienes ${mano[r]})</span></span>
        <button class="stp" data-r="${r}" data-d="-1" ${est.cartas[r] <= 0 ? 'disabled' : ''}>−</button><span class="val">${est.cartas[r]}</span><button class="stp" data-r="${r}" data-d="1" ${est.cartas[r] >= mano[r] ? 'disabled' : ''}>+</button></div>`).join('');
      abrirModal(`${cab('🤝 Enviar cartas')}${AVISO_VOZ}
        <p class="m-sub">${me === act ? 'Enviar a:' : 'Solo puedes enviar al jugador activo:'}</p><div class="chips">${chips}</div>${filas}
        <div class="fila2"><button class="btn primario grande" id="rev" ${total() ? '' : 'disabled'}>Revisar envío (${total()})</button></div>`, { key: 'enviar', refrescar: pintar });
      $('#modal').querySelectorAll('[data-d]').forEach((b) => { if (b.classList.contains('chip')) b.onclick = () => { est.a = +b.dataset.d; pintar(); }; });
      $('#modal').querySelectorAll('.stp').forEach((b) => (b.onclick = () => { est.cartas[b.dataset.r] += +b.dataset.d; pintar(); }));
      $('#rev').onclick = () => { est.paso = 2; pintar(); };
    } else {
      abrirModal(`${cab('🤝 Confirmar envío')}
        <div class="resumen">Vas a enviar<br><b style="font-size:24px">${manoHtml(est.cartas)}</b><br>a <b>${esc(s.jugadores[est.a].nombre)}</b></div>
        <p class="m-sub" style="text-align:center">Esta acción no se puede deshacer.</p>
        <div class="fila2"><button class="btn" id="atras">← Atrás</button><button class="btn primario grande" id="ok">✔ Confirmar</button></div>`, { key: 'enviar', refrescar: null });
      $('#atras').onclick = () => { est.paso = 1; pintar(); };
      $('#ok').onclick = async () => {
        const ok = await enviar({ t: 'enviar', a: est.a, cartas: est.cartas });
        if (ok) { cerrarModal(); toast('Cartas enviadas ✔'); }
      };
    }
  };
  pintar();
}

/* ---- banca / puertos ---- */
function modalBanca() {
  const est = { da: null, recibe: null };
  const pintar = () => {
    const s = app.juego, me = miSeat();
    const m = s.mano[me];
    const dar = R.RECURSOS.map((r) => {
      const t = R.tasaBanca(s, me, r);
      return `<button class="chip ${est.da === r ? 'sel' : ''}" data-da="${r}" ${m[r] >= t ? '' : 'disabled'}>${iconoRecurso(r, 24)} ${t}:1</button>`;
    }).join('');
    const rec = R.RECURSOS.map((r) => `<button class="chip ${est.recibe === r ? 'sel' : ''}" data-re="${r}" ${r === est.da || s.banco[r] < 1 ? 'disabled' : ''}>${iconoRecurso(r, 24)} ${R.NOMBRE[r]}</button>`).join('');
    const tasa = est.da ? R.tasaBanca(s, me, est.da) : 0;
    const listo = est.da && est.recibe;
    abrirModal(`${cab('🏦 Banca y puertos')}${AVISO_VOZ}
      <p class="m-sub"><b>Doy</b> (tasa según tus puertos: 4:1 banca · 3:1 puerto · 2:1 puerto específico):</p><div class="chips">${dar}</div>
      <p class="m-sub"><b>Recibo</b> 1 carta de:</p><div class="chips">${rec}</div>
      <div class="resumen">${listo ? `Das <b>${tasa}</b> ${R.EMOJI[est.da]} y recibes <b>1</b> ${R.EMOJI[est.recibe]}` : 'Elige qué das y qué recibes'}</div>
      <div class="fila2"><button class="btn primario grande" id="cambiar" ${listo ? '' : 'disabled'}>Intercambiar</button></div>`, { key: 'banca', refrescar: pintar });
    $('#modal').querySelectorAll('[data-da]').forEach((b) => (b.onclick = () => { est.da = b.dataset.da; if (est.recibe === est.da) est.recibe = null; pintar(); }));
    $('#modal').querySelectorAll('[data-re]').forEach((b) => (b.onclick = () => { est.recibe = b.dataset.re; pintar(); }));
    $('#cambiar').onclick = async () => {
      const ok = await enviar({ t: 'banca', da: est.da, recibe: est.recibe });
      if (ok) { est.da = null; est.recibe = null; toast('Intercambio realizado ✔'); }
    };
  };
  pintar();
}

/* ---- encargos del valle ---- */
function modalEncargos() {
  const pintar = () => {
    const s = app.juego, me = miSeat();
    if (!s || !s.encargos) return;
    const mio = s.turno === me, vistos = s.encargos.vista;
    const nota = s.encargos.hecho && mio ? 'Ya has cumplido un encargo este turno: solo se puede uno.' : 'Se cumplen en tu turno, después de tirar los dados, y solo uno por turno.';
    const filas = vistos.map(({ id }) => {
      const e = R.ENCARGOS[id], ok = me >= 0 && R.puedeEncargo(s, me, id), l = e.picaro && me >= 0 ? R.robables(s, me) : [];
      const premio = !e.picaro ? '🏅 Ganas una medalla' : l.length ? `🦊 Robas una medalla a ${l.map((i) => esc(s.jugadores[i].nombre)).join(' o ')}` : '🏅 Ganas una medalla (ahora no hay a quién robar)';
      return `<div class="enc-carta ${e.picaro ? 'picaro' : ''}"><div class="enc-g">${e.emoji}</div><div class="dev-txt"><b>${esc(e.nombre)}</b>${e.da ? `<span class="costes">Entrega ${costeHtml(e.da)}</span>` : esc(e.desc)}<br><small>${premio}</small><br><button class="btn primario" data-enc="${id}" ${ok ? '' : 'disabled'}>Cumplir</button></div></div>`;
    }).join('');
    abrirModal(`${cab('🏅 Encargos del valle')}<p class="m-sub">Cada medalla vale <b>1 punto</b>. ${nota}</p>${filas}
      <p class="m-sub">🦊 Los de pícaro roban la medalla a quien vaya por delante o empatado contigo. Si vas primero, o si no tienen medallas, la ganas sin robar.</p>`, { key: 'encargos', refrescar: pintar });
    $('#modal').querySelectorAll('[data-enc]').forEach((b) => (b.onclick = () => cumplirEncargo(b.dataset.enc)));
  };
  pintar();
}
async function cumplirEncargo(id, victima) {
  const s = app.juego, e = R.ENCARGOS[id], l = e.picaro ? R.robables(s, miSeat()) : [];
  if (l.length > 1 && victima === undefined) { // empatados: elige a quién
    abrirModal(`${cab('🦊 ¿A quién le robas la medalla?')}<div class="opciones">${l.map((i) => `<button class="opc" data-v="${i}"><span class="pt-dot" style="background:${R.colorHex(s.jugadores[i].color)}"></span><span class="t">${nombreJ(s.jugadores[i])}<small>⭐ ${R.puntos(s, i)} · 🏅 ${s.medallas[i]}</small></span></button>`).join('')}</div>`, { key: 'encargo-victima' });
    $('#modal').querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => cumplirEncargo(id, +b.dataset.v)));
    return;
  }
  cerrarModal();
  if (await enviar({ t: 'encargo', id, ...(victima !== undefined ? { victima } : {}) })) toast(l.length ? `🦊 ¡Le has robado una medalla a ${s.jugadores[victima !== undefined ? victima : l[0]].nombre}!` : '🏅 ¡Medalla para ti! +1 punto');
}

/* ---- cartas de progreso ---- */
function devImg(k) {
  return assetsOk['card_' + k] ? `<div class="dev-img"><img src="${urlAsset('card_' + k)}" alt=""></div>` : `<div class="dev-img">${R.DEV_INFO[k].emoji}</div>`;
}
function modalDesarrollo() {
  const pintar = () => {
    const s = app.juego, me = miSeat();
    const d = s.dev[me];
    const mio = s.turno === me;
    const cuenta = (arr) => arr.reduce((a, c) => ((a[c] = (a[c] || 0) + 1), a), {});
    const cs = cuenta(d.c), ns = cuenta(d.n);
    const jugables = ['caballero', 'carreteras', 'abundancia', 'monopolio'];
    let h = `${cab('🃏 Cartas de progreso')}`;
    const puedeComprar = mio && s.fase === 'principal' && s.mazo.length && R.puedePagar(s.mano[me], R.COSTES.desarrollo);
    h += `<button class="opc" id="comprar" ${puedeComprar ? '' : 'disabled'}><span style="font-size:28px">🃏</span><span class="t">Comprar carta<small>${s.mazo.length} en el mazo${mio && s.fase !== 'principal' ? ' · tira los dados antes' : ''}</small></span><span class="costes">${costeHtml(R.COSTES.desarrollo)}</span></button>`;
    const todas = [...new Set([...Object.keys(cs), ...Object.keys(ns)])];
    if (!todas.length) h += '<p class="m-sub">Aún no tienes cartas de progreso.</p>';
    for (const k of todas) {
      const info = R.DEV_INFO[k];
      const disp = cs[k] || 0, nue = ns[k] || 0;
      let accion = '';
      if (k === 'victoria') accion = `<small>Se revela sola cuando alcances ${R.metaPuntos(s)} puntos.</small>`;
      else if (disp) {
        const ok = mio && !s.devJugada && (k === 'caballero' ? (s.fase === 'pre' || s.fase === 'principal') : s.fase === 'principal');
        accion = `<button class="btn primario" data-jugar="${k}" ${ok ? '' : 'disabled'}>Jugar</button>${s.devJugada ? ' <small>(ya jugaste una este turno)</small>' : ''}`;
      }
      h += `<div class="dev-carta">${devImg(k)}<div class="dev-txt"><b>${info.nombre} ×${disp + nue}</b>${info.desc}${nue ? `<br><small>🕒 ${nue} comprada(s) este turno: se podrá(n) jugar el próximo.</small>` : ''}<br>${accion}</div></div>`;
    }
    abrirModal(h, { key: 'dev', refrescar: pintar });
    const c = $('#comprar'); if (c) c.onclick = async () => { if (await enviar({ t: 'comprarDesarrollo' })) toast('Carta comprada 🃏'); };
    $('#modal').querySelectorAll('[data-jugar]').forEach((b) => (b.onclick = () => jugarCarta(b.dataset.jugar)));
  };
  pintar();
}
function jugarCarta(k) {
  if (k === 'caballero' || k === 'carreteras') { cerrarModal(); enviar({ t: 'jugarDesarrollo', carta: k }); return; }
  if (k === 'monopolio') {
    abrirModal(`${cab('👑 Acaparador')}<p class="m-sub">¿De qué recurso quieres quedarte con todas las cartas de los demás?</p>
      <div class="chips">${R.RECURSOS.map((r) => `<button class="chip" data-r="${r}">${iconoRecurso(r, 26)} ${R.NOMBRE[r]}</button>`).join('')}</div>`);
    $('#modal').querySelectorAll('[data-r]').forEach((b) => (b.onclick = async () => { cerrarModal(); await enviar({ t: 'jugarDesarrollo', carta: 'monopolio', rec: b.dataset.r }); }));
    return;
  }
  // abundancia
  const sel = [];
  const pintar = () => {
    abrirModal(`${cab('🎁 Buena Cosecha')}<p class="m-sub">Elige 2 recursos del banco (${sel.length}/2):</p>
      <div class="chips">${R.RECURSOS.map((r) => `<button class="chip" data-r="${r}" ${sel.length >= 2 ? 'disabled' : ''}>${iconoRecurso(r, 26)} ${R.NOMBRE[r]}</button>`).join('')}</div>
      <div class="resumen">${sel.length ? sel.map((r) => R.EMOJI[r]).join(' ') : '—'}</div>
      <div class="fila2"><button class="btn" id="borrar" ${sel.length ? '' : 'disabled'}>Borrar</button><button class="btn primario grande" id="ok" ${sel.length === 2 ? '' : 'disabled'}>Tomar</button></div>`);
    $('#modal').querySelectorAll('[data-r]').forEach((b) => (b.onclick = () => { sel.push(b.dataset.r); pintar(); }));
    $('#borrar').onclick = () => { sel.length = 0; pintar(); };
    $('#ok').onclick = async () => { cerrarModal(); await enviar({ t: 'jugarDesarrollo', carta: 'abundancia', recs: sel.slice() }); };
  };
  pintar();
}

/* ---- ayuda para principiantes ---- */
function modalAyuda() {
  const s = app.juego, me = miSeat();
  const ico = (r) => iconoRecurso(r, 22);
  const meta = s ? R.metaPuntos(s) : 10;
  const costeFila = (nombre, k, pv) => `<div class="coste-fila"><b>${nombre}${pv ? ` <small style="font-weight:400">(${pv})</small>` : ''}</b><span class="costes">${costeHtml(R.COSTES[k])}</span></div>`;
  const ahora = s && me >= 0 ? `<div class="ahora"><b>👉 Ahora mismo:</b> ${textoFase(s, me)}</div>` : '';
  const sec = (titulo, cuerpo, abierta = false) => `<details ${abierta ? 'open' : ''}><summary>${titulo}</summary><div class="cuerpo">${cuerpo}</div></details>`;
  abrirModal(`${cab('❓ Cómo se juega')}<div class="ayuda">${ahora}
    ${sec('🎯 El objetivo', `<p>Llegas a un valle por estrenar. Tienes que <b>construir poblados, ciudades y carreteras</b> para conseguir <b>${meta} puntos de victoria</b> antes que los demás${s ? '' : ' (el anfitrión elige 10, 12 o 15 al crear la partida)'}. Quien llega a ${meta} <b>en su turno</b> gana.</p>
      <p>Los puntos se consiguen así:</p><ul>
      <li>🏠 Poblado: <b>1 punto</b></li><li>🏰 Ciudad: <b>2 puntos</b> (se construye mejorando un poblado)</li>
      <li>🛣️ <b>Camino más Largo</b>: <b>2 puntos</b> para quien tenga la carretera continua más larga (mínimo 5 tramos)</li>
      <li>⚔️ <b>Mayor Guardia</b>: <b>2 puntos</b> para quien haya llamado a más alguaciles (mínimo 3)</li>
      <li>🏆 Cartas de <b>Punto de Victoria</b>: 1 punto cada una (están ocultas hasta que ganas)</li>
      <li>🏅 <b>Medallas</b> de encargos, si se juega con ellos: 1 punto cada una</li></ul>
      <p>Tus puntos se ven con ⭐ en la barra de arriba.</p>`, true)}
    ${sec('🌾 De dónde salen las cartas', `<p>Cada hexágono del tablero produce un recurso y tiene un <b>número</b>. Cuando alguien tira los dados y sale ese número, <b>todos los que tengan un poblado o ciudad pegado a ese hexágono cobran</b>: 1 carta con un poblado, 2 con una ciudad.</p>
      <div class="res-lista"><span>${ico('madera')} Bosque → Madera</span><span>${ico('arcilla')} Cerro → Arcilla</span><span>${ico('lana')} Pasto → Lana</span><span>${ico('trigo')} Sembrado → Trigo</span><span>${ico('mineral')} Montaña → Mineral</span><span>🏜️ Desierto → nada</span></div>
      <p>Los <b>puntitos</b> bajo cada número indican lo probable que es: el <b>6 y el 8</b> salen muchísimo (5 puntos), el 2 y el 12 casi nunca (1 punto). Colocarte junto a números altos = más cartas.</p>`)}
    ${sec('🔄 Cómo es un turno', `<p>En tu turno, en este orden:</p><ol>
      <li><b>Negociación previa</b> (opcional): antes de tirar puedes comerciar con otros jugadores (habladlo por voz) o con la banca.</li>
      <li><b>Tira los dados</b> con el botón grande. Todos cobran según el número.</li>
      <li><b>Comercia y construye</b>: gasta tus cartas en construir, comprar cartas de progreso o cambiar con la banca.</li>
      <li><b>Pasa turno</b> con el botón de abajo cuando termines.</li></ol>
      <p>Si no puedes o no quieres hacer nada, simplemente pasa turno. Nunca es obligatorio construir.</p>`)}
    ${sec('🔨 Qué cuesta cada cosa', `${costeFila('🛣️ Carretera', 'carretera')}${costeFila('🏠 Poblado', 'poblado', '1 punto')}${costeFila('🏰 Ciudad', 'ciudad', '2 puntos')}${costeFila('🃏 Carta de progreso', 'desarrollo')}
      <p class="consejo">💡 Pulsa <b>Construir</b>: solo se activan las opciones que puedes pagar. Luego toca un círculo blanco (poblado/ciudad) o una línea amarilla (carretera) del tablero.</p>`)}
    ${sec('📏 Reglas para colocar', `<ul>
      <li>Un poblado nunca puede estar <b>pegado a otro</b>: tiene que haber al menos <b>2 caminos de distancia</b> (da igual de quién sea).</li>
      <li>Un poblado nuevo tiene que estar <b>conectado a una carretera tuya</b>.</li>
      <li>Una carretera debe salir de un poblado, ciudad o carretera tuya. Un poblado de un rival <b>corta</b> tu camino.</li>
      <li>Una <b>ciudad</b> solo se construye <b>sobre un poblado tuyo</b>. Da el doble de cartas.</li>
      <li>Límite de piezas: 15 carreteras, 5 poblados y 4 ciudades.</li></ul>`)}
    ${sec('🦹 El 7 y el bandido', `<p>Si al tirar los dados sale un <b>7</b>, nadie cobra y pasa esto:</p><ol>
      <li>Quien tenga <b>más de 7 cartas</b> debe <b>descartar la mitad</b>.</li>
      <li>El jugador que tiró <b>mueve al bandido</b>: toca un hexágono. Ese hexágono <b>deja de producir</b> mientras el bandido esté encima.</li>
      <li>Y <b>roba 1 carta al azar</b> a un jugador que tenga un poblado o ciudad ahí.</li></ol>
      <p class="consejo">💡 No acumules demasiadas cartas: con más de 7, un 7 te hace perder la mitad.</p>`)}
    ${sec('🤝 Comerciar', `<ul>
      <li><b>🏦 Banca:</b> cambias <b>4 cartas iguales por 1</b> que elijas. Si tienes un poblado/ciudad en un <b>puerto</b> (el barco ⛵ en la costa) es mejor: <b>3 por 1</b> en un puerto 3:1, o <b>2 por 1</b> en un puerto del recurso concreto.</li>
      <li><b>🤝 Enviar cartas:</b> con tus amigos negociáis <b>hablando</b> (WhatsApp o Discord) y luego os pasáis las cartas con este botón. Puedes enviar al jugador que tiene el turno, y él puede enviarte a ti.</li>
      <li>Los bots 🤖 no negocian: con ellos solo usas la banca.</li></ul>`)}
    ${sec('🃏 Cartas de progreso', `<p>Se compran con ${ico('lana')}${ico('trigo')}${ico('mineral')} y son sorpresa. <b>No se pueden jugar el mismo turno que las compras</b>, y solo <b>1 por turno</b>.</p><ul>
      <li>⚔️ <b>Alguacil</b> (la más común): mueves al bandido y robas una carta. 3 jugados = Mayor Guardia.</li>
      <li>🛣️ <b>Peones Camineros</b>: 2 carreteras gratis.</li>
      <li>🎁 <b>Buena Cosecha</b>: coges 2 cartas que quieras de la banca.</li>
      <li>👑 <b>Acaparador</b>: eliges un recurso y todos te dan todas sus cartas de ese tipo.</li>
      <li>🏆 <b>Punto de Victoria</b>: 1 punto oculto, cuenta solo.</li></ul>`)}
    ${sec('📜 Eventos del valle (opcional)', `<p>Si el anfitrión los activa al crear la partida, <b>a partir de la segunda ronda, cada ${R.TURNOS_EVENTO} turnos sale un evento</b> que se ve en la barra de arriba (tócalo para leerlo). Unos son buenos, otros malos y otros no hacen nada. Los <b>efectos inmediatos</b> se aplican al instante y el resto dura <b>esos ${R.TURNOS_EVENTO} turnos</b>.</p>
      <ul>${Object.values(R.EVENTOS).map((e) => `<li>${e.emoji} <b>${esc(e.nombre)}:</b> ${esc(e.desc)}</li>`).join('')}</ul>`)}
    ${sec('🏅 Encargos del valle (opcional)', `<p>Si el anfitrión los activa, siempre hay <b>3 encargos a la vista</b> en la barra de arriba (tócalos para leerlos y cumplirlos). Cada uno da una <b>medalla 🏅, que vale 1 punto</b>.</p><ul>
      <li>Se cumplen <b>en tu turno, después de tirar los dados</b>, y <b>solo uno por turno</b>. Al cumplir uno sale otro.</li>
      <li><b>Entregas:</b> pagas las cartas que pide. <b>Hazañas:</b> haces lo que pide en ese mismo turno, sin pagar nada extra.</li>
      <li>🦊 <b>De pícaro</b> (siempre hay uno): le <b>robas la medalla</b> a quien más puntos a la vista tenga, si va por delante o empatado contigo y tiene alguna. Si vas primero, la ganas sin robar a nadie.</li>
      <li>Solo se roban medallas, nunca puntos de edificios, del camino o de la guardia.</li>
      <li>Si pasan ${R.RONDAS_ENCARGO} rondas sin que nadie cumpla ninguno, se cambia el más antiguo.</li></ul>
      <ul>${Object.values(R.ENCARGOS).map((e) => `<li>${e.picaro ? '🦊' : ''}${e.emoji} <b>${esc(e.nombre)}:</b> ${e.da ? manoHtml(e.da) : esc(e.desc)}</li>`).join('')}</ul>`)}
    ${sec('🏁 Al empezar: colocar tus primeras piezas', `<p>Al principio cada jugador coloca <b>2 poblados y 2 carreteras gratis</b>, por turnos (el orden se invierte en la segunda vuelta). Es lo más importante de la partida (y un poco de suerte, porque no ves los números):</p><ul>
      <li>Los <b>números están ocultos</b> (aparecen como «?») hasta que todos hayan colocado sus 2 poblados y 2 carreteras. Elige por <b>recursos distintos</b> y por los <b>puertos</b>; cuando se revelen, ya sabrás qué has conseguido.</li>
      <li>Con el <b>segundo poblado</b> recibes ya 1 carta por cada hexágono que lo rodee.</li>
      <li>Intenta tener madera y arcilla (para carreteras y poblados) y algo de trigo y mineral (para ciudades).</li></ul>`)}
    ${sec('💡 Consejos para empezar', `<ul>
      <li>Al principio <b>expándete rápido</b>: carreteras y poblados nuevos = más números = más cartas.</li>
      <li>Las <b>ciudades</b> son la mejor inversión: el doble de cartas por solo 2 trigo y 3 mineral.</li>
      <li>Cambia lo que te sobra por lo que te falta con la banca; no dejes cartas sin usar.</li>
      <li>Vigila quién va ganando (⭐ arriba) y mueve al bandido sobre él.</li>
      <li>No pasa nada por equivocarte: la primera partida es para aprender.</li></ul>`)}
    ${sec('📱 Usar la app', `<ul>
      <li><b>Mover el tablero:</b> arrastra con un dedo. <b>Zoom:</b> pellizca, o usa los botones <b>+ −</b>; <b>⌖</b> lo centra.</li>
      <li>La franja amarilla de abajo siempre te dice <b>qué toca hacer ahora</b>.</li>
      <li>El botón <b>📜</b> (junto a los dados) muestra el historial de lo que ha pasado.</li>
      <li>Los jugadores con <b>borde dorado</b> son a quienes les toca.</li>
      <li><b>☰</b> arriba a la derecha del tablero sirve para salir de la partida.</li></ul>`)}
  </div>`);
}

/* ---- menú: salir de la partida ---- */
function modalMenu() {
  abrirModal(`${cab('☰ Menú')}
    <div class="opciones">
      <button class="opc" id="m-seguir"><span style="font-size:26px">▶️</span><span class="t">Seguir jugando</span></button>
      <button class="opc" id="m-sonido"><span style="font-size:26px">${sonidoActivo() ? '🔊' : '🔇'}</span><span class="t">Sonido: ${sonidoActivo() ? 'activado' : 'desactivado'}<small>Toca para ${sonidoActivo() ? 'silenciar' : 'activar'}</small></span></button>
      <button class="opc" id="m-voz"><span style="font-size:26px">${vozActiva() ? '🗣️' : '🤐'}</span><span class="t">Voces: ${vozActiva() ? 'activadas' : 'desactivadas'}<small>Toca para ${vozActiva() ? 'silenciar' : 'activar'}</small></span></button>
      <button class="opc" id="m-vel"><span style="font-size:26px">⏱️</span><span class="t">Velocidad del juego: ${NOMBRE_VEL[app.vel]}<small>${app.vel === 'alta' ? 'Los bots juegan rápido' : 'Los bots juegan más despacio'} · toca para cambiar</small></span></button>
      ${musicaDisponible() ? `<button class="opc" id="m-musica"><span style="font-size:26px">${musicaActiva() ? '🎵' : '🔇'}</span><span class="t">Música: ${musicaActiva() ? 'activada' : 'desactivada'}<small>Toca para ${musicaActiva() ? 'silenciar' : 'activar'}</small></span></button>` : ''}
      <button class="opc" id="m-salir"><span style="font-size:26px">🚪</span><span class="t">Salir de la partida<small>${app.solo ? 'Se borrará esta partida contra bots' : 'Podrás volver con el código ' + esc(app.sala) + ' o el enlace de invitación'}</small></span></button>
    </div>`);
  $('#m-seguir').onclick = cerrarModal;
  $('#m-voz').onclick = () => { activarVoz(!vozActiva()); if (vozActiva()) decir('tu_turno'); modalMenu(); };
  $('#m-vel').onclick = () => { cambiarVelocidad(); modalMenu(); };
  const mm = $('#m-musica'); if (mm) mm.onclick = () => { activarMusica(!musicaActiva()); modalMenu(); };
  $('#m-sonido').onclick = () => { activarSonido(!sonidoActivo()); if (sonidoActivo()) sonar('turno'); modalMenu(); };
  $('#m-salir').onclick = () => {
    abrirModal(`${cab('¿Salir de la partida?')}<p class="m-sub">${app.solo ? 'Esta partida contra bots se perderá y no se puede recuperar.' : 'Tu partida sigue en la sala para los demás. Para volver, entra de nuevo con el código <b>' + esc(app.sala) + '</b> o el enlace de invitación.'}</p>
      <div class="fila2"><button class="btn" id="m-no">Cancelar</button><button class="btn peligro" id="m-si">Salir</button></div>`);
    $('#m-no').onclick = cerrarModal;
    $('#m-si').onclick = salirDePartida;
  };
}
async function salirDePartida() {
  const code = app.sala;
  clearTimeout(app.botT);
  if (app.unsub) { app.unsub(); app.unsub = null; }
  if (app.solo) await N.abandonarSala(code);
  salirAlInicio();
}

/* ---- registro ---- */
function abrirLog() {
  const s = app.juego; if (!s) return;
  const filas = s.log.slice().reverse().map((l) => `<div style="border-left-color:${l.s === null ? '#8a6d34' : R.colorHex(s.jugadores[l.s].color)}">${esc(l.m)}</div>`).join('');
  abrirModal(`${cab('📜 Registro de acciones')}<div class="log-lista">${filas}</div>`);
}

/* ================================================== Modales forzados por el estado */
function gestionarModales() {
  const s = app.juego, me = miSeat();
  let clave = null;
  if (s.fase === 'fin') clave = 'victoria';
  else if (s.fase === 'descarte' && s.descarte[me]) clave = 'descarte';
  else if (s.fase === 'robar' && s.turno === me) clave = 'robar';
  const actual = app.ui.modalKey;
  const forzados = ['victoria', 'descarte', 'robar'];
  if (clave === actual) { if (clave === 'descarte') pintarDescarte(); return; }
  if (forzados.includes(actual) && !clave) cerrarModal();
  if (clave === 'victoria') modalVictoria();
  else if (clave === 'descarte') { app.ui.desc = Object.fromEntries(R.RECURSOS.map((r) => [r, 0])); pintarDescarte(); }
  else if (clave === 'robar') modalRobar();
}

function pintarDescarte() {
  const s = app.juego, me = miSeat();
  const need = s.descarte[me];
  const d = app.ui.desc;
  const tot = R.RECURSOS.reduce((a, r) => a + d[r], 0);
  const filas = R.RECURSOS.map((r) => `<div class="stepper-fila"><span class="nm">${iconoRecurso(r, 30)}${R.NOMBRE[r]} <span class="tengo">(tienes ${s.mano[me][r]})</span></span>
    <button class="stp" data-r="${r}" data-d="-1" ${d[r] <= 0 ? 'disabled' : ''}>−</button><span class="val">${d[r]}</span><button class="stp" data-r="${r}" data-d="1" ${d[r] >= s.mano[me][r] || tot >= need ? 'disabled' : ''}>+</button></div>`).join('');
  abrirModal(`${cab('🗑️ ¡Salió un 7!', false)}<p class="m-sub">Tienes más de 7 cartas: descarta <b>${need}</b> (la mitad, redondeando hacia abajo). Elegidas: <b>${tot}/${need}</b></p>${filas}
    <div class="fila2"><button class="btn primario grande" id="ok" ${tot === need ? '' : 'disabled'}>Descartar</button></div>`, { cerrable: false, key: 'descarte' });
  $('#modal').querySelectorAll('.stp').forEach((b) => (b.onclick = () => { d[b.dataset.r] += +b.dataset.d; pintarDescarte(); }));
  $('#ok').onclick = () => enviar({ t: 'descartar', cartas: { ...d } });
}

function modalRobar() {
  const s = app.juego;
  const op = s.victimas.map((i) => `<button class="opc" data-v="${i}"><span class="pt-dot" style="background:${R.colorHex(s.jugadores[i].color)};width:22px;height:22px"></span><span class="t">${esc(s.jugadores[i].nombre)}<small>${R.totalMano(s, i)} cartas</small></span></button>`).join('');
  abrirModal(`${cab('🦹 ¿A quién robas?', false)}<div class="opciones">${op}</div>`, { cerrable: false, key: 'robar' });
  $('#modal').querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => enviar({ t: 'robar', victima: +b.dataset.v })));
}

function modalVictoria(manual = false) {
  const s = app.juego;
  const orden = s.jugadores.map((p, i) => ({ p, i, pts: R.puntos(s, i, true) })).sort((a, b) => b.pts - a.pts);
  const filas = orden.map((o) => `<div class="vic-fila ${o.i === s.ganador ? 'gana' : ''}"><span class="pt-dot" style="background:${R.colorHex(o.p.color)}"></span>${o.i === s.ganador ? '🏆 ' : ''}${esc(o.p.nombre)}<span class="pts">${o.pts} pts</span></div>`).join('');
  abrirModal(`${cab(`🏆 ¡${esc(s.jugadores[s.ganador].nombre)} gana la partida!`, manual)}${s.finBloqueo ? '<p class="m-sub">⛔ La partida terminó por bloqueo: nadie podía ya conseguir más puntos, así que gana quien más tenía.</p>' : ''}${filas}
    <div class="fila2"><button class="btn" id="ver-tab">Ver tablero</button><button class="btn primario" id="salir">Salir</button></div>`, { cerrable: manual, key: 'victoria' });
  $('#ver-tab').onclick = () => { app.ui.cerrable = true; cerrarModal(); };
  $('#salir').onclick = () => { cerrarModal(); salirAlInicio(); };
}

/* ======================================================================= ARRANQUE */
/* El audio solo se desbloquea tras un gesto del usuario al LEVANTAR el dedo (pointerup, touchend, click).
 * Se escucha siempre: iOS puede volver a suspenderlo (llamada, pantalla bloqueada) y el siguiente toque lo recupera. */
let vocesPrecargadas = false;
function alGesto() {
  desbloquear(); iniciarMusica();
  if (audioListo() && !vocesPrecargadas) { vocesPrecargadas = true; precargarVoces(); }
}
['pointerup', 'touchend', 'click', 'keydown'].forEach((ev) => document.addEventListener(ev, alGesto, { passive: true }));

/** Modo sin conexión: el service worker guarda el juego entero (solo en https o localhost). */
function registrarOffline() {
  if (!('serviceWorker' in navigator) || !/^https:|^http:\/\/localhost/.test(location.href)) return;
  navigator.serviceWorker.register('sw.js').catch(() => { /* sin modo offline: se juega igual con conexión */ });
  // Si vuelve internet estando en la portada sin salas online, se recarga para conectarlas
  window.addEventListener('online', () => { if (!N.firebaseActivo() && !app.sala && !$('#pantalla-inicio').hidden) location.reload(); });
}

async function arrancar() {
  registrarOffline();
  app.nombre = localStorage.getItem('cdv_nombre') || '';
  app.color = localStorage.getItem('cdv_color') || 'rojo';
  app.modo = await N.iniciarRed();
  app.pid = N.pid();
  precargarAssets(() => { if (app.board && app.juego) app.board.repintar(); if (app.juego) renderPanel(modoColocar()); });
  const params = new URLSearchParams(location.search);
  const guardada = localStorage.getItem('cdv_sala');
  if (guardada && localStorage.getItem('cdv_modo') === 'solo') { N.usarLocal(); app.pid = N.pid(); app.solo = true; }
  if (guardada && (!params.get('sala') || N.normalizarCodigo(params.get('sala')) === guardada)) {
    // Reconexión automática a la sala en la que estabas
    try { await N.unirseSala(guardada, { nombre: app.nombre || 'Jugador', color: app.color }); entrarEnSala(guardada); return; }
    catch { localStorage.removeItem('cdv_sala'); localStorage.removeItem('cdv_modo'); if (app.solo) { N.usarOnline(); app.pid = N.pid(); app.solo = false; } }
  }
  renderInicio();
}
arrancar();
