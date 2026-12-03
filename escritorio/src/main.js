const {
  app, BrowserWindow, Tray, Menu, Notification, nativeImage, shell, ipcMain,
  session, globalShortcut, clipboard, powerMonitor, net,
} = require('electron');
const path = require('path');
const { Ajustes } = require('./ajustes');
const { calcularAvisos, pedirPartidas, formatoTiempo } = require('./vigilante');
const { iconoContador } = require('./insignia');

const APP_ID = 'es.suez.chess-escritorio';
const INICIO = 'https://www.chess.com/home';
const PARTICION = 'persist:chess';
const ICONO = path.join(__dirname, 'iconos', 'icono.png');
const ICONO_BANDEJA = path.join(__dirname, 'iconos', 'bandeja.png');

// Dominios que se abren dentro de la app (chess.com y los inicios de sesión que no bloquean Electron; Google se abre en el navegador).
const DOMINIOS_APP = [
  'chess.com', 'chesscomfiles.com', 'facebook.com',
  'appleid.apple.com', 'login.live.com', 'login.microsoftonline.com',
];
const esDeApp = (url) => {
  try {
    const h = new URL(url).hostname;
    return DOMINIOS_APP.some((d) => h === d || h.endsWith(`.${d}`));
  } catch { return false; }
};
const esChess = (url) => {
  try { const h = new URL(url).hostname; return h === 'chess.com' || h.endsWith('.chess.com'); } catch { return false; }
};

// Sin «Electron» en el agente de usuario: así Google y chess.com no lo tratan como navegador raro.
app.userAgentFallback = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    mostrar();
    const enlace = argv.find((a) => esChess(a));
    if (enlace) abrir(enlace);
  });
}

let ajustes;
let ventana = null;
let ventanaAjustes = null;
let bandeja = null;
let saliendo = false;
let temporizador = null;
let partidasEnTurno = [];
let ultimoError = null;
let tituloPagina = 'Chess.com';
const notificacionesVivas = new Set(); // que no las recoja el recolector antes del clic

// ---------- ventana principal ----------

function crearVentana(oculta) {
  const v = ajustes.get('ventana');
  ventana = new BrowserWindow({
    width: v.width, height: v.height, x: v.x, y: v.y,
    minWidth: 480, minHeight: 400,
    show: false,
    backgroundColor: '#302e2b',
    autoHideMenuBar: true,
    icon: ICONO,
    title: 'Chess.com',
    webPreferences: {
      partition: PARTICION,
      contextIsolation: true,
      sandbox: true,
      spellcheck: false,
    },
  });
  if (v.maximizada) ventana.maximize();
  if (!oculta) ventana.once('ready-to-show', () => ventana.show());

  const wc = ventana.webContents;
  wc.setZoomLevel(ajustes.get('zoom') || 0);
  wc.loadURL(INICIO);

  wc.setWindowOpenHandler(({ url }) => {
    if (!esDeApp(url)) { shell.openExternal(url); return { action: 'deny' }; }
    // Ventanas emergentes de inicio de sesión o enlaces de chess.com en ventana aparte.
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        autoHideMenuBar: true, icon: ICONO, backgroundColor: '#302e2b',
        webPreferences: { partition: PARTICION, contextIsolation: true, sandbox: true },
      },
    };
  });
  wc.on('will-navigate', (e, url) => {
    if (!esDeApp(url)) { e.preventDefault(); shell.openExternal(url); }
  });

  // Al salir de una partida diaria, puede que hayas movido: comprobar pronto.
  let urlAnterior = '';
  const alNavegar = (_e, url) => {
    if (/\/game\/daily\//.test(urlAnterior) && urlAnterior !== url) programarComprobacion(8000);
    urlAnterior = url;
  };
  wc.on('did-navigate', alNavegar);
  wc.on('did-navigate-in-page', alNavegar);

  ventana.on('page-title-updated', (e, titulo) => {
    e.preventDefault();
    tituloPagina = titulo;
    ponerTitulo();
  });

  // Botones laterales del ratón (atrás / adelante).
  ventana.on('app-command', (_e, cmd) => {
    if (cmd === 'browser-backward' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    if (cmd === 'browser-forward' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
  });

  const guardarPosicion = () => {
    if (!ventana || ventana.isMinimized()) return;
    const maximizada = ventana.isMaximized();
    const b = maximizada ? ajustes.get('ventana') : ventana.getBounds();
    ajustes.set({ ventana: { ...b, maximizada } });
  };
  ventana.on('resized', guardarPosicion);
  ventana.on('moved', guardarPosicion);
  ventana.on('maximize', guardarPosicion);
  ventana.on('unmaximize', guardarPosicion);

  ventana.on('close', (e) => {
    guardarPosicion();
    if (!saliendo && ajustes.get('cerrarABandeja')) {
      e.preventDefault();
      ventana.hide();
    }
  });
  ventana.on('closed', () => { ventana = null; });
  ventana.on('focus', () => ventana.flashFrame(false));
}

function mostrar() {
  if (!ventana) crearVentana(false);
  if (ventana.isMinimized()) ventana.restore();
  ventana.show();
  ventana.focus();
}

function alternar() {
  if (ventana && ventana.isVisible() && ventana.isFocused()) ventana.hide();
  else mostrar();
}

function abrir(url) {
  mostrar();
  ventana.webContents.loadURL(url);
}

function ponerTitulo() {
  if (!ventana) return;
  const n = partidasEnTurno.length;
  ventana.setTitle(n ? `(${n}) ${tituloPagina}` : tituloPagina);
}

// ---------- menú (oculto; Alt lo enseña) con los atajos ----------

function crearMenu() {
  const ir = (ruta) => () => abrir(`https://www.chess.com${ruta}`);
  const wc = () => ventana && ventana.webContents;
  const plantilla = [
    {
      label: '&Ir',
      submenu: [
        { label: 'Inicio', accelerator: 'CmdOrCtrl+1', click: ir('/home') },
        { label: 'Jugar en vivo', accelerator: 'CmdOrCtrl+2', click: ir('/play/online') },
        { label: 'Partidas diarias', accelerator: 'CmdOrCtrl+3', click: ir('/daily') },
        { label: 'Problemas', accelerator: 'CmdOrCtrl+4', click: ir('/puzzles') },
        { label: 'Análisis', accelerator: 'CmdOrCtrl+5', click: ir('/analysis') },
        { label: 'Mis partidas', accelerator: 'CmdOrCtrl+6', click: ir('/games/archive') },
        { type: 'separator' },
        { label: 'Siguiente partida en la que me toca', accelerator: 'CmdOrCtrl+J', click: siguientePartida },
        { type: 'separator' },
        { label: 'Atrás', accelerator: 'Alt+Left', click: () => wc()?.navigationHistory.canGoBack() && wc().navigationHistory.goBack() },
        { label: 'Adelante', accelerator: 'Alt+Right', click: () => wc()?.navigationHistory.canGoForward() && wc().navigationHistory.goForward() },
        { label: 'Recargar', accelerator: 'F5', click: () => wc()?.reload() },
        { label: 'Recargar', accelerator: 'CmdOrCtrl+R', visible: false, click: () => wc()?.reload() },
      ],
    },
    {
      label: '&Navegador',
      submenu: [
        { label: 'Abrir esta página en el navegador', accelerator: 'CmdOrCtrl+Shift+O', click: () => wc() && shell.openExternal(wc().getURL()) },
        { label: 'Copiar enlace de esta página', accelerator: 'CmdOrCtrl+Shift+C', click: () => wc() && clipboard.writeText(wc().getURL()) },
        { label: 'Abrir el enlace copiado', accelerator: 'CmdOrCtrl+Shift+V', click: abrirPortapapeles },
      ],
    },
    {
      label: '&Ver',
      submenu: [
        { label: 'Acercar', accelerator: 'CmdOrCtrl+=', click: () => cambiarZoom(0.5) },
        { label: 'Acercar', accelerator: 'CmdOrCtrl+Plus', visible: false, click: () => cambiarZoom(0.5) },
        { label: 'Alejar', accelerator: 'CmdOrCtrl+-', click: () => cambiarZoom(-0.5) },
        { label: 'Tamaño normal', accelerator: 'CmdOrCtrl+0', click: () => cambiarZoom(null) },
        { type: 'separator' },
        { label: 'Pantalla completa', accelerator: 'F11', click: () => ventana?.setFullScreen(!ventana.isFullScreen()) },
        { label: 'Siempre encima', type: 'checkbox', accelerator: 'CmdOrCtrl+Shift+T', click: (item) => ventana?.setAlwaysOnTop(item.checked) },
        { type: 'separator' },
        { label: 'Herramientas de desarrollo', accelerator: 'CmdOrCtrl+Shift+I', click: () => wc()?.toggleDevTools() },
      ],
    },
    {
      label: '&App',
      submenu: [
        { label: 'Comprobar partidas ahora', click: () => comprobar() },
        { label: 'Ajustes…', accelerator: 'CmdOrCtrl+,', click: abrirAjustes },
        { type: 'separator' },
        { label: 'Salir', accelerator: 'CmdOrCtrl+Q', click: salir },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(plantilla));
}

function cambiarZoom(delta) {
  if (!ventana) return;
  const wc = ventana.webContents;
  const z = delta === null ? 0 : Math.max(-3, Math.min(4, wc.getZoomLevel() + delta));
  wc.setZoomLevel(z);
  ajustes.set({ zoom: z });
}

function abrirPortapapeles() {
  const texto = clipboard.readText().trim();
  if (esChess(texto)) abrir(texto);
  else if (/^\d{6,}$/.test(texto)) abrir(`https://www.chess.com/game/${texto}`);
}

function siguientePartida() {
  if (!partidasEnTurno.length) { abrir('https://www.chess.com/daily'); return; }
  const urgente = [...partidasEnTurno].sort((a, b) => a.moveBy - b.moveBy)[0];
  abrir(urgente.url);
}

// ---------- bandeja e insignia ----------

function crearBandeja() {
  bandeja = new Tray(nativeImage.createFromPath(ICONO_BANDEJA));
  bandeja.on('click', alternar);
  actualizarBandeja();
}

function actualizarBandeja() {
  if (!bandeja) return;
  const n = partidasEnTurno.length;
  const ahora = Date.now() / 1000;
  let tip = 'Chess Escritorio';
  if (!ajustes.get('usuario')) tip += '\nFalta tu usuario (Ajustes)';
  else if (ultimoError) tip += `\nSin datos: ${ultimoError}`;
  else tip += n ? `\n${n} partida${n > 1 ? 's' : ''} esperando tu jugada` : '\nNo te toca en ninguna partida';
  bandeja.setToolTip(tip);

  const partidas = [...partidasEnTurno].sort((a, b) => a.moveBy - b.moveBy).map((p) => ({
    label: `${p.rival} · quedan ${formatoTiempo(Math.max(0, p.moveBy - ahora))}`,
    click: () => abrir(p.url),
  }));
  bandeja.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir Chess.com', click: mostrar },
    { type: 'separator' },
    { label: n ? `Te toca (${n})` : 'No te toca en ninguna diaria', enabled: false },
    ...partidas,
    { type: 'separator' },
    { label: 'Comprobar ahora', click: () => comprobar() },
    {
      label: 'Avisos', type: 'checkbox', checked: ajustes.get('notificar'),
      click: (item) => ajustes.set({ notificar: item.checked }),
    },
    {
      label: 'Iniciar con Windows', type: 'checkbox', checked: ajustes.get('inicioConWindows'),
      click: (item) => { ajustes.set({ inicioConWindows: item.checked }); aplicarInicio(); },
    },
    { label: 'Ajustes…', click: abrirAjustes },
    { type: 'separator' },
    { label: 'Salir', click: salir },
  ]));

  if (process.platform === 'win32' && ventana) {
    ventana.setOverlayIcon(n ? iconoContador(nativeImage, n) : null, n ? `${n} partidas esperando` : '');
  }
  if (process.platform === 'darwin') app.dock?.setBadge(n ? String(n) : '');
  ponerTitulo();
}

// ---------- avisos ----------

function avisar(titulo, cuerpo, url) {
  if (!ajustes.get('notificar') || !Notification.isSupported()) return;
  const n = new Notification({ title: titulo, body: cuerpo, icon: ICONO });
  notificacionesVivas.add(n);
  n.on('click', () => { notificacionesVivas.delete(n); if (url) abrir(url); else mostrar(); });
  n.on('close', () => notificacionesVivas.delete(n));
  n.show();
  if (ventana && !ventana.isFocused()) ventana.flashFrame(true);
}

function mostrarAviso(a) {
  if (a.tipo === 'resumen') {
    const n = a.partidas.length;
    const lista = a.partidas.slice(0, 4).map((p) => p.rival).join(', ');
    avisar(`Te toca en ${n} partida${n > 1 ? 's' : ''}`, `Contra ${lista}${n > 4 ? '…' : ''}`, n === 1 ? a.partidas[0].url : 'https://www.chess.com/daily');
  } else if (a.tipo === 'turno') {
    const p = a.partida;
    const tablas = p.ofertaTablas ? ' Te ofrece tablas.' : '';
    avisar(`Te toca contra ${p.rival}`, `Tienes ${formatoTiempo(Math.max(0, p.moveBy - Date.now() / 1000))} para mover.${tablas}`, p.url);
  } else if (a.tipo === 'urgente') {
    avisar(`⏰ Se te acaba el tiempo contra ${a.partida.rival}`, `Quedan ${formatoTiempo(a.quedanSeg)} para mover.`, a.partida.url);
  } else if (a.tipo === 'terminada' && ajustes.get('avisarTerminadas')) {
    avisar(`Partida terminada contra ${a.partida.rival}`, 'Toca para ver cómo acabó.', a.partida.url);
  }
}

// ---------- vigilante de partidas ----------

function programarComprobacion(ms) {
  clearTimeout(temporizador);
  temporizador = setTimeout(comprobar, ms);
}

async function comprobar() {
  clearTimeout(temporizador);
  const usuario = ajustes.get('usuario');
  if (usuario) {
    try {
      const partidas = await pedirPartidas(usuario, net.fetch.bind(net));
      const umbral = ajustes.get('avisoTiempoHoras') * 3600;
      const r = calcularAvisos(partidas, ajustes.get('estadoVigilante'), Date.now() / 1000, umbral);
      ajustes.set({ estadoVigilante: r.estado });
      partidasEnTurno = r.enTurno;
      ultimoError = null;
      r.avisos.forEach(mostrarAviso);
    } catch (e) {
      ultimoError = e.message;
      console.error('Comprobación fallida:', e.message);
    }
  }
  actualizarBandeja();
  temporizador = setTimeout(comprobar, Math.max(1, ajustes.get('intervaloMin')) * 60 * 1000);
}

// ---------- ajustes ----------

function abrirAjustes() {
  if (ventanaAjustes) { ventanaAjustes.focus(); return; }
  ventanaAjustes = new BrowserWindow({
    width: 460, height: 600, resizable: false, minimizable: false, maximizable: false,
    title: 'Ajustes', icon: ICONO, backgroundColor: '#262421', autoHideMenuBar: true,
    parent: ventana && ventana.isVisible() ? ventana : undefined,
    webPreferences: { preload: path.join(__dirname, 'preload-ajustes.js'), contextIsolation: true, sandbox: true },
  });
  ventanaAjustes.setMenu(null);
  ventanaAjustes.loadFile(path.join(__dirname, 'ajustes.html'));
  ventanaAjustes.on('closed', () => { ventanaAjustes = null; });
}

ipcMain.handle('ajustes:leer', () => ({ ...ajustes.datos, estadoVigilante: undefined }));
ipcMain.handle('ajustes:guardar', async (_e, cambios) => {
  const permitidos = ['usuario', 'notificar', 'avisarTerminadas', 'intervaloMin', 'avisoTiempoHoras', 'cerrarABandeja', 'inicioConWindows', 'atajoGlobal'];
  const limpio = Object.fromEntries(Object.entries(cambios).filter(([k]) => permitidos.includes(k)));
  if ('usuario' in limpio) limpio.usuario = String(limpio.usuario).trim();
  if (limpio.usuario !== undefined && limpio.usuario !== ajustes.get('usuario')) limpio.estadoVigilante = {};
  if (limpio.usuario) {
    try { await pedirPartidas(limpio.usuario, net.fetch.bind(net)); } catch (e) { return { ok: false, error: e.message }; }
  }
  ajustes.set(limpio);
  aplicarInicio();
  const atajoOk = registrarAtajo();
  comprobar();
  return { ok: true, atajoOk };
});
ipcMain.handle('ajustes:probar', () => {
  avisar('Aviso de prueba', 'Así te llegarán los avisos de tus partidas.', null);
  return Notification.isSupported();
});

function aplicarInicio() {
  if (process.platform === 'linux') return;
  app.setLoginItemSettings({ openAtLogin: ajustes.get('inicioConWindows'), args: ['--oculto'] });
}

function registrarAtajo() {
  globalShortcut.unregisterAll();
  const atajo = ajustes.get('atajoGlobal');
  if (!atajo) return true;
  try { return globalShortcut.register(atajo, alternar); } catch { return false; }
}

// Windows solo enseña avisos de apps con un acceso directo en Inicio que lleve su AppUserModelId.
// El instalador crea el acceso; aquí se le añade el id (o se crea si usas la versión zip).
function asegurarAccesoDirecto() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  const lnk = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Chess Escritorio.lnk');
  try {
    const actual = shell.readShortcutLink(lnk);
    if (actual.appUserModelId !== APP_ID) shell.writeShortcutLink(lnk, 'update', { appUserModelId: APP_ID });
  } catch {
    shell.writeShortcutLink(lnk, 'create', { target: process.execPath, appUserModelId: APP_ID, icon: process.execPath, iconIndex: 0 });
  }
}

function salir() {
  saliendo = true;
  app.quit();
}

// ---------- arranque ----------

app.whenReady().then(() => {
  app.setAppUserModelId(APP_ID);
  asegurarAccesoDirecto();
  ajustes = new Ajustes(app.getPath('userData'));

  const ses = session.fromPartition(PARTICION);
  const permitidos = new Set(['notifications', 'clipboard-sanitized-write', 'fullscreen']);
  ses.setPermissionRequestHandler((_wc, permiso, cb) => cb(permitidos.has(permiso)));
  ses.setPermissionCheckHandler((_wc, permiso) => permitidos.has(permiso));

  const oculta = process.argv.includes('--oculto');
  crearMenu();
  crearVentana(oculta);
  crearBandeja();
  registrarAtajo();
  aplicarInicio();
  comprobar();
  if (!ajustes.get('usuario')) abrirAjustes();

  powerMonitor.on('resume', () => programarComprobacion(10000));
});

app.on('before-quit', () => { saliendo = true; });
app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => {
  // Con «cerrar a la bandeja» la ventana solo se oculta; si no, cerrar es salir.
  if (!ajustes.get('cerrarABandeja')) salir();
});
app.on('activate', mostrar);
