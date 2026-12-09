/* =============================================================
   mostrador - logica del front
   Vanilla JS, sin frameworks. Consume la API REST de Spring Boot.
   ============================================================= */

const API = '/api';

/* ---------- Formato argentino ---------- */

const fmtPesos = new Intl.NumberFormat('es-AR', {
  style: 'currency', currency: 'ARS',
  minimumFractionDigits: 0, maximumFractionDigits: 0
});

const fmtPesosExacto = new Intl.NumberFormat('es-AR', {
  style: 'currency', currency: 'ARS',
  minimumFractionDigits: 2, maximumFractionDigits: 2
});

const fmtFecha = new Intl.DateTimeFormat('es-AR', {
  weekday: 'long', day: '2-digit', month: 'long', year: 'numeric',
  timeZone: 'America/Argentina/Buenos_Aires'
});

function pesos(v, exacto = false) {
  const n = Number(v || 0);
  return (exacto ? fmtPesosExacto : fmtPesos).format(n);
}

/** Stock y cantidades: entero si es entero, tres decimales si no. */
function cantidad(v) {
  const n = Number(v || 0);
  return Number.isInteger(n)
    ? n.toLocaleString('es-AR')
    : n.toLocaleString('es-AR', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

/* Las fechas llegan como ISO local ("2026-07-21T16:47:12").
   Las cortamos a mano para no depender de como parsea Date. */
function hora(iso) {
  return iso ? iso.substring(11, 16) : '—';
}

/** "2026-10-17" -> "17/10/2026" (sin pasar por Date para no correr un dia por la zona horaria). */
function fechaCorta(iso) {
  if (!iso) return '—';
  const p = String(iso).substring(0, 10).split('-');
  if (p.length !== 3) return String(iso);
  // Con año: sin esto, una compra de diciembre y una de enero se ven
  // idénticas ("15/12" y "15/12") apenas pasa un año más.
  return p[2] + '/' + p[1] + '/' + p[0];
}

function fechaHora(iso) {
  return iso ? fechaCorta(iso) + ' ' + hora(iso) : '—';
}

/** v5.12.5: cuantos dias pasaron desde una fecha ISO local hasta hoy (0 = hoy). */
function diasDesde(iso) {
  if (!iso) return 0;
  const p = String(iso).substring(0, 10).split('-').map(Number);
  const hoy = new Date();
  const a = Date.UTC(p[0], p[1] - 1, p[2]);
  const b = Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  return Math.max(0, Math.round((b - a) / 86400000));
}

/** v5.12.6: true si el turno abarca mas de un dia (abierto otro dia, o cerrado otro dia). */
function turnoDeVariosDias(t) {
  if (!t || !t.fechaApertura) return false;
  return t.fechaCierre
    ? String(t.fechaCierre).slice(0, 10) !== String(t.fechaApertura).slice(0, 10)
    : diasDesde(t.fechaApertura) > 0;
}

/** v5.12.6: en un turno de varios dias, cada fila lleva el dia ("27/10 16:19"); si no, solo la hora. */
function horaFila(iso, variosDias) {
  if (!iso) return '—';
  return variosDias ? fechaCorta(iso).slice(0, 5) + ' ' + hora(iso) : hora(iso);
}

/** v5.12.5: "desde las 16:23" si el turno es de hoy; si no, con la fecha. */
function desdeCuando(iso) {
  return diasDesde(iso) === 0
    ? 'desde las ' + hora(iso)
    : 'desde el ' + fechaCorta(iso) + ' a las ' + hora(iso);
}

function escapar(txt) {
  return String(txt ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

/** Redondeo a 2 decimales, para que los centavos no se desfasen. */
function r2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/**
 * Redondea al múltiplo indicado. Mismo criterio que la actualización
 * masiva de precios (Stock > Precios): con inflación alta, un precio
 * como $13.472 es incómodo para el mostrador.
 */
/** Con "sin redondeo" los precios quedaban con centavos ($5.818,75): por defecto se redondea a 50. */
const REDONDEO_POR_DEFECTO = 'A_50';

function redondearPrecio(valor, modo) {
  const v = Number(valor) || 0;
  if (!modo || modo === 'SIN_REDONDEO') return r2(v);
  const multiplo = modo === 'A_50' ? 50 : modo === 'A_100' ? 100 : 1;
  return Math.round(v / multiplo) * multiplo;
}

/* ---------- Campos de plata con separador de miles en vivo ----------
 * <input type="number"> no permite mostrar "15.000" mientras se escribe
 * (el navegador solo acepta digitos y un punto decimal), asi que estos
 * campos puntuales pasan a ser type="text" con el punto de miles y la
 * coma decimal agregandose solos a medida que se tipea. Para leerlos
 * SIEMPRE hay que usar numeroDesdeInput() (nunca Number(input.value) a
 * secas), porque su value ya no es un numero JS valido tal cual. */
const CAMPOS_MILES = [
  'fCosto', 'fVenta', 'acCosto', 'acVenta',
  'ventaInicial', 'cierreContado', 'ingEnvio', 'ingOtros', 'movMonto', 'gMonto',
  'pagoCompraMonto', 'ajusteFinMonto'
];

/** Lee el numero real de un campo de CAMPOS_MILES: le saca los puntos
 *  de miles y pasa la coma decimal a punto. Vacio o invalido da 0.
 *  (Para un input numerico comun, ni hace falta: Number(input.value)
 *  ya funciona porque nunca tiene ese formato.) */
function numeroDesdeInput(input) {
  if (!input) return 0;
  const v = (input.value || '').trim();
  if (!v) return 0;
  const limpio = v.replace(/\./g, '').replace(',', '.');
  const n = Number(limpio);
  return isNaN(n) ? 0 : n;
}

/** Escribe un numero en un campo de CAMPOS_MILES ya con el formato
 *  correcto (para cuando se precarga un valor por JS, no tipeado). */
function ponerValorMiles(id, n) {
  const input = document.getElementById(id);
  if (!input) return;
  const num = Number(n) || 0;
  const conCentavos = Math.round(num * 100) % 100 !== 0;
  const partes = num.toFixed(conCentavos ? 2 : 0).split('.');
  partes[0] = partes[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  input.value = partes.length > 1 ? partes[0] + ',' + partes[1] : partes[0];
}

/** Reformatea en vivo lo que se va escribiendo en un campo de plata,
 *  agregando el punto de miles a medida que aparecen digitos nuevos, y
 *  conservando la posicion del cursor para no interrumpir a quien está
 *  tipeando (si no, cada punto agregado lo empuja para adelante). */
function formatearEnVivo(input) {
  const antes = input.value;
  const cursorAntes = input.selectionStart == null ? antes.length : input.selectionStart;
  const digitosAntes = antes.slice(0, cursorAntes).replace(/[^\d]/g, '').length;

  let limpio = antes.replace(/[^\d,]/g, '');
  const primeraComa = limpio.indexOf(',');
  if (primeraComa !== -1) {
    limpio = limpio.slice(0, primeraComa + 1) + limpio.slice(primeraComa + 1).replace(/,/g, '');
  }
  let [entero, decimal] = limpio.split(',');
  entero = entero.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  if (decimal !== undefined) decimal = decimal.slice(0, 2);
  const formateado = decimal !== undefined ? entero + ',' + decimal : entero;

  input.value = formateado;

  if (digitosAntes === 0) {
    try { input.setSelectionRange(0, 0); } catch (e) { /* nada */ }
    return;
  }
  let vistos = 0, pos = formateado.length;
  for (let i = 0; i < formateado.length; i++) {
    if (/\d/.test(formateado[i])) vistos++;
    if (vistos === digitosAntes) { pos = i + 1; break; }
  }
  try { input.setSelectionRange(pos, pos); } catch (e) { /* nada */ }
}

/** Engancha el formateo en vivo en los campos de CAMPOS_MILES. */
function iniciarSeparadoresDeMiles() {
  CAMPOS_MILES.forEach(id => {
    const input = document.getElementById(id);
    if (!input) return;
    input.type = 'text';
    input.setAttribute('inputmode', 'decimal');
    // Al dejar de ser type="number", el CSS que le da la tipografia
    // monoespaciada de cifras (input[type="number"]) ya no aplica solo:
    // se lo damos a mano con la clase .num para que no cambie de look.
    input.classList.add('num');
    input.addEventListener('input', () => formatearEnVivo(input));
  });
}

/** Al entrar (por click o Tab) a cualquier campo numerico, selecciona
 *  todo lo que tiene adentro: si dice "0" (el valor por defecto de casi
 *  todos), no hay que borrarlo a mano antes de escribir el numero real. */
function iniciarSeleccionAlEnfocar() {
  const selector = 'input[type="number"]' + CAMPOS_MILES.map(id => ', #' + id).join('');
  document.querySelectorAll(selector).forEach(input => {
    input.addEventListener('focus', () => input.select());
  });
}

/* ---------- Estado ---------- */

const estado = {
  articulos: [],
  rubros: [],
  marcas: [],
  usuarios: [],
  usuarioEditando: null,
  config: null,
  editandoId: null,

  turno: null,          // resumen del turno abierto, o null
  carrito: [],          // renglones de la venta en curso
  clienteVenta: null,   // {id, nombre} elegido para esta venta, o null = Genérico
  valeElegido: null,    // vale elegido como medio de pago en el cobro actual, o null
  valesActivos: [],
  contextoCliente: 'venta', // 'venta' o 'cambio': a cuál aplica el selector de cliente
  cambio: {
    tipo: 'DEVOLUCION',
    ventaOrigenId: null,
    cliente: null,
    devueltos: [],
    nuevos: []
  },
  sugerencias: [],
  tipoMovimiento: 'INGRESO'
};

/* ---------- Red ---------- */

/**
 * Numero de caja de ESTA computadora.
 *
 * Se elige una vez y queda guardado en el navegador de la maquina, asi
 * que la caja 1 y la caja 2 pueden estar mirando el mismo sistema y cada
 * una ve su propio turno y su propio cajon.
 */
function cajaActual() {
  try {
    return Number(localStorage.getItem('mostrador.caja')) || 1;
  } catch (e) {
    return 1;
  }
}

function fijarCaja(n) {
  try { localStorage.setItem('mostrador.caja', String(n)); } catch (e) { /* nada */ }
}

/**
 * Cartel fijo arriba cuando el sistema no contesta (por ejemplo, mientras el servidor
 * se actualiza y reinicia). Sin esto la pantalla quedaba a medio cargar, sin explicacion.
 * Se saca solo en cuanto vuelve a contestar un pedido.
 */
function avisarSistemaNoResponde() {
  if (document.getElementById('avisoSistemaCaido')) return;
  const div = document.createElement('div');
  div.id = 'avisoSistemaCaido';
  div.className = 'aviso-sistema-caido';
  div.setAttribute('role', 'alert');
  div.textContent = 'El sistema se está actualizando o no responde. Esperá un minuto y recargá la página (F5). ' +
    'Si dura más, avisá a quien te instaló el sistema.';
  document.body.appendChild(div);
}

function sistemaRespondio() {
  const a = document.getElementById('avisoSistemaCaido');
  if (a) a.remove();
}

async function pedir(url, opciones = {}) {
  let resp;
  try {
    resp = await fetch(url, {
      ...opciones,
      headers: {
        'Content-Type': 'application/json',
        // El servidor necesita saber de que puesto viene cada operacion.
        'X-Caja': String(cajaActual()),
        ...(opciones.headers || {})
      }
    });
  } catch (e) {
    // No hubo respuesta: servidor reiniciando o sin conexion.
    avisarSistemaNoResponde();
    throw e;
  }

  if (resp.status === 502 || resp.status === 503 || resp.status === 504) {
    avisarSistemaNoResponde();
    const err = new Error('El sistema no responde por ahora. Esperá un minuto y probá de nuevo.');
    err.status = resp.status;
    throw err;
  }
  sistemaRespondio();

  if (resp.status === 204) return null;

  const texto = await resp.text();
  let cuerpo = null;
  if (texto) {
    try { cuerpo = JSON.parse(texto); } catch (e) { cuerpo = { message: texto }; }
  }

  if (!resp.ok) {
    const msg = (cuerpo && (cuerpo.message || cuerpo.error)) || 'Error ' + resp.status;
    const err = new Error(msg);
    err.status = resp.status;
    // Se cerro la sesion (se venció, reiniciaron el sistema o lo dieron de baja): volver a pedir la clave.
    if (resp.status === 401 && estado.sesion && !String(url).includes('/sesion')) sesionVencida();
    throw err;
  }
  return cuerpo;
}

/**
 * Pregunta "¿Seguro?" con un cuadro propio (en vez de la ventana nativa del navegador, que
 * se ve distinta en cada equipo y frena todo hasta que se contesta). Devuelve una promesa
 * que da true si se acepta y false si se cancela (boton, Esc o clic afuera).
 * Uso:  if (!(await confirmar('¿Borrar?'))) return;
 */
function confirmar(texto, opciones = {}) {
  return new Promise(resolver => {
    const velo = document.getElementById('veloConfirmar');
    const si = document.getElementById('btnConfirmarSi');
    const no = document.getElementById('btnConfirmarNo');
    document.getElementById('confirmarTitulo').textContent = opciones.titulo || 'Confirmar';
    document.getElementById('confirmarTexto').textContent = String(texto);
    si.textContent = opciones.aceptar || 'Aceptar';
    no.textContent = opciones.cancelar || 'Cancelar';

    // Este mismo cuadro sirve tambien para pedir un texto (ver pedirTexto).
    const campo = document.getElementById('confirmarCampo');
    campo.hidden = true;

    const cerrar = valor => {
      velo.hidden = true;
      si.removeEventListener('click', alAceptar);
      no.removeEventListener('click', alCancelar);
      velo.removeEventListener('mousedown', alFondo);
      document.removeEventListener('keydown', alTecla, true);
      resolver(valor);
    };
    const alAceptar = () => cerrar(true);
    const alCancelar = () => cerrar(false);
    const alFondo = ev => { if (ev.target === velo) cerrar(false); };
    const alTecla = ev => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); cerrar(false); }
    };

    si.addEventListener('click', alAceptar);
    no.addEventListener('click', alCancelar);
    velo.addEventListener('mousedown', alFondo);
    document.addEventListener('keydown', alTecla, true);
    velo.hidden = false;
    // El foco va a "Cancelar": un Enter apurado no confirma algo destructivo sin querer.
    no.focus();
  });
}

/**
 * Pide un texto corto en un cuadro propio (reemplaza a prompt(), que es la
 * ventana fea del navegador y se ve distinta en cada uno).
 * Devuelve el texto escrito, o null si se cancela.
 * Uso:  const nombre = await pedirTexto('Nombre del rubro nuevo:');
 */
function pedirTexto(texto, valorInicial = '', opciones = {}) {
  return new Promise(resolver => {
    const velo = document.getElementById('veloConfirmar');
    const si = document.getElementById('btnConfirmarSi');
    const no = document.getElementById('btnConfirmarNo');
    const campo = document.getElementById('confirmarCampo');
    document.getElementById('confirmarTitulo').textContent = opciones.titulo || 'Escribí el nombre';
    document.getElementById('confirmarTexto').textContent = String(texto);
    si.textContent = opciones.aceptar || 'Aceptar';
    no.textContent = opciones.cancelar || 'Cancelar';
    campo.value = valorInicial;
    campo.hidden = false;

    const cerrar = valor => {
      velo.hidden = true;
      campo.hidden = true;
      si.removeEventListener('click', alAceptar);
      no.removeEventListener('click', alCancelar);
      velo.removeEventListener('mousedown', alFondo);
      document.removeEventListener('keydown', alTecla, true);
      resolver(valor);
    };
    const alAceptar = () => cerrar(campo.value);
    const alCancelar = () => cerrar(null);
    const alFondo = ev => { if (ev.target === velo) cerrar(null); };
    const alTecla = ev => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); cerrar(null); }
      if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); cerrar(campo.value); }
    };

    si.addEventListener('click', alAceptar);
    no.addEventListener('click', alCancelar);
    velo.addEventListener('mousedown', alFondo);
    document.addEventListener('keydown', alTecla, true);
    velo.hidden = false;
    campo.focus();
    campo.select();
  });
}

/**
 * Manda un POST que saca plata de Finanzas (gasto, pago a proveedor, retiro).
 * Si el servidor avisa que el saldo quedaria en negativo, se lo muestra a la
 * persona y, solo si acepta, repite el pedido confirmado. Devuelve la
 * respuesta, o CANCELADO si la persona no quiso seguir.
 */
const CANCELADO = { cancelado: true };
async function pedirConfirmandoSaldo(url, cuerpo) {
  try {
    return await pedir(url, { method: 'POST', body: JSON.stringify(cuerpo) });
  } catch (e) {
    if (e.status === 409 && String(e.message).startsWith('[SALDO_NEGATIVO]')) {
      // El servidor manda los montos como "$999999.00": se pasan al formato
      // del resto de la pantalla ("$ 999.999,00").
      const detalle = e.message.replace('[SALDO_NEGATIVO]', '').trim()
        .replace(/\$(-?\d+(?:\.\d+)?)/g, (_, n) => pesos(n, true));
      if (!await confirmar(detalle + '\n\nA veces hace falta igual, pero suele significar que falta cargar una venta o un ingreso. ¿Seguís igual?',
          { titulo: 'El saldo queda en negativo', aceptar: 'Sí, seguir' })) {
        return CANCELADO;
      }
      return await pedir(url, {
        method: 'POST', body: JSON.stringify({ ...cuerpo, confirmarSaldoNegativo: true })
      });
    }
    throw e;
  }
}

/**
 * v5.14.4: manda un pedido y, si el servidor pide confirmar algo (stock o cajón en
 * negativo), lo pregunta y lo reenvía confirmado. Puede pedir las dos cosas, una
 * después de la otra. Devuelve la respuesta, o CANCELADO si la persona no quiso seguir.
 */
const PREGUNTAS_CONFIRMACION = {
  '[SIN_STOCK]': { campo: 'confirmarSinStock', titulo: 'El stock queda en negativo',
    texto: 'El stock va a quedar en negativo. ¿Seguís igual?' },
  '[SALDO_NEGATIVO]': { campo: 'confirmarSaldoNegativo', titulo: 'El cajón queda en negativo',
    texto: 'Puede pasar si se sacó plata del cajón sin anotarla. ¿Seguís igual?' }
};
async function pedirConfirmando(url, metodo, cuerpo) {
  for (let intento = 0; intento < 3; intento++) {
    try {
      return await pedir(url, { method: metodo, body: JSON.stringify(cuerpo) });
    } catch (e) {
      const msg = String(e.message || '');
      const etiqueta = e.status === 409 && Object.keys(PREGUNTAS_CONFIRMACION).find(t => msg.startsWith(t));
      if (!etiqueta) throw e;
      const p = PREGUNTAS_CONFIRMACION[etiqueta];
      if (cuerpo[p.campo]) throw e;
      const detalle = msg.replace(etiqueta, '').trim()
        .replace(/\$(-?\d+(?:\.\d+)?)/g, (_, n) => pesos(n, true));
      if (!await confirmar(detalle + '\n\n' + p.texto, { titulo: p.titulo, aceptar: 'Sí, seguir' })) {
        return CANCELADO;
      }
      cuerpo = { ...cuerpo, [p.campo]: true };
    }
  }
  throw new Error('No se pudo completar la operación.');
}

function avisar(mensaje, esError = false, duracion = 3200) {
  document.querySelectorAll('.aviso').forEach(a => a.remove());
  const div = document.createElement('div');
  div.className = 'aviso' + (esError ? ' error' : '');
  div.setAttribute('role', 'status');
  div.textContent = mensaje;
  document.body.appendChild(div);
  setTimeout(() => div.remove(), duracion);
}

/* =============================================================
   Tema claro / oscuro
   ============================================================= */

/*
 * Temas listos. Cada uno define el fondo, las tarjetas, el texto y un
 * acento sugerido. "claro" y "oscuro" son los de siempre; "crema" y
 * "noche" son variantes; "personalizado" usa lo que la persona elija.
 */
const TEMAS = {
  claro:  { base: 'claro',  fondo: '#FFFFFF', tarjeta: '#FAFAFA', texto: '#0A0A0A', acento: '#C9184A' },
  oscuro: { base: 'oscuro', fondo: '#0A0A0A', tarjeta: '#121212', texto: '#F5F5F5', acento: '#C9184A' },
  crema:  { base: 'claro',  fondo: '#F5EFE6', tarjeta: '#EFE7DA', texto: '#2B2419', acento: '#A0522D' },
  noche:  { base: 'oscuro', fondo: '#0F1729', tarjeta: '#1A2438', texto: '#E8EDF5', acento: '#3B82F6' }
};

/**
 * Aplica colores sueltos a la interfaz. Cualquier valor null se ignora,
 * asi que se puede pisar solo el fondo, o solo el acento, etc.
 */
function aplicarColores({ fondo, tarjeta, texto, acento } = {}) {
  const raiz = document.documentElement.style;
  if (fondo)   { raiz.setProperty('--bg', fondo); }
  if (tarjeta) { raiz.setProperty('--superficie', tarjeta); }
  if (texto) {
    raiz.setProperty('--fg', texto);
    // El texto tenue se deriva del principal, para que siga combinando.
    raiz.setProperty('--fg-tenue',
      'color-mix(in srgb, ' + texto + ' 55%, transparent)');
    raiz.setProperty('--linea',
      'color-mix(in srgb, ' + texto + ' 15%, transparent)');
  }
  if (acento) { aplicarAcento(acento); }
}

/**
 * Aplica un tema completo. Si es uno de la galeria, usa sus colores; si
 * es "personalizado", usa los colores guardados en la config.
 */
function aplicarTema(nombre) {
  const c = estado.config || {};

  if (nombre === 'personalizado') {
    document.documentElement.setAttribute('data-tema',
      esFondoOscuro(c.colorFondo) ? 'oscuro' : 'claro');
    aplicarColores({
      fondo: c.colorFondo, tarjeta: c.colorTarjeta,
      texto: c.colorTexto, acento: c.colorAcento
    });
  } else {
    const t = TEMAS[nombre] || TEMAS.claro;
    document.documentElement.setAttribute('data-tema', t.base);
    // Limpiar overrides para que valgan los del tema base del CSS...
    ['--bg', '--superficie', '--fg', '--fg-tenue', '--linea']
      .forEach(v => document.documentElement.style.removeProperty(v));
    // ...y aplicar los del preset por encima.
    aplicarColores(t);
    // Cada tema trae su propio color de botones. El color propio del comercio
    // solo vale en el tema "Personalizado" (ver arriba).
    aplicarAcento(t.acento);
  }

  const btn = document.getElementById('btnTema');
  if (btn) {
    const oscuro = document.documentElement.getAttribute('data-tema') === 'oscuro';
    btn.textContent = oscuro ? '◑' : '◐';
    btn.title = oscuro ? 'Pasar a modo claro' : 'Pasar a modo oscuro';
  }
}

/** Un color es "oscuro" si su luminancia es baja: decide texto claro/oscuro. */
function esFondoOscuro(hex) {
  if (!hex || !/^#[0-9A-Fa-f]{6}$/.test(hex)) return false;
  const r = parseInt(hex.substr(1, 2), 16);
  const g = parseInt(hex.substr(3, 2), 16);
  const b = parseInt(hex.substr(5, 2), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) < 128;
}

/** El claro/oscuro que se eligio con el boton de la barra en este aparato (o null). */
function temaLocal() {
  try {
    const t = localStorage.getItem('mostrador.temaLocal');
    return t === 'claro' || t === 'oscuro' ? t : null;
  } catch (e) { return null; }
}

function iniciarTema() {
  aplicarTema(temaLocal() || (estado.config && estado.config.tema) || 'claro');

  // El boton de la barra alterna rapido entre claro y oscuro, sin tocar
  // los temas de color. Es el atajo de todos los dias, y la eleccion se
  // recuerda en ESTE aparato (compu o celu): al recargar o volver a abrir
  // el sistema se mantiene, y no cambia lo que ven los demas.
  document.getElementById('btnTema').addEventListener('click', () => {
    const actual = document.documentElement.getAttribute('data-tema');
    const nuevo = actual === 'oscuro' ? 'claro' : 'oscuro';
    aplicarTema(nuevo);
    try { localStorage.setItem('mostrador.temaLocal', nuevo); } catch (e) { /* nada */ }
  });
}

/* =============================================================
   Navegacion
   ============================================================= */

function iniciarNavegacion() {
  // Los que NO abren submenu: navegan directo, como siempre.
  document.querySelectorAll('.nav-item:not(.nav-item-grupo)').forEach(btn => {
    btn.addEventListener('click', () => {
      mostrarVista(btn.dataset.vista);
      // Si venía de Stock o Reportes con el acordeón desplegado, se
      // cierra: si no, en mobile queda el menú abierto empujando el
      // contenido de la sección a la que en realidad se quiso ir.
      cerrarGruposNavMovil();
      irANavegacionMovil();
    });
  });

  // Stock y Reportes: el clic navega Y despliega/cierra su lista de
  // opciones (acordeón: solo uno abierto a la vez).
  document.querySelectorAll('.nav-item-grupo').forEach(btn => {
    btn.addEventListener('click', () => {
      mostrarVista(btn.dataset.vista);
      alternarGrupoNav(btn.dataset.vista);
      irANavegacionMovil();
    });
  });

  document.querySelectorAll('.nav-subitem[data-stock-ir]').forEach(btn => {
    btn.addEventListener('click', ev => {
      ev.stopPropagation();
      mostrarVista('stock');
      mostrarSolapaStock(btn.dataset.stockIr);
      cerrarGruposNavMovil();
      irANavegacionMovil();
    });
  });

  document.querySelectorAll('.nav-subitem[data-reporte-ir]').forEach(btn => {
    btn.addEventListener('click', ev => {
      ev.stopPropagation();
      mostrarVista('reportes');
      mostrarReporte(btn.dataset.reporteIr);
      cerrarGruposNavMovil();
      irANavegacionMovil();
    });
  });

  document.querySelectorAll('.nav-subitem[data-ajustes-ir]').forEach(btn => {
    btn.addEventListener('click', ev => {
      ev.stopPropagation();
      mostrarVista('ajustes');
      mostrarAjustesSub(btn.dataset.ajustesIr);
      cerrarGruposNavMovil();
      irANavegacionMovil();
    });
  });

  document.querySelectorAll('.nav-subitem[data-finanzas-ir]').forEach(btn => {
    btn.addEventListener('click', ev => {
      ev.stopPropagation();
      mostrarVista('finanzas');
      mostrarSolapaFinanzas(btn.dataset.finanzasIr);
      cerrarGruposNavMovil();
      irANavegacionMovil();
    });
  });

}

/**
 * En mobile el menú no es un panel aparte: ocupa espacio real arriba
 * del contenido (ver @media 860px en el CSS). Elegir una opción del
 * acordeón (Compras, Ranking, Usuarios...) sin cerrarlo de nuevo deja
 * la pantalla con el menú desplegado empujando la sección elegida para
 * abajo, fuera de la vista — se ve como si "hubiera saltado" a otro
 * lado. Se cierra el acordeón apenas se elige algo, para que la
 * sección quede arriba, visible, como en desktop.
 */
function cerrarGruposNavMovil() {
  document.querySelectorAll('.nav-grupo').forEach(g => g.classList.remove('abierto'));
  // Se eligió una sección: el menú deslizable del celular se esconde solo.
  cerrarMenuMovil();
}


/* =============================================================
   Celular: menú deslizable y tablas en tarjetas (v5.9.11)
   El HTML y el CSS ya están; acá solo se abre/cierra el menú y se
   copian los encabezados de las tablas a cada celda para que las
   tarjetas muestren "ETIQUETA ... valor". En la compu no hace nada.
   ============================================================= */

function menuMovilAbierto() {
  return document.body.classList.contains('menu-abierto');
}

function abrirMenuMovil() {
  document.body.classList.add('menu-abierto');
  const b = document.getElementById('btnMenu');
  if (b) {
    b.setAttribute('aria-expanded', 'true');
    b.setAttribute('aria-label', 'Cerrar el menú');
  }
}

function cerrarMenuMovil() {
  if (!menuMovilAbierto()) return;
  document.body.classList.remove('menu-abierto');
  const b = document.getElementById('btnMenu');
  if (b) {
    b.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-label', 'Abrir el menú');
  }
}

function iniciarMenuMovil() {
  const btn = document.getElementById('btnMenu');
  const fondo = document.getElementById('drawerFondo');
  if (!btn || !fondo) return;

  btn.addEventListener('click', () => {
    if (menuMovilAbierto()) cerrarMenuMovil(); else abrirMenuMovil();
  });
  fondo.addEventListener('click', cerrarMenuMovil);
  document.addEventListener('keydown', ev => {
    if (ev.key === 'Escape' && menuMovilAbierto()) cerrarMenuMovil();
  });
  // "Salir" y el cambio de tema no cambian de pantalla, pero tampoco
  // tiene sentido dejar el menú tapando lo que se acaba de hacer.
  const salir = document.getElementById('btnSalir');
  if (salir) salir.addEventListener('click', cerrarMenuMovil);

  // La barra de arriba muestra el nombre del comercio y quién está adentro:
  // se copian de los lugares donde la app ya los escribe.
  const origenComercio = document.getElementById('nombreComercio');
  const origenUsuario = document.getElementById('sesionNombre');
  const sincronizar = () => {
    const comercio = (origenComercio.textContent || '').replace(/\u00a0/g, ' ').trim();
    document.getElementById('topbarTitulo').textContent = comercio || 'Sistema';
    const nombre = (origenUsuario.textContent || '').trim();
    const caja = document.getElementById('topbarUsuario');
    caja.hidden = !nombre;
    document.getElementById('topbarNombre').textContent = nombre;
    document.getElementById('topbarInicial').textContent = nombre ? nombre.charAt(0) : '';
  };
  // El número de caja de este equipo (Caja 1, Caja 2...) también va en la barra,
  // para verlo sin abrir el menú.
  const origenCaja = document.getElementById('chipCaja');
  const sincronizarCaja = () => {
    document.getElementById('topbarCaja').textContent = ((origenCaja && origenCaja.textContent) || '').trim();
  };
  if (origenCaja) {
    new MutationObserver(sincronizarCaja)
      .observe(origenCaja, { childList: true, characterData: true, subtree: true });
    sincronizarCaja();
  }
  const obs = new MutationObserver(sincronizar);
  obs.observe(origenComercio, { childList: true, characterData: true, subtree: true });
  obs.observe(origenUsuario, { childList: true, characterData: true, subtree: true });
  sincronizar();
}

/** Encabezados que son importes: en la tarjeta salen en negrita. */
const ETIQUETAS_MONTO = /^(monto|total|subtotal|saldo|total vendido|vendido|facturado|diferencia|neto|iva|esperado|contado|costo|venta|precio|pagado|ganancia)$/i;

function etiquetarTablaTarjetas(tabla, etiquetas) {
  const cuerpo = tabla.tBodies[0];
  if (!cuerpo) return;
  Array.from(cuerpo.rows).forEach(fila => {
    let col = 0;
    Array.from(fila.cells).forEach(celda => {
      const span = celda.colSpan || 1;
      const texto = span > 1 ? '' : (etiquetas[col] || '');
      if (celda.getAttribute('data-label') !== texto) celda.setAttribute('data-label', texto);
      celda.classList.toggle('celda-monto', !!texto && ETIQUETAS_MONTO.test(texto));
      // Un guion solo ("—") significa "sin dato": en la tarjeta se omite
      // para que no quede una lista larga de renglones vacíos.
      const sinDato = !!texto && /^[—–-]?$/.test(celda.textContent.replace(/\s+/g, ''))
        && !celda.querySelector('button, input, select, a, .chip');
      celda.classList.toggle('celda-vacia', sinDato);
      col += span;
    });
  });
}

function iniciarTablasTarjetas() {
  document.querySelectorAll('table.tarjetas').forEach(tabla => {
    const etiquetas = Array.from(tabla.querySelectorAll('thead th'))
      .map(th => th.textContent.replace(/\s+/g, ' ').trim());
    const cuerpo = tabla.tBodies[0];
    if (!cuerpo) return;
    // Las filas se vuelven a dibujar enteras cada vez que se carga la
    // lista: se etiqueta de nuevo cada vez que el cuerpo cambia.
    new MutationObserver(() => etiquetarTablaTarjetas(tabla, etiquetas))
      .observe(cuerpo, { childList: true });
    etiquetarTablaTarjetas(tabla, etiquetas);
  });
}

/** Lleva el scroll arriba de todo, suave: sin esto el salto entre
 *  secciones en mobile es brusco porque el menú cambia de alto. */
function irANavegacionMovil() {
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/**
 * Abre el submenu del grupo indicado y cierra los demas. Si ya estaba
 * abierto, lo cierra (como cualquier acordeón).
 */
function alternarGrupoNav(nombreGrupo) {
  const objetivo = document.querySelector('.nav-grupo[data-grupo="' + nombreGrupo + '"]');
  const yaAbierto = objetivo && objetivo.classList.contains('abierto');
  document.querySelectorAll('.nav-grupo').forEach(g => g.classList.remove('abierto'));
  if (objetivo && !yaAbierto) objetivo.classList.add('abierto');
}

/**
 * Pone en el titulo de la seccion cual es la pestaña abierta: "Reportes · Ventas",
 * "Stock · Compras", etc. Sin esto todas las pestañas de una seccion se titulaban igual
 * y no se sabia en cual se estaba. Se toma del submenu lateral, que ya marca la activa.
 */
const ATRIBUTO_SUBMENU = {
  stock: 'data-stock-ir',
  finanzas: 'data-finanzas-ir',
  reportes: 'data-reporte-ir',
  ajustes: 'data-ajustes-ir'
};

function actualizarTituloSeccion(vista) {
  const attr = ATRIBUTO_SUBMENU[vista];
  if (!attr) return;
  const h2 = document.querySelector('#vista-' + vista + ' header.barra h2');
  if (!h2) return;
  if (!h2.dataset.base) h2.dataset.base = h2.textContent.trim();
  const activo = document.querySelector('.nav-subitem[' + attr + '][aria-current="page"]');
  h2.textContent = activo ? h2.dataset.base + ' · ' + activo.textContent.trim() : h2.dataset.base;

  // El subtitulo tambien cambia con la pestaña: antes todas repetian el mismo.
  const sub = h2.parentElement && h2.parentElement.querySelector('.sub');
  if (sub) {
    if (!sub.dataset.base) sub.dataset.base = sub.textContent.trim();
    const clave = activo ? activo.getAttribute(attr) : null;
    sub.textContent = (clave && SUBTITULOS_SECCION[vista] && SUBTITULOS_SECCION[vista][clave]) || sub.dataset.base;
  }
}

const SUBTITULOS_SECCION = {
  stock: {
    ingreso: 'Cargá lo que llegó del proveedor: suma stock y deja el costo real',
    ajuste: 'Corregí el stock cuando lo contado no coincide con el sistema',
    recuento: 'Contá todo el local y ajustá de una vez las diferencias',
    salida: 'Para pérdidas reales: rotura, vencimiento, regalos',
    movimientos: 'El historial de todo lo que entró y salió del stock'
  },
  finanzas: {
    gasto: 'Cargá un gasto: sale de efectivo o de digital',
    historial: 'Todos los gastos cargados',
    movimientos: 'Todo lo que entró y salió de efectivo y digital'
  },
  reportes: {
    ventas: 'Lo vendido, día por día',
    ranking: 'Qué artículos se venden más',
    valorizado: 'Cuánto vale la mercadería que tenés',
    reposicion: 'Qué hay que volver a comprar',
    operativo: 'Quién vende y en qué horarios',
    'libro-iva': 'Vista previa del IVA de las ventas con factura'
  },
  ajustes: {
    datos: 'Nombre, CUIT, logo y fondos del comercio',
    usuarios: 'Quién puede entrar al sistema',
    apariencia: 'Tema y colores',
    arca: 'Facturación electrónica con ARCA',
    backups: 'Copias de seguridad y restauración'
  }
};

function ajustesActivo() {
  const b = document.querySelector('.nav-subitem[data-ajustes-ir][aria-current="page"]');
  return b ? b.dataset.ajustesIr : 'datos';
}

function mostrarAjustesSub(nombre) {
  document.querySelectorAll('.nav-subitem[data-ajustes-ir]').forEach(b => {
    if (b.dataset.ajustesIr === nombre) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  document.querySelectorAll('[id^="ajustes-"]').forEach(d => {
    d.hidden = d.id !== 'ajustes-' + nombre;
  });
  actualizarTituloSeccion('ajustes');
  if (nombre === 'backups') cargarBackups();
  if (nombre === 'arca') cargarArca();
  if (nombre === 'licencia') cargarLicencia();
}

function finanzasActivo() {
  const b = document.querySelector('.nav-subitem[data-finanzas-ir][aria-current="page"]');
  return b ? b.dataset.finanzasIr : 'gasto';
}

function mostrarSolapaFinanzas(nombre) {
  document.querySelectorAll('.nav-subitem[data-finanzas-ir]').forEach(b => {
    if (b.dataset.finanzasIr === nombre) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  document.querySelectorAll('[id^="finanzas-"]').forEach(d => {
    d.hidden = d.id !== 'finanzas-' + nombre;
  });
  actualizarTituloSeccion('finanzas');
}

/**
 * Muestra un cartelito "Cargando..." mientras se piden los datos de una pantalla.
 * Sin esto la pantalla se veia vacia uno o dos segundos y parecia que no andaba.
 */
let cargasEnCurso = 0;
function conCargando(promesa) {
  cargasEnCurso++;
  document.body.classList.add('cargando-datos');
  const fin = () => {
    cargasEnCurso = Math.max(0, cargasEnCurso - 1);
    if (!cargasEnCurso) document.body.classList.remove('cargando-datos');
  };
  Promise.resolve(promesa).then(fin, fin);
  return promesa;
}

function mostrarVista(nombre) {
  document.querySelectorAll('.vista').forEach(v => {
    v.hidden = v.id !== 'vista-' + nombre;
  });
  document.querySelectorAll('.nav-item').forEach(b => {
    if (b.dataset.vista === nombre) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });

  if (nombre === 'panel') conCargando(cargarPanel());
  if (nombre === 'articulos') conCargando(cargarArticulos());
  if (nombre === 'venta') {
    cargarTurno().then(() => {
      if (estado.turno) document.getElementById('posBuscar').focus();
      else document.getElementById('ventaInicial').focus();
    });
    // v5.14.2: la venta que se estaba armando vuelve, y con los precios al dia.
    recuperarCarrito();
    refrescarPreciosCarrito();
  }
  if (nombre === 'caja') conCargando(cargarCaja());
  if (nombre === 'reportes') mostrarReporte(reporteActivo());
  if (nombre === 'stock') {
    mostrarSolapaStock(solapaStock());
  }
  if (nombre === 'ajustes') mostrarAjustesSub(ajustesActivo());
  if (nombre === 'vales') conCargando(cargarValesActivos());
  if (nombre === 'finanzas') {
    conCargando(cargarFinanzas());
    mostrarSolapaFinanzas(finanzasActivo());
  }
  actualizarTituloSeccion(nombre);
}

/* =============================================================
   Configuracion
   ============================================================= */

function aplicarAcento(hex) {
  if (!hex) return;
  const raiz = document.documentElement.style;
  raiz.setProperty('--accent', hex);
  // Recalcular las variantes suaves, que en el CSS se resuelven una sola
  // vez con el color inicial y no cambian solas al pisar --accent.
  raiz.setProperty('--accent-suave',
    'color-mix(in srgb, ' + hex + ' 12%, transparent)');
  raiz.setProperty('--accent-borde',
    'color-mix(in srgb, ' + hex + ' 40%, transparent)');
}

async function cargarConfiguracion() {
  try {
    estado.config = await pedir(API + '/configuracion');
  } catch (e) {
    estado.config = { nombreComercio: 'mostrador', colorAcento: '#C9184A' };
  }
  document.getElementById('nombreComercio').textContent = estado.config.nombreComercio || '';
  pintarLogoComercio();
  aplicarFondoSistema(estado.config.fondoSistemaUrl);

  // Ahora que tenemos la config con sus colores, aplicamos el tema real.
  // Antes de esto solo estaba el de localStorage con la config vacia.
  aplicarTema(temaLocal() || estado.config.tema || 'claro');
  pintarFormularioConfig();
}

/* =============================================================
   Sesion: entrar, salir y que se ve segun el tipo de usuario
   ============================================================= */

/** Decide con que se encuentra quien abre el sistema. true = ya hay alguien adentro. */
async function arrancarSesion() {
  let publico = null;
  try {
    publico = await pedir(API + '/publico/estado');
    estado.publico = publico;
    // v5.12.8: version sin ARCA (instalada en el comercio): se esconde todo lo de facturacion.
    document.documentElement.classList.toggle('sin-arca', publico.arca === false);
    // v5.14.3: sin ARCA, el rol Administrador no menciona la facturacion.
    if (publico.arca === false) {
      const rolAdmin = document.querySelector('#usrRol option[value="ADMIN"]');
      if (rolAdmin) rolAdmin.textContent = 'Administrador: además maneja usuarios, copias, finanzas, reportes y gastos';
    }
    // v5.12.7: la pantalla de entrada usa el tema del comercio (antes quedaba en
    // claro hasta entrar). Si en este aparato se eligio claro u oscuro, manda eso.
    if (!estado.config) {
      estado.config = {
        tema: publico.tema, colorAcento: publico.colorAcento, colorFondo: publico.colorFondo,
        colorTarjeta: publico.colorTarjeta, colorTexto: publico.colorTexto
      };
      aplicarTema(temaLocal() || publico.tema || 'claro');
      estado.config = null;
    }
  } catch (e) { /* si falla, lo de abajo lo cuenta */ }

  // v5.13.0: en la compu del comercio, sin licencia valida (prueba terminada, vencida,
  // de otra compu) se pide activarla. Si el sistema ya esta configurado se puede entrar
  // igual "solo a mirar" (ver los datos y hacer una copia de seguridad).
  const lic = await cargarLicencia();
  if (lic && lic.requiere && !lic.puedeVender) {
    await abrirVeloLicencia({ soloMirar: !(publico && publico.configurado === false) });
  }

  // Instalacion recien hecha: antes que nada, el asistente de primer uso.
  if (publico && publico.configurado === false) {
    mostrarPrimerUso();
    return false;
  }

  try {
    estado.sesion = await pedir(API + '/sesion');
    aplicarSesion();
    return true;
  } catch (e) {
    if (e.status === 401) {
      mostrarLogin();
    } else {
      avisar('No se pudo conectar con el sistema. ¿Está abierta la ventana negra?', true, 10000);
    }
    return false;
  }
}

/** Muestra quien esta adentro y esconde lo que su tipo de usuario no puede usar. */
function aplicarSesion() {
  const u = estado.sesion;
  if (!u) return;
  document.documentElement.setAttribute('data-rol', u.rol === 'ADMIN' ? 'ADMIN' : 'CAJERO');
  document.getElementById('sesionNombre').textContent =
    u.nombre || u.nombreUsuario || '';
  document.getElementById('sesionNombre').title =
    (u.nombre || u.nombreUsuario || '') + (u.rol === 'ADMIN' ? ' · administrador' : ' · cajero');
  document.getElementById('sesionUsuario').hidden = false;
  const quien = document.getElementById('ventaUsuarioActual');
  if (quien) quien.textContent = u.nombre || u.nombreUsuario || '';

  // Un cajero no puede quedarse parado en una pantalla de administrador.
  if (u.rol !== 'ADMIN') {
    const visible = document.querySelector('.vista:not([hidden])');
    if (visible && ['vista-finanzas', 'vista-reportes', 'vista-ajustes'].includes(visible.id)) {
      mostrarVista('panel');
    }
  }
}

function mostrarLogin(mensaje) {
  const velo = document.getElementById('veloLogin');
  const pub = estado.publico || {};
  document.getElementById('loginComercio').textContent = pub.nombreComercio || 'Sistema';
  aplicarFondoLogin(pub.fondoLogin);
  document.getElementById('loginSub').textContent =
    mensaje || 'Entrá con tu usuario y tu clave.';
  loginError('');
  const usuario = document.getElementById('loginUsuario');
  if (!usuario.value) {
    try { usuario.value = localStorage.getItem('mostrador.usuarioNombre') || ''; } catch (e) { /* nada */ }
  }
  document.getElementById('loginClave').value = '';
  ocultarClaves();
  velo.hidden = false;
  (usuario.value ? document.getElementById('loginClave') : usuario).focus();
}

function loginError(texto) {
  const p = document.getElementById('loginError');
  p.textContent = texto;
  p.hidden = !texto;
}

/** La sesion ya no vale (se vencio, reiniciaron el sistema o dieron de baja al usuario). */
function sesionVencida() {
  if (!document.getElementById('veloLogin').hidden) return;
  estado.sesion = null;
  mostrarLogin('Tu sesión se cerró. Entrá de nuevo para seguir.');
}

async function enviarLogin(ev) {
  ev.preventDefault();
  const nombreUsuario = document.getElementById('loginUsuario').value.trim();
  const clave = document.getElementById('loginClave').value;
  if (!nombreUsuario || !clave) {
    loginError('Completá el usuario y la clave.');
    return;
  }
  const btn = document.getElementById('btnLogin');
  btn.disabled = true;
  try {
    estado.sesion = await pedir(API + '/sesion/login', {
      method: 'POST',
      body: JSON.stringify({ nombreUsuario, clave })
    });
    // El usuario suele repetirse todos los dias: lo dejamos precargado. La clave nunca se guarda.
    try { localStorage.setItem('mostrador.usuarioNombre', nombreUsuario); } catch (e) { /* nada */ }
    document.getElementById('loginClave').value = '';
    document.getElementById('veloLogin').hidden = true;
    aplicarSesion();
    await cargarDatos();
  } catch (e) {
    loginError(e.message);
    document.getElementById('loginClave').select();
  } finally {
    btn.disabled = false;
  }
}

async function cerrarSesion() {
  try {
    await pedir(API + '/sesion/logout', { method: 'POST' });
  } catch (e) { /* si ya estaba cerrada, da igual */ }
  // Se recarga la pagina: asi no queda nada de la persona anterior en pantalla.
  location.reload();
}

function iniciarSesion() {
  document.getElementById('formLogin').addEventListener('submit', enviarLogin);
  document.getElementById('btnSalir').addEventListener('click', cerrarSesion);
}

/* =============================================================
   Primer uso: el comprador carga sus datos y empieza
   ============================================================= */

function mostrarPrimerUso() {
  const pide = !!(estado.publico && estado.publico.requiereCodigoInstalacion);
  document.getElementById('puCampoCodigo').hidden = !pide;
  document.getElementById('veloPrimerUso').hidden = false;
  puIrAlPaso(1);
  document.getElementById('puNombre').focus();
}

function puIrAlPaso(n) {
  document.getElementById('puPaso1').hidden = n !== 1;
  document.getElementById('puPaso2').hidden = n !== 2;
  document.getElementById('puPaso').textContent = 'Paso ' + n + ' de 2';
  document.getElementById('puMarca1').className = n === 1 ? 'activo' : 'hecho';
  document.getElementById('puMarca2').className = n === 2 ? 'activo' : '';
  document.getElementById('btnPuAtras').hidden = n !== 2;
  document.getElementById('btnPuSiguiente').hidden = n !== 1;
  document.getElementById('btnPuFinalizar').hidden = n !== 2;
  puError('');
}

function puError(texto) {
  const p = document.getElementById('puError');
  p.textContent = texto;
  p.hidden = !texto;
}

async function puSiguiente() {
  const pideCodigo = !document.getElementById('puCampoCodigo').hidden;
  if (pideCodigo && !document.getElementById('puCodigo').value.trim()) {
    puError('Escribí el código de instalación.');
    return;
  }
  if (!document.getElementById('puNombre').value.trim()) {
    puError('Escribí el nombre del comercio.');
    return;
  }
  if (pideCodigo) {
    // Se comprueba ya, en el primer paso, para no hacer cargar todos los datos
    // y recien al final avisar que el codigo estaba mal.
    const btn = document.getElementById('btnPuSiguiente');
    btn.disabled = true;
    try {
      await pedir(API + '/configuracion/verificar-codigo', {
        method: 'POST',
        body: JSON.stringify({ codigoInstalacion: document.getElementById('puCodigo').value.trim() })
      });
    } catch (e) {
      puError(e.message);
      document.getElementById('puCodigo').focus();
      return;
    } finally {
      btn.disabled = false;
    }
  }
  puIrAlPaso(2);
  document.getElementById('puUsuario').focus();
}

async function puFinalizar() {
  const usuario = document.getElementById('puUsuario').value.trim();
  const nombre = document.getElementById('puUsuarioNombre').value.trim();
  const clave = document.getElementById('puClave').value;
  if (!usuario || !nombre) { puError('Completá el usuario y tu nombre.'); return; }
  if (clave.length < 8) { puError('La contraseña tiene que tener al menos 8 caracteres.'); return; }
  if (clave !== document.getElementById('puClave2').value) { puError('Las dos contraseñas no coinciden.'); return; }

  const valor = id => document.getElementById(id).value.trim();
  const pv = valor('puPuntoVenta') ? Number(valor('puPuntoVenta')) : null;
  const btn = document.getElementById('btnPuFinalizar');
  btn.disabled = true;
  try {
    await pedir(API + '/configuracion/primer-uso', {
      method: 'POST',
      body: JSON.stringify({
        nombreComercio: valor('puNombre'),
        cuit: valor('puCuit') || null,
        condicionIva: valor('puCondicion') || null,
        puntoVenta: pv,
        direccion: valor('puDireccion') || null,
        telefono: valor('puTelefono') || null,
        adminUsuario: usuario,
        adminNombre: nombre,
        adminClave: clave,
        codigoInstalacion: valor('puCodigo') || null
      })
    });
    document.getElementById('puClave').value = '';
    document.getElementById('puClave2').value = '';
    document.getElementById('puCodigo').value = '';
    document.getElementById('veloPrimerUso').hidden = true;
    // El servidor ya dejo adentro a quien acaba de crear el usuario administrador.
    estado.sesion = await pedir(API + '/sesion');
    aplicarSesion();
    avisar('Listo. Ya podés abrir la caja y empezar a vender.', false, 6000);
    await cargarDatos();
  } catch (e) {
    // Si algo fallo en el paso 1 (CUIT o telefono mal escritos), se vuelve para corregirlo.
    if (/CUIT|tel[eé]fono|comercio|punto de venta|c[oó]digo/i.test(e.message)) puIrAlPaso(1);
    puError(e.message);
  } finally {
    btn.disabled = false;
  }
}

function iniciarPrimerUso() {
  document.getElementById('btnPuSiguiente').addEventListener('click', puSiguiente);
  document.getElementById('btnPuAtras').addEventListener('click', () => puIrAlPaso(1));
  document.getElementById('btnPuFinalizar').addEventListener('click', puFinalizar);
  document.getElementById('veloPrimerUso').addEventListener('keydown', ev => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    if (!document.getElementById('puPaso1').hidden) puSiguiente(); else puFinalizar();
  });
}

/** Si hay logo cargado, lo muestra arriba en el sidebar (y en su vista
 *  previa dentro de Ajustes) en vez del nombre en texto. */
function pintarLogoComercio() {
  // v5.12.5: el servidor manda la direccion de la imagen, no la imagen entera.
  const logo = (estado.config && estado.config.logoUrl) || '';
  const img = document.getElementById('marcaLogoImg');
  const texto = document.getElementById('marcaLogoTexto');
  const previa = document.getElementById('cfgLogoPrevia');
  const btnQuitar = document.getElementById('btnQuitarLogo');
  if (logo) {
    img.src = logo;
    img.hidden = false;
    texto.hidden = true;
    if (previa) { previa.src = logo; previa.hidden = false; }
    if (btnQuitar) btnQuitar.hidden = false;
  } else {
    img.hidden = true;
    img.removeAttribute('src');
    texto.hidden = false;
    if (previa) { previa.hidden = true; previa.removeAttribute('src'); }
    if (btnQuitar) btnQuitar.hidden = true;
  }
}

/** Lee el archivo elegido, lo recorta a como mucho 240x240 manteniendo
 *  la proporción, y devuelve una data URL PNG lista para guardar: así el
 *  logo nunca pesa una barbaridad, sea cual sea la foto que se suba. */
function recortarLogoComoDataUrl(file) {
  const MAX = 240;
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    lector.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('El archivo elegido no es una imagen válida.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > MAX || height > MAX) {
          const escala = Math.min(MAX / width, MAX / height);
          width = Math.round(width * escala);
          height = Math.round(height * escala);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/png'));
      };
      img.src = lector.result;
    };
    lector.readAsDataURL(file);
  });
}

/** Pone (o saca) la imagen de fondo detrás del cuadro de "Iniciar sesión". */
function aplicarFondoLogin(dataUrl) {
  const velo = document.getElementById('veloLogin');
  if (!velo) return;
  if (dataUrl) {
    // Un velo oscuro suave encima de la foto, para que el cuadro blanco
    // se destaque y se lea bien con cualquier imagen.
    velo.style.backgroundImage =
      'linear-gradient(rgba(10,10,10,0.22), rgba(10,10,10,0.22)), url("' + dataUrl + '")';
    velo.classList.add('con-fondo');
  } else {
    velo.style.backgroundImage = '';
    velo.classList.remove('con-fondo');
  }
}

function pintarFondoLoginPrevia() {
  const dataUrl = (estado.config && estado.config.fondoLoginUrl) || '';
  const previa = document.getElementById('cfgFondoLoginPrevia');
  const quitar = document.getElementById('btnQuitarFondoLogin');
  if (!previa || !quitar) return;
  if (dataUrl) {
    previa.src = dataUrl;
    previa.hidden = false;
    quitar.hidden = false;
  } else {
    previa.hidden = true;
    previa.removeAttribute('src');
    quitar.hidden = true;
  }
}

/** Achica la imagen a 1600 px como mucho y la pasa a JPEG: una foto de
 *  celular pesa varios MB y acá solo hace de fondo. */
function fondoLoginComoDataUrl(file, max) {
  const MAX = max || 1600;
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    lector.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('El archivo elegido no es una imagen válida.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > MAX || height > MAX) {
          const escala = Math.min(MAX / width, MAX / height);
          width = Math.round(width * escala);
          height = Math.round(height * escala);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';          // las partes transparentes salen blancas
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = lector.result;
    };
    lector.readAsDataURL(file);
  });
}

/** Pone (o saca) la imagen de fondo de la parte interna del sistema.
 *  Va en una variable CSS: el estilo (en estilos.css) la usa solo en la
 *  "mesa" que rodea a las tarjetas, nunca dentro de ellas. */
function aplicarFondoSistema(dataUrl) {
  const raiz = document.documentElement;
  if (dataUrl) {
    raiz.style.setProperty('--fondo-sistema', 'url("' + dataUrl + '")');
    raiz.classList.add('con-fondo-sistema');
  } else {
    raiz.style.removeProperty('--fondo-sistema');
    raiz.classList.remove('con-fondo-sistema');
  }
}

function pintarFondoSistemaPrevia() {
  const dataUrl = (estado.config && estado.config.fondoSistemaUrl) || '';
  const previa = document.getElementById('cfgFondoSistemaPrevia');
  const quitar = document.getElementById('btnQuitarFondoSistema');
  if (!previa || !quitar) return;
  if (dataUrl) {
    previa.src = dataUrl;
    previa.hidden = false;
    quitar.hidden = false;
  } else {
    previa.hidden = true;
    previa.removeAttribute('src');
    quitar.hidden = true;
  }
}

function pintarFormularioConfig() {
  const c = estado.config || {};
  document.getElementById('cfgNombre').value = c.nombreComercio || '';
  document.getElementById('cfgCuit').value = c.cuit || '';
  document.getElementById('cfgCondicionIva').value = c.condicionIva || '';
  document.getElementById('cfgPuntoVenta').value = c.puntoVenta || '';
  document.getElementById('cfgTelefono').value = c.telefono || '';
  document.getElementById('cfgDireccion').value = c.direccion || '';
  pintarFondoLoginPrevia();
  pintarFondoSistemaPrevia();
  pintarFormularioApariencia();
}

function pintarFormularioApariencia() {
  const c = estado.config || {};
  const par = (id, val) => { const e = document.getElementById(id); if (e) e.value = val; };

  par('cfgColor', c.colorAcento || '#C9184A');
  par('cfgColorHex', c.colorAcento || '#C9184A');
  par('cfgFondo', c.colorFondo || '#FFFFFF');
  par('cfgFondoHex', c.colorFondo || '#FFFFFF');
  par('cfgTarjeta', c.colorTarjeta || '#FAFAFA');
  par('cfgTarjetaHex', c.colorTarjeta || '#FAFAFA');
  par('cfgTexto', c.colorTexto || '#0A0A0A');
  par('cfgTextoHex', c.colorTexto || '#0A0A0A');

  marcarTemaElegido(c.tema || 'claro');
}

function marcarTemaElegido(tema) {
  document.querySelectorAll('[data-tema-preset]').forEach(b => {
    b.setAttribute('aria-current', b.dataset.temaPreset === tema ? 'true' : 'false');
  });
  const perso = document.getElementById('coloresPersonalizados');
  if (perso) perso.hidden = (tema !== 'personalizado');
}

/*
 * ============================================================
 * VALIDACION DE CAMPOS
 *
 * Filtran lo que se escribe mientras se escribe, sin cartel de error:
 * simplemente no dejan entrar lo que no corresponde. Es lo menos
 * molesto para quien esta atendiendo.
 * ============================================================
 */

/** Aplica un filtro (regex de lo PERMITIDO) a un campo, respetando el cursor. */
function filtrarCampo(input, permitido) {
  if (!input) return;
  input.addEventListener('input', () => {
    const limpio = input.value.replace(permitido, '');
    if (limpio !== input.value) {
      const pos = (input.selectionStart || 0) - (input.value.length - limpio.length);
      input.value = limpio;
      try { input.setSelectionRange(pos, pos); } catch (e) { /* nada */ }
    }
  });
}

/** Documentos y telefonos: digitos, guiones, espacios, mas y parentesis. */
function soloNumeros(input) {
  filtrarCampo(input, /[^0-9+\-\s()]/g);
}

/** Codigo de barras: solo digitos. */
function soloDigitos(input) {
  filtrarCampo(input, /[^0-9]/g);
}

/**
 * Campo de dinero o cantidad: no permite negativos ni signos raros.
 * Deja digitos, un separador decimal (coma o punto) nada mas.
 * type=number ya bloquea letras, pero deja escribir "-" y "e"; esto
 * lo cubre.
 */
function montoPositivo(input) {
  if (!input) return;
  const limpiar = () => {
    let v = input.value;
    // Fuera el signo menos y la notacion cientifica.
    v = v.replace(/[eE]/g, '').replace(/-/g, '');
    if (v !== input.value) input.value = v;
    // Si por teclado quedo negativo, a cero.
    if (input.value !== '' && Number(input.value) < 0) input.value = '';
  };
  input.addEventListener('input', limpiar);
  input.addEventListener('blur', () => {
    if (input.value !== '' && Number(input.value) < 0) input.value = '0';
  });
}

/** Un email valido, o vacio. Se chequea al guardar, no al escribir. */
function emailValido(valor) {
  if (!valor || !valor.trim()) return true;   // vacio es aceptable
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor.trim());
}

/**
 * Engancha la validacion a TODOS los campos de la app segun su tipo.
 * Se llama una vez al arrancar. Cada campo puede no existir todavia
 * (estan en modales), pero como el HTML es estatico ya estan en el DOM.
 */
function iniciarValidaciones() {
  // Codigos de barras: solo numeros.
  ['fCodigo', 'acCodigo'].forEach(id => soloDigitos(document.getElementById(id)));

  // Documentos y telefonos.
  ['cfgCuit', 'cfgTelefono', 'pvCuit', 'pvTelefono', 'clCuit']
    .forEach(id => soloNumeros(document.getElementById(id)));

  // Montos, precios, cantidades y stock: nunca negativos.
  ['ventaInicial', 'posDescuento', 'ingEnvio', 'ingOtros', 'bkMaximo',
   'fCosto', 'fVenta', 'fStockMinimo', 'fPromoCantidad', 'fPromoPrecio',
   'pagoEFECTIVO', 'pagoTARJETA', 'pagoTRANSFERENCIA',
   'movMonto', 'cierreContado', 'acMinimo', 'acCosto', 'acVenta', 'gMonto', 'pagoCompraMonto',
   'ajusteFinMonto', 'cfgPuntoVenta', 'fAlicuotaIva', 'catNuevoRubroAlicuota']
    .forEach(id => montoPositivo(document.getElementById(id)));

  // El porcentaje de actualizacion masiva SI puede ser negativo (bajar
  // precios), asi que ese no se toca.
}

function iniciarConfiguracion() {
  iniciarDatosComercio();
  iniciarApariencia();
}

function iniciarDatosComercio() {
  document.getElementById('btnGuardarConfig').addEventListener('click', async () => {
    const nombre = document.getElementById('cfgNombre').value.trim();
    if (!nombre) {
      avisar('Poné un nombre para el comercio.', true);
      return;
    }
    // Se manda junto con lo que ya hay de apariencia, para no pisarlo.
    const cuerpo = {
      ...(estado.config || {}),
      nombreComercio: nombre,
      cuit: document.getElementById('cfgCuit').value.trim(),
      condicionIva: document.getElementById('cfgCondicionIva').value || null,
      puntoVenta: document.getElementById('cfgPuntoVenta').value === ''
        ? null : Number(document.getElementById('cfgPuntoVenta').value),
      telefono: document.getElementById('cfgTelefono').value.trim(),
      direccion: document.getElementById('cfgDireccion').value.trim()
    };
    try {
      estado.config = await pedir(API + '/configuracion', {
        method: 'PUT', body: JSON.stringify(cuerpo)
      });
      document.getElementById('nombreComercio').textContent = estado.config.nombreComercio;
      avisar('Datos del comercio guardados.');
    } catch (e) {
      avisar(e.message, true);
    }
  });

  document.getElementById('cfgLogoInput').addEventListener('change', async ev => {
    const archivo = ev.target.files && ev.target.files[0];
    if (!archivo) return;
    if (!archivo.type.startsWith('image/')) {
      avisar('Elegí un archivo de imagen.', true);
      ev.target.value = '';
      return;
    }
    try {
      const dataUrl = await recortarLogoComoDataUrl(archivo);
      estado.config = await pedir(API + '/configuracion', {
        method: 'PUT', body: JSON.stringify({ ...(estado.config || {}), logoBase64: dataUrl })
      });
      pintarLogoComercio();
      avisar('Logo guardado.');
    } catch (e) {
      avisar(e.message, true, 5000);
    } finally {
      ev.target.value = '';
    }
  });

  document.getElementById('btnQuitarLogo').addEventListener('click', async () => {
    try {
      estado.config = await pedir(API + '/configuracion', {
        method: 'PUT', body: JSON.stringify({ ...(estado.config || {}), logoBase64: '' })
      });
      pintarLogoComercio();
      avisar('Logo sacado: vuelve a mostrarse el nombre.');
    } catch (e) {
      avisar(e.message, true);
    }
  });

  document.getElementById('cfgFondoLoginInput').addEventListener('change', async ev => {
    const archivo = ev.target.files && ev.target.files[0];
    if (!archivo) return;
    if (!archivo.type.startsWith('image/')) {
      avisar('Elegí un archivo de imagen.', true);
      ev.target.value = '';
      return;
    }
    try {
      const dataUrl = await fondoLoginComoDataUrl(archivo);
      estado.config = await pedir(API + '/configuracion', {
        method: 'PUT', body: JSON.stringify({ ...(estado.config || {}), fondoLoginBase64: dataUrl })
      });
      if (estado.publico) estado.publico.fondoLogin = estado.config.fondoLoginUrl || null;
      pintarFondoLoginPrevia();
      avisar('Imagen de fondo guardada. La vas a ver al cerrar sesión.');
    } catch (e) {
      avisar(e.message, true, 5000);
    } finally {
      ev.target.value = '';
    }
  });

  document.getElementById('btnQuitarFondoLogin').addEventListener('click', async () => {
    try {
      estado.config = await pedir(API + '/configuracion', {
        method: 'PUT', body: JSON.stringify({ ...(estado.config || {}), fondoLoginBase64: '' })
      });
      if (estado.publico) estado.publico.fondoLogin = null;
      pintarFondoLoginPrevia();
      avisar('Imagen de fondo sacada.');
    } catch (e) {
      avisar(e.message, true);
    }
  });

  document.getElementById('cfgFondoSistemaInput').addEventListener('change', async ev => {
    const archivo = ev.target.files && ev.target.files[0];
    if (!archivo) return;
    if (!archivo.type.startsWith('image/')) {
      avisar('Elegí un archivo de imagen.', true);
      ev.target.value = '';
      return;
    }
    try {
      const dataUrl = await fondoLoginComoDataUrl(archivo, 1920);
      estado.config = await pedir(API + '/configuracion', {
        method: 'PUT', body: JSON.stringify({ ...(estado.config || {}), fondoSistemaBase64: dataUrl })
      });
      aplicarFondoSistema(estado.config.fondoSistemaUrl);
      pintarFondoSistemaPrevia();
      avisar('Imagen de fondo del sistema guardada.');
    } catch (e) {
      avisar(e.message, true, 5000);
    } finally {
      ev.target.value = '';
    }
  });

  document.getElementById('btnQuitarFondoSistema').addEventListener('click', async () => {
    try {
      estado.config = await pedir(API + '/configuracion', {
        method: 'PUT', body: JSON.stringify({ ...(estado.config || {}), fondoSistemaBase64: '' })
      });
      aplicarFondoSistema(null);
      pintarFondoSistemaPrevia();
      avisar('Imagen de fondo del sistema sacada.');
    } catch (e) {
      avisar(e.message, true);
    }
  });
}

function iniciarApariencia() {
  // Emparejar cada selector de color con su campo de texto y previsualizar.
  const pares = [
    ['cfgColor', 'cfgColorHex', 'acento'],
    ['cfgFondo', 'cfgFondoHex', 'fondo'],
    ['cfgTarjeta', 'cfgTarjetaHex', 'tarjeta'],
    ['cfgTexto', 'cfgTextoHex', 'texto']
  ];

  const vistaPrevia = () => {
    aplicarColores({
      acento: document.getElementById('cfgColorHex').value,
      fondo: document.getElementById('cfgFondoHex').value,
      tarjeta: document.getElementById('cfgTarjetaHex').value,
      texto: document.getElementById('cfgTextoHex').value
    });
    document.documentElement.setAttribute('data-tema',
      esFondoOscuro(document.getElementById('cfgFondoHex').value) ? 'oscuro' : 'claro');
  };

  pares.forEach(([colorId, hexId]) => {
    const color = document.getElementById(colorId);
    const hex = document.getElementById(hexId);
    color.addEventListener('input', () => {
      hex.value = color.value.toUpperCase();
      vistaPrevia();
    });
    hex.addEventListener('input', () => {
      if (/^#[0-9A-Fa-f]{6}$/.test(hex.value)) {
        color.value = hex.value;
        vistaPrevia();
      }
    });
  });

  // Elegir un tema de la galeria.
  document.querySelectorAll('[data-tema-preset]').forEach(btn => {
    btn.addEventListener('click', () => {
      const tema = btn.dataset.temaPreset;
      marcarTemaElegido(tema);

      if (tema === 'personalizado') {
        // Al pasar a personalizado, se parte de lo que ya se ve.
        vistaPrevia();
      } else {
        const t = TEMAS[tema];
        // Reflejar los colores del preset en los campos, por si despues
        // la persona quiere retocarlos.
        document.getElementById('cfgFondoHex').value = t.fondo;
        document.getElementById('cfgFondo').value = t.fondo;
        document.getElementById('cfgTarjetaHex').value = t.tarjeta;
        document.getElementById('cfgTarjeta').value = t.tarjeta;
        document.getElementById('cfgTextoHex').value = t.texto;
        document.getElementById('cfgTexto').value = t.texto;
        aplicarTemaPreview(tema);
      }
    });
  });

  document.getElementById('btnGuardarApariencia').addEventListener('click', guardarApariencia);
}

/** Previsualiza un preset sin guardarlo. */
function aplicarTemaPreview(tema) {
  const t = TEMAS[tema] || TEMAS.claro;
  document.documentElement.setAttribute('data-tema', t.base);
  ['--bg', '--superficie', '--fg', '--fg-tenue', '--linea']
    .forEach(v => document.documentElement.style.removeProperty(v));
  aplicarColores(t);
  aplicarAcento(t.acento);
}

async function guardarApariencia() {
  const elegido = document.querySelector('[data-tema-preset][aria-current="true"]');
  const tema = elegido ? elegido.dataset.temaPreset : 'claro';

  const cuerpo = {
    ...(estado.config || {}),
    tema,
    colorAcento: document.getElementById('cfgColorHex').value.trim().toUpperCase()
  };
  // Con un tema de la galeria, el color de los botones es el del tema (asi tambien
  // lo toman la pantalla de entrada y la consulta de precios). Solo en el tema
  // "Personalizado" vale el color que se haya elegido a mano.
  if (tema !== 'personalizado' && TEMAS[tema]) {
    cuerpo.colorAcento = TEMAS[tema].acento;
  }

  // Los colores del tema personalizado solo se guardan si es ese el elegido.
  if (tema === 'personalizado') {
    cuerpo.colorFondo = document.getElementById('cfgFondoHex').value.trim().toUpperCase();
    cuerpo.colorTarjeta = document.getElementById('cfgTarjetaHex').value.trim().toUpperCase();
    cuerpo.colorTexto = document.getElementById('cfgTextoHex').value.trim().toUpperCase();
  }

  try {
    estado.config = await pedir(API + '/configuracion', {
      method: 'PUT', body: JSON.stringify(cuerpo)
    });
    // Eligio el tema desde Ajustes: pasa a valer en este aparato tambien.
    try { localStorage.removeItem('mostrador.temaLocal'); } catch (e) { /* nada */ }
    aplicarTema(tema);
    pintarFormularioApariencia();
    avisar('Apariencia guardada.');
  } catch (e) {
    avisar(e.message, true);
  }
}

/* =============================================================
   Panel
   ============================================================= */

async function cargarPanel() {
  try {
    const p = await pedir(API + '/articulos/panel');

    document.getElementById('kpiArticulos').textContent =
      Number(p.totalArticulos).toLocaleString('es-AR');
    document.getElementById('kpiBajoStock').textContent =
      Number(p.cantidadBajoStock).toLocaleString('es-AR');
    document.getElementById('kpiCosto').textContent = pesos(p.valorizadoCosto);
    document.getElementById('kpiVenta').textContent = pesos(p.valorizadoVenta);

    document.getElementById('kpiBajoStockCaja')
      .classList.toggle('alarma', p.cantidadBajoStock > 0);

    const cuerpo = document.getElementById('tablaReponer');
    const vacio = document.getElementById('vacioReponer');
    document.getElementById('conteoReponer').textContent =
      p.bajoStock.length ? p.bajoStock.length + ' artículos' : '';

    if (!p.bajoStock.length) {
      cuerpo.innerHTML = '';
      vacio.hidden = false;
      return;
    }
    vacio.hidden = true;

    cuerpo.innerHTML = p.bajoStock.map(a => `
      <tr class="fila-baja">
        <td class="col-descripcion">
          <div class="desc-principal">${escapar(a.descripcion)}</div>
          <div class="desc-secundaria">${escapar(a.marcaNombre || 'sin marca')}</div>
        </td>
        <td>${escapar(a.rubroNombre || '—')}</td>
        <td class="num stock-bajo">${cantidad(a.stock)} ${escapar(a.unidadAbreviatura || '')}</td>
        <td class="num">${cantidad(a.stockMinimo)}</td>
        <td class="num">${pesos(a.precioVenta)}</td>
      </tr>`).join('');

  } catch (e) {
    avisar('No se pudo cargar el panel: ' + e.message, true);
  }
}

/* =============================================================
   Articulos
   ============================================================= */

async function cargarArticulos(texto = '') {
  try {
    let url;
    if (texto) {
      url = API + '/articulos?q=' + encodeURIComponent(texto);
    } else if (estado.verBajas) {
      url = API + '/articulos?incluirBajas=true';
    } else {
      url = API + '/articulos';
    }
    estado.articulos = await pedir(url);
    pintarArticulos();
  } catch (e) {
    avisar('No se pudieron cargar los artículos: ' + e.message, true);
  }
}

function pintarArticulos() {
  const cuerpo = document.getElementById('tablaArticulos');
  const vacio = document.getElementById('vacioArticulos');

  if (!estado.articulos.length) {
    cuerpo.innerHTML = '';
    vacio.hidden = false;
    return;
  }
  vacio.hidden = true;

  cuerpo.innerHTML = estado.articulos.map(a => {
    const dadoDeBaja = a.activo === false;
    const esServicio = !a.controlaStock;
    const stockCelda = esServicio
      ? '<span class="chip chip-servicio">servicio</span>'
      : `<span class="${a.bajoStock ? 'stock-bajo' : ''}">${cantidad(a.stock)} ${escapar(a.unidadAbreviatura || '')}</span>`;

    const estadoCelda = esServicio
      ? '<span class="chip">sin stock</span>'
      : (a.bajoStock
          ? '<span class="chip chip-alerta">reponer</span>'
          : '<span class="chip">ok</span>');

    if (dadoDeBaja) {
      // Fila apagada con un solo boton: recuperar.
      return `
      <tr class="fila-dada-baja">
        <td class="col-descripcion">
          <div class="desc-principal">${escapar(a.descripcion)}</div>
          <div class="desc-secundaria">${escapar(a.codigoBarras || 'sin código')} · ${escapar(a.marcaNombre || 'sin marca')}</div>
        </td>
        <td>${escapar(a.rubroNombre || '—')}</td>
        <td class="num">${pesos(a.precioCosto)}</td>
        <td class="num">${pesos(a.precioVenta)}</td>
        <td class="num">—</td>
        <td class="centro"><span class="chip chip-alerta">dado de baja</span></td>
        <td class="num">
          <button class="btn-icono" data-reactivar="${escapar(a.id)}" title="Reactivar" aria-label="Reactivar">↺</button>
        </td>
      </tr>`;
    }

    return `
      <tr class="${a.bajoStock ? 'fila-baja' : ''}">
        <td class="col-descripcion">
          <div class="desc-principal">${escapar(a.descripcion)}</div>
          <div class="desc-secundaria">${escapar(a.codigoBarras || 'sin código')} · ${escapar(a.marcaNombre || 'sin marca')}</div>
        </td>
        <td>${escapar(a.rubroNombre || '—')}</td>
        <td class="num">${pesos(a.precioCosto)}</td>
        <td class="num">
          ${pesos(a.precioVenta)}
          ${a.promoCantidadMinima ? `<div class="desc-secundaria">PROMO ${a.promoCantidadMinima}+ a ${pesos(a.promoPrecioUnidad, true)}</div>` : ''}
          ${a.promo2x1 ? '<div class="desc-secundaria">PROMO 2x1</div>' : ''}
        </td>
        <td class="num">${stockCelda}</td>
        <td class="centro">${estadoCelda}</td>
        <td class="num">
          <button class="btn-icono" data-historial="${escapar(a.id)}" title="Ver historial de stock" aria-label="Historial">⟲</button>
          <button class="btn-icono" data-editar="${escapar(a.id)}" title="Editar" aria-label="Editar">✎</button>
          <button class="btn-icono btn-peligro" data-baja="${escapar(a.id)}" title="Dar de baja" aria-label="Dar de baja">✕</button>
        </td>
      </tr>`;
  }).join('');

  cuerpo.querySelectorAll('[data-reactivar]').forEach(b => {
    b.addEventListener('click', () => reactivarArticulo(Number(b.dataset.reactivar)));
  });

  cuerpo.querySelectorAll('[data-editar]').forEach(b => {
    b.addEventListener('click', () => abrirModal(Number(b.dataset.editar)));
  });
  cuerpo.querySelectorAll('[data-historial]').forEach(b => {
    const id = Number(b.dataset.historial);
    const art = estado.articulos.find(x => x.id === id);
    b.addEventListener('click', () => abrirHistorial(id, art ? art.descripcion : ''));
  });
  cuerpo.querySelectorAll('[data-baja]').forEach(b => {
    b.addEventListener('click', () => darDeBaja(Number(b.dataset.baja)));
  });
}

async function reactivarArticulo(id) {
  const art = estado.articulos.find(x => x.id === id);
  const nombre = art ? art.descripcion : 'el artículo';
  if (!await confirmar('¿Reactivar "' + nombre + '"?\n\nVuelve a la lista y se puede vender de nuevo.')) {
    return;
  }
  try {
    await pedir(API + '/articulos/' + id + '/reactivar', { method: 'POST' });
    avisar('"' + nombre + '" reactivado.');
    cargarArticulos();
  } catch (e) {
    avisar(e.message, true);
  }
}

function iniciarBuscador() {
  const input = document.getElementById('buscar');

  // El toggle de dados de baja recarga la lista.
  const chkBajas = document.getElementById('verBajas');
  if (chkBajas) {
    chkBajas.addEventListener('change', () => {
      estado.verBajas = chkBajas.checked;
      cargarArticulos(document.getElementById('buscar').value.trim());
    });
  }
  let temporizador = null;

  input.addEventListener('input', () => {
    clearTimeout(temporizador);
    temporizador = setTimeout(() => cargarArticulos(input.value.trim()), 220);
  });

  // El lector de codigo de barras escribe el numero y manda Enter.
  input.addEventListener('keydown', async ev => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    clearTimeout(temporizador);

    const codigo = input.value.trim();
    if (!codigo) return;

    try {
      const a = await pedir(API + '/articulos/codigo/' + encodeURIComponent(codigo));
      estado.articulos = [a];
      pintarArticulos();
      avisar(a.descripcion + ' — ' + pesos(a.precioVenta, true));
      input.select();
    } catch (e) {
      if (e.status === 404) {
        await cargarArticulos(codigo);
        avisar('No hay ningún artículo con ese código exacto.', true);
      } else {
        avisar(e.message, true);
      }
    }
  });
}

async function darDeBaja(id) {
  const a = estado.articulos.find(x => x.id === id);
  if (!a) return;
  if (!await confirmar('¿Dar de baja "' + a.descripcion + '"?\n\nNo se borra de la base: queda inactivo y sale del listado.')) {
    return;
  }
  try {
    await pedir(API + '/articulos/' + id, { method: 'DELETE' });
    avisar('Artículo dado de baja.');
    cargarArticulos(document.getElementById('buscar').value.trim());
  } catch (e) {
    avisar(e.message, true);
  }
}

/* ---------- Modal de alta y edicion ---------- */

function opcionesSelect(items, vacio) {
  return '<option value="">' + vacio + '</option>' +
    items.map(i => `<option value="${escapar(i.id)}">${escapar(i.nombre)}</option>`).join('');
}

async function cargarListas() {
  try {
    const [rubros, marcas] = await Promise.all([
      pedir(API + '/rubros/uso'),
      pedir(API + '/marcas')
    ]);
    estado.rubros = rubros;
    estado.marcas = marcas;
    document.getElementById('fRubro').innerHTML = opcionesSelect(rubros, 'Sin rubro');
    document.getElementById('fMarca').innerHTML = opcionesSelect(marcas, 'Sin marca');
  } catch (e) {
    avisar('No se pudieron cargar rubros y marcas.', true);
  }
}

function alternarCamposStock() {
  const controla = document.getElementById('fControlaStock').checked;
  // Un servicio no maneja stock: ni el mínimo ni el aviso de "cómo se
  // carga" tienen sentido para algo que no controla inventario.
  document.getElementById('cajaStockMinimo').style.display = controla ? '' : 'none';
  document.getElementById('avisoStockExistente').hidden = !controla;
}

function abrirModal(id = null, codigoPrecargado = null) {
  estado.editandoId = id;
  const titulo = document.getElementById('modalTitulo');
  const v = (campo, valor) => { document.getElementById(campo).value = valor; };

  if (id) {
    const a = estado.articulos.find(x => x.id === id);
    if (!a) return;
    titulo.textContent = 'Editar artículo';
    v('fDescripcion', a.descripcion || '');
    v('fCodigo', a.codigoBarras || '');
    v('fRubro', a.rubroId || '');
    v('fMarca', a.marcaId || '');
    ponerValorMiles('fCosto', a.precioCosto ?? 0);
    ponerValorMiles('fVenta', a.precioVenta ?? 0);
    v('fAlicuotaIva', a.alicuotaIva ?? '');
    v('fStockMinimo', a.stockMinimo ?? 0);
    v('fUnidad', a.unidadMedida || 'UNIDAD');
    v('fPromoCantidad', a.promoCantidadMinima ?? '');
    v('fPromoPrecio', a.promoPrecioUnidad ?? '');
    document.getElementById('fPromo2x1').checked = a.promo2x1 === true;
    document.getElementById('fControlaStock').checked = a.controlaStock !== false;
  } else {
    titulo.textContent = 'Nuevo artículo';
    v('fDescripcion', ''); v('fCodigo', ''); v('fRubro', ''); v('fMarca', '');
    v('fCosto', 0); v('fVenta', 0); v('fAlicuotaIva', ''); v('fStockMinimo', 0);
    v('fUnidad', 'UNIDAD');
    v('fPromoCantidad', ''); v('fPromoPrecio', '');
    document.getElementById('fPromo2x1').checked = false;
    document.getElementById('fControlaStock').checked = true;
  }

  // Cuando se llega desde un codigo escaneado que no existia, el codigo
  // ya viene cargado: la persona solo completa el resto.
  if (codigoPrecargado) {
    document.getElementById('fCodigo').value = codigoPrecargado;
  }

  /*
   * El stock NO se edita ni se carga desde la ficha, ni en el alta ni en
   * la edición: toda la mercadería que entra pasa por Compras > Ingreso
   * de mercadería, así queda quién se lo vendió, a qué costo y con el
   * flete ya repartido. El stock mínimo sí se edita siempre: es un
   * parámetro, no un saldo.
   */
  alternarCamposStock();

  document.getElementById('velo').hidden = false;
  document.getElementById('fDescripcion').focus();
  estado.volverAVentaTrasAlta = false;
}

function cerrarModal() {
  document.getElementById('velo').hidden = true;
  estado.editandoId = null;
}

async function guardarArticulo() {
  const descripcion = document.getElementById('fDescripcion').value.trim();
  if (!descripcion) {
    avisar('La descripción es obligatoria.', true);
    document.getElementById('fDescripcion').focus();
    return;
  }

  const rubroId = document.getElementById('fRubro').value;
  const marcaId = document.getElementById('fMarca').value;
  const promoCantidadTxt = document.getElementById('fPromoCantidad').value.trim();
  const promoPrecioTxt = document.getElementById('fPromoPrecio').value.trim();
  const promo2x1 = document.getElementById('fPromo2x1').checked;

  if ((promoCantidadTxt === '') !== (promoPrecioTxt === '')) {
    avisar('Para la promoción por cantidad completá los dos campos, o dejá los dos vacíos.', true);
    document.getElementById(promoCantidadTxt === '' ? 'fPromoCantidad' : 'fPromoPrecio').focus();
    return;
  }
  if (promo2x1 && (promoCantidadTxt !== '' || promoPrecioTxt !== '')) {
    avisar('El 2x1 y la promoción por cantidad no pueden estar las dos activas. Elegí una.', true);
    return;
  }

  const costoTxt = numeroDesdeInput(document.getElementById('fCosto'));
  const ventaTxt = numeroDesdeInput(document.getElementById('fVenta'));
  if (costoTxt > 0 && ventaTxt < costoTxt) {
    avisar('El precio de venta es menor que el de costo.', true);
    document.getElementById('fVenta').focus();
    return;
  }

  const cuerpo = {
    descripcion,
    codigoBarras: document.getElementById('fCodigo').value.trim() || null,
    rubroId: rubroId ? Number(rubroId) : null,
    marcaId: marcaId ? Number(marcaId) : null,
    precioCosto: numeroDesdeInput(document.getElementById('fCosto')),
    precioVenta: numeroDesdeInput(document.getElementById('fVenta')),
    alicuotaIva: document.getElementById('fAlicuotaIva').value.trim() === ''
      ? null : Number(document.getElementById('fAlicuotaIva').value),
    stockMinimo: Number(document.getElementById('fStockMinimo').value || 0),
    unidadMedida: document.getElementById('fUnidad').value,
    controlaStock: document.getElementById('fControlaStock').checked,
    promoCantidadMinima: promoCantidadTxt === '' ? null : Number(promoCantidadTxt),
    promoPrecioUnidad: promoPrecioTxt === '' ? null : Number(promoPrecioTxt),
    promo2x1
  };

  try {
    if (estado.editandoId) {
      await pedir(API + '/articulos/' + estado.editandoId, {
        method: 'PUT', body: JSON.stringify(cuerpo)
      });
      avisar('Artículo actualizado.');
    } else {
      await pedir(API + '/articulos', { method: 'POST', body: JSON.stringify(cuerpo) });
      avisar('Artículo creado.');
    }

    const eraAlta = !estado.editandoId;
    const volver = estado.volverAVentaTrasAlta;

    cerrarModal();
    cargarArticulos(document.getElementById('buscar').value.trim());

    // Si se llegó acá escaneando algo desconocido en el punto de venta,
    // se vuelve solo para no cortar la atención al cliente.
    if (eraAlta && volver) {
      estado.volverAVentaTrasAlta = false;
      mostrarVista('venta');
      setTimeout(() => document.getElementById('posBuscar').focus(), 60);
    }
  } catch (e) {
    avisar(e.message, true);
  }
}

function iniciarModal() {
  document.getElementById('btnNuevo').addEventListener('click', () => abrirModal());
  document.getElementById('btnCerrarModal').addEventListener('click', cerrarModal);
  document.getElementById('btnCancelar').addEventListener('click', cerrarModal);
  document.getElementById('btnGuardar').addEventListener('click', guardarArticulo);
  document.getElementById('fControlaStock').addEventListener('change', alternarCamposStock);

  document.getElementById('velo').addEventListener('click', ev => {
    if (ev.target.id === 'velo') cerrarModal();
  });
}

/* =============================================================
   TURNO — estado compartido entre Venta y Caja
   ============================================================= */

async function cargarTurno() {
  try {
    // 204 sin contenido = no hay turno abierto
    estado.turno = await pedir(API + '/caja/turno');
  } catch (e) {
    estado.turno = null;
  }
  pintarEstadoTurno();
  return estado.turno;
}

function pintarEstadoTurno() {
  const caja = document.getElementById('estadoTurno');
  const texto = document.getElementById('estadoTurnoTexto');
  const hay = !!estado.turno;

  caja.classList.toggle('abierto', hay);

  if (hay) {
    const r = estado.turno;
    const t = r.turno;

    texto.textContent = 'Caja ' + (t.caja || 1) + ' abierta · ' + t.responsable;
    // v5.12.5: si el turno no es de hoy se muestra la fecha y un aviso. Antes
    // decia solo la hora y un turno abierto hace dias parecia de hoy.
    const dias = diasDesde(t.fechaApertura);
    document.getElementById('ventaSub').textContent =
      'Turno #' + t.id + ' abierto ' + desdeCuando(t.fechaApertura) +
      (dias >= 1 ? ' · lleva ' + dias + (dias === 1 ? ' día' : ' días') +
        ' abierto: conviene cerrarlo y abrir uno nuevo' : '');
    document.getElementById('ventaSub').classList.toggle('aviso-turno-viejo', dias >= 1);

    // Barra de turno: el estado de la caja, sin salir de Venta.
    document.getElementById('btResponsable').textContent = t.responsable;
    document.getElementById('btMeta').textContent =
      'Caja ' + (t.caja || 1) + ' · turno #' + t.id +
      ' · ' + desdeCuando(t.fechaApertura) + ' · ' +
      r.cantidadVentas + (r.cantidadVentas === 1 ? ' venta' : ' ventas');
    document.getElementById('btVendido').textContent = pesos(r.totalVendido);
    document.getElementById('btEfectivo').textContent = pesos(r.efectivoEsperado);
  } else {
    texto.textContent = 'Caja ' + cajaActual() + ' cerrada';
    document.getElementById('ventaSub').textContent = 'Abrí la caja para empezar el día';
    document.getElementById('ventaSub').classList.remove('aviso-turno-viejo');
  }

  document.getElementById('bloqueoVenta').hidden = hay;
  document.getElementById('barraTurno').hidden = !hay;
  document.getElementById('pos').hidden = !hay;

  // Sin turno no hay nada que cobrar ni que vaciar: los botones se van
  // en vez de quedar deshabilitados y descoloridos.
  document.querySelector('#vista-venta .acciones').hidden = !hay;
}

/* =============================================================
   PUNTO DE VENTA
   ============================================================= */

function totalesCarrito() {
  const subtotal = r2(estado.carrito.reduce(
    (acc, i) => acc + totalLineaPromo(i), 0));
  let pct = Number(document.getElementById('posDescuento').value) || 0;
  if (pct < 0) pct = 0;
  if (pct > 100) pct = 100;
  const descuento = r2(subtotal * pct / 100);
  return { subtotal, descuento, total: r2(subtotal - descuento) };
}

/**
 * El total EXACTO de una linea (precio x cantidad con la promo aplicada),
 * redondeado una sola vez. Es la misma cuenta que hace el servidor
 * (Articulo.totalParaCantidad): el servidor es el que manda, esto solo
 * tiene que mostrar lo mismo para que el cliente vea el numero correcto.
 */
function totalLineaPromo(item) {
  const base = Number(item.precioBase) || 0;
  const cant = Number(item.cantidad) || 0;
  if (item.promo2x1 && cant >= 2) {
    const enteras = Math.floor(cant);
    const aPagar = Math.floor(enteras / 2) + (enteras % 2);
    return r2(base * (aPagar + (cant - enteras)));
  }
  if (item.promoCantidadMinima && item.promoPrecioUnidad != null
      && cant >= item.promoCantidadMinima) {
    return r2(Number(item.promoPrecioUnidad) * cant);
  }
  return r2(base * cant);
}

/** El precio por unidad que se muestra (promedio si hay promo 2x1). */
function precioEfectivo(item) {
  if (!(item.cantidad > 0)) return item.precioBase;
  if (item.promo2x1 && item.cantidad >= 2) {
    return r2(totalLineaPromo(item) / item.cantidad);
  }
  if (item.promoCantidadMinima && item.promoPrecioUnidad != null
      && item.cantidad >= item.promoCantidadMinima) {
    return item.promoPrecioUnidad;
  }
  return item.precioBase;
}

function pintarCarrito() {
  const cuerpo = document.getElementById('tablaCarrito');
  const vacio = document.getElementById('carritoVacio');

  if (!estado.carrito.length) {
    cuerpo.innerHTML = '';
    vacio.hidden = false;
  } else {
    vacio.hidden = true;
    cuerpo.innerHTML = estado.carrito.map((i, idx) => {
      const precio = precioEfectivo(i);
      const promoActiva = precio !== i.precioBase;
      const promo2x1Falta = !promoActiva && i.promo2x1 ? 1 : 0;
      const promoCantFalta = !promoActiva && !i.promo2x1 && i.promoCantidadMinima
        ? i.promoCantidadMinima - i.cantidad : 0;
      let avisoPromo = '';
      if (i.promo2x1 && promoActiva) {
        avisoPromo = ' · PROMO 2x1 aplicado';
      } else if (promoActiva) {
        avisoPromo = ' · PROMO aplicada';
      } else if (promo2x1Falta > 0) {
        avisoPromo = ' · llevando 1 más el segundo sale gratis (2x1)';
      } else if (promoCantFalta > 0) {
        avisoPromo = ` · llevando ${promoCantFalta > 1 ? promoCantFalta + ' más' : '1 más'} sale ${pesos(i.promoPrecioUnidad, true)} c/u`;
      }
      return `
      <tr>
        <td class="col-descripcion">
          <div class="desc-principal">${escapar(i.descripcion)}</div>
          <div class="desc-secundaria">
            ${escapar(i.codigoBarras || 'sin código')}${avisoPromo}
          </div>
        </td>
        <td class="num">
          <button type="button" class="precio-carrito" data-precio="${idx}"
                  title="Cambiar el precio de este artículo">${pesos(precio, true)}<span class="precio-carrito-lapiz" aria-hidden="true">✎</span></button>
        </td>
        <td class="centro">
          <div class="cantidad-celda">
            <input type="number" min="0.001" step="${i.unidad === 'UNIDAD' ? '1' : '0.001'}"
                   value="${escapar(i.cantidad)}" data-cant="${idx}">
            <span class="unidad">${escapar(i.unidadAbreviatura || '')}</span>
          </div>
        </td>
        <td class="num">${pesos(totalLineaPromo(i), true)}</td>
        <td class="num">
          <button class="btn-icono btn-peligro" data-quitar="${idx}"
                  title="Quitar" aria-label="Quitar">✕</button>
        </td>
      </tr>`;
    }).join('');

    cuerpo.querySelectorAll('[data-cant]').forEach(inp => {
      inp.addEventListener('change', () => {
        const idx = Number(inp.dataset.cant);
        let n = Number(inp.value);
        // "Por unidad" no se parte: si escriben un decimal (a mano, el
        // step del input no lo impide), no se acepta: se avisa y se
        // descarta lo tipeado, en vez de redondearlo en silencio.
        if (estado.carrito[idx] && estado.carrito[idx].unidad === 'UNIDAD' && !Number.isInteger(n)) {
          avisar('Este producto se vende por unidad: la cantidad tiene que ser un número entero.', true);
          pintarCarrito();
          return;
        }
        if (!(n > 0)) {
          estado.carrito.splice(idx, 1);
        } else {
          estado.carrito[idx].cantidad = n;
          avisarSiFaltaStock(estado.carrito[idx]);
        }
        pintarCarrito();
      });
    });

    cuerpo.querySelectorAll('[data-quitar]').forEach(b => {
      b.addEventListener('click', () => {
        estado.carrito.splice(Number(b.dataset.quitar), 1);
        pintarCarrito();
      });
    });

    cuerpo.querySelectorAll('[data-precio]').forEach(b => {
      b.addEventListener('click', () => abrirPrecioCarrito(Number(b.dataset.precio)));
    });
  }

  const t = totalesCarrito();
  document.getElementById('posSubtotal').textContent = pesos(t.subtotal, true);
  document.getElementById('posTotal').textContent = pesos(t.total, true);
  document.getElementById('posDescuentoMonto').textContent =
    t.descuento > 0 ? '−' + pesos(t.descuento, true) : '';

  const unidades = estado.carrito.length;
  document.getElementById('posItems').textContent =
    unidades === 1 ? '1 artículo' : unidades + ' artículos';

  guardarCarrito();
}

/* =============================================================
   v5.14.2 - El carrito queda guardado y con los precios al dia
   =============================================================
   1) El carrito se guarda en esta computadora (uno por caja) cada vez que
      cambia. Si se recarga la pagina (F5) o se cierra el navegador sin
      querer, al volver a Venta aparece como estaba. Se borra al cobrar o
      al tocar Vaciar.
   2) Al entrar a Venta, al volver a la ventana y al tocar Cobrar, se
      vuelven a pedir los precios de lo que esta en el carrito. Si alguno
      cambio (por ejemplo, se edito en Articulos), se actualiza y se avisa.
      Antes el carrito seguia con el precio viejo y el servidor rechazaba
      la venta porque los pagos no coincidian con el total.
   3) Tocando el precio de un renglon se cambia el precio de venta del
      ARTICULO (lo mismo que editarlo en Articulos, sin salir de la venta):
      vale para esta venta y para las proximas. El precio de cada venta lo
      sigue poniendo siempre el servidor. */

function claveCarrito() {
  return 'mostrador.carrito.caja' + cajaActual();
}

function guardarCarrito() {
  // Hasta que no se intento recuperar el carrito guardado (al entrar a Venta), no se toca
  // nada: si no, el primer dibujado del carrito vacio al abrir el sistema lo borraria.
  if (!estado.carritoRecuperado) return;
  try {
    if (!estado.carrito.length) {
      localStorage.removeItem(claveCarrito());
      return;
    }
    localStorage.setItem(claveCarrito(), JSON.stringify({
      items: estado.carrito,
      descuento: document.getElementById('posDescuento').value || 0,
      cliente: estado.clienteVenta || null,
      guardado: Date.now()
    }));
  } catch (e) { /* sin almacenamiento: el carrito vive solo en la pantalla, como antes */ }
}

/** Si hay un carrito guardado de antes de recargar, lo vuelve a poner. */
function recuperarCarrito() {
  const yaEstaba = estado.carritoRecuperado;
  estado.carritoRecuperado = true;
  if (yaEstaba || estado.carrito.length) return false;
  let d = null;
  try { d = JSON.parse(localStorage.getItem(claveCarrito()) || 'null'); } catch (e) { d = null; }
  if (!d || !Array.isArray(d.items) || !d.items.length) return false;
  estado.carrito = d.items.filter(i => i && i.articuloId && Number(i.cantidad) > 0);
  if (!estado.carrito.length) return false;
  document.getElementById('posDescuento').value = d.descuento || 0;
  if (d.cliente && d.cliente.id) {
    estado.clienteVenta = { id: d.cliente.id, nombre: d.cliente.nombre };
    document.getElementById('ventaClienteNombre').textContent = d.cliente.nombre;
  }
  pintarCarrito();
  avisar('Se recuperó la venta que estabas armando.', false, 4000);
  return true;
}

/** Vuelve a pedir los precios de lo que esta en el carrito. Devuelve la lista de cambios. */
async function refrescarPreciosCarrito() {
  if (!estado.carrito.length) return [];
  const ids = [...new Set(estado.carrito.map(i => i.articuloId))];
  const lista = await Promise.all(ids.map(id =>
    pedir(API + '/articulos/' + id).catch(() => null)));
  const porId = {};
  lista.forEach(a => { if (a && a.id != null) porId[a.id] = a; });

  const cambios = [];
  estado.carrito.forEach(i => {
    const a = porId[i.articuloId];
    if (!a) return;
    const nuevo = Number(a.precioVenta || 0);
    if (nuevo !== Number(i.precioBase)) {
      cambios.push('"' + a.descripcion + '" de ' + pesos(i.precioBase, true) + ' a ' + pesos(nuevo, true));
    }
    i.precioBase = nuevo;
    i.descripcion = a.descripcion;
    i.promoCantidadMinima = a.promoCantidadMinima || null;
    i.promoPrecioUnidad = a.promoPrecioUnidad != null ? Number(a.promoPrecioUnidad) : null;
    i.promo2x1 = a.promo2x1 === true;
    i.controlaStock = a.controlaStock !== false;
    i.stockDisponible = Number(a.stock || 0);
  });
  pintarCarrito();
  if (cambios.length) {
    avisar('Se actualizó el precio: ' + cambios.join(' · ') + '.', true, 8000);
  }
  return cambios;
}

function abrirPrecioCarrito(idx) {
  const i = estado.carrito[idx];
  if (!i) return;
  estado.precioCarrito = { articuloId: i.articuloId };
  document.getElementById('pcArticulo').textContent = i.descripcion;
  document.getElementById('pcActual').textContent = 'Precio actual: ' + pesos(i.precioBase, true);
  const input = document.getElementById('pcPrecio');
  input.value = i.precioBase;
  document.getElementById('veloPrecioCarrito').hidden = false;
  input.focus();
  input.select();
}

function cerrarPrecioCarrito() {
  document.getElementById('veloPrecioCarrito').hidden = true;
  estado.precioCarrito = null;
  document.getElementById('posBuscar').focus();
}

async function guardarPrecioCarrito() {
  const sel = estado.precioCarrito;
  if (!sel) return;
  const nuevo = numeroDesdeInput(document.getElementById('pcPrecio'));
  if (!(nuevo > 0)) {
    avisar('Escribí un precio mayor que cero.', true);
    document.getElementById('pcPrecio').focus();
    return;
  }
  const btn = document.getElementById('btnGuardarPrecioCarrito');
  btn.disabled = true;
  try {
    // Se manda el articulo completo tal como esta ahora, cambiando solo el precio de venta.
    const a = await pedir(API + '/articulos/' + sel.articuloId);
    if (Number(a.precioCosto) > 0 && nuevo < Number(a.precioCosto)) {
      avisar('El precio de venta (' + pesos(nuevo, true) + ') es menor que el de costo (' +
             pesos(a.precioCosto, true) + '). Si es a propósito, cambialo desde Artículos.', true, 7000);
      document.getElementById('pcPrecio').focus();
      return;
    }
    await pedir(API + '/articulos/' + a.id, {
      method: 'PUT',
      body: JSON.stringify({
        descripcion: a.descripcion,
        codigoBarras: a.codigoBarras || null,
        rubroId: a.rubroId != null ? a.rubroId : null,
        marcaId: a.marcaId != null ? a.marcaId : null,
        precioCosto: a.precioCosto,
        precioVenta: r2(nuevo),
        alicuotaIva: a.alicuotaIva != null ? a.alicuotaIva : null,
        stockMinimo: a.stockMinimo,
        unidadMedida: a.unidadMedida,
        controlaStock: a.controlaStock,
        promoCantidadMinima: a.promoCantidadMinima,
        promoPrecioUnidad: a.promoPrecioUnidad,
        promo2x1: a.promo2x1 === true
      })
    });
    estado.carrito.forEach(i => { if (i.articuloId === a.id) i.precioBase = r2(nuevo); });
    pintarCarrito();
    document.getElementById('veloPrecioCarrito').hidden = true;
    estado.precioCarrito = null;
    avisar('Precio actualizado: "' + a.descripcion + '" ahora sale ' + pesos(nuevo, true) + '.');
    document.getElementById('posBuscar').focus();
  } catch (e) {
    avisar(e.message, true, 6000);
  } finally {
    btn.disabled = false;
  }
}

/** Avisa pero deja vender: es la regla que definiste. */
function avisarSiFaltaStock(item) {
  if (!item.controlaStock) return;
  if (Number(item.stockDisponible) < Number(item.cantidad)) {
    avisar('Ojo: de "' + item.descripcion + '" hay ' +
           cantidad(item.stockDisponible) + ' y estás vendiendo ' +
           cantidad(item.cantidad) + '. El stock va a quedar en negativo.', true, 4500);
  }
}

function agregarAlCarrito(a, cant = 1) {
  const existente = estado.carrito.find(i => i.articuloId === a.id);
  if (existente) {
    existente.cantidad = r2(existente.cantidad + cant);
    avisarSiFaltaStock(existente);
  } else {
    const item = {
      articuloId: a.id,
      descripcion: a.descripcion,
      codigoBarras: a.codigoBarras,
      precioBase: Number(a.precioVenta || 0),
      promoCantidadMinima: a.promoCantidadMinima || null,
      promoPrecioUnidad: a.promoPrecioUnidad != null ? Number(a.promoPrecioUnidad) : null,
      promo2x1: a.promo2x1 === true,
      cantidad: cant,
      unidad: a.unidadMedida || 'UNIDAD',
      unidadAbreviatura: a.unidadAbreviatura || '',
      controlaStock: a.controlaStock !== false,
      stockDisponible: Number(a.stock || 0)
    };
    estado.carrito.push(item);
    avisarSiFaltaStock(item);
  }
  pintarCarrito();
}

/* ---------- Buscador del POS ---------- */

function ocultarSugerencias() {
  document.getElementById('posSugerencias').hidden = true;
  estado.sugerencias = [];
}

function pintarSugerencias(lista) {
  const caja = document.getElementById('posSugerencias');
  estado.sugerencias = lista;

  if (!lista.length) {
    caja.hidden = true;
    return;
  }

  caja.innerHTML = lista.slice(0, 8).map((a, idx) => `
    <div class="sugerencia" data-sug="${idx}">
      <div class="izq">
        <div class="nombre">${escapar(a.descripcion)}</div>
        <div class="meta">${escapar(a.marcaNombre || 'sin marca')}${
          a.controlaStock ? ' · stock ' + cantidad(a.stock) : ' · servicio'}${
          a.promoCantidadMinima ? ` · PROMO ${a.promoCantidadMinima}+ a ${pesos(a.promoPrecioUnidad, true)} c/u` : ''}${
          a.promo2x1 ? ' · PROMO 2x1' : ''}</div>
      </div>
      <div class="precio num">${pesos(a.precioVenta, true)}</div>
    </div>`).join('');

  caja.hidden = false;

  caja.querySelectorAll('[data-sug]').forEach(el => {
    el.addEventListener('click', () => {
      agregarAlCarrito(lista[Number(el.dataset.sug)]);
      limpiarBuscadorPos();
    });
  });
}

function limpiarBuscadorPos() {
  const inp = document.getElementById('posBuscar');
  inp.value = '';
  ocultarSugerencias();
  inp.focus();
}

/**
 * Lo que se escribio o escaneo en el buscador de la venta y se confirmo con
 * Enter (v5.12.5: llega ya separado del campo, que se vacio al instante).
 * Si hay que mostrar opciones o avisar que no se encontro, el texto vuelve al
 * campo para poder corregirlo, salvo que ya se este escribiendo otra cosa.
 */
async function procesarEntradaPos(input, texto) {
  const devolverTexto = () => { if (!input.value) input.value = texto; };
  try {
    // Primero probamos codigo exacto: es el caso del lector.
    const a = await pedir(API + '/articulos/codigo/' + encodeURIComponent(texto));
    agregarAlCarrito(a);
    return;
  } catch (e) {
    if (e.status !== 404) {
      devolverTexto();
      avisar(e.message, true);
      return;
    }
  }

  // No era un codigo: buscamos por texto.
  try {
    const lista = await pedir(API + '/articulos?q=' + encodeURIComponent(texto));
    if (lista.length === 1) {
      agregarAlCarrito(lista[0]);
    } else if (lista.length === 0) {
      // Si parece un codigo de barras y no existe, lo mas probable es
      // que sea mercaderia nueva. Se ofrece darla de alta en el momento
      // con el codigo ya cargado, en vez de dejar a la persona trabada.
      if (pareceCodigoBarras(texto)) {
        if (await confirmar('El código ' + texto + ' no está en el catálogo.\n\n' +
                    '¿Querés darlo de alta ahora?')) {
          limpiarBuscadorPos();
          mostrarVista('articulos');
          setTimeout(() => {
            abrirModal(null, texto);
            estado.volverAVentaTrasAlta = true;
          }, 60);
          return;
        }
      }
      devolverTexto();
      avisar('No encontré ningún artículo con "' + texto + '".', true);
    } else {
      devolverTexto();
      pintarSugerencias(lista);
    }
  } catch (e) {
    devolverTexto();
    avisar(e.message, true);
  }
}

function iniciarPos() {
  const input = document.getElementById('posBuscar');
  let temporizador = null;

  input.addEventListener('input', () => {
    clearTimeout(temporizador);
    const texto = input.value.trim();
    if (texto.length < 2) {
      ocultarSugerencias();
      return;
    }
    temporizador = setTimeout(async () => {
      try {
        const lista = await pedir(API + '/articulos?q=' + encodeURIComponent(texto));
        pintarSugerencias(lista);
      } catch (e) { /* silencio: el buscador no debe molestar */ }
    }, 200);
  });

  // El lector escanea, escribe el codigo y manda Enter.
  //
  // v5.12.5: el codigo se toma y el buscador se vacia APENAS llega el Enter,
  // antes de preguntarle al servidor. Antes se vaciaba cuando el servidor
  // respondia (0,2 a 0,6 s por internet): si en ese rato el lector escaneaba
  // otro producto, el borrado se lo llevaba y ese producto no se cargaba.
  // Ahora cada escaneo entra en una fila y se procesa en orden.
  let filaEscaneos = Promise.resolve();
  input.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') {
      limpiarBuscadorPos();
      return;
    }
    if (ev.key !== 'Enter') return;

    ev.preventDefault();
    clearTimeout(temporizador);
    const texto = input.value.trim();
    if (!texto) return;
    input.value = '';
    ocultarSugerencias();
    filaEscaneos = filaEscaneos
      .then(() => procesarEntradaPos(input, texto))
      .catch(e => avisar(e.message, true));
  });

  document.getElementById('posDescuento').addEventListener('input', pintarCarrito);

  // Cliente de la venta
  document.getElementById('btnCambiarCliente').addEventListener('click', abrirClientes);
  document.getElementById('btnCerrarClientes').addEventListener('click', cerrarClientes);
  document.getElementById('btnCancelarCliente').addEventListener('click', cerrarClientes);
  document.getElementById('btnUsarGenerico').addEventListener('click', usarGenerico);
  document.getElementById('btnGuardarCliente').addEventListener('click', guardarClienteNuevo);
  document.getElementById('veloClientes').addEventListener('click', ev => {
    if (ev.target.id === 'veloClientes') cerrarClientes();
  });
  let temporizadorCliente = null;
  document.getElementById('clBuscar').addEventListener('input', ev => {
    clearTimeout(temporizadorCliente);
    temporizadorCliente = setTimeout(() => cargarClientesVenta(ev.target.value.trim()), 200);
  });

  document.getElementById('btnVaciar').addEventListener('click', async () => {
    if (!estado.carrito.length) return;
    if (!await confirmar('¿Vaciar la venta en curso?')) return;
    estado.carrito = [];
    document.getElementById('posDescuento').value = 0;
    pintarCarrito();
    limpiarBuscadorPos();
  });

  document.getElementById('btnCobrar2').addEventListener('click', abrirCobro);
  // v5.14.2: cambiar el precio desde el carrito
  document.getElementById('btnCerrarPrecioCarrito').addEventListener('click', cerrarPrecioCarrito);
  document.getElementById('btnCancelarPrecioCarrito').addEventListener('click', cerrarPrecioCarrito);
  document.getElementById('btnGuardarPrecioCarrito').addEventListener('click', guardarPrecioCarrito);
  document.getElementById('pcPrecio').addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); guardarPrecioCarrito(); }
  });
  // v5.14.2: al volver a esta ventana (por ejemplo, despues de cambiar un precio en otra
  // pestana o en otra computadora), los precios del carrito se ponen al dia.
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !document.getElementById('vista-venta').hidden && estado.carrito.length) {
      refrescarPreciosCarrito();
    }
  });
  document.getElementById('btnAbrirDesdeVenta').addEventListener('click', abrirTurnoDesdeVenta);
  document.getElementById('btnIngresoVenta').addEventListener('click', () => abrirMovimiento('INGRESO'));
  document.getElementById('btnEgresoVenta').addEventListener('click', () => abrirMovimiento('EGRESO'));
  document.getElementById('btnVerCaja').addEventListener('click', () => mostrarVista('caja'));
  document.getElementById('ventaInicial').addEventListener('keydown', ev => {
    if (ev.key === 'Enter') abrirTurnoDesdeVenta();
  });

  // Click afuera cierra las sugerencias
  document.addEventListener('click', ev => {
    if (!ev.target.closest('.pos-izq')) ocultarSugerencias();
  });
}

/* =============================================================
   COBRO
   ============================================================= */

const MEDIOS = ['EFECTIVO', 'TARJETA', 'TRANSFERENCIA'];

function leerPagos() {
  const pagos = {};
  MEDIOS.forEach(m => {
    pagos[m] = r2(document.getElementById('pago' + m).value);
  });
  // Se lee el campo tal cual se ve, igual que los demás medios. Antes acá
  // se ponía 0 si estado.valeElegido no estaba seteado, y eso hacía que el
  // campo Vale mostrara un monto pero ese monto no contara para nada:
  // quedaba "Falta $X" en rojo aunque los números sumaran bien. La
  // validación de que haya un vale elegido de verdad se hace en
  // confirmarCobro(), con un aviso claro, no acá escondiendo el monto.
  pagos.VALE = r2(document.getElementById('pagoVALE').value);
  return pagos;
}

/* ---------- Vale como medio de pago ---------- */

async function abrirBuscadorVale() {
  document.getElementById('valeBuscar').value = '';
  try {
    estado.valesActivos = await pedir(API + '/vales');
  } catch (e) {
    estado.valesActivos = [];
  }
  pintarListaVales(estado.valesActivos);
  document.getElementById('veloBuscarVale').hidden = false;
  document.getElementById('valeBuscar').focus();
}

function cerrarBuscadorVale() {
  document.getElementById('veloBuscarVale').hidden = true;
}

function filtrarVales(texto) {
  const t = (texto || '').trim().toLowerCase();
  if (!t) return estado.valesActivos;
  return estado.valesActivos.filter(v =>
    String(v.numero).includes(t) ||
    (v.clienteNombre || '').toLowerCase().includes(t) ||
    (v.clienteTelefono || '').toLowerCase().includes(t));
}

function pintarListaVales(lista) {
  const caja = document.getElementById('listaVales');
  if (!lista.length) {
    caja.innerHTML = '<div class="vacio-chico">No hay vales activos que coincidan</div>';
    return;
  }
  caja.innerHTML = lista.map(v => `
    <div class="item-catalogo" data-numero="${escapar(v.numero)}" style="cursor:pointer">
      <span class="nombre">Vale #${escapar(v.numero)} · ${escapar(v.clienteNombre || 'Sin cliente')}</span>
      <span class="uso">saldo ${pesos(v.saldo, true)}</span>
    </div>`).join('');

  caja.querySelectorAll('[data-numero]').forEach(fila => {
    fila.addEventListener('click', () => {
      const v = estado.valesActivos.find(x => x.numero === Number(fila.dataset.numero));
      if (v) elegirVale(v);
    });
  });
}

function elegirVale(v) {
  estado.valeElegido = v;
  document.getElementById('filaVale').hidden = false;
  document.getElementById('valeInfoCobro').textContent =
    '· ' + (v.clienteNombre || 'sin cliente') + ' · saldo ' + pesos(v.saldo, true);

  const t = totalesCarrito();
  // Se aplica lo maximo util (lo que alcance el saldo, sin pasarse del
  // total) y se le hace lugar restandolo de los otros medios, empezando
  // por efectivo (que suele venir precargado con el total entero).
  const aplicar = Math.min(Number(v.saldo), t.total);
  document.getElementById('pagoVALE').value = aplicar;

  let restante = r2(t.total - aplicar);
  MEDIOS.forEach(m => {
    const campo = document.getElementById('pago' + m);
    const actual = Number(campo.value) || 0;
    const nuevo = Math.min(actual, restante);
    campo.value = nuevo;
    restante = r2(restante - nuevo);
  });

  cerrarBuscadorVale();
  refrescarCobro();
}

function quitarVale() {
  estado.valeElegido = null;
  document.getElementById('filaVale').hidden = true;
  document.getElementById('pagoVALE').value = 0;
  refrescarCobro();
}

/* ---------- Vales activos (pestaña dentro de Cambios) ---------- */

async function cargarValesActivos() {
  try {
    estado.valesActivos = await pedir(API + '/vales');
  } catch (e) {
    estado.valesActivos = [];
  }
  // El saldo pudo haber cambiado desde la ultima vez (se uso en una
  // venta, se le sumo otra devolucion): el detalle cacheado quedaria
  // desactualizado si no se limpia.
  valeDetalleCache = {};
  pintarTablaValesActivos(filtrarVales(document.getElementById('valesActivosBuscar').value));
}

/** Numero del vale con el detalle desplegado, o null. */
let valeAportesAbierto = null;

/**
 * Detalle completo por numero de vale (con "consumos": en que ventas
 * se gasto), pedido solo cuando se despliega la fila — el listado
 * general no lo trae para no pagar esa consulta en cada fila (ver
 * ValeService.listarActivos / consultar).
 */
let valeDetalleCache = {};

async function alternarDetalleVale(numero, lista) {
  if (valeAportesAbierto === numero) {
    valeAportesAbierto = null;
    pintarTablaValesActivos(lista);
    return;
  }
  valeAportesAbierto = numero;
  pintarTablaValesActivos(lista); // muestra "Cargando..." mientras llega

  if (!valeDetalleCache[numero]) {
    try {
      valeDetalleCache[numero] = await pedir(API + '/vales/' + numero);
    } catch (e) {
      avisar(e.message, true);
      valeAportesAbierto = null;
    }
  }
  pintarTablaValesActivos(lista);
}

function pintarTablaValesActivos(lista) {
  const cuerpo = document.getElementById('tablaValesActivos');
  const vacio = document.getElementById('vacioValesActivos');
  if (!lista.length) {
    cuerpo.innerHTML = '';
    vacio.hidden = false;
    return;
  }
  vacio.hidden = true;
  cuerpo.innerHTML = lista.map(v => {
    const abierto = valeAportesAbierto === v.numero;
    const detalleCompleto = valeDetalleCache[v.numero];
    // Mientras carga el detalle completo se ven solo los aportes que ya
    // traía el listado; los consumos (en qué se gastó) llegan recién
    // con el detalle puntual.
    const aportes = (detalleCompleto || v).aportes || [];
    const consumos = detalleCompleto ? (detalleCompleto.consumos || []) : null;

    const detalle = abierto ? `
      <tr class="fila-detalle-aportes">
        <td colspan="6" style="background:var(--fondo-sutil, transparent)">
          <p class="ayuda" style="margin:8px 0 4px"><strong>De dónde salió el saldo</strong></p>
          ${aportes.length ? `
            <ul style="margin:0 0 10px;padding-left:18px">
              ${aportes.map(a => `<li>${fechaHora(a.fecha)} — ${pesos(a.monto, true)}` +
                (a.devolucionNumero ? ' (cambio/devolución #' + a.devolucionNumero + ')' : '') +
                (a.detalle ? '<br><span class="ayuda">' + escapar(a.detalle) + '</span>' : '') +
                '</li>').join('')}
            </ul>` : `<p class="ayuda">Sin datos.</p>`}

          <p class="ayuda" style="margin:8px 0 4px"><strong>En qué se gastó</strong></p>
          ${consumos === null ? `<p class="ayuda">Cargando…</p>` : (consumos.length ? `
            <ul style="margin:0;padding-left:18px">
              ${consumos.map(c => `<li>${fechaHora(c.fecha)} — ${pesos(c.monto, true)}` +
                ' (venta #' + c.ventaNumero + ')</li>').join('')}
            </ul>
            <p class="ayuda" style="margin-top:6px">
              Gastado ${pesos(detalleCompleto.totalConsumido, true)} · Disponible ${pesos(v.saldo, true)}
            </p>` : `<p class="ayuda">Todavía no se usó para pagar nada.</p>`)}
          <p class="ayuda" style="margin:10px 0 4px"><strong>Cerrar el vale pagándole el saldo a la clienta</strong></p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px">
            <button class="btn btn-sutil" data-vale-liquidar="${escapar(v.numero)}" data-medio="EFECTIVO">Pagar ${pesos(v.saldo, true)} en efectivo (del cajón)</button>
            <button class="btn btn-sutil" data-vale-liquidar="${escapar(v.numero)}" data-medio="TRANSFERENCIA">Pagar por transferencia</button>
          </div>
        </td>
      </tr>` : '';
    return `
      <tr class="clickeable" data-vale-toggle="${escapar(v.numero)}">
        <td class="num">#${escapar(v.numero)}</td>
        <td>${escapar(v.clienteNombre || 'Sin cliente')}</td>
        <td class="num">${pesos(v.montoOriginal, true)}</td>
        <td class="num">${pesos(v.saldo, true)}</td>
        <td class="num">${fechaHora(v.fechaEmision)}</td>
        <td class="num desc-secundaria">${abierto ? '▾' : '▸'}</td>
      </tr>${detalle}`;
  }).join('');

  cuerpo.querySelectorAll('[data-vale-liquidar]').forEach(b => {
    b.addEventListener('click', ev => {
      ev.stopPropagation();
      liquidarVale(Number(b.dataset.valeLiquidar), b.dataset.medio);
    });
  });

  cuerpo.querySelectorAll('[data-vale-toggle]').forEach(tr => {
    tr.addEventListener('click', () => {
      alternarDetalleVale(Number(tr.dataset.valeToggle), lista);
    });
  });
}

/** Le paga a la clienta lo que le queda al vale y lo cierra. Necesita el turno de la caja abierto. */
async function liquidarVale(numero, medio) {
  const v = (estado.valesActivos || []).find(x => x.numero === numero);
  const monto = v ? pesos(v.saldo, true) : '';
  const como = medio === 'EFECTIVO' ? 'en efectivo, del cajón' : 'por transferencia';
  if (!await confirmar('Vas a pagarle ' + monto + ' a la clienta ' + como + ' y cerrar el vale #' + numero +
               '.\n\nEl vale queda sin saldo y no se puede volver a usar. ¿Seguís?')) {
    return;
  }
  try {
    const r = await pedirConfirmando(API + '/vales/' + numero + '/liquidar', 'POST', { medio });
    if (r === CANCELADO) return;
    avisar('Vale #' + numero + ' liquidado.');
    valeAportesAbierto = null;
    await cargarValesActivos();
  } catch (e) {
    avisar(e.message, true, 5000);
  }
}

/* =============================================================
   Finanzas del negocio
   Foto completa del negocio (efectivo + digital), mas alla de cada
   turno de caja individual. Incluye Gastos, que sigue siendo un
   registro aparte de Caja/Turno (no requiere turno abierto).
   ============================================================= */

const MEDIO_ETIQUETA = { EFECTIVO: 'Efectivo', DIGITAL: 'Digital' };

async function cargarFinanzas() {
  await Promise.all([cargarResumenFinanzas(), cargarMovimientosFinancieros(), cargarGastos()]);
}

async function cargarResumenFinanzas() {
  try {
    const r = await pedir(API + '/finanzas/resumen');
    document.getElementById('finTotalHistorico').textContent = pesos(r.totalVendidoHistorico);
    document.getElementById('finSaldoEfectivo').textContent = pesos(r.saldoEfectivo);
    document.getElementById('finSaldoDigital').textContent = pesos(r.saldoDigital);
    // Se guarda en crudo para poder avisar en Gastos si un gasto deja
    // el saldo de ese medio en negativo (mismo criterio que el retiro de Caja).
    estado.finanzas = { saldoEfectivo: Number(r.saldoEfectivo) || 0, saldoDigital: Number(r.saldoDigital) || 0 };
  } catch (e) {
    avisar(e.message, true);
  }
}

async function cargarMovimientosFinancieros() {
  let lista = [];
  try {
    lista = await pedir(API + '/finanzas/movimientos');
  } catch (e) {
    avisar(e.message, true);
    return;
  }
  const medio = document.getElementById('finFiltroMedio').value;
  const filtrada = medio ? lista.filter(m => m.medio === medio) : lista;

  const cuerpo = document.getElementById('tablaMovsFinancieros');
  const vacio = document.getElementById('vacioMovsFinancieros');
  document.getElementById('finConteoMovs').textContent =
    filtrada.length ? filtrada.length + ' movimiento(s)' : '';

  if (!filtrada.length) {
    cuerpo.innerHTML = '';
    vacio.hidden = false;
    return;
  }
  vacio.hidden = true;
  cuerpo.innerHTML = filtrada.map(m => `
    <tr>
      <td class="num">${fechaHora(m.fecha)}</td>
      <td>${escapar(m.tipoEtiqueta || m.tipo)}</td>
      <td>${escapar(m.medioEtiqueta || m.medio)}</td>
      <td>${escapar(m.concepto || '—')}</td>
      <td>${escapar(m.responsable || '—')}</td>
      <td class="num">${Number(m.monto) >= 0 ? '' : '−'}${pesos(Math.abs(Number(m.monto)), true)}</td>
    </tr>`).join('');
}

async function cargarGastos() {
  const mes = document.getElementById('gFiltroMes').value; // "" o "YYYY-MM"
  let lista = [];
  try {
    lista = await pedir(API + '/gastos' + (mes ? '?mes=' + mes : ''));
  } catch (e) {
    avisar(e.message, true);
  }
  pintarTablaGastos(lista);
  completarSelectorUsuario('gResponsable');

  // El datalist de categorias se arma solo con lo que ya se cargo antes.
  const categorias = [...new Set(lista.map(g => g.categoria).filter(Boolean))].sort();
  document.getElementById('gCategorias').innerHTML =
    categorias.map(c => `<option value="${escapar(c)}"></option>`).join('');
}

function pintarTablaGastos(lista) {
  const cuerpo = document.getElementById('tablaGastos');
  const vacio = document.getElementById('vacioGastos');
  const total = lista.reduce((acc, g) => acc + Number(g.monto || 0), 0);
  document.getElementById('gTotalMes').textContent =
    lista.length ? lista.length + ' gasto(s) · ' + pesos(total, true) : '';

  if (!lista.length) {
    cuerpo.innerHTML = '';
    vacio.hidden = false;
    return;
  }
  vacio.hidden = true;
  cuerpo.innerHTML = lista.map(g => `
    <tr>
      <td>${fechaHora(g.fecha)}</td>
      <td>${escapar(g.concepto)}</td>
      <td>${escapar(g.categoria || '—')}</td>
      <td>${escapar(g.medioEtiqueta || '—')}</td>
      <td>${escapar(g.responsable || '—')}</td>
      <td class="num">${pesos(g.monto, true)}</td>
      <td><button class="btn-icono" data-borrar-gasto="${escapar(g.id)}" title="Borrar" aria-label="Borrar">✕</button></td>
    </tr>`).join('');

  cuerpo.querySelectorAll('[data-borrar-gasto]').forEach(b => {
    b.addEventListener('click', () => eliminarGasto(Number(b.dataset.borrarGasto)));
  });
}

async function guardarGasto() {
  const concepto = document.getElementById('gConcepto').value.trim();
  if (!concepto) {
    avisar('Escribí de qué se trata el gasto.', true);
    document.getElementById('gConcepto').focus();
    return;
  }
  const monto = numeroDesdeInput(document.getElementById('gMonto'));
  if (monto <= 0) {
    avisar('El monto tiene que ser mayor a cero.', true);
    document.getElementById('gMonto').focus();
    return;
  }
  const responsable = document.getElementById('gResponsable').value;
  if (!responsable) {
    avisar('Elegí quién carga este gasto.', true);
    return;
  }
  const medio = document.getElementById('gMedio').value;

  const cuerpo = {
    concepto,
    categoria: document.getElementById('gCategoria').value.trim(),
    monto,
    medio,
    responsable,
    desdeCajon: medio === 'EFECTIVO' && document.getElementById('gOrigen').value === 'CAJON',
    observaciones: document.getElementById('gObs').value.trim()
  };
  try {
    if (await pedirConfirmandoSaldo(API + '/gastos', cuerpo) === CANCELADO) return;
    document.getElementById('gConcepto').value = '';
    document.getElementById('gCategoria').value = '';
    ponerValorMiles('gMonto', 0);
    document.getElementById('gMedio').value = 'EFECTIVO';
    document.getElementById('gOrigen').value = 'FUERA';
    document.getElementById('gResponsable').value = '';
    document.getElementById('gObs').value = '';
    avisar('Gasto guardado.');
    await cargarFinanzas();
    document.getElementById('gConcepto').focus();
  } catch (e) {
    avisar(e.message, true, 5000);
  }
}

async function eliminarGasto(id) {
  if (!await confirmar('¿Borrar este gasto? No se puede deshacer.')) return;
  try {
    await pedir(API + '/gastos/' + id, { method: 'DELETE' });
    avisar('Gasto borrado.');
    await cargarFinanzas();
  } catch (e) {
    avisar(e.message, true);
  }
}

function iniciarGastos() {
  document.getElementById('btnGuardarGasto').addEventListener('click', guardarGasto);
  // "Con qué billetes se pagó" solo tiene sentido si el gasto es en efectivo.
  const gMedioSel = document.getElementById('gMedio');
  const alternarOrigenGasto = () => {
    document.getElementById('gOrigenCampo').hidden = gMedioSel.value !== 'EFECTIVO';
  };
  gMedioSel.addEventListener('change', alternarOrigenGasto);
  alternarOrigenGasto();
  document.getElementById('gFiltroMes').addEventListener('change', cargarGastos);
  document.getElementById('btnRefrescarFinanzas').addEventListener('click', cargarFinanzas);
  document.getElementById('finFiltroMedio').addEventListener('change', cargarMovimientosFinancieros);

  document.getElementById('btnAbrirAjusteFinanzas').addEventListener('click', abrirAjusteFinanzas);
  document.getElementById('btnGuardarAjusteFinanzas').addEventListener('click', guardarAjusteFinanzas);
  document.getElementById('btnCerrarAjusteFinanzas').addEventListener('click', cerrarAjusteFinanzas);
  document.getElementById('btnCancelarAjusteFinanzas').addEventListener('click', cerrarAjusteFinanzas);
  document.getElementById('veloAjusteFinanzas').addEventListener('click', ev => {
    if (ev.target.id === 'veloAjusteFinanzas') cerrarAjusteFinanzas();
  });
}

function refrescarCobro() {
  const t = totalesCarrito();
  const pagos = leerPagos();

  /*
   * Modelo simple: en cada casillero se pone lo que la persona ENTREGA
   * en ese medio. El sistema suma todo.
   *   - Si la suma iguala el total: pago justo.
   *   - Si la suma SUPERA el total: la diferencia es el vuelto, que
   *     siempre se devuelve en efectivo (nadie devuelve vuelto por
   *     transferencia). Por eso solo se permite pasarse si hay efectivo.
   *   - Si falta: todavia no alcanza.
   */
  const entregado = r2(MEDIOS.reduce((acc, m) => acc + pagos[m], 0) + pagos.VALE);
  const resto = r2(t.total - entregado);
  const vuelto = resto < 0 ? r2(-resto) : 0;

  const saldo = document.getElementById('saldoPago');
  saldo.classList.remove('falta', 'ok');

  let puedeCobrar = false;

  if (resto > 0) {
    saldo.textContent = 'Falta ' + pesos(resto, true);
    saldo.classList.add('falta');
  } else if (vuelto > 0 && pagos.EFECTIVO <= 0) {
    // Se pasaron pero no hay efectivo de donde sacar el vuelto.
    saldo.textContent = 'Se entregó ' + pesos(vuelto, true) +
      ' de más, pero no hay efectivo para dar vuelto. Ajustá los montos.';
    saldo.classList.add('falta');
  } else {
    // v5.14.4: una venta en $0 (regalo, muestra) se puede registrar sin pagos.
    saldo.textContent = t.total === 0 ? 'Venta sin cargo: no hace falta cobrar nada' : 'Los pagos cubren el total';
    saldo.classList.add('ok');
    puedeCobrar = true;
  }

  // El vuelto se muestra en su propio recuadro, bien claro.
  const cajaVuelto = document.getElementById('cobroEfectivo');
  cajaVuelto.hidden = (vuelto <= 0);
  document.getElementById('cobroVuelto').textContent = pesos(vuelto, true);

  document.getElementById('btnConfirmarCobro').disabled = !puedeCobrar || t.total < 0 || !estado.carrito.length;

  return { totales: t, pagos, resto, vuelto };
}

async function abrirCobro() {
  if (!estado.turno) {
    avisar('Abrí la caja antes de vender.', true);
    mostrarVista('caja');
    return;
  }
  if (!estado.carrito.length) {
    avisar('No hay nada cargado en la venta.', true);
    return;
  }
  if (estado.abriendoCobro) return;
  // v5.14.2: antes de cobrar, los precios del carrito se traen de nuevo. Si
  // alguno cambio, el total del cobro ya sale con el precio nuevo.
  estado.abriendoCobro = true;
  try { await refrescarPreciosCarrito(); } catch (e) { /* sin conexion: se sigue con lo que hay */ }
  finally { estado.abriendoCobro = false; }
  if (!estado.carrito.length) return;

  const t = totalesCarrito();
  document.getElementById('cobroTotal').textContent = pesos(t.total, true);
  armarOpcionesComprobante();
  document.getElementById('cobroComprobante').value = '';
  quitarVale();

  // Arranca todo en efectivo, que es el caso mas comun del mostrador.
  document.getElementById('pagoEFECTIVO').value = t.total;
  document.getElementById('pagoTARJETA').value = 0;
  document.getElementById('pagoTRANSFERENCIA').value = 0;

  document.getElementById('veloCobro').hidden = false;
  refrescarCobro();
  document.getElementById('pagoEFECTIVO').focus();
  document.getElementById('pagoEFECTIVO').select();
}

/** v5.12.6: un comercio Monotributo solo emite Factura C; uno Responsable
 *  Inscripto, A o B. Las opciones del cobro siguen a Ajustes > Datos del comercio. */
function armarOpcionesComprobante() {
  const sel = document.getElementById('cobroComprobante');
  const mono = (estado.config || {}).condicionIva === 'MONOTRIBUTO';
  const opciones = mono
    ? [['', 'Sin factura'], ['FACTURA_C', 'Factura C']]
    : [['', 'Sin factura'], ['FACTURA_A', 'Factura A (requiere cliente Responsable Inscripto, con CUIT)'], ['FACTURA_B', 'Factura B']];
  sel.innerHTML = opciones.map(([v, t]) => '<option value="' + v + '">' + escapar(t) + '</option>').join('');
  const ayuda = document.getElementById('cobroComprobanteAyuda');
  if (ayuda) {
    ayuda.textContent = mono
      ? 'Sin factura no se emite comprobante fiscal. Con Factura C se arma la vista previa y desde ahí se emite en ARCA ("Facturar con ARCA").'
      : 'Sin factura no se emite comprobante fiscal. Con Factura A o B se arma la vista previa y desde ahí se emite en ARCA ("Facturar con ARCA").';
  }
}

function cerrarCobro() {
  document.getElementById('veloCobro').hidden = true;
}

/* ---------- Cliente (venta o cambio, según contexto) ---------- */

const CONDICION_IVA_ETIQUETA = {
  RESPONSABLE_INSCRIPTO: 'Responsable Inscripto',
  MONOTRIBUTO: 'Monotributo',
  EXENTO: 'Exento',
  CONSUMIDOR_FINAL: 'Consumidor Final'
};

/** CUIT y condición de IVA del cliente, para mostrar de un vistazo si
 *  ya tiene los datos que va a pedir facturarlo con ARCA. Vacío si el
 *  cliente no tiene ninguno de los dos cargados. */
function textoFiscalCliente(c) {
  if (!c) return '';
  const partes = [];
  if (c.cuit) partes.push('CUIT ' + c.cuit);
  if (conArca() && c.condicionIva && CONDICION_IVA_ETIQUETA[c.condicionIva]) {
    partes.push(CONDICION_IVA_ETIQUETA[c.condicionIva]);
  }
  return partes.join(' · ');
}

/** Pinta (o esconde, si no hay nada que mostrar) el dato fiscal al lado
 *  del nombre del cliente elegido, en cualquiera de las 3 pantallas
 *  que usan este mismo widget (venta, cambio, y el modal de cambio). */
function pintarClienteFiscal(id, c) {
  const span = document.getElementById(id);
  const texto = textoFiscalCliente(c);
  span.textContent = texto;
  span.hidden = !texto;
}

function usarGenerico() {
  if (estado.contextoCliente === 'cambio') {
    estado.cambio.cliente = null;
    document.getElementById('cambioClienteNombre').textContent = 'Genérico';
    document.getElementById('mvClienteNombre').textContent = 'Genérico';
    pintarClienteFiscal('cambioClienteFiscal', null);
    pintarClienteFiscal('mvClienteFiscal', null);
  } else {
    estado.clienteVenta = null;
    document.getElementById('ventaClienteNombre').textContent = 'Genérico';
    pintarClienteFiscal('ventaClienteFiscal', null);
    guardarCarrito();
  }
  cerrarClientes();
}

function elegirCliente(c) {
  if (estado.contextoCliente === 'cambio') {
    estado.cambio.cliente = { id: c.id, nombre: c.nombre };
    document.getElementById('cambioClienteNombre').textContent = c.nombre;
    document.getElementById('mvClienteNombre').textContent = c.nombre;
    pintarClienteFiscal('cambioClienteFiscal', c);
    pintarClienteFiscal('mvClienteFiscal', c);
  } else {
    estado.clienteVenta = { id: c.id, nombre: c.nombre };
    document.getElementById('ventaClienteNombre').textContent = c.nombre;
    pintarClienteFiscal('ventaClienteFiscal', c);
    guardarCarrito();
  }
  cerrarClientes();
}

function abrirClientes(contexto) {
  estado.contextoCliente = contexto || 'venta';
  document.getElementById('clBuscar').value = '';
  limpiarFormCliente();
  cargarClientesVenta('');
  document.getElementById('veloClientes').hidden = false;
  document.getElementById('clBuscar').focus();
}

function cerrarClientes() {
  document.getElementById('veloClientes').hidden = true;
}

function limpiarFormCliente() {
  ['clNombre', 'clTelefono', 'clDireccion', 'clEmail', 'clCuit'].forEach(id => {
    document.getElementById(id).value = '';
  });
  document.getElementById('clCondicionIva').value = '';
}

async function cargarClientesVenta(texto) {
  try {
    const lista = await pedir(API + '/clientes' + (texto ? '?q=' + encodeURIComponent(texto) : ''));
    pintarListaClientesVenta(lista);
  } catch (e) { /* no critico */ }
}

function pintarListaClientesVenta(lista) {
  const caja = document.getElementById('listaClientesVenta');
  if (!lista.length) {
    caja.innerHTML = '<div class="vacio-chico">Nadie coincide con esa búsqueda</div>';
    return;
  }
  caja.innerHTML = lista.map(c => `
    <div class="item-catalogo" data-id="${escapar(c.id)}" style="cursor:pointer">
      <span class="nombre">${escapar(c.nombre)}</span>
      <span class="uso">${escapar(c.telefono || '')}</span>
    </div>`).join('');

  caja.querySelectorAll('[data-id]').forEach(fila => {
    fila.addEventListener('click', () => {
      const id = Number(fila.dataset.id);
      const c = lista.find(x => x.id === id);
      if (c) elegirCliente(c);
    });
  });
}

async function guardarClienteNuevo() {
  const nombre = document.getElementById('clNombre').value.trim();
  if (!nombre) {
    avisar('Poné el nombre del cliente.', true);
    document.getElementById('clNombre').focus();
    return;
  }
  const cuerpo = {
    nombre,
    telefono: document.getElementById('clTelefono').value.trim(),
    direccion: document.getElementById('clDireccion').value.trim(),
    email: document.getElementById('clEmail').value.trim(),
    cuit: document.getElementById('clCuit').value.trim(),
    condicionIva: document.getElementById('clCondicionIva').value || null
  };
  try {
    let creado;
    try {
      creado = await pedir(API + '/clientes', {
        method: 'POST', body: JSON.stringify(cuerpo)
      });
    } catch (e) {
      // v5.14.4: hay alguien dado de baja con ese nombre: se ofrece reactivarlo
      // (conserva sus compras y su vale) en vez de crear una ficha nueva.
      const deBaja = e.status === 409 && /^\[CLIENTE_DE_BAJA:(\d+)\]/.exec(String(e.message));
      if (deBaja) {
        const detalle = e.message.replace(deBaja[0], '').trim();
        if (await confirmar(detalle + '\n\nSi es la misma persona, reactivala: vuelve con sus compras y su vale de antes.',
            { titulo: 'Cliente dado de baja', aceptar: 'Reactivar' })) {
          creado = await pedir(API + '/clientes/' + deBaja[1] + '/reactivar', { method: 'POST' });
          elegirCliente(creado);
          avisar('"' + creado.nombre + '" reactivado y elegido.');
          return;
        }
        if (!await confirmar('¿Crear un cliente nuevo con el mismo nombre?',
            { titulo: 'Cliente nuevo', aceptar: 'Crear nuevo' })) {
          return;
        }
        creado = await pedir(API + '/clientes', {
          method: 'POST', body: JSON.stringify({ ...cuerpo, confirmarDuplicado: true })
        });
      // Ya hay alguien con ese nombre: se avisa y, si quien carga acepta, se crea igual.
      } else if (e.status === 409 && String(e.message).startsWith('[CLIENTE_DUPLICADO]')) {
        const detalle = e.message.replace('[CLIENTE_DUPLICADO]', '').trim();
        if (!await confirmar(detalle + '\n\nSi es la misma persona, buscala en la lista en vez de crearla de nuevo. ¿Crear otro cliente con el mismo nombre?',
            { titulo: 'Ya existe un cliente así', aceptar: 'Crear igual' })) {
          return;
        }
        creado = await pedir(API + '/clientes', {
          method: 'POST', body: JSON.stringify({ ...cuerpo, confirmarDuplicado: true })
        });
      } else {
        throw e;
      }
    }
    elegirCliente(creado);
    avisar('"' + creado.nombre + '" guardado y elegido.');
  } catch (e) {
    avisar(e.message, true, 5000);
  }
}

/* =============================================================
   Cambios y devoluciones
   ============================================================= */

function iniciarCambios() {
  // v5.14.4: el botón "Buscar" busca por N° de venta si hay uno escrito (es lo que
  // hace cualquiera); si no, repite la búsqueda por producto en el mes elegido.
  document.getElementById('btnBuscarVentaCambio').addEventListener('click', () => {
    if (document.getElementById('cambioVentaNumero').value.trim()) buscarVentaCambio(true);
    else if (ultimoArticuloBuscadoCambio) buscarVentasPorProducto(ultimoArticuloBuscadoCambio);
    else avisar('Escribí el N° de venta o buscá por el producto que trae.', true);
  });
  document.getElementById('cambioVentaNumero').addEventListener('keydown', ev => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      buscarVentaCambio(true);
    }
  });

  // El N° de venta busca automático apenas se termina de escribir, sin
  // que haga falta apretar ningún botón.
  let temporizadorNumeroCambio = null;
  document.getElementById('cambioVentaNumero').addEventListener('input', () => {
    clearTimeout(temporizadorNumeroCambio);
    temporizadorNumeroCambio = setTimeout(buscarVentaCambio, 350);
  });
  document.getElementById('cambioVentaNumero').addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { clearTimeout(temporizadorNumeroCambio); buscarVentaCambio(); }
  });
  iniciarBuscadorProductoCambio();
  document.getElementById('btnCerrarVentaDetalle').addEventListener('click', cerrarDetalleVenta);
  document.getElementById('btnCerrarVentaDetalle2').addEventListener('click', cerrarDetalleVenta);
  document.getElementById('btnVerComprobanteDesdeDetalle').addEventListener('click', () => {
    const v = ventaDetalleActual;
    if (!v) return;
    // El ticket tiene que quedar arriba de todo: se cierra el detalle primero.
    cerrarDetalleVenta();
    mostrarTicket(v);
  });

  document.getElementById('btnVerNotaCreditoDesdeDetalle').addEventListener('click', () => {
    const v = ventaDetalleActual;
    if (!v) return;
    cerrarDetalleVenta();
    mostrarNotaCredito(v);
  });

  document.getElementById('btnIrACambioDesdeDetalle').addEventListener('click', () => {
    const v = ventaDetalleActual;
    cerrarDetalleVenta();
    if (!v) return;
    mostrarVista('cambios');
    cargarVentaEnCambio(v);
  });
  document.getElementById('veloVentaDetalle').addEventListener('click', ev => {
    if (ev.target.id === 'veloVentaDetalle') cerrarDetalleVenta();
  });
  document.getElementById('btnConfirmarDevolucionModal').addEventListener('click', () => confirmarResolucion('mv'));
  document.getElementById('btnCambiarClienteModal').addEventListener('click', () => abrirClientes('cambio'));
  ['mvReintegro', 'mvAVale'].forEach(id => {
    document.getElementById(id).addEventListener('input', validarResolucionModal);
  });
  document.getElementById('mvMotivo').addEventListener('input', () => {
    aplicarGatingMotivo('mv');
    aplicarDefaultReponeStock('mv');
    validarResolucionModal();
  });
  document.querySelectorAll('#mvTipoSelector [data-tipo]').forEach(b => {
    b.addEventListener('click', () => seleccionarTipoCambio(b.dataset.tipo));
  });
  iniciarBuscadorCambio('mvBuscarNuevo', 'mvSugerenciasNuevo', a => agregarItemCambio(a, true));

  document.getElementById('btnRefrescarVales').addEventListener('click', cargarValesActivos);
  let temporizadorValesTab = null;
  document.getElementById('valesActivosBuscar').addEventListener('input', ev => {
    clearTimeout(temporizadorValesTab);
    temporizadorValesTab = setTimeout(
      () => pintarTablaValesActivos(filtrarVales(ev.target.value)), 150);
  });

  document.querySelectorAll('#tipoCambioSelector [data-tipo]').forEach(b => {
    b.addEventListener('click', () => seleccionarTipoCambio(b.dataset.tipo));
  });

  document.getElementById('btnCambiarClienteCambio').addEventListener('click', () => abrirClientes('cambio'));

  iniciarBuscadorCambio('cambioBuscarDevuelto', 'cambioSugerenciasDevuelto', a => agregarItemCambio(a, false));
  iniciarBuscadorCambio('cambioBuscarNuevo', 'cambioSugerenciasNuevo', a => agregarItemCambio(a, true));

  ['cambioReintegro', 'cambioAVale'].forEach(id => {
    document.getElementById(id).addEventListener('input', actualizarResumenCambio);
  });
  document.getElementById('cambioMotivo').addEventListener('input', () => {
    aplicarGatingMotivo('cambio');
    aplicarDefaultReponeStock('cambio');
    actualizarResumenCambio();
  });

  document.getElementById('btnConfirmarCambio').addEventListener('click', () => confirmarResolucion('cambio'));

  pintarCambioDevueltos();
  pintarCambioNuevos();
  aplicarGatingMotivo('cambio');
  actualizarVisibilidadFormularioCambio();
  actualizarResumenCambio();
}

async function buscarVentaCambio(aPedido = false) {
  const numero = document.getElementById('cambioVentaNumero').value.trim();
  const info = document.getElementById('cambioVentaInfo');
  info.classList.remove('pista-error');
  if (!numero) { info.textContent = ''; return; }

  try {
    const v = await pedir(API + '/ventas/numero/' + numero);
    cargarVentaEnCambio(v);
  } catch (e) {
    estado.cambio.ventaOrigenId = null;
    estado.cambio.ventaPagadaConVale = false;
    estado.cambio.ventaFacturada = false;
    actualizarVisibilidadFormularioCambio();
    info.textContent = 'No se encontró la venta #' + numero + '.';
    info.classList.add('pista-error');
    if (aPedido) avisar('No se encontró la venta #' + numero + '.', true);
  }
}

/** La venta cuyo detalle está abierto en el modal ahora mismo, y qué
 *  renglones de ella (por índice) están marcados para devolver. */
let ticketActual = null;
let ventaDetalleActual = null;
let ventaDetalleSeleccion = new Map();
/** true cuando el modal se abrió solo para consultar (desde "Ventas del
 *  turno" en Caja): no se puede marcar nada para devolver ni confirmar,
 *  es una lectura de la venta tal cual quedó. */
let ventaDetalleSoloLectura = false;

/** Deja una venta ya encontrada (por número o eligiéndola de una búsqueda por
 *  producto) como "venta de origen", y abre su detalle para resolver la
 *  devolución ahí mismo, en una sola ventana. */
function cargarVentaEnCambio(v) {
  // Una venta anulada no admite devolucion ni cambio (el servidor la
  // rechaza igual): mostrarla en modo solo consulta, aclarando que
  // existio pero fue anulada, en vez de abrir el formulario como si
  // se pudiera operar sobre ella.
  if (v.estado === 'ANULADA') {
    document.getElementById('cambioResultadosVentasMarco').hidden = true;
    abrirDetalleVenta(v, true);
    avisar('La venta #' + v.numero + ' está anulada: no se le puede cargar una devolución ni un cambio.', true);
    return;
  }

  estado.cambio.ventaOrigenId = v.id;
  // v5.12.6: lo pagado con vale vuelve al mismo vale (el servidor lo sabe solo).
  estado.cambio.ventaPagadaConVale = (v.pagos || []).some(p => p.medio === 'VALE');
  estado.cambio.ventaFacturada = !!v.cae && !v.ncCae;
  estado.cambio.devueltos = [];
  document.getElementById('cambioVentaNumero').value = v.numero;
  document.getElementById('cambioVentaInfo').textContent =
    'Venta #' + v.numero + ' cargada como origen.';

  seleccionarTipoCambio('DEVOLUCION');
  if (v.clienteId) {
    elegirClienteEnCambio({ id: v.clienteId, nombre: v.clienteNombre });
  } else {
    estado.cambio.cliente = null;
    document.getElementById('cambioClienteNombre').textContent = 'Genérico';
    document.getElementById('mvClienteNombre').textContent = 'Genérico';
    pintarClienteFiscal('cambioClienteFiscal', null);
    pintarClienteFiscal('mvClienteFiscal', null);
  }

  document.getElementById('cambioResultadosVentasMarco').hidden = true;
  abrirDetalleVenta(v);
}

/** Modal "Editar Venta": productos y pagos de una venta ya cerrada.
 *  Tocar "Devolver" en un renglón lo marca, y ahí mismo aparece cómo
 *  resolver la diferencia (reintegro / vale) sin salir de la ventana.
 *  Con soloLectura=true (por ejemplo, al abrirla desde "Ventas del
 *  turno" en Caja solo para consultarla) no se puede marcar nada: es
 *  una lectura de cómo quedó la venta, no el inicio de una devolución. */
function abrirDetalleVenta(v, soloLectura) {
  ventaDetalleActual = v;
  ventaDetalleSeleccion = new Map();
  ventaDetalleSoloLectura = !!soloLectura;

  document.getElementById('ventaDetalleTitulo').textContent = 'Venta #' + v.numero;
  document.getElementById('ventaDetalleSub').textContent =
    fechaHora(v.fechaHora) + ' · ' + (v.clienteNombre || 'Genérico')
    + ' · Total ' + pesos(v.total, true)
    + (v.estado === 'ANULADA' ? ' · ANULADA' : '')
    + (ventaDetalleSoloLectura ? ' · solo consulta' : '');
  document.getElementById('btnConfirmarDevolucionModal').hidden = ventaDetalleSoloLectura;

  // Desde "Ventas del turno" en Caja no se puede iniciar nada acá (es
  // solo lectura), pero para no dejar a nadie frente a un cartel de
  // "Devolución/Cambio" sin ningún botón para seguir, se ofrece un
  // atajo directo a la pantalla real donde sí se puede operar. No tiene
  // sentido para una venta ya anulada (esa no admite devolución/cambio).
  const btnIrACambio = document.getElementById('btnIrACambioDesdeDetalle');
  if (btnIrACambio) {
    btnIrACambio.hidden = !(ventaDetalleSoloLectura && v.estado !== 'ANULADA');
  }

  const btnComprobante = document.getElementById('btnVerComprobanteDesdeDetalle');
  if (btnComprobante) {
    btnComprobante.hidden = v.estado === 'ANULADA' && !v.cae;
    btnComprobante.textContent = v.cae ? 'Ver factura' : (conArca() ? 'Comprobante / Facturar con ARCA' : 'Ver comprobante');
  }
  const btnNc = document.getElementById('btnVerNotaCreditoDesdeDetalle');
  if (btnNc) {
    btnNc.hidden = !v.ncCae;
  }

  const avisoAnulacion = document.getElementById('ventaDetalleMotivoAnulacion');
  if (v.estado === 'ANULADA') {
    avisoAnulacion.hidden = false;
    avisoAnulacion.textContent = 'Anulada el ' + fechaHora(v.fechaAnulacion)
      + (v.usuarioAnulo ? ' por ' + v.usuarioAnulo : '') + '. Motivo: '
      + (v.motivoAnulacion || 'sin motivo indicado') + '.';
  } else {
    avisoAnulacion.hidden = true;
  }

  const cuerpoPagos = document.getElementById('tablaVentaDetallePagos');
  cuerpoPagos.innerHTML = (v.pagos && v.pagos.length)
    ? v.pagos.map(p => `
      <tr>
        <td>${escapar(p.medioEtiqueta || p.medio)}${p.valeNumero ? ' (vale #' + p.valeNumero + ')' : ''}</td>
        <td class="num">${pesos(p.monto, true)}</td>
      </tr>`).join('')
    : (Number(v.total) === 0
      ? '<tr><td colspan="2">Sin cargo ($ 0): no lleva pagos.</td></tr>'
      : '<tr><td colspan="2">Sin pagos registrados.</td></tr>');

  document.getElementById('mvMotivo').value = '';
  document.getElementById('mvReintegro').value = 0;
  document.getElementById('mvAVale').value = 0;
  document.getElementById('mvMedioReintegro').value = 'EFECTIVO';
  document.getElementById('mvBuscarNuevo').value = '';
  document.getElementById('mvSugerenciasNuevo').hidden = true;

  pintarProductosVentaDetalle();
  actualizarResumenModalDevolucion();
  // En modo solo lectura el bloque de "Qué querés hacer / Motivo /
  // Resolución" tiene que quedar afuera pase lo que pase: sin esto,
  // si habia quedado algo marcado en estado.cambio.devueltos de OTRA
  // venta (un cambio a medio hacer que nunca se confirmo ni se vacio),
  // actualizarResumenModalDevolucion() lo mostraba igual acá, con
  // numeros que ni siquiera correspondian a esta venta.
  if (ventaDetalleSoloLectura) {
    document.getElementById('mvResolucion').hidden = true;
  }
  document.getElementById('veloVentaDetalle').hidden = false;
}

/**
 * Renglones al pie del detalle de una venta: si se hizo un descuento al cobrar,
 * se muestran el subtotal de los productos, el descuento y el total cobrado, para
 * que la suma de arriba cierre con el total.
 */
/** Un servicio (sin stock) no tiene nada que reponer: no se ofrece la casilla. */
function controlaStockDetalle(d) {
  return d.controlaStock === undefined || d.controlaStock === null ? true : !!d.controlaStock;
}

function resumenDescuentoVenta(v) {
  const desc = Number(v.descuento || 0);
  if (!(desc > 0)) return '';
  return `
      <tr class="fila-resumen">
        <td class="col-descripcion" colspan="3" style="text-align:right">Subtotal</td>
        <td class="num">${pesos(v.subtotal, true)}</td><td></td>
      </tr>
      <tr class="fila-resumen">
        <td class="col-descripcion" colspan="3" style="text-align:right">Descuento</td>
        <td class="num">- ${pesos(desc, true)}</td><td></td>
      </tr>
      <tr class="fila-resumen">
        <td class="col-descripcion" colspan="3" style="text-align:right"><strong>Total cobrado</strong></td>
        <td class="num"><strong>${pesos(v.total, true)}</strong></td><td></td>
      </tr>`;
}

function pintarProductosVentaDetalle() {
  const v = ventaDetalleActual;
  const cuerpo = document.getElementById('tablaVentaDetalleProductos');
  if (!v || !v.detalles || !v.detalles.length) {
    cuerpo.innerHTML = '<tr><td colspan="5">Sin renglones cargados.</td></tr>';
    return;
  }

  cuerpo.innerHTML = v.detalles.map((d, idx) => {
    const marcado = ventaDetalleSeleccion.has(idx);
    const entrada = marcado ? ventaDetalleSeleccion.get(idx) : null;
    // Si se devuelve menos que lo comprado (devolución parcial de un
    // renglón con cantidad > 1), no tachamos el renglón entero: seguiria
    // habiendo unidades que la clienta se lleva.
    const parcial = marcado && Number(entrada.cantidad) < Number(d.cantidad);
    const estiloFila = marcado ? (parcial ? ' style="opacity:.85"' : ' style="opacity:.5;text-decoration:line-through"') : '';
    const accion = ventaDetalleSoloLectura
      ? ''
      : `<button class="btn btn-sutil" data-toggle="${idx}">${marcado ? 'Deshacer' : 'Devolver'}</button>`;
    // Casilla "Reponer al stock": si el producto vuelve en condiciones de venderse se tilda
    // y suma al inventario; si viene fallado o vencido se deja destildada y no se repone.
    // Arranca segun el motivo (falla/vencido = destildada) y se puede cambiar a mano.
    const casillaRepone = marcado && !ventaDetalleSoloLectura && controlaStockDetalle(d)
      ? `<label class="ayuda" style="display:block;margin-top:6px;white-space:nowrap;text-decoration:none">
           <input type="checkbox" data-mv-repone="${idx}" ${entrada.reponeStock ? 'checked' : ''}>
           Reponer al stock</label>`
      : '';
    // Tope real: lo que queda sin devolver de esta línea, no el total
    // original (si ya se devolvió parte en otra visita, no tiene sentido
    // ofrecer de nuevo la cantidad completa).
    const disponibleUi = Number(d.cantidad) - Number(d.cantidadDevuelta || 0);
    const celdaCantidad = marcado && !ventaDetalleSoloLectura && Number(d.cantidad) > 1
      ? `<input type="number" class="celda-input chica" min="0.001" max="${disponibleUi}" step="0.001"
                value="${escapar(entrada.cantidad)}" data-cant-devolver="${idx}"
                title="Cuántas de ${disponibleUi} disponibles querés devolver">`
      : escapar(d.cantidad);
    // Historial de devoluciones previas de esta misma línea (de otras
    // visitas): solo informativo, la validación real la hace el server.
    const historial = (d.devoluciones && d.devoluciones.length)
      ? '<br><span class="ayuda">Ya devuelto: ' + d.devoluciones.map(x =>
          escapar(String(x.cantidad)) + ' el ' + fechaCorta(x.fechaHora)).join(', ') + '</span>'
      : '';
    return `
      <tr${estiloFila}>
        <td class="col-descripcion">${escapar(d.descripcion)}${historial}</td>
        <td class="centro">${celdaCantidad}</td>
        <td class="num">${pesos(d.precioUnitario, true)}</td>
        <td class="num">${pesos(d.subtotal, true)}</td>
        <td>${accion}${casillaRepone}</td>
      </tr>`;
  }).join('') + resumenDescuentoVenta(v);

  cuerpo.querySelectorAll('[data-mv-repone]').forEach(chk => {
    chk.addEventListener('change', () => {
      const entrada = ventaDetalleSeleccion.get(Number(chk.dataset.mvRepone));
      if (!entrada) return;
      entrada.reponeStock = chk.checked;
      // La persona lo decidio a mano: el motivo ya no le pisa la eleccion.
      entrada.reponeStockManual = true;
      pintarCambioDevueltos();
    });
  });

  cuerpo.querySelectorAll('[data-toggle]').forEach(b => {
    b.addEventListener('click', () => toggleLineaVentaDetalle(Number(b.dataset.toggle)));
  });

  // Devolución parcial: cuántas de las N unidades de ese renglón se
  // devuelven en realidad (por defecto, todas — se puede achicar).
  cuerpo.querySelectorAll('[data-cant-devolver]').forEach(inp => {
    inp.addEventListener('change', () => {
      const idx = Number(inp.dataset.cantDevolver);
      const entrada = ventaDetalleSeleccion.get(idx);
      if (!entrada) return;
      const d = v.detalles[idx];
      const max = Number(d.cantidad) - Number(d.cantidadDevuelta || 0);
      let n = Number(inp.value);
      if (!(n > 0) || n > max) n = max;
      entrada.cantidad = n;
      pintarProductosVentaDetalle();
      actualizarResumenModalDevolucion();
      pintarCambioDevueltos();
      actualizarResumenCambio();
    });
  });
}

/** Marca o desmarca un renglón de la venta abierta para devolver. */
function toggleLineaVentaDetalle(idx) {
  const v = ventaDetalleActual;
  if (ventaDetalleSeleccion.has(idx)) {
    const entrada = ventaDetalleSeleccion.get(idx);
    const pos = estado.cambio.devueltos.indexOf(entrada);
    if (pos >= 0) estado.cambio.devueltos.splice(pos, 1);
    ventaDetalleSeleccion.delete(idx);
  } else {
    const d = v.detalles[idx];
    // Si ya se devolvió parte de esta línea en otra visita, no
    // proponemos por defecto la cantidad ORIGINAL completa (el servidor
    // la rechazaría): arrancamos en lo que en realidad queda disponible.
    const disponible = Number(d.cantidad) - Number(d.cantidadDevuelta || 0);
    const entrada = {
      articuloId: d.articuloId,
      descripcion: d.descripcion,
      cantidad: disponible > 0 ? disponible : Number(d.cantidad),
      // Lo que realmente pagó el cliente por unidad (ya con el descuento
      // de la venta prorrateado): lo calcula el servidor.
      precioUnitario: Number(d.valorUnitarioNeto != null ? d.valorUnitarioNeto : d.precioUnitario),
      // Destildado por defecto si el motivo ya es falla/vencido; si el
      // motivo se escribe después, aplicarDefaultReponeStock() lo ajusta.
      reponeStock: !esFallaMotivo('mv'),
      reponeStockManual: false,
      // Con esto el servidor identifica el renglón exacto y lo quita de
      // la venta original al confirmar (no solo registra la devolución).
      ventaDetalleId: d.id
    };
    estado.cambio.devueltos.push(entrada);
    ventaDetalleSeleccion.set(idx, entrada);
  }
  pintarProductosVentaDetalle();
  actualizarResumenModalDevolucion();
  // La tabla "Lo que trae" de la pantalla de atrás queda al día por si se
  // sigue el flujo manual en vez de confirmar acá mismo.
  pintarCambioDevueltos();
  actualizarResumenCambio();
}

/** El motivo es un campo de texto libre con sugerencias (datalist), no
 *  un select cerrado: se puede elegir una opción o escribir cualquier
 *  otra cosa. Por eso la comparación es por texto, sin importar
 *  mayúsculas/espacios — así "falla del producto" y "Falla del Producto "
 *  cuentan igual. El backend hace la misma comparación por su cuenta. */
const MOTIVOS_FALLA_TEXTO = ['falla del producto', 'producto vencido'];

function esFallaMotivo(pref) {
  const campo = document.getElementById(pref + 'Motivo');
  const val = (campo && campo.value || '').trim().toLowerCase();
  return MOTIVOS_FALLA_TEXTO.includes(val);
}

/**
 * "Repone stock" arranca destildado cuando el motivo es falla o
 * vencido: lo que se devuelve por eso no vuelve a estar en condiciones
 * de venderse, así que lo natural es que NO vuelva al inventario salvo
 * que alguien lo tilde a mano.
 *
 * En el modal "Editar Venta" primero se marca qué renglón se devuelve
 * y recién después se escribe el motivo (al revés que en el flujo
 * manual, donde el motivo va antes) — por eso este default se vuelve a
 * aplicar cada vez que cambia el motivo, no solo al agregar el
 * renglón. Nunca pisa lo que la persona ya tildó o destildó a mano
 * (ver el listener de data-repone en pintarTablaCambio).
 */
function aplicarDefaultReponeStock(pref) {
  const reponeDefault = !esFallaMotivo(pref);
  estado.cambio.devueltos.forEach(it => {
    if (!it.reponeStockManual) it.reponeStock = reponeDefault;
  });
  pintarCambioDevueltos();
  // Si el cuadro de la venta esta abierto, la casilla "Reponer al stock" de cada renglon se actualiza tambien.
  const velo = document.getElementById('veloVentaDetalle');
  if (velo && !velo.hidden && ventaDetalleActual) pintarProductosVentaDetalle();
}

function aplicarGatingMotivo(pref) {
  const campoReintegro = document.getElementById(pref + 'Reintegro');
  const campoMedio = document.getElementById(pref + 'MedioReintegro');
  const campoAVale = document.getElementById(pref + 'AVale');
  const devuelto = totalLista(estado.cambio.devueltos);
  const falla = esFallaMotivo(pref);

  campoReintegro.disabled = !falla;
  campoMedio.disabled = !falla;
  if (!falla) {
    campoReintegro.value = 0;
    campoAVale.value = devuelto;
  }
  [campoReintegro, campoMedio].forEach(c => {
    const contenedor = c.closest('.campo');
    if (contenedor) contenedor.style.opacity = falla ? '' : '.5';
  });

  const aviso = document.getElementById(pref + 'MotivoAviso');
  if (aviso) {
    const motivoVacio = !document.getElementById(pref + 'Motivo').value;
    aviso.textContent = motivoVacio
      ? ''
      : (falla
        ? 'Con este motivo se puede repartir entre reintegro y vale.'
        : 'Con este motivo, todo lo devuelto va a vale (no hay reintegro en plata).');
  }
}

function actualizarResumenModalDevolucion() {
  const devuelto = totalLista(estado.cambio.devueltos);
  document.getElementById('mvResolucion').hidden = devuelto <= 0;
  aplicarGatingMotivo('mv');
  validarResolucionModal();
}

function validarResolucionModal() {
  const aviso = document.getElementById('mvAviso');
  // Este chequeo (reintegro + vale = devuelto) solo aplica a Devolución.
  // Para Cambio, la "Resolución" es la diferencia (bloqueResolCambio),
  // que no tiene este aviso.
  if (estado.cambio.tipo !== 'DEVOLUCION') {
    aviso.textContent = '';
    return;
  }
  const devuelto = totalLista(estado.cambio.devueltos);
  const reintegro = Number(document.getElementById('mvReintegro').value) || 0;
  const aVale = Number(document.getElementById('mvAVale').value) || 0;
  const ok = r2(reintegro + aVale) === devuelto;
  aviso.textContent =
    (ok || devuelto === 0) ? '' : 'El reintegro más el vale tienen que sumar ' + pesos(devuelto, true) + '.';
}

/** Confirma la devolución sin salir del modal: arma el mismo pedido que
 *  el formulario de abajo, pero con los datos marcados acá. */
/** Confirma una devolución o un cambio. Un solo motor para las dos
 *  puertas de entrada: la ventana "Venta #..." (pref 'mv', cuando hay
 *  una venta de origen conocida) y el formulario de abajo (pref
 *  'cambio', para cuando no hay venta de origen o -por las dudas- ese
 *  formulario queda visible). Lee los campos con ese prefijo, así cada
 *  puerta usa sus propios inputs sin pisarse. */
async function confirmarResolucion(pref) {
  const c = estado.cambio;
  const devuelto = totalLista(c.devueltos);
  if (devuelto <= 0) {
    avisar('Marcá al menos un producto para devolver.', true);
    return;
  }
  if (c.tipo === 'CAMBIO' && !c.nuevos.length) {
    avisar('Un cambio necesita al menos un artículo nuevo.', true);
    return;
  }

  const motivo = document.getElementById(pref + 'Motivo').value.trim();
  if (!motivo) {
    avisar('Elegí o escribí el motivo.', true);
    return;
  }

  const montoNuevo = c.tipo === 'CAMBIO' ? totalLista(c.nuevos) : 0;
  const diferencia = r2(montoNuevo - devuelto);

  const items = c.devueltos.map(it => ({
    articuloId: it.articuloId,
    cantidad: it.cantidad,
    reponeStock: it.reponeStock,
    esNuevo: false,
    ventaDetalleId: it.ventaDetalleId || null
  })).concat(c.nuevos.map(it => ({
    articuloId: it.articuloId,
    cantidad: it.cantidad,
    esNuevo: true
  })));

  const cuerpo = {
    tipo: c.tipo,
    ventaOrigenId: c.ventaOrigenId,
    clienteId: c.cliente ? c.cliente.id : null,
    motivo,
    items
  };

  if (c.tipo === 'DEVOLUCION') {
    const reintegro = Number(document.getElementById(pref + 'Reintegro').value) || 0;
    const aVale = Number(document.getElementById(pref + 'AVale').value) || 0;
    if (r2(reintegro + aVale) !== devuelto) {
      avisar('El reintegro más el vale tienen que sumar ' + pesos(devuelto, true) + '.', true);
      return;
    }
    if (reintegro > 0 && !esFallaMotivo(pref)) {
      avisar('Con ese motivo solo se puede generar vale, no reintegro en plata.', true);
      return;
    }
    if (aVale > 0 && !c.cliente && !c.ventaPagadaConVale) {
      avisar('Para generar un vale hace falta elegir un cliente: así queda guardado a nombre de quien lo puede usar. Tocá "Cambiar cliente" arriba.', true, 6000);
      return;
    }
    cuerpo.montoReintegro = reintegro;
    cuerpo.montoVale = aVale;
    if (reintegro > 0) cuerpo.medioReintegro = document.getElementById(pref + 'MedioReintegro').value;
  } else if (diferencia > 0) {
    cuerpo.medioCobroDiferencia = document.getElementById(pref + 'MedioCobroDif').value;
  } else if (diferencia < 0 && !c.cliente) {
    avisar('Le queda plata a favor: elegí un cliente para que el vale quede guardado a su nombre. Tocá "Cambiar cliente" arriba.', true, 6000);
    return;
  }

  // v5.12.6: una devolucion o un cambio no hace nota de credito en ARCA. Se avisa
  // antes, para que nadie crea que la factura quedo corregida.
  if (c.ventaFacturada && !await confirmar('Esta venta tiene factura de ARCA. '
      + (c.tipo === 'CAMBIO' ? 'El cambio' : 'La devolución')
      + ' no genera nota de crédito automática: si corresponde, hay que hacerla aparte.\n\n¿Seguimos?')) {
    return;
  }

  try {
    // v5.12.6: en un cambio, si no alcanza el stock de lo que se lleva, se pregunta igual que en una venta.
    // v5.14.4: y si el reintegro en efectivo deja el cajón en negativo, también se pregunta.
    const r = await pedirConfirmando(API + '/devoluciones', 'POST', cuerpo);
    if (r === CANCELADO) return;
    let msg = (c.tipo === 'CAMBIO' ? 'Cambio' : 'Devolución') + ' #' + r.numero + ' registrada.';
    if (r.valeNumero) msg += ' Vale #' + r.valeNumero + ' generado.';
    avisar(msg);
    cerrarDetalleVenta();
    limpiarCambio();

    // Si esto movió efectivo/digital del turno (reintegro en plata), Caja
    // quedaba con los números viejos hasta la próxima navegación o el
    // cierre de turno. Mismo criterio que ya usa guardarMovimiento().
    if (document.getElementById('vista-caja').hidden) {
      await cargarTurno();
    } else {
      await cargarCaja();
    }
  } catch (e) {
    avisar(e.message, true, 6000);
  }
}

function cerrarDetalleVenta() {
  document.getElementById('veloVentaDetalle').hidden = true;
  ventaDetalleActual = null;
  ventaDetalleSeleccion = new Map();
}

/** Buscar en qué ventas apareció un producto, cuando no se tiene el N° de venta a mano. */
function iniciarBuscadorProductoCambio() {
  const input = document.getElementById('cambioBuscarProducto');
  const caja = document.getElementById('cambioSugerenciasProducto');
  const lupa = input.closest('.buscador').querySelector('.lupa');
  let temporizador = null;

  // Tocar la lupa (o la caja de texto) sin haber escrito nada trae de
  // una las ventas más recientes, para no obligar a saber el producto o
  // el número de memoria. Si ya hay texto cargado, no hace nada: la
  // búsqueda por texto ya está andando sola.
  const mostrarRecientesSiVacio = () => {
    if (!input.value.trim()) mostrarVentasRecientesCambio();
  };
  lupa.style.cursor = 'pointer';
  lupa.addEventListener('click', mostrarRecientesSiVacio);
  input.addEventListener('focus', mostrarRecientesSiVacio);

  input.addEventListener('input', () => {
    clearTimeout(temporizador);
    const texto = input.value.trim();
    if (!texto) { caja.hidden = true; return; }
    temporizador = setTimeout(async () => {
      try {
        const lista = await pedir(API + '/articulos?q=' + encodeURIComponent(texto));
        if (!lista.length) { caja.hidden = true; return; }
        caja.innerHTML = lista.slice(0, 8).map((a, idx) => `
          <div class="sugerencia" data-sug="${idx}">
            <div class="izq">
              <div class="nombre">${escapar(a.descripcion)}</div>
              <div class="meta">${escapar(a.marcaNombre || 'sin marca')}</div>
            </div>
            <div class="precio num">${pesos(a.precioVenta, true)}</div>
          </div>`).join('');
        caja.hidden = false;
        caja.querySelectorAll('[data-sug]').forEach(el => {
          el.addEventListener('click', () => {
            // No se toca el mes: si ya lo eligió antes de buscar el
            // producto, la búsqueda usa ese mes desde el vamos.
            buscarVentasPorProducto(lista[Number(el.dataset.sug)]);
            input.value = '';
            caja.hidden = true;
          });
        });
      } catch (e) { /* no critico */ }
    }, 200);
  });

  document.addEventListener('click', ev => {
    if (!caja.contains(ev.target) && ev.target !== input) caja.hidden = true;
  });

  // Cambiar el mes vuelve a buscar el mismo producto, para el caso de un
  // local con muchas ventas donde las últimas 30 se quedan cortas.
  document.getElementById('cambioMesArticulo').addEventListener('change', () => {
    if (ultimoArticuloBuscadoCambio) buscarVentasPorProducto(ultimoArticuloBuscadoCambio);
  });
}

/** El último artículo buscado por "1. Venta de origen", para poder
 *  repetir la búsqueda cuando se cambia el filtro de mes. */
let ultimoArticuloBuscadoCambio = null;

/** Pinta la tabla de resultados de "1. Venta de origen" (compartida entre
 *  la búsqueda por producto, por mes, y el listado de recientes) y
 *  engancha el click de cada fila/botón para elegir esa venta. */
function pintarTablaResultadosVentasCambio(lista) {
  const marco = document.getElementById('cambioResultadosVentasMarco');
  const cuerpo = document.getElementById('tablaCambioResultadosVentas');
  cuerpo.innerHTML = lista.map((v, idx) => `
    <tr class="clickeable" data-venta="${idx}">
      <td class="num">${escapar(v.numero)}</td>
      <td>${fechaHora(v.fechaHora)}</td>
      <td>${escapar(v.clienteNombre || 'Genérico')}</td>
      <td>${v.estado === 'ANULADA' ? 'Anulada' : 'Cerrada'}</td>
      <td class="num">${pesos(v.total, true)}</td>
      <td><button class="btn btn-sutil" data-elegir="${idx}">Elegir</button></td>
    </tr>`).join('');
  marco.hidden = false;

  const elegir = idx => cargarVentaEnCambio(lista[idx]);
  cuerpo.querySelectorAll('[data-elegir]').forEach(b => {
    b.addEventListener('click', ev => { ev.stopPropagation(); elegir(Number(b.dataset.elegir)); });
  });
  cuerpo.querySelectorAll('[data-venta]').forEach(tr => {
    tr.addEventListener('click', () => elegir(Number(tr.dataset.venta)));
  });
}

/** Al tocar la lupa o la caja de "buscar por producto" sin texto cargado:
 *  mostrar de una las ventas más recientes, para no obligar a escribir
 *  el número o el nombre del producto si la venta buscada es reciente. */
async function mostrarVentasRecientesCambio() {
  ultimoArticuloBuscadoCambio = null;
  const aviso = document.getElementById('cambioMesArticuloAviso');
  try {
    const lista = await pedir(API + '/ventas');
    if (!lista.length) return;
    pintarTablaResultadosVentasCambio(lista);
    aviso.hidden = false;
    aviso.textContent = 'Mostrando las ventas más recientes. Buscá por producto o por número para filtrar.';
  } catch (e) { /* no critico */ }
}

async function buscarVentasPorProducto(articulo) {
  ultimoArticuloBuscadoCambio = articulo;
  const marco = document.getElementById('cambioResultadosVentasMarco');
  const aviso = document.getElementById('cambioMesArticuloAviso');
  const mes = document.getElementById('cambioMesArticulo').value; // "" o "YYYY-MM"

  try {
    const url = API + '/ventas/por-articulo/' + articulo.id + (mes ? '?mes=' + mes : '');
    const lista = await pedir(url);

    if (!lista.length) {
      avisar('"' + articulo.descripcion + '" no aparece en ' + (mes ? 'ese mes.' : 'ninguna venta reciente.'), true);
      marco.hidden = true;
      aviso.hidden = true;
      return;
    }
    pintarTablaResultadosVentasCambio(lista);

    // Sin mes elegido, el servidor solo manda las últimas 30: si se llega
    // justo a ese número puede ser que haya más para atrás sin mostrar.
    if (!mes && lista.length >= 30) {
      aviso.hidden = false;
      aviso.textContent = 'Se muestran las últimas 30 ventas con este producto. ' +
        'Si no encontrás la que buscás, elegí un mes arriba para buscar más atrás.';
    } else if (mes) {
      aviso.hidden = false;
      aviso.textContent = 'Mostrando ventas de ' + mesLegible(mes) + '.';
    } else {
      aviso.hidden = true;
    }
  } catch (e) {
    avisar(e.message, true, 5000);
  }
}

function mesLegible(mes) {
  // mes viene como "YYYY-MM" del input type=month.
  const [anio, m] = mes.split('-').map(Number);
  const nombres = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  return nombres[m - 1] + ' de ' + anio;
}

function elegirClienteEnCambio(c) {
  estado.cambio.cliente = { id: c.id, nombre: c.nombre };
  document.getElementById('cambioClienteNombre').textContent = c.nombre;
  document.getElementById('mvClienteNombre').textContent = c.nombre;
  // Esto se llama al reabrir una venta vieja, que solo trae id y nombre
  // del cliente (no cuit/condicionIva), asi que no hay dato fiscal para
  // mostrar aca. Se esconde para no dejar pegado el de una eleccion previa.
  pintarClienteFiscal('cambioClienteFiscal', null);
  pintarClienteFiscal('mvClienteFiscal', null);
}

/** Prende/apaga los bloques que dependen de si es Devolución o Cambio.
 *  Actualiza tanto el formulario de abajo (prefijo "" / ids clásicos)
 *  como la ventana "Venta #..." (prefijo "mv"), porque estado.cambio.tipo
 *  es un solo estado compartido entre las dos puertas de entrada. */
function seleccionarTipoCambio(tipo) {
  estado.cambio.tipo = tipo;
  const esCambio = tipo === 'CAMBIO';

  document.querySelectorAll('#tipoCambioSelector [data-tipo], #mvTipoSelector [data-tipo]').forEach(b => {
    if (b.dataset.tipo === tipo) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });

  document.getElementById('bloqueCambioNuevo').hidden = !esCambio;
  // El "Resumen" (Nuevo/Diferencia) solo tiene sentido en un Cambio: en
  // una Devolución no queda nada que mostrar ahí (el KPI "Devuelto" se
  // sacó por redundante, ya se ve en la lista de arriba y en el aviso
  // de "repartí el total..." de más abajo).
  document.getElementById('kpisCambio').hidden = !esCambio;
  document.getElementById('kpiCambioNuevo').hidden = !esCambio;
  document.getElementById('kpiCambioDiferencia').hidden = !esCambio;
  document.getElementById('bloqueResolDevolucion').hidden = esCambio;
  document.getElementById('bloqueResolCambio').hidden = !esCambio;

  const mvBloqueNuevo = document.getElementById('mvBloqueNuevo');
  if (mvBloqueNuevo) mvBloqueNuevo.hidden = !esCambio;
  const mvKpisCambio = document.getElementById('mvKpisCambio');
  if (mvKpisCambio) mvKpisCambio.hidden = !esCambio;
  const mvKpiNuevo = document.getElementById('mvKpiNuevo');
  if (mvKpiNuevo) mvKpiNuevo.hidden = !esCambio;
  const mvKpiDiferencia = document.getElementById('mvKpiDiferencia');
  if (mvKpiDiferencia) mvKpiDiferencia.hidden = !esCambio;
  const mvBloqueResolDevolucion = document.getElementById('mvBloqueResolDevolucion');
  if (mvBloqueResolDevolucion) mvBloqueResolDevolucion.hidden = esCambio;
  const mvBloqueResolCambio = document.getElementById('mvBloqueResolCambio');
  if (mvBloqueResolCambio) mvBloqueResolCambio.hidden = !esCambio;

  if (!esCambio) {
    estado.cambio.nuevos = [];
    pintarCambioNuevos();
  }
  actualizarVisibilidadFormularioCambio();
  actualizarResumenCambio();
  validarResolucionModal();
}

/** "Cambios y devoluciones" solo muestra la búsqueda de venta de origen
 *  (paso 1). Elegir una venta encontrada —por número o por producto,
 *  siempre aparece en una lista para elegir— abre la ventana "Venta
 *  #..." y ahí se resuelve todo (qué querés hacer, cliente, motivo, lo
 *  que trae, lo que se lleva, resolución). El formulario de acá abajo
 *  (cambioRestoFormulario) queda escondido siempre: es el mismo
 *  formulario que ya está en esa ventana, repetido. */
function actualizarVisibilidadFormularioCambio() {
  const resto = document.getElementById('cambioRestoFormulario');
  if (!resto) return;
  resto.hidden = true;
}

/** Buscador con sugerencias, igual al del punto de venta pero mas chico. */
function iniciarBuscadorCambio(idInput, idSugerencias, alElegir) {
  const input = document.getElementById(idInput);
  const caja = document.getElementById(idSugerencias);
  let temporizador = null;

  input.addEventListener('input', () => {
    clearTimeout(temporizador);
    const texto = input.value.trim();
    if (!texto) { caja.hidden = true; return; }
    temporizador = setTimeout(async () => {
      try {
        const lista = await pedir(API + '/articulos?q=' + encodeURIComponent(texto));
        if (!lista.length) { caja.hidden = true; return; }
        caja.innerHTML = lista.slice(0, 8).map((a, idx) => `
          <div class="sugerencia" data-sug="${idx}">
            <div class="izq">
              <div class="nombre">${escapar(a.descripcion)}</div>
              <div class="meta">${escapar(a.marcaNombre || 'sin marca')}</div>
            </div>
            <div class="precio num">${pesos(a.precioVenta, true)}</div>
          </div>`).join('');
        caja.hidden = false;
        caja.querySelectorAll('[data-sug]').forEach(el => {
          el.addEventListener('click', () => {
            alElegir(lista[Number(el.dataset.sug)]);
            input.value = '';
            caja.hidden = true;
            input.focus();
          });
        });
      } catch (e) { /* no critico */ }
    }, 200);
  });

  document.addEventListener('click', ev => {
    if (!caja.contains(ev.target) && ev.target !== input) caja.hidden = true;
  });
}

function agregarItemCambio(articulo, esNuevo) {
  const lista = esNuevo ? estado.cambio.nuevos : estado.cambio.devueltos;
  const existente = lista.find(i => i.articuloId === articulo.id);
  if (existente) {
    existente.cantidad += 1;
  } else {
    lista.push({
      articuloId: articulo.id,
      descripcion: articulo.descripcion,
      cantidad: 1,
      precioUnitario: Number(articulo.precioVenta),
      // Lo necesario para calcular el total con la misma cuenta que el
      // servidor (promo 2x1 o por cantidad). Solo se usa en los "nuevos".
      precioBase: Number(articulo.precioVenta || 0),
      promo2x1: articulo.promo2x1 === true,
      promoCantidadMinima: articulo.promoCantidadMinima || null,
      promoPrecioUnidad: articulo.promoPrecioUnidad != null ? Number(articulo.promoPrecioUnidad) : null,
      // Para "nuevos" (lo que se lleva en un cambio) este campo no se
      // usa ni se muestra; para "devueltos" arranca destildado si el
      // motivo ya es falla/vencido.
      reponeStock: esNuevo ? true : !esFallaMotivo('cambio'),
      reponeStockManual: false
    });
  }
  if (esNuevo) pintarCambioNuevos(); else pintarCambioDevueltos();
  actualizarResumenCambio();
}

function quitarItemCambio(idx, esNuevo) {
  const lista = esNuevo ? estado.cambio.nuevos : estado.cambio.devueltos;
  lista.splice(idx, 1);
  if (esNuevo) pintarCambioNuevos(); else pintarCambioDevueltos();
  actualizarResumenCambio();
}

function pintarCambioDevueltos() { pintarTablaCambio(false); }
function pintarCambioNuevos() { pintarTablaCambio(true); }

/** Los renglones "nuevos" (lo que se lleva, en un Cambio) se pueden
 *  cargar desde dos lugares: el formulario de abajo (cuando no hay venta
 *  de origen) o la ventana "Venta #..." (cuando sí la hay). Los dos
 *  leen y escriben el mismo estado.cambio.nuevos, así que esta función
 *  dibuja en TODOS los destinos que existan en la página — el que esté
 *  visible es el único que la persona ve, pero así nunca quedan
 *  desincronizados si por algún motivo se muestran los dos. */
function destinosTablaCambio(esNuevo) {
  return esNuevo
    ? [['tablaCambioNuevo', 'vacioCambioNuevo'], ['mvTablaNuevo', 'mvVacioNuevo']]
    : [['tablaCambioDevuelto', 'vacioCambioDevuelto']];
}

function pintarTablaCambio(esNuevo) {
  const lista = esNuevo ? estado.cambio.nuevos : estado.cambio.devueltos;

  destinosTablaCambio(esNuevo).forEach(([idCuerpo, idVacio]) => {
    const cuerpo = document.getElementById(idCuerpo);
    const vacio = document.getElementById(idVacio);
    if (!cuerpo) return;

    if (!lista.length) {
      cuerpo.innerHTML = '';
      if (vacio) vacio.hidden = false;
      return;
    }
    if (vacio) vacio.hidden = true;

    cuerpo.innerHTML = lista.map((it, idx) => {
      const subtotal = montoLineaCambio(it);
      const colRepone = esNuevo ? '' : `
        <td class="centro">
          <input type="checkbox" data-repone="${idx}" ${it.reponeStock ? 'checked' : ''}>
        </td>`;
      return `
        <tr>
          <td class="col-descripcion">${escapar(it.descripcion)}</td>
          <td class="centro">
            <input type="number" class="celda-input chica" min="0.001" step="0.001"
                   value="${escapar(it.cantidad)}" data-cant="${idx}">
          </td>
          <td class="num">${pesos(r2(it.cantidad > 0 ? subtotal / it.cantidad : it.precioUnitario), true)}</td>
          <td class="num">${pesos(subtotal, true)}</td>
          ${colRepone}
          <td><button class="btn-icono btn-peligro" data-quitar="${idx}" aria-label="Quitar">✕</button></td>
        </tr>`;
    }).join('');

    cuerpo.querySelectorAll('[data-cant]').forEach(inp => {
      inp.addEventListener('input', () => {
        lista[Number(inp.dataset.cant)].cantidad = Number(inp.value) || 0;
        pintarTablaCambio(esNuevo);
        actualizarResumenCambio();
      });
    });
    cuerpo.querySelectorAll('[data-repone]').forEach(chk => {
      chk.addEventListener('change', () => {
        const it = lista[Number(chk.dataset.repone)];
        it.reponeStock = chk.checked;
        // A partir de acá el default por motivo ya no le pisa la
        // elección: la persona lo decidió a mano para este renglón.
        it.reponeStockManual = true;
      });
    });
    cuerpo.querySelectorAll('[data-quitar]').forEach(b => {
      b.addEventListener('click', () => quitarItemCambio(Number(b.dataset.quitar), esNuevo));
    });
  });
}

/** El total de un renglon de Cambios. Los "nuevos" (que trae precioBase)
 *  se calculan con la promo, igual que el servidor; los devueltos valen
 *  lo que el cliente realmente pagó por esa unidad. */
function montoLineaCambio(it) {
  if (it.precioBase !== undefined) return totalLineaPromo(it);
  return r2(it.cantidad * it.precioUnitario);
}

function totalLista(lista) {
  return r2(lista.reduce((acc, it) => acc + montoLineaCambio(it), 0));
}

function actualizarResumenCambio() {
  const montoDevuelto = totalLista(estado.cambio.devueltos);
  const montoNuevo = estado.cambio.tipo === 'CAMBIO' ? totalLista(estado.cambio.nuevos) : 0;
  const diferencia = r2(montoNuevo - montoDevuelto);

  document.getElementById('cambioMontoNuevo').textContent = pesos(montoNuevo, true);
  document.getElementById('cambioDiferencia').textContent = pesos(diferencia, true);

  // Los mismos números, en la ventana "Venta #..." (si está en pantalla).
  const mvMontoNuevoEl = document.getElementById('mvMontoNuevo');
  if (mvMontoNuevoEl) mvMontoNuevoEl.textContent = pesos(montoNuevo, true);
  const mvDiferenciaEl = document.getElementById('mvDiferencia');
  if (mvDiferenciaEl) mvDiferenciaEl.textContent = pesos(diferencia, true);

  if (estado.cambio.tipo === 'DEVOLUCION') {
    const reintegro = Number(document.getElementById('cambioReintegro').value) || 0;
    const aVale = Number(document.getElementById('cambioAVale').value) || 0;
    const suma = r2(reintegro + aVale);
    const ok = suma === montoDevuelto;
    document.getElementById('cambioAVale').closest('.grilla').style.outline = 'none';
    // Aviso simple, sin romper el layout: se valida igual al confirmar.
    document.getElementById('cambioDiferencia').style.color = ok || montoDevuelto === 0 ? '' : 'var(--rojo, #c0392b)';
  } else {
    const texto = document.getElementById('cambioResolTexto');
    const campoMedio = document.getElementById('campoMedioCobroDif');
    let mensaje;
    let mostrarMedio;
    if (diferencia > 0) {
      mensaje = 'La clienta paga ' + pesos(diferencia, true) + ' de diferencia.';
      mostrarMedio = true;
    } else if (diferencia < 0) {
      mensaje = 'Le queda ' + pesos(-diferencia, true) + ' a favor, como vale para otra compra.';
      mostrarMedio = false;
    } else {
      mensaje = 'Sin diferencia: cambia uno por otro y listo.';
      mostrarMedio = false;
    }
    texto.textContent = mensaje;
    campoMedio.hidden = !mostrarMedio;

    const mvTexto = document.getElementById('mvResolCambioTexto');
    if (mvTexto) mvTexto.textContent = mensaje;
    const mvCampoMedio = document.getElementById('mvCampoMedioCobroDif');
    if (mvCampoMedio) mvCampoMedio.hidden = !mostrarMedio;
  }
}

function limpiarCambio() {
  estado.cambio = { tipo: 'DEVOLUCION', ventaOrigenId: null, cliente: null, devueltos: [], nuevos: [] };
  document.getElementById('cambioVentaNumero').value = '';
  document.getElementById('cambioVentaInfo').textContent = '';
  document.getElementById('cambioBuscarProducto').value = '';
  document.getElementById('cambioResultadosVentasMarco').hidden = true;
  document.getElementById('cambioMesArticulo').value = '';
  document.getElementById('cambioMesArticuloAviso').hidden = true;
  ultimoArticuloBuscadoCambio = null;
  cerrarDetalleVenta();
  document.getElementById('cambioClienteNombre').textContent = 'Genérico';
  document.getElementById('mvClienteNombre').textContent = 'Genérico';
  pintarClienteFiscal('cambioClienteFiscal', null);
  pintarClienteFiscal('mvClienteFiscal', null);
  document.getElementById('cambioMotivo').value = '';
  document.getElementById('cambioReintegro').value = 0;
  document.getElementById('cambioAVale').value = 0;
  seleccionarTipoCambio('DEVOLUCION');
  aplicarGatingMotivo('cambio');
  pintarCambioDevueltos();
  pintarCambioNuevos();
  actualizarResumenCambio();
}

async function confirmarCobro() {
  const info = refrescarCobro();
  // v5.14.4: una venta en $0 (regalo, muestra) se registra sin pagos, para que quede la salida de stock.
  if (Number(info.totales.total) === 0 && !await confirmar(
      'Esta venta es sin cargo ($ 0). Se registra igual y descuenta el stock. ¿Seguís?',
      { titulo: 'Venta sin cargo', aceptar: 'Sí, registrar' })) {
    return;
  }
  // Se puede cobrar si cubre el total (resto 0) o si hay vuelto en
  // efectivo (resto negativo con efectivo suficiente). Si falta, no.
  if (info.resto > 0) {
    avisar('Todavía falta ' + pesos(info.resto, true) + '.', true);
    return;
  }
  if (info.pagos.VALE > 0 && !estado.valeElegido) {
    avisar('Elegí el vale con la lupa antes de cobrar.', true);
    return;
  }
  if (info.vuelto > 0 && info.pagos.EFECTIVO < info.vuelto) {
    avisar('No hay efectivo para dar el vuelto. Ajustá los montos.', true);
    return;
  }

  // Lo que queda cobrado en efectivo es lo entregado menos el vuelto.
  // Los otros medios quedan tal cual. Asi la suma de los pagos da el
  // total exacto y el backend no tiene que adivinar nada.
  const pagosNetos = MEDIOS.map(m => {
    let monto = info.pagos[m];
    if (m === 'EFECTIVO') monto = r2(monto - info.vuelto);
    return { medio: m, monto };
  }).filter(p => p.monto > 0);

  if (info.pagos.VALE > 0 && estado.valeElegido) {
    pagosNetos.push({ medio: 'VALE', monto: info.pagos.VALE, valeNumero: estado.valeElegido.numero });
  }

  const cuerpo = {
    items: estado.carrito.map(i => ({
      articuloId: i.articuloId,
      cantidad: i.cantidad
      // El precio lo calcula el servidor con la lista y la promo vigentes.
    })),
    pagos: pagosNetos,
    descuento: info.totales.descuento,
    // El efectivo que la persona puso sobre el mostrador, para el registro.
    recibido: info.pagos.EFECTIVO,
    clienteId: estado.clienteVenta ? estado.clienteVenta.id : null,
    tipoComprobante: document.getElementById('cobroComprobante').value || null
  };

  const btn = document.getElementById('btnConfirmarCobro');
  btn.disabled = true;

  try {
    let venta;
    try {
      venta = await pedir(API + '/ventas', {
        method: 'POST', body: JSON.stringify(cuerpo)
      });
    } catch (e) {
      // Sin stock suficiente: el servidor avisa y espera confirmacion. Si quien
      // cobra acepta, se reenvia la misma venta confirmada.
      if (e.status === 409 && String(e.message).startsWith('[SIN_STOCK]')) {
        const detalle = e.message.replace('[SIN_STOCK]', '').trim();
        if (!await confirmar(detalle + '\n\nEl stock va a quedar en negativo. ¿Vender igual?')) {
          btn.disabled = false;
          return;
        }
        cuerpo.confirmarSinStock = true;
        venta = await pedir(API + '/ventas', {
          method: 'POST', body: JSON.stringify(cuerpo)
        });
      } else {
        throw e;
      }
    }

    cerrarCobro();
    estado.carrito = [];
    document.getElementById('posDescuento').value = 0;
    pintarCarrito();
    limpiarBuscadorPos();
    usarGenerico();

    let msg = 'Venta #' + venta.numero + ' cobrada · ' + pesos(venta.total, true);
    if (Number(venta.vuelto) > 0) {
      msg += ' · vuelto ' + pesos(venta.vuelto, true);
    }
    avisar(msg, false, 5000);

    // Las advertencias de stock en negativo se muestran aparte.
    if (venta.advertencias && venta.advertencias.length) {
      setTimeout(() => avisar(venta.advertencias.join(' '), true, 7000), 900);
    }

    // Si se eligio Factura A o B, la vista previa con el IVA discriminado.
    // v5.12.11: sin factura, el ticket tambien se abre solo (si no se destildo
    // "Abrir el ticket al cobrar" en esta computadora).
    if (!venta.tipoComprobante && abrirTicketAlCobrar()) {
      mostrarTicket(venta);
    }
    if (venta.tipoComprobante) {
      mostrarTicket(venta);
      // Sin CAE de ARCA la factura NO es valida: que nadie se la entregue al cliente creyendo que si.
      if (!venta.cae) {
        setTimeout(() => avisar('Ojo: esta venta quedó registrada como Factura SIN CAE. ARCA no la emitió, así que no es una factura válida para el cliente.', true, 9000), 900);
      }
    }

    await cargarTurno();
  } catch (e) {
    avisar(e.message, true, 5000);
  } finally {
    btn.disabled = false;
  }
}

function iniciarCobro() {
  MEDIOS.forEach(m => {
    document.getElementById('pago' + m).addEventListener('input', refrescarCobro);
  });

  document.querySelectorAll('[data-todo]').forEach(b => {
    b.addEventListener('click', () => {
      const t = totalesCarrito();
      const yaEnVale = estado.valeElegido ? r2(document.getElementById('pagoVALE').value) : 0;
      MEDIOS.forEach(m => { document.getElementById('pago' + m).value = 0; });
      document.getElementById('pago' + b.dataset.todo).value = Math.max(0, r2(t.total - yaEnVale));
      refrescarCobro();
    });
  });

  document.getElementById('btnUsarVale').addEventListener('click', abrirBuscadorVale);
  document.getElementById('btnBuscarOtroVale').addEventListener('click', abrirBuscadorVale);
  document.getElementById('btnQuitarVale').addEventListener('click', quitarVale);
  document.getElementById('pagoVALE').addEventListener('input', () => {
    if (!estado.valeElegido) return;
    let v = Number(document.getElementById('pagoVALE').value) || 0;
    if (v < 0) v = 0;
    if (v > Number(estado.valeElegido.saldo)) v = Number(estado.valeElegido.saldo);
    document.getElementById('pagoVALE').value = v;
    refrescarCobro();
  });

  document.getElementById('btnCerrarBuscarVale').addEventListener('click', cerrarBuscadorVale);
  document.getElementById('btnCancelarBuscarVale').addEventListener('click', cerrarBuscadorVale);
  document.getElementById('veloBuscarVale').addEventListener('click', ev => {
    if (ev.target.id === 'veloBuscarVale') cerrarBuscadorVale();
  });
  let temporizadorVale = null;
  document.getElementById('valeBuscar').addEventListener('input', ev => {
    clearTimeout(temporizadorVale);
    temporizadorVale = setTimeout(() => pintarListaVales(filtrarVales(ev.target.value)), 150);
  });

  document.getElementById('btnCerrarCobro').addEventListener('click', cerrarCobro);
  document.getElementById('btnCancelarCobro').addEventListener('click', cerrarCobro);
  document.getElementById('btnConfirmarCobro').addEventListener('click', confirmarCobro);

  document.getElementById('veloCobro').addEventListener('click', ev => {
    if (ev.target.id === 'veloCobro') cerrarCobro();
  });

  // Enter dentro del modal confirma la venta
  document.getElementById('veloCobro').addEventListener('keydown', ev => {
    if (ev.key === 'Enter' && !document.getElementById('btnConfirmarCobro').disabled) {
      ev.preventDefault();
      confirmarCobro();
    }
  });

  document.getElementById('btnCerrarTicket').addEventListener('click', cerrarTicket);
  document.getElementById('btnCerrarTicket2').addEventListener('click', cerrarTicket);
  document.getElementById('btnImprimirTicket').addEventListener('click', () => {
    aplicarFormatoTicket(formatoTicket(), true);
    window.print();
  });
  // v5.12.9: tamano del ticket segun la impresora de ESTA computadora (se recuerda).
  const chkAlCobrar = document.getElementById('ticketAlCobrar');
  chkAlCobrar.checked = abrirTicketAlCobrar();
  chkAlCobrar.addEventListener('change', () => {
    try { localStorage.setItem('mostrador.ticketAlCobrar', chkAlCobrar.checked ? 'si' : 'no'); } catch (e) { /* nada */ }
  });
  const selFormato = document.getElementById('ticketFormato');
  selFormato.value = formatoTicket();
  aplicarFormatoTicket(selFormato.value);
  selFormato.addEventListener('change', () => {
    try { localStorage.setItem('mostrador.ticketFormato', selFormato.value); } catch (e) { /* nada */ }
    aplicarFormatoTicket(selFormato.value);
  });
  document.getElementById('btnFacturarArca').addEventListener('click', facturarConArca);
  document.getElementById('veloTicket').addEventListener('click', ev => {
    if (ev.target.id === 'veloTicket') cerrarTicket();
  });
}

/**
 * Vista previa de "factura" con el IVA discriminado, para las ventas que
 * se cobraron con un tipo de comprobante elegido (Factura A o B). NO es
 * una factura fiscal real: no tiene CAE de ARCA todavia. Ver el
 * comentario en TipoComprobante.java y en VentaService.
 */
const NOMBRES_COMPROBANTE = {
  1: 'Factura A', 6: 'Factura B', 11: 'Factura C',
  3: 'Nota de Crédito A', 8: 'Nota de Crédito B', 13: 'Nota de Crédito C'
};

function numeroFiscal(puntoVenta, numero) {
  return String(puntoVenta).padStart(4, '0') + '-' + String(numero).padStart(8, '0');
}

/**
 * Muestra la nota de credito de una venta (la que deja sin efecto la factura)
 * con el mismo formato del ticket: numero propio, CAE propio y su QR.
 */
function mostrarNotaCredito(venta) {
  if (!venta || !venta.ncCae) return;
  mostrarTicket({
    ...venta,
    arcaCbteTipo: venta.ncCbteTipo,
    arcaPuntoVenta: venta.ncPuntoVenta,
    arcaNumero: venta.ncNumero,
    cae: venta.ncCae,
    caeVencimiento: venta.ncCaeVencimiento,
    arcaQrUrl: venta.ncQrUrl,
    anulaComprobante: (NOMBRES_COMPROBANTE[venta.arcaCbteTipo] || 'Factura') + ' '
      + numeroFiscal(venta.arcaPuntoVenta, venta.arcaNumero),
    estado: 'ANULADA'
  });
}

/** v5.12.11: si en esta computadora el ticket se abre solo despues de cobrar (por defecto, si). */
function abrirTicketAlCobrar() {
  try { return localStorage.getItem('mostrador.ticketAlCobrar') !== 'no'; } catch (e) { return true; }
}

/** v5.12.9: el tamano de ticket elegido en esta computadora: "80", "58" o "A4". */
function formatoTicket() {
  try {
    const f = localStorage.getItem('mostrador.ticketFormato');
    return f === '58' || f === 'A4' ? f : '80';
  } catch (e) { return '80'; }
}

/**
 * Pone el tamano de hoja y el ancho del ticket para imprimir. En los rollos el
 * largo de la hoja se mide del ticket (Chrome no acepta "alto automatico"): sin
 * esto salia una hoja carta con el ticket chiquito en una esquina.
 */
function aplicarFormatoTicket(f, medir) {
  let largo = 200;
  if (medir && f !== 'A4') {
    const t = document.getElementById('ticketImprimible');
    const antes = t.style.cssText;
    t.style.width = f === '58' ? '58mm' : '80mm';
    t.style.padding = f === '58' ? '2mm' : '4mm';
    t.style.boxSizing = 'border-box';
    largo = Math.ceil(t.scrollHeight * 25.4 / 96) + 8;
    t.style.cssText = antes;
  }
  const reglas = {
    '80': '@page { size: 80mm ' + largo + 'mm; margin: 0; }'
      + '@media print { #ticketImprimible { width: 80mm !important; padding: 4mm !important; } }',
    '58': '@page { size: 58mm ' + largo + 'mm; margin: 0; }'
      + '@media print { #ticketImprimible { width: 58mm !important; padding: 2mm !important; }'
      + ' #ticketImprimible .ticket { font-size: 9px !important; }'
      + ' #ticketImprimible .ticket-tabla th, #ticketImprimible .ticket-tabla td { font-size: 8px !important; padding: 1px 1px !important; }'
      + ' #ticketImprimible .ticket-titulo, #ticketImprimible .ticket-comercio-nombre, #ticketImprimible .ticket-totales .fila-total.total-final { font-size: 11px !important; }'
      + ' #ticketImprimible .ticket-aviso { font-size: 7px !important; padding: 3px 4px !important; }'
      + ' #ticketImprimible .ticket-marca img { width: 14mm !important; }'
      + ' #ticketQr { width: 34mm !important; } }',
    'A4': '@page { size: A4; margin: 15mm; }'
      + '@media print { #ticketImprimible { width: 130mm !important; margin: 0 auto !important; padding: 0 !important; }'
      + ' #ticketImprimible .ticket { font-size: 13px !important; }'
      + ' #ticketImprimible .ticket-tabla th, #ticketImprimible .ticket-tabla td { font-size: 12px !important; padding: 3px 4px !important; }'
      + ' #ticketImprimible .ticket-titulo, #ticketImprimible .ticket-comercio-nombre { font-size: 17px !important; }'
      + ' #ticketImprimible .ticket-totales .fila-total.total-final { font-size: 16px !important; }'
      + ' #ticketImprimible .ticket-aviso { font-size: 11px !important; } }'
  };
  let estilo = document.getElementById('estiloFormatoTicket');
  if (!estilo) {
    estilo = document.createElement('style');
    estilo.id = 'estiloFormatoTicket';
    document.head.appendChild(estilo);
  }
  estilo.textContent = reglas[f] || reglas['80'];
}

/** v5.12.9: arriba del ticket, quien lo emite: logo, nombre y datos del local. */
function pintarCabeceraTicket() {
  const c = estado.config || {};
  const partes = [];
  if (c.logoUrl) partes.push('<img class="ticket-comercio-logo" src="' + escapar(c.logoUrl) + '" alt="">');
  partes.push('<p class="ticket-comercio-nombre">' + escapar(c.nombreComercio || '') + '</p>');
  const datos = [c.direccion, c.telefono ? 'Tel. ' + c.telefono : '', c.cuit ? 'CUIT ' + c.cuit : '']
    .filter(x => x && String(x).trim());
  if (datos.length) partes.push('<p class="ticket-comercio-datos">' + datos.map(escapar).join('<br>') + '</p>');
  document.getElementById('ticketComercio').innerHTML = partes.join('');
}

function mostrarTicket(venta) {
  ticketActual = venta;
  pintarCabeceraTicket();
  const cbte = venta.arcaCbteTipo;
  const esC = cbte === 11 || cbte === 13;
  const esA = cbte === 1 || cbte === 3 || (!cbte && venta.tipoComprobante === 'FACTURA_A');
  const esCPrevia = !cbte && venta.tipoComprobante === 'FACTURA_C';
  const tieneIva = !esC && !esCPrevia && venta.netoGravado != null && venta.ivaDiscriminado != null;
  const nombres = NOMBRES_COMPROBANTE;

  document.getElementById('ticketTipo').textContent =
    nombres[cbte] || (esA ? 'Factura A' : esCPrevia ? 'Factura C' : (venta.tipoComprobante ? 'Factura B' : 'Comprobante'));
  document.getElementById('ticketVentaInfo').textContent =
    'Venta #' + venta.numero + ' · ' + fechaHora(venta.fechaHora)
    + (venta.anulaComprobante ? ' · Anula ' + venta.anulaComprobante : '');
  document.getElementById('ticketCliente').textContent =
    'Cliente: ' + (venta.clienteNombre || 'Consumidor Final')
    + (venta.clienteCuit ? ' · CUIT ' + venta.clienteCuit : '');

  document.getElementById('ticketDetalle').innerHTML = venta.detalles.map(d => `
    <tr>
      <td>${escapar(d.descripcion)}</td>
      <td>${escapar(d.cantidad)}</td>
      <td>${pesos(d.subtotal, true)}</td>
    </tr>`).join('');

  const totales = document.getElementById('ticketTotales');
  if (esA && tieneIva) {
    // Factura A: neto e IVA como dos lineas separadas, sumando al total.
    totales.innerHTML = `
      <div class="fila-total"><span>Subtotal</span><span>${pesos(venta.netoGravado, true)}</span></div>
      <div class="fila-total"><span>IVA</span><span>${pesos(venta.ivaDiscriminado, true)}</span></div>
      <div class="fila-total total-final"><span>Total</span><span>${pesos(venta.total, true)}</span></div>`;
  } else if (tieneIva) {
    // Factura B: el total ya tiene el IVA adentro; se informa aparte,
    // igual que "IVA Contenido" en una factura real a Consumidor Final.
    totales.innerHTML = `
      <div class="fila-total total-final"><span>Total</span><span>${pesos(venta.total, true)}</span></div>
      <p class="nota-transparencia">IVA contenido: ${pesos(venta.ivaDiscriminado, true)}</p>`;
  } else {
    totales.innerHTML = `
      <div class="fila-total total-final"><span>Total</span><span>${pesos(venta.total, true)}</span></div>`;
  }

  // ---- Estado frente a ARCA ----
  const aviso = document.getElementById('ticketAviso');
  const numero = document.getElementById('ticketNumeroFiscal');
  const bloque = document.getElementById('ticketArca');
  const btn = document.getElementById('btnFacturarArca');
  const qr = document.getElementById('ticketQr');
  qr.hidden = true;
  qr.innerHTML = '';
  if (venta.cae) {
    const prueba = venta.arcaAmbiente !== 'PRODUCCION';
    aviso.hidden = !prueba;
    aviso.textContent = 'COMPROBANTE DE PRUEBA (homologación) — sin validez fiscal';
    numero.hidden = false;
    numero.textContent = 'Nº ' + numeroFiscal(venta.arcaPuntoVenta, venta.arcaNumero);
    bloque.hidden = false;
    bloque.innerHTML = '<div>CAE: <b class="mono">' + escapar(venta.cae) + '</b></div>'
      + '<div>Vencimiento del CAE: ' + escapar(fechaCorta(venta.caeVencimiento)) + '</div>';
    btn.hidden = true;
    // QR de ARCA para comprobar la factura (solo si el servidor mando el link)
    if (venta.arcaQrUrl && typeof qrSvg === 'function') {
      try {
        qr.innerHTML = qrSvg(venta.arcaQrUrl) + '<div style="font-size:0.7em;margin-top:2px">Escaneá para verificar en ARCA</div>';
        qr.hidden = false;
      } catch (e) {
        qr.hidden = true;
      }
    }
  } else if (!conArca()) {
    // v5.12.8: version sin ARCA: es un comprobante interno, no una factura.
    aviso.hidden = false;
    aviso.textContent = 'COMPROBANTE NO VÁLIDO COMO FACTURA';
    numero.hidden = true;
    bloque.hidden = true;
    btn.hidden = true;
  } else {
    aviso.hidden = false;
    aviso.textContent = 'VISTA PREVIA INTERNA — no es un comprobante fiscal válido todavía '
      + '(no tiene CAE de ARCA)';
    numero.hidden = true;
    bloque.hidden = true;
    btn.hidden = venta.estado === 'ANULADA';
    btn.disabled = false;
    btn.textContent = 'Facturar con ARCA';
  }

  document.getElementById('veloTicket').hidden = false;
}


/**
 * Pide la factura a ARCA para la venta que se esta viendo. Es la UNICA
 * accion del sistema que emite un comprobante: se confirma antes.
 */
async function facturarConArca() {
  const v = ticketActual;
  if (!v || v.cae) return;
  const real = !!(estado.arca && estado.arca.produccionHabilitada && estado.arca.ambiente === 'PRODUCCION');
  const prueba = await confirmar(real
    ? 'Se va a emitir una FACTURA REAL en ARCA, de la venta #' + v.numero + ' por ' + pesos(v.total, true)
      + '.\n\nTiene validez fiscal y no se puede deshacer: solo se corrige con una nota de crédito.\n\n¿Emitirla?'
    : 'Se va a pedir a ARCA la factura de PRUEBA de la venta #' + v.numero
      + ' por ' + pesos(v.total, true) + '.\n\nEs solo de prueba: no tiene validez fiscal.\n\n¿Seguir?');
  if (!prueba) return;
  const btn = document.getElementById('btnFacturarArca');
  btn.disabled = true;
  btn.textContent = 'Pidiendo a ARCA…';
  try {
    const r = await pedir(API + '/arca/facturar/' + v.id, { method: 'POST' });
    avisar('Factura emitida · CAE ' + r.cae, false, 5000);
    mostrarTicket(r);
    if (estado.turno) cargarVentasDelTurno(estado.turno.turno.id);
  } catch (e) {
    avisar(e.message, true, 9000);
    btn.disabled = false;
    btn.textContent = 'Facturar con ARCA';
  }
}

function cerrarTicket() {
  document.getElementById('veloTicket').hidden = true;
}

/* =============================================================
   CAJA
   ============================================================= */

async function cargarCaja() {
  await cargarTurno();

  const hay = !!estado.turno;
  document.getElementById('abrirCaja').hidden = hay;
  document.getElementById('cajaAbierta').hidden = !hay;
  document.getElementById('accionesCaja').hidden = !hay;

  if (hay) {
    const r = estado.turno;
    const t = r.turno;

    document.getElementById('cajaSub').textContent =
      'Turno #' + t.id + ' · ' + t.responsable + ' · abierto ' + fechaHora(t.fechaApertura);

    // v5.12.6: el turno lo cierra quien lo abrio o un administrador (el servidor
    // ya lo exige). A los demas no se les muestra un boton que despues no los deja.
    const yo = estado.sesion || {};
    const puedeCerrar = yo.rol === 'ADMIN' || t.usuarioId == null || t.usuarioId === yo.id;
    document.getElementById('btnCerrarTurno').hidden = !puedeCerrar;
    const turnoDe = document.getElementById('cajaTurnoDe');
    turnoDe.hidden = puedeCerrar;
    turnoDe.textContent = puedeCerrar ? '' : 'Turno de ' + (t.responsable || 'otra persona');

    document.getElementById('cajaVendido').textContent = pesos(r.totalVendido);
    document.getElementById('cajaRentabilidad').textContent = pesos(r.rentabilidadNeta);
    document.getElementById('cajaCantVentas').textContent =
      r.cantidadVentas + (r.cantidadVentas === 1 ? ' venta' : ' ventas') +
      (r.cantidadAnuladas ? ' · ' + r.cantidadAnuladas + ' anulada(s)' : '');
    document.getElementById('cajaEfectivo').textContent = pesos(r.efectivoEsperado);
    document.getElementById('cajaTarjeta').textContent = pesos(r.totalTarjeta);
    document.getElementById('cajaTransferencia').textContent = pesos(r.totalTransferencia);
    document.getElementById('cajaVale').textContent = pesos(r.totalVale);

    await Promise.all([cargarMovimientos(), cargarVentasDelTurno(t.id)]);
  } else {
    document.getElementById('cajaSub').textContent = 'No hay ningún turno abierto';
  }

  cargarHistorialTurnos();
}

async function cargarMovimientos() {
  try {
    const lista = await pedir(API + '/caja/movimientos');
    const cuerpo = document.getElementById('tablaMovimientos');
    document.getElementById('conteoMovimientos').textContent =
      lista.length ? lista.length + '' : '';

    const variosDias = turnoDeVariosDias(estado.turno && estado.turno.turno);
    cuerpo.innerHTML = lista.map(m => `
      <tr>
        <td class="num">${horaFila(m.fechaHora, variosDias)}</td>
        <td>
          <div class="desc-principal">${escapar(m.concepto || m.tipoEtiqueta)}</div>
          <div class="desc-secundaria">${escapar(m.tipoEtiqueta)}${m.responsable ? ' · ' + escapar(m.responsable) : ''}</div>
        </td>
        <td class="num ${Number(m.monto) < 0 ? 'monto-negativo' : ''}">
          ${Number(m.monto) < 0 ? '−' : ''}${pesos(Math.abs(Number(m.monto)), true)}
        </td>
      </tr>`).join('');
  } catch (e) {
    avisar('No se pudieron cargar los movimientos.', true);
  }
}

async function cargarVentasDelTurno(turnoId) {
  try {
    const lista = await pedir(API + '/ventas/turno/' + turnoId);
    const cuerpo = document.getElementById('tablaVentasTurno');
    const vacio = document.getElementById('vacioVentasTurno');
    document.getElementById('conteoVentasTurno').textContent =
      lista.length ? lista.length + '' : '';

    if (!lista.length) {
      cuerpo.innerHTML = '';
      vacio.hidden = false;
      return;
    }
    vacio.hidden = true;

    const variosDias = turnoDeVariosDias(estado.turno && estado.turno.turno);
    cuerpo.innerHTML = lista.map(v => `
      <tr class="clickeable ${v.estado === 'ANULADA' ? 'fila-anulada' : ''}"
          data-venta="${escapar(v.id)}" title="Ver el detalle de esta venta">
        <td class="num">#${escapar(v.numero)}</td>
        <td class="num">${horaFila(v.fechaHora, variosDias)}</td>
        <td>${resumenArticulos(v)}</td>
        <td>${v.estado === 'ANULADA' ? '—' : resumenPagos(v)}</td>
        <td class="num">${v.estado === 'ANULADA' ? pesos(v.total, true) : totalConDescuento(v)}</td>
        <td class="num">
          ${v.estado === 'ANULADA'
            ? '<span class="chip">anulada</span>'
            : v.seguimiento
              ? `<span class="chip">${v.seguimiento === 'CAMBIO' ? 'cambio' : 'devolución'}</span>`
              : `<button class="btn-icono btn-peligro" data-anular="${escapar(v.id)}"
                   title="Anular" aria-label="Anular">✕</button>`}
        </td>
      </tr>`).join('');

    cuerpo.querySelectorAll('[data-anular]').forEach(b => {
      b.addEventListener('click', e => {
        e.stopPropagation();
        abrirAnular(Number(b.dataset.anular), lista.find(x => x.id === Number(b.dataset.anular)));
      });
    });
    cuerpo.querySelectorAll('tr[data-venta]').forEach(fila => {
      fila.addEventListener('click', () => {
        const v = lista.find(x => x.id === Number(fila.dataset.venta));
        if (v) abrirDetalleVenta(v, true);
      });
    });
  } catch (e) {
    avisar('No se pudieron cargar las ventas del turno.', true);
  }
}

async function abrirAnular(id, venta) {
  estado.anularVentaId = id;
  // Una venta facturada en ARCA se anula con una nota de credito: se avisa antes.
  const aviso = document.getElementById('anulAvisoArca');
  const lleva = !!(venta && venta.cae && !venta.ncCae);
  aviso.hidden = !lleva;
  if (lleva) {
    const prueba = venta.arcaAmbiente !== 'PRODUCCION';
    aviso.textContent = 'Esta venta tiene la ' + (NOMBRES_COMPROBANTE[venta.arcaCbteTipo] || 'factura') + ' '
      + numeroFiscal(venta.arcaPuntoVenta, venta.arcaNumero) + ' de ARCA. Al anularla se emite en ARCA la nota de '
      + 'crédito que la deja sin efecto' + (prueba ? ' (de prueba, sin validez fiscal).' : '. Esto no se puede deshacer.');
  }
  document.getElementById('btnConfirmarAnular').textContent = lleva ? 'Emitir nota de crédito y anular' : 'Anular venta';
  document.getElementById('anulMotivo').value = '';
  document.getElementById('anulResponsable').value = '';
  await completarSelectorUsuario('anulResponsable');
  document.getElementById('veloAnular').hidden = false;
  document.getElementById('anulMotivo').focus();
}

function cerrarAnular() {
  document.getElementById('veloAnular').hidden = true;
}

async function confirmarAnular() {
  const id = estado.anularVentaId;
  if (!id) return;
  const motivo = document.getElementById('anulMotivo').value.trim();
  if (!motivo) {
    avisar('Escribí el motivo de la anulación.', true);
    return;
  }
  const responsable = document.getElementById('anulResponsable').value;
  if (!responsable) {
    avisar('Elegí quién anula la venta.', true);
    return;
  }

  const btnAnular = document.getElementById('btnConfirmarAnular');
  btnAnular.disabled = true;
  try {
    const v = await pedir(API + '/ventas/' + id + '/anular', {
      method: 'POST', body: JSON.stringify({ motivo, responsable })
    });
    cerrarAnular();
    if (v.ncCae) {
      avisar('Venta #' + v.numero + ' anulada. Nota de crédito emitida · CAE ' + v.ncCae, false, 6000);
      mostrarNotaCredito(v);
    } else {
      avisar('Venta #' + v.numero + ' anulada. El stock volvió al catálogo.');
    }
    cargarCaja();
  } catch (e) {
    avisar(e.message, true, 7000);
  } finally {
    btnAnular.disabled = false;
  }
}

async function cargarHistorialTurnos() {
  try {
    const lista = await pedir(API + '/caja/turnos');
    document.getElementById('tablaTurnos').innerHTML = lista.map(t => {
      const dif = t.diferencia === null || t.diferencia === undefined ? null : Number(t.diferencia);
      return `
      <tr class="clickeable" data-turno="${escapar(t.id)}" title="Ver el detalle de este turno">
        <td class="num">#${escapar(t.id)}</td>
        <td class="num">${escapar(t.caja || 1)}</td>
        <td>${escapar(t.responsable)}</td>
        <td class="num">${fechaHora(t.fechaApertura)}</td>
        <td class="num">${t.fechaCierre ? fechaHora(t.fechaCierre) : '<span class="chip chip-servicio">abierto</span>'}</td>
        <td class="num">${t.montoEsperado != null ? pesos(t.montoEsperado, true) : '—'}</td>
        <td class="num">${t.montoDeclarado != null ? pesos(t.montoDeclarado, true) : '—'}</td>
        <td class="num ${dif !== null && dif !== 0 ? 'monto-negativo' : ''}">
          ${dif === null ? '—' : (dif > 0 ? '+' : '') + pesos(dif, true)}
        </td>
      </tr>`;
    }).join('');

    document.querySelectorAll('#tablaTurnos [data-turno]').forEach(fila => {
      fila.addEventListener('click', () => abrirDetalleTurno(Number(fila.dataset.turno)));
    });
  } catch (e) { /* el historial no es critico */ }
}

/* ---------- Abrir turno ---------- */

/**
 * Abre el turno. Se llama desde dos lados: el formulario de Caja y el
 * de la propia pantalla de Venta, para no obligar a saltar de vista.
 * volverAVenta indica desde donde se llamo.
 */
/**
 * Abre el turno a nombre de quien tiene la sesion iniciada (el servidor
 * toma el usuario de la sesion, no de lo que mande la pantalla). Se llama
 * desde el formulario de la pantalla de Venta, que es el unico lugar donde
 * se abre turno (ver LEEME, seccion 14).
 */
async function abrirTurnoDesdeVenta() {
  const montoInicial = numeroDesdeInput(document.getElementById('ventaInicial'));
  try {
    await pedir(API + '/caja/turno/abrir', {
      method: 'POST',
      body: JSON.stringify({
        usuarioId: estado.sesion ? estado.sesion.id : null,
        montoInicial: r2(montoInicial)
      })
    });

    document.getElementById('ventaInicial').value = 0;

    await cargarTurno();
    avisar('Caja abierta. Ya podés vender.');
    document.getElementById('posBuscar').focus();
    return true;
  } catch (e) {
    avisar(e.message, true);
    return false;
  }
}

/* ---------- Movimientos manuales ---------- */

/** Explica en una linea que pasa con la plata segun lo elegido en "Adonde va la plata". */
function actualizarAyudaDestino() {
  const esIngreso = estado.tipoMovimiento === 'INGRESO';
  const externo = document.getElementById('movDestino').value === 'EXTERNO';
  let texto;
  if (!externo) {
    texto = 'La plata solo cambia de lugar: el negocio sigue teniendo lo mismo, Finanzas no cambia.';
  } else {
    texto = esIngreso
      ? 'Entra plata nueva al negocio: se suma también en Finanzas.'
      : 'La plata sale del negocio: se descuenta también en Finanzas.';
  }
  document.getElementById('movDestinoAyuda').textContent = texto;
}

async function abrirMovimiento(tipo) {
  estado.tipoMovimiento = tipo;
  document.getElementById('movTitulo').textContent =
    tipo === 'INGRESO' ? 'Ingreso de dinero' : 'Retiro de dinero';
  document.getElementById('movConcepto').value = '';
  document.getElementById('movMonto').value = '';
  document.getElementById('movResponsable').value = '';
  // Las opciones cambian con el tipo: un ingreso viene de la caja fuerte o de afuera;
  // un retiro va a la caja fuerte o sale del negocio.
  const esIngreso = tipo === 'INGRESO';
  document.getElementById('movDestinoEtiqueta').textContent =
    esIngreso ? 'De dónde viene la plata' : 'Adónde va la plata';
  const selDestino = document.getElementById('movDestino');
  selDestino.options[0].textContent = esIngreso ? 'De la caja fuerte' : 'A la caja fuerte';
  selDestino.options[1].textContent = esIngreso
    ? 'De afuera (aporte, plata nueva)'
    : 'Sale del negocio (proveedor, sueldo)';
  selDestino.value = 'INTERNO';
  actualizarAyudaDestino();
  await completarSelectorUsuario('movResponsable');
  document.getElementById('veloMovimiento').hidden = false;
  document.getElementById('movConcepto').focus();
}

function cerrarMovimiento() {
  document.getElementById('veloMovimiento').hidden = true;
}

async function guardarMovimiento() {
  const concepto = document.getElementById('movConcepto').value.trim();
  const monto = r2(numeroDesdeInput(document.getElementById('movMonto')));

  if (!concepto) {
    avisar('Escribí de qué se trata el movimiento.', true);
    return;
  }
  if (!(monto > 0)) {
    avisar('El monto tiene que ser mayor a cero.', true);
    return;
  }
  const responsable = document.getElementById('movResponsable').value;
  if (!responsable) {
    avisar('Elegí quién hace este movimiento.', true);
    return;
  }

  // Un retiro mayor a lo que hay en el cajón no está prohibido (a veces
  // hace falta igual), pero conviene avisar antes de dejar el efectivo
  // esperado en negativo sin que nadie se dé cuenta.
  if (estado.tipoMovimiento === 'EGRESO' && estado.turno) {
    const esperado = Number(estado.turno.efectivoEsperado || 0);
    if (monto > esperado) {
      if (!await confirmar(
        'En el cajón debería haber ' + pesos(esperado, true) + ' y estás retirando ' + pesos(monto, true) + '.\n\n' +
        'El efectivo esperado va a quedar en negativo. ¿Seguís igual?'
      )) {
        return;
      }
    }
  }

  try {
    const resMov = await pedirConfirmandoSaldo(API + '/caja/movimientos',
      { tipo: estado.tipoMovimiento, concepto, monto, responsable,
        destino: document.getElementById('movDestino').value });
    if (resMov === CANCELADO) return;
    cerrarMovimiento();
    avisar(estado.tipoMovimiento === 'INGRESO' ? 'Ingreso registrado.' : 'Retiro registrado.');

    // El movimiento puede cargarse desde Venta o desde Caja.
    if (document.getElementById('vista-caja').hidden) {
      await cargarTurno();
      document.getElementById('posBuscar').focus();
    } else {
      await cargarCaja();
    }
  } catch (e) {
    avisar(e.message, true);
  }
}

/* ---------- Cierre de turno ---------- */

function abrirCierre() {
  if (!estado.turno) return;
  const esperado = Number(estado.turno.efectivoEsperado || 0);
  document.getElementById('cierreEsperado').textContent = pesos(esperado, true);
  document.getElementById('cierreContado').value = '';
  document.getElementById('cierreObs').value = '';
  // v5.14.4: hasta que se escribe lo contado no hay diferencia que mostrar.
  document.getElementById('cierreDiferencia').textContent = '—';
  document.getElementById('cierreDiferencia').classList.remove('monto-negativo');
  document.getElementById('veloCierre').hidden = false;
  document.getElementById('cierreContado').focus();
}

function cerrarCierre() {
  document.getElementById('veloCierre').hidden = true;
}

function refrescarDiferencia() {
  if (!estado.turno) return;
  const esperado = Number(estado.turno.efectivoEsperado || 0);
  const el = document.getElementById('cierreDiferencia');
  if (document.getElementById('cierreContado').value.trim() === '') {
    el.textContent = '—';
    el.classList.remove('monto-negativo');
    return;
  }
  const contado = r2(numeroDesdeInput(document.getElementById('cierreContado')));
  const dif = r2(contado - esperado);
  el.textContent = (dif > 0 ? '+' : '') + pesos(dif, true);
  el.classList.toggle('monto-negativo', dif !== 0);
}

async function confirmarCierre() {
  const contadoInput = document.getElementById('cierreContado');
  if (contadoInput.value.trim() === '') {
    avisar('Escribí cuánto contaste en el cajón.', true);
    return;
  }
  try {
    const t = await pedir(API + '/caja/turno/cerrar', {
      method: 'POST',
      body: JSON.stringify({
        montoDeclarado: r2(numeroDesdeInput(contadoInput)),
        observaciones: document.getElementById('cierreObs').value.trim()
      })
    });
    cerrarCierre();
    const dif = Number(t.diferencia || 0);
    if (dif === 0) {
      avisar('Turno cerrado. La caja cuadró perfecto.', false, 5000);
    } else if (dif < 0) {
      avisar('Turno cerrado. Faltan ' + pesos(Math.abs(dif), true) + ' en la caja.', true, 6000);
    } else {
      avisar('Turno cerrado. Sobran ' + pesos(dif, true) + ' en la caja.', true, 6000);
    }
    estado.carrito = [];
    document.getElementById('posDescuento').value = 0;
    pintarCarrito();
    await cargarCaja();
  } catch (e) {
    avisar(e.message, true);
  }
}

function iniciarCaja() {
  document.getElementById('btnIrAVenta').addEventListener('click', () => mostrarVista('venta'));

  document.getElementById('movDestino').addEventListener('change', actualizarAyudaDestino);
  document.getElementById('btnIngreso').addEventListener('click', () => abrirMovimiento('INGRESO'));
  document.getElementById('btnEgreso').addEventListener('click', () => abrirMovimiento('EGRESO'));
  document.getElementById('btnCerrarMov').addEventListener('click', cerrarMovimiento);
  document.getElementById('btnCancelarMov').addEventListener('click', cerrarMovimiento);
  document.getElementById('btnGuardarMov').addEventListener('click', guardarMovimiento);
  document.getElementById('veloMovimiento').addEventListener('click', ev => {
    if (ev.target.id === 'veloMovimiento') cerrarMovimiento();
  });

  document.getElementById('btnCerrarAnular').addEventListener('click', cerrarAnular);
  document.getElementById('btnCancelarAnular').addEventListener('click', cerrarAnular);
  document.getElementById('btnConfirmarAnular').addEventListener('click', confirmarAnular);
  document.getElementById('veloAnular').addEventListener('click', ev => {
    if (ev.target.id === 'veloAnular') cerrarAnular();
  });

  document.getElementById('btnCerrarTurno').addEventListener('click', abrirCierre);
  document.getElementById('btnCerrarCierre').addEventListener('click', cerrarCierre);
  document.getElementById('btnCancelarCierre').addEventListener('click', cerrarCierre);
  document.getElementById('btnConfirmarCierre').addEventListener('click', confirmarCierre);
  document.getElementById('cierreContado').addEventListener('input', refrescarDiferencia);
  document.getElementById('veloCierre').addEventListener('click', ev => {
    if (ev.target.id === 'veloCierre') cerrarCierre();
  });
}

/* =============================================================
   REPORTES
   ============================================================= */

/** Convierte un Date a "aaaa-mm-dd" sin pasar por UTC. */
function aInput(d) {
  const p = n => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

function rangoElegido() {
  return {
    desde: document.getElementById('repDesde').value,
    hasta: document.getElementById('repHasta').value
  };
}

function aplicarAtajoFecha(clave) {
  const hoy = new Date();
  let desde = new Date(hoy);
  let hasta = new Date(hoy);

  if (clave === 'hoy') {
    // desde y hasta ya son hoy
  } else if (clave === 'semana') {
    desde.setDate(hoy.getDate() - 6);
  } else if (clave === 'mes') {
    desde = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
  } else if (clave === 'mes-pasado') {
    desde = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
    hasta = new Date(hoy.getFullYear(), hoy.getMonth(), 0);
  } else if (clave === 'anio') {
    desde = new Date(hoy.getFullYear(), 0, 1);
  }

  document.getElementById('repDesde').value = aInput(desde);
  document.getElementById('repHasta').value = aInput(hasta);
  cargarReporteActual();
}

function reporteActivo() {
  // El selector va calificado con [data-reporte] a proposito: las
  // solapas de Stock tambien son .pestana y aparecen antes en el HTML.
  const b = document.querySelector('.pestana[data-reporte][aria-current="page"]');
  return b ? b.dataset.reporte : 'ventas';
}

function mostrarReporte(nombre) {
  document.querySelectorAll('.pestana[data-reporte]').forEach(b => {
    if (b.dataset.reporte === nombre) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  document.querySelectorAll('.nav-subitem[data-reporte-ir]').forEach(b => {
    if (b.dataset.reporteIr === nombre) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  document.querySelectorAll('[id^="reporte-"]').forEach(d => {
    d.hidden = d.id !== 'reporte-' + nombre;
  });
  actualizarTituloSeccion('reportes');

  // Valorizado y Reposición son una "foto" de ahora mismo: el filtro de
  // fecha no les hace nada, así que mostrarlo ahí es solo ruido.
  const usaFecha = nombre !== 'valorizado' && nombre !== 'reposicion';
  document.getElementById('filtroFechaReportes').hidden = !usaFecha;
  document.getElementById('atajosFechaReportes').hidden = !usaFecha;
  document.getElementById('avisoSinFecha').hidden = usaFecha;

  cargarReporteActual();
}

function cargarReporteActual() {
  const cual = reporteActivo();
  if (cual === 'ventas') cargarReporteVentas();
  if (cual === 'ranking') cargarReporteRanking();
  if (cual === 'valorizado') cargarReporteValorizado();
  if (cual === 'reposicion') cargarReporteReposicion();
  if (cual === 'operativo') cargarReporteOperativo();
  if (cual === 'libro-iva') cargarReporteLibroIva();
}

/** Barrita de participación, para comparar de un vistazo. */
function barraPct(pct) {
  const v = Math.max(0, Math.min(100, Number(pct) || 0));
  return `<div class="barra-pct">
      <span class="barra-pista"><span class="barra-relleno" style="width:${v}%"></span></span>
      <span class="barra-valor">${v.toLocaleString('es-AR', { maximumFractionDigits: 1 })}%</span>
    </div>`;
}

/** Resumen corto de los artículos de una venta, uno por línea. */
function resumenArticulos(v) {
  if (!v.detalles || !v.detalles.length) return '<span class="mini-lista">—</span>';
  const primeros = v.detalles.slice(0, 2)
    .map(d => cantidad(d.cantidad) + '× ' + escapar(d.descripcion));
  const resto = v.detalles.length - 2;
  if (resto > 0) primeros.push('y ' + resto + ' más');
  return '<span class="mini-lista">' + primeros.join('<br>') + '</span>';
}

function resumenPagos(v) {
  const pagos = (v.pagos || []).filter(p => Number(p.monto) > 0);
  if (!pagos.length) return Number(v.total) === 0 ? 'Sin cargo' : '—';
  return '<div class="mini-pago">' +
    pagos.map(p => {
      const etiqueta = p.medio === 'VALE' && p.valeNumero ? 'Vale #' + p.valeNumero : p.medioEtiqueta;
      return '<span class="mini-pago-item">' + escapar(etiqueta) + ' ' + pesos(p.monto, true) + '</span>';
    }).join('') +
    '</div>';
}

/** El total, con una línea chica abajo si esa venta tuvo descuento. */
function totalConDescuento(v) {
  const desc = Number(v.descuento) || 0;
  if (desc <= 0) return pesos(v.total, true);
  return pesos(v.total, true) +
    '<div class="mini-descuento">desc. −' + pesos(desc, true) + '</div>';
}

/* ---------- Ventas por período ---------- */

async function cargarReporteVentas() {
  const { desde, hasta } = rangoElegido();
  if (!desde || !hasta) return;

  try {
    const d = await pedir(`${API}/reportes/ventas?desde=${desde}&hasta=${hasta}`);
    estado.repVentas = d;

    document.getElementById('repTotal').textContent = pesos(d.total);
    document.getElementById('repCantVentas').textContent =
      d.cantidadVentas + (d.cantidadVentas === 1 ? ' venta' : ' ventas') +
      (d.cantidadAnuladas ? ' · ' + d.cantidadAnuladas + ' anulada(s)' : '');
    // Neto: lo facturado menos lo devuelto (mas lo entregado en cambios).
    document.getElementById('repNeto').textContent =
      (Number(d.totalDevuelto) || Number(d.totalNuevoEnCambios))
        ? 'Devuelto ' + pesos(d.totalDevuelto) + ' · Neto ' + pesos(d.totalNeto) : '';
    document.getElementById('repTicket').textContent = pesos(d.ticketPromedio);
    document.getElementById('repEfectivo').textContent = pesos(d.totalEfectivo);

    const total = Number(d.total) || 0;
    const efe = Number(d.totalEfectivo) || 0;
    const ele = (Number(d.totalTarjeta) || 0) + (Number(d.totalTransferencia) || 0);

    document.getElementById('repEfectivoPct').textContent = total
      ? Math.round(efe * 100 / total) + '% del total' : '—';
    document.getElementById('repElectronico').textContent = pesos(ele);
    document.getElementById('repElectronicoDet').textContent =
      'Tarjeta ' + pesos(d.totalTarjeta) + ' · Transf. ' + pesos(d.totalTransferencia);
    // v5.12.5: lo cobrado con vale (antes no aparecia y los medios no sumaban el total).
    document.getElementById('repVale').textContent = pesos(d.totalVale || 0);

    // --- día por día ---
    const cuerpoDia = document.getElementById('tablaPorDia');
    const vacioDia = document.getElementById('vacioPorDia');
    const maxDia = d.porDia.reduce((m, f) => Math.max(m, Number(f.total)), 0);

    if (!d.porDia.length) {
      cuerpoDia.innerHTML = '';
      vacioDia.hidden = false;
    } else {
      vacioDia.hidden = true;
      cuerpoDia.innerHTML = d.porDia.map(f => {
        const p = f.dia.split('-');
        return `<tr>
            <td>${p[2]}/${p[1]}/${p[0]}</td>
            <td class="num">${f.ventas}</td>
            <td class="num">${pesos(f.total, true)}</td>
            <td>${barraPct(maxDia ? Number(f.total) * 100 / maxDia : 0)}</td>
          </tr>`;
      }).join('');
    }

    // --- listado completo ---
    document.getElementById('conteoVentasPeriodo').textContent =
      d.ventas.length ? d.ventas.length + '' : '';
    document.getElementById('tablaVentasPeriodo').innerHTML = d.ventas.map(v => `
      <tr class="${v.estado === 'ANULADA' ? 'fila-anulada' : ''}">
        <td class="num">#${escapar(v.numero)}</td>
        <td class="num">${fechaHora(v.fechaHora)}</td>
        <td>${escapar(v.vendedor || v.responsable || '—')}</td>
        <td>${escapar(v.clienteNombre || 'Genérico')}</td>
        <td>${resumenArticulos(v)}</td>
        <td>${v.estado === 'ANULADA'
              ? '<span class="chip">anulada</span>' : resumenPagos(v)}</td>
        <td class="num">${v.estado === 'ANULADA' ? pesos(v.total, true) : totalConDescuento(v)}</td>
      </tr>`).join('');

  } catch (e) {
    avisar('No se pudo cargar el reporte: ' + e.message, true);
  }
}

/* ---------- Ranking ---------- */

const TITULOS_RANKING = {
  UNIDADES: 'Los que más se vendieron',
  FACTURADO: 'Los que más facturan',
  GANANCIA: 'Los que más ganancia dejan'
};

async function cargarReporteRanking() {
  const { desde, hasta } = rangoElegido();
  if (!desde || !hasta) return;
  const orden = document.getElementById('rankingOrden').value;

  try {
    const d = await pedir(`${API}/reportes/ranking?desde=${desde}&hasta=${hasta}&limite=30&orden=${orden}`);
    estado.repRanking = d;
    const cuerpo = document.getElementById('tablaRanking');
    const vacio = document.getElementById('vacioRanking');

    document.getElementById('rankingTitulo').textContent =
      TITULOS_RANKING[d.orden] || TITULOS_RANKING.UNIDADES;
    document.getElementById('conteoRanking').textContent =
      d.filas.length ? d.filas.length + ' artículos' : '';

    if (!d.filas.length) {
      cuerpo.innerHTML = '';
      vacio.hidden = false;
      return;
    }
    vacio.hidden = true;

    cuerpo.innerHTML = d.filas.map((f, i) => `
      <tr>
        <td class="num"><span class="puesto">${i + 1}</span></td>
        <td class="col-descripcion">
          <div class="desc-principal">${escapar(f.descripcion)}</div>
          <div class="desc-secundaria">${f.apariciones} ${f.apariciones === 1 ? 'venta' : 'ventas'}</div>
        </td>
        <td class="num">${cantidad(f.unidades)}</td>
        <td class="num">${pesos(f.facturado, true)}</td>
        <td class="num">${f.ganancia == null
          ? '<span class="desc-secundaria" title="Hay ventas anteriores a la versión 5.12.2 que no guardaron el costo de ese día: no se puede calcular una ganancia confiable.">No disponible</span>'
          : pesos(f.ganancia, true)}</td>
        <td>${barraPct(f.participacion)}</td>
      </tr>`).join('');

  } catch (e) {
    avisar('No se pudo cargar el ranking: ' + e.message, true);
  }
}

/* ---------- Valorizado ---------- */

async function cargarReporteValorizado() {
  try {
    const d = await pedir(API + '/reportes/valorizado');

    document.getElementById('valCosto').textContent = pesos(d.totalCosto);
    document.getElementById('valVenta').textContent = pesos(d.totalVenta);
    document.getElementById('valMargen').textContent = pesos(d.totalMargen);

    const costo = Number(d.totalCosto) || 0;
    document.getElementById('valMargenPct').textContent = costo
      ? Math.round(Number(d.totalMargen) * 100 / costo) + '% sobre el costo'
      : 'Sin mercadería cargada';

    const maximo = d.filas.reduce((m, f) => Math.max(m, Number(f.costo)), 0);

    document.getElementById('tablaValorizado').innerHTML = d.filas.map(f => `
      <tr>
        <td>
          <div class="desc-principal">${escapar(f.rubro)}</div>
          <div class="desc-secundaria">${maximo
            ? Math.round(Number(f.costo) * 100 / maximo) + '% del rubro más grande' : ''}</div>
        </td>
        <td class="num">${f.articulos}</td>
        <td class="num">${cantidad(f.unidades)}</td>
        <td class="num">${pesos(f.costo, true)}</td>
        <td class="num">${pesos(f.venta, true)}</td>
        <td class="num">${pesos(f.margen, true)}</td>
      </tr>`).join('');

  } catch (e) {
    avisar('No se pudo cargar el valorizado: ' + e.message, true);
  }
}

/* ---------- Reposición ---------- */

async function cargarReporteReposicion() {
  try {
    const d = await pedir(API + '/reportes/reposicion');
    estado.repReposicion = d;

    document.getElementById('repoCantidad').textContent = d.cantidad;
    document.getElementById('repoNegativo').textContent = d.enNegativo;
    document.getElementById('repoCosto').textContent = pesos(d.costoTotal);

    document.getElementById('repoCajaCantidad').classList.toggle('alarma', d.cantidad > 0);
    document.getElementById('repoCajaNegativo').classList.toggle('alarma', d.enNegativo > 0);

    const cuerpo = document.getElementById('tablaReposicion');
    const vacio = document.getElementById('vacioReposicion');

    if (!d.filas.length) {
      cuerpo.innerHTML = '';
      vacio.hidden = false;
      return;
    }
    vacio.hidden = true;

    cuerpo.innerHTML = d.filas.map(f => `
      <tr class="fila-baja">
        <td class="col-descripcion">
          <div class="desc-principal">${escapar(f.descripcion)}</div>
          <div class="desc-secundaria">${escapar(f.marca)}</div>
        </td>
        <td>${escapar(f.rubro)}</td>
        <td class="num ${f.enNegativo ? 'stock-bajo' : ''}">
          ${cantidad(f.stock)} ${escapar(f.unidadAbreviatura || '')}
        </td>
        <td class="num">${cantidad(f.stockMinimo)}</td>
        <td class="num">${cantidad(f.areponer ?? f.aReponer)}</td>
        <td class="num">${pesos(f.costoReposicion, true)}</td>
      </tr>`).join('');

  } catch (e) {
    avisar('No se pudo cargar la reposición: ' + e.message, true);
  }
}

/* ---------- Vendedores y horarios (mismo rango de fecha, con hora extra) ---------- */

/** ISO local (sin Z) para mandar al backend, tal cual lo interpreta como hora local. */
function isoLocal(fecha, hora) {
  return fecha + 'T' + (hora || '00:00') + ':00';
}

async function cargarReporteOperativo() {
  const { desde: df, hasta: hf } = rangoElegido();
  if (!df || !hf) return;

  const desde = isoLocal(df, document.getElementById('opDesdeHora').value || '00:00');
  const hasta = isoLocal(hf, document.getElementById('opHastaHora').value || '23:59');

  try {
    const d = await pedir(`${API}/reportes/operativo?desde=${encodeURIComponent(desde)}` +
      `&hasta=${encodeURIComponent(hasta)}&limite=15`);

    llenarTabla('tablaOpRanking', 'vacioOpRanking', d.masVendidos, f => `
      <tr>
        <td class="col-descripcion">${escapar(f.descripcion)}</td>
        <td class="num">${cantidad(f.unidades)}</td>
        <td class="num">${pesos(f.facturado, true)}</td>
        <td class="num">${f.apariciones}</td>
      </tr>`);

    llenarTabla('tablaOpVendedor', 'vacioOpVendedor', d.porVendedor, f => `
      <tr>
        <td>${escapar(f.nombre || 'Sin usuario')}</td>
        <td class="num">${f.cantidadVentas}</td>
        <td class="num">${pesos(f.totalVendido, true)}</td>
      </tr>`);

    llenarTabla('tablaOpTurno', 'vacioOpTurno', d.porTurno, f => `
      <tr>
        <td class="num">${escapar(f.caja)}</td>
        <td>${escapar(f.responsable || 'Sin usuario')}</td>
        <td class="num">${fechaHora(f.fechaApertura)}</td>
        <td class="num">${f.cantidadVentas}</td>
        <td class="num">${pesos(f.totalVendido, true)}</td>
      </tr>`);

    const totalHoras = d.porHora.reduce((acc, f) => acc + Number(f.totalVendido), 0);
    llenarTabla('tablaOpHora', 'vacioOpHora', d.porHora, f => `
      <tr>
        <td>${String(f.hora).padStart(2, '0')} a ${String((f.hora + 1) % 24).padStart(2, '0')} hs</td>
        <td class="num">${f.cantidadVentas}</td>
        <td class="num">${pesos(f.totalVendido, true)}</td>
        <td>${barraPct(totalHoras ? (Number(f.totalVendido) / totalHoras) * 100 : 0)}</td>
      </tr>`);
  } catch (e) {
    avisar('No se pudo cargar el reporte: ' + e.message, true);
  }
}

/**
 * Libro IVA ventas interno: solo ventas con Factura A o B, con el neto e
 * IVA que se calcularon al cobrar. Ver la nota en el HTML: no reemplaza
 * al libro oficial de ARCA hasta que haya conexion real (Fase 2).
 */
async function cargarReporteLibroIva() {
  const { desde, hasta } = rangoElegido();
  if (!desde || !hasta) return;

  try {
    const d = await pedir(`${API}/reportes/libro-iva?desde=${desde}&hasta=${hasta}`);
    estado.repLibroIva = d;

    document.getElementById('libroIvaNeto').textContent = pesos(d.totalNeto);
    document.getElementById('libroIvaIva').textContent = pesos(d.totalIva);
    document.getElementById('libroIvaTotal').textContent = pesos(d.totalGeneral);
    document.getElementById('libroIvaCant').textContent =
      d.filas.length + (d.filas.length === 1 ? ' venta con factura' : ' ventas con factura');

    llenarTabla('tablaLibroIva', 'vacioLibroIva', d.filas, f => `
      <tr>
        <td class="num">#${escapar(f.numero)}</td>
        <td>${fechaHora(f.fechaHora)}</td>
        <td>${f.tipoComprobante === 'FACTURA_A' ? 'Factura A' : f.tipoComprobante === 'FACTURA_C' ? 'Factura C' : 'Factura B'}</td>
        <td>${escapar(f.clienteNombre || 'Consumidor Final')}</td>
        <td>${escapar(f.clienteCuit || '—')}</td>
        <td class="num">${pesos(f.neto, true)}</td>
        <td class="num">${pesos(f.iva, true)}</td>
        <td class="num">${pesos(f.total, true)}</td>
        <td>${f.cae ? escapar(f.cae) : '<strong style="color:var(--rojo, #c0392b)">SIN CAE</strong>'}</td>
      </tr>`);
    const sinCae = d.filas.filter(f => !f.cae).length;
    if (sinCae > 0) {
      document.getElementById('libroIvaCant').textContent +=
        ' · ' + sinCae + (sinCae === 1 ? ' sin CAE (no es una factura válida)' : ' sin CAE (no son facturas válidas)');
    }
  } catch (e) {
    avisar('No se pudo cargar el reporte: ' + e.message, true);
  }
}

/** Repite el patrón "tabla con vacío" que usan los 4 bloques de arriba. */
function llenarTabla(idTabla, idVacio, filas, armarFila) {
  const cuerpo = document.getElementById(idTabla);
  const vacio = document.getElementById(idVacio);
  if (!filas || !filas.length) {
    cuerpo.innerHTML = '';
    vacio.hidden = false;
    return;
  }
  vacio.hidden = true;
  cuerpo.innerHTML = filas.map(armarFila).join('');
}

/* ---------- Detalle de un turno ---------- */

async function abrirDetalleTurno(id) {
  try {
    const d = await pedir(API + '/reportes/turnos/' + id);
    const t = d.turno;

    document.getElementById('turnoDetTitulo').textContent = 'Turno #' + t.id;
    document.getElementById('turnoDetSub').textContent =
      t.responsable + ' · ' + fechaHora(t.fechaApertura) +
      (t.fechaCierre ? ' a ' + fechaHora(t.fechaCierre) : ' · todavía abierto');

    document.getElementById('turnoDetVendido').textContent = pesos(d.totalVendido);
    document.getElementById('turnoDetVentas').textContent =
      d.cantidadVentas + (d.cantidadVentas === 1 ? ' venta' : ' ventas') +
      (d.cantidadAnuladas ? ' · ' + d.cantidadAnuladas + ' anulada(s)' : '');
    document.getElementById('turnoDetEfectivo').textContent = pesos(d.totalEfectivo);

    const dif = t.diferencia === null || t.diferencia === undefined ? null : Number(t.diferencia);
    const elDif = document.getElementById('turnoDetDif');
    elDif.textContent = dif === null ? '—' : (dif > 0 ? '+' : '') + pesos(dif, true);
    elDif.classList.toggle('monto-negativo', dif !== null && dif !== 0);
    document.getElementById('turnoDetDifNota').textContent =
      dif === null ? 'El turno sigue abierto'
        : dif === 0 ? 'La caja cuadró'
        : dif < 0 ? 'Faltó plata en el cajón' : 'Sobró plata en el cajón';

    const variosDias = turnoDeVariosDias(t);
    document.getElementById('turnoDetMovimientos').innerHTML = d.movimientos.map(m => `
      <tr>
        <td class="num">${horaFila(m.fechaHora, variosDias)}</td>
        <td>
          <div class="desc-principal">${escapar(m.concepto || m.tipoEtiqueta)}</div>
          <div class="desc-secundaria">${escapar(m.tipoEtiqueta)}${m.responsable ? ' · ' + escapar(m.responsable) : ''}</div>
        </td>
        <td class="num ${Number(m.monto) < 0 ? 'monto-negativo' : ''}">
          ${Number(m.monto) < 0 ? '−' : ''}${pesos(Math.abs(Number(m.monto)), true)}
        </td>
      </tr>`).join('');

    const cuerpoV = document.getElementById('turnoDetVentasTabla');
    const vacioV = document.getElementById('turnoDetVacio');

    if (!d.ventas.length) {
      cuerpoV.innerHTML = '';
      vacioV.hidden = false;
    } else {
      vacioV.hidden = true;
      cuerpoV.innerHTML = d.ventas.map(v => `
        <tr class="${v.estado === 'ANULADA' ? 'fila-anulada' : ''}">
          <td class="num">#${escapar(v.numero)}</td>
          <td class="num">${horaFila(v.fechaHora, variosDias)}</td>
          <td>${resumenArticulos(v)}</td>
          <td>${v.estado === 'ANULADA'
                ? '<span class="chip">anulada</span>' : resumenPagos(v)}</td>
          <td class="num">${v.estado === 'ANULADA' ? pesos(v.total, true) : totalConDescuento(v)}</td>
        </tr>`).join('');
    }

    const obs = document.getElementById('turnoDetObs');
    obs.textContent = t.observaciones ? 'Observaciones: ' + t.observaciones : '';

    document.getElementById('veloTurno').hidden = false;
  } catch (e) {
    avisar(e.message, true);
  }
}

function cerrarDetalleTurno() {
  document.getElementById('veloTurno').hidden = true;
}

/* ---------- Descargas ---------- */

function descargarCsv(ruta) {
  // Se abre en una pestaña efímera para que el navegador maneje la descarga.
  // Demo: el archivo lo arma el navegador (no hay servidor).
  window.MostradorDemo.descargarCsv(ruta);
  avisar('Descargando el archivo. Se abre con Excel.');
}

function iniciarReportes() {
  // Arranca mostrando el mes en curso.
  const hoy = new Date();
  document.getElementById('repDesde').value =
    aInput(new Date(hoy.getFullYear(), hoy.getMonth(), 1));
  document.getElementById('repHasta').value = aInput(hoy);

  document.querySelectorAll('.pestana[data-reporte]').forEach(b => {
    b.addEventListener('click', () => mostrarReporte(b.dataset.reporte));
  });

  document.querySelectorAll('[data-rango]').forEach(b => {
    b.addEventListener('click', () => aplicarAtajoFecha(b.dataset.rango));
  });

  document.getElementById('btnAplicarRango').addEventListener('click', cargarReporteActual);
  document.getElementById('repDesde').addEventListener('change', cargarReporteActual);
  document.getElementById('repHasta').addEventListener('change', cargarReporteActual);

  document.getElementById('btnCsvVentas').addEventListener('click', () => {
    // Bajar un archivo con el encabezado solo es peor que no bajar nada:
    // la persona lo abre, lo ve vacio y no sabe si fallo el sistema o si
    // de verdad no hubo ventas.
    if (estado.repVentas && !estado.repVentas.ventas.length) {
      avisar('No hubo ventas en este período, no hay nada que exportar.', true);
      return;
    }
    const { desde, hasta } = rangoElegido();
    descargarCsv(`${API}/reportes/ventas.csv?desde=${desde}&hasta=${hasta}`);
  });

  document.getElementById('btnCsvRanking').addEventListener('click', () => {
    if (estado.repRanking && !estado.repRanking.filas.length) {
      avisar('No hubo ventas en este período, no hay ranking que exportar.', true);
      return;
    }
    const { desde, hasta } = rangoElegido();
    const orden = document.getElementById('rankingOrden').value;
    descargarCsv(`${API}/reportes/ranking.csv?desde=${desde}&hasta=${hasta}&orden=${orden}`);
  });

  document.getElementById('rankingOrden').addEventListener('change', cargarReporteRanking);

  document.getElementById('btnCsvReposicion').addEventListener('click', () => {
    if (estado.repReposicion && !estado.repReposicion.filas.length) {
      avisar('No falta reponer nada, no hay nada que exportar.', true);
      return;
    }
    descargarCsv(API + '/reportes/reposicion.csv');
  });

  document.getElementById('btnCsvLibroIva').addEventListener('click', () => {
    if (estado.repLibroIva && !estado.repLibroIva.filas.length) {
      avisar('No hubo ventas con factura en este período, no hay nada que exportar.', true);
      return;
    }
    const { desde, hasta } = rangoElegido();
    descargarCsv(`${API}/reportes/libro-iva.csv?desde=${desde}&hasta=${hasta}`);
  });

  document.getElementById('btnCerrarTurnoDet').addEventListener('click', cerrarDetalleTurno);
  document.getElementById('btnCerrarTurnoDet2').addEventListener('click', cerrarDetalleTurno);
  document.getElementById('veloTurno').addEventListener('click', ev => {
    if (ev.target.id === 'veloTurno') cerrarDetalleTurno();
  });

  // Vendedores y horarios: usa el mismo rango de fecha de arriba, mas
  // estos dos campos de hora, propios de esta pestaña.
  document.getElementById('opDesdeHora').addEventListener('change', () => {
    if (reporteActivo() === 'operativo') cargarReporteOperativo();
  });
  document.getElementById('opHastaHora').addEventListener('change', () => {
    if (reporteActivo() === 'operativo') cargarReporteOperativo();
  });
}

/* =============================================================
   STOCK
   ============================================================= */

/* Los tres carritos de operaciones de inventario. */
estado.stock = {
  ingreso: [], ajuste: [], salida: [],
  recuentoTodos: [], recuentoContado: {},
  ingresosLista: [], ingresosAbiertos: new Set()
};

function solapaStock() {
  const b = document.querySelector('.pestana[data-stock][aria-current="page"]');
  return b ? b.dataset.stock : 'ingreso';
}

function mostrarSolapaStock(nombre) {
  document.querySelectorAll('.pestana[data-stock]').forEach(b => {
    if (b.dataset.stock === nombre) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  document.querySelectorAll('.nav-subitem[data-stock-ir]').forEach(b => {
    if (b.dataset.stockIr === nombre) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  });
  document.querySelectorAll('[id^="stock-"]').forEach(d => {
    d.hidden = d.id !== 'stock-' + nombre;
  });
  actualizarTituloSeccion('stock');

  if (nombre === 'ingreso') {
    cargarIngresos();
    document.getElementById('ingBuscar').focus();
  }
  if (nombre === 'ajuste') document.getElementById('ajBuscar').focus();
  if (nombre === 'recuento') cargarRecuento();
  if (nombre === 'salida') document.getElementById('salBuscar').focus();
  if (nombre === 'movimientos') cargarMovimientosStock();
}

/**
 * Buscador compartido por las tres operaciones.
 * Enter busca el código exacto (el lector manda Enter al final);
 * si no es un código, filtra por texto.
 */
function conectarBuscadorStock(idInput, idSugerencias, alElegir, ofrecerCrear) {
  const input = document.getElementById(idInput);
  const caja = document.getElementById(idSugerencias);
  let temporizador = null;

  function ocultar() { caja.hidden = true; }

  function pintar(lista) {
    if (!lista.length) { ocultar(); return; }
    caja.innerHTML = lista.slice(0, 8).map((a, i) => `
      <div class="sugerencia" data-i="${i}">
        <div class="izq">
          <div class="nombre">${escapar(a.descripcion)}</div>
          <div class="meta">${escapar(a.marcaNombre || 'sin marca')}${
            a.controlaStock ? ' · stock ' + cantidad(a.stock) : ' · servicio'}</div>
        </div>
        <div class="precio num">${pesos(a.precioVenta, true)}</div>
      </div>`).join('');
    caja.hidden = false;
    caja.querySelectorAll('[data-i]').forEach(el => {
      el.addEventListener('click', () => {
        alElegir(lista[Number(el.dataset.i)]);
        input.value = '';
        ocultar();
        input.focus();
      });
    });
  }

  input.addEventListener('input', () => {
    clearTimeout(temporizador);
    const texto = input.value.trim();
    if (texto.length < 2) { ocultar(); return; }
    temporizador = setTimeout(async () => {
      try {
        pintar(await pedir(API + '/articulos?q=' + encodeURIComponent(texto)));
      } catch (e) { /* el buscador no debe molestar */ }
    }, 200);
  });

  // v5.12.5: igual que en la venta, el codigo se toma y el campo se vacia al
  // instante, y cada escaneo se procesa en orden. Antes, un segundo escaneo
  // hecho mientras el servidor respondia el primero se perdia.
  let filaEscaneos = Promise.resolve();
  const devolverTexto = texto => { if (!input.value) input.value = texto; };

  const procesar = async texto => {
    try {
      const a = await pedir(API + '/articulos/codigo/' + encodeURIComponent(texto));
      alElegir(a);
      return;
    } catch (e) {
      if (e.status !== 404) { devolverTexto(texto); avisar(e.message, true); return; }
    }

    try {
      const lista = await pedir(API + '/articulos?q=' + encodeURIComponent(texto));
      if (lista.length === 1) {
        alElegir(lista[0]);
      } else if (!lista.length) {
        // En una compra, que el producto no exista es lo NORMAL: acaba de
        // llegar. Se ofrece crearlo sin salir de la pantalla.
        if (ofrecerCrear) {
          abrirArtCompra(texto);
          return;
        }
        devolverTexto(texto);
        avisar('No encontré ningún artículo con "' + texto + '".', true);
      } else {
        devolverTexto(texto);
        pintar(lista);
      }
    } catch (e) {
      devolverTexto(texto);
      avisar(e.message, true);
    }
  };

  input.addEventListener('keydown', ev => {
    if (ev.key === 'Escape') { input.value = ''; ocultar(); return; }
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    clearTimeout(temporizador);

    const texto = input.value.trim();
    if (!texto) return;
    input.value = '';
    ocultar();
    filaEscaneos = filaEscaneos.then(() => procesar(texto)).catch(e => avisar(e.message, true));
  });

  document.addEventListener('click', ev => {
    if (!ev.target.closest('#' + idSugerencias) && ev.target !== input) ocultar();
  });
}

/* ==========================================================
   COMPRAS

   El flujo natural de un comercio: llega el remito, se carga lo
   que vino, y de ahí sale el stock y el precio de venta.
   ========================================================== */

/** Margen actual del artículo, como sugerencia de arranque. */
function margenActual(a) {
  const costo = Number(a.precioCosto) || 0;
  const venta = Number(a.precioVenta) || 0;
  if (costo <= 0) return 0;
  return Math.round(((venta - costo) / costo) * 1000) / 10;
}

/** El margen del rubro manda sobre el del artículo. */
function margenSugerido(a) {
  const rubro = estado.rubros.find(r => r.id === a.rubroId);
  if (rubro && rubro.margenSugerido !== null && rubro.margenSugerido !== undefined) {
    return Number(rubro.margenSugerido);
  }
  return margenActual(a);
}

function agregarAIngreso(a) {
  const existente = estado.stock.ingreso.find(i => i.articuloId === a.id);
  if (existente) {
    existente.cantidad = r2(existente.cantidad + 1);
  } else {
    estado.stock.ingreso.push({
      articuloId: a.id,
      descripcion: a.descripcion,
      codigoBarras: a.codigoBarras,
      // Arranca vacía a propósito: que se note si te olvidaste de
      // escribir cuánto vino, en vez de quedar en 1 sin que se note.
      cantidad: null,
      costo: Number(a.precioCosto) || 0,
      ventaActual: Number(a.precioVenta) || 0,
      margen: margenSugerido(a),
      precioManual: null,
      unidadAbreviatura: a.unidadAbreviatura || '',
      esNuevo: false
    });
  }
  pintarIngreso();
}

/**
 * Reparte el flete entre los renglones.
 * Se hace igual que en el servidor para que lo que se ve en pantalla
 * sea exactamente lo que se va a guardar.
 */
function calcularCompra() {
  const items = estado.stock.ingreso;
  const envio = numeroDesdeInput(document.getElementById('ingEnvio'));
  const otros = numeroDesdeInput(document.getElementById('ingOtros'));
  const metodo = document.getElementById('ingProrrateo').value;
  const repartir = document.getElementById('ingRepartir').checked;
  const redondeo = document.getElementById('ingRedondeo').value;
  const gastos = r2(envio + otros);

  const subtotal = items.reduce((acc, i) => acc + r2(i.cantidad * i.costo), 0);
  const unidades = items.reduce((acc, i) => acc + Number(i.cantidad), 0);

  let repartido = 0;
  items.forEach((i, idx) => {
    const sub = r2(i.cantidad * i.costo);
    let gasto;
    if (!repartir || !gastos || !items.length) {
      gasto = 0;
    } else if (idx === items.length - 1) {
      gasto = r2(gastos - repartido);
    } else if (metodo === 'POR_UNIDADES') {
      gasto = unidades ? r2(gastos * i.cantidad / unidades) : 0;
    } else {
      gasto = subtotal ? r2(gastos * sub / subtotal) : 0;
    }
    repartido = r2(repartido + gasto);

    i.subtotal = sub;
    i.gasto = gasto;
    i.costoReal = i.cantidad ? r2((sub + gasto) / i.cantidad) : 0;
    // El redondeo solo se aplica al precio calculado por margen: lo que
    // se escribe a mano en "Precio manual" manda tal cual se tipeó.
    i.precioCalculado = i.precioManual !== null && i.precioManual > 0
      ? r2(i.precioManual)
      : redondearPrecio(i.costoReal * (1 + (Number(i.margen) || 0) / 100), redondeo);
  });

  return { subtotal: r2(subtotal), gastos, total: r2(subtotal + gastos), unidades };
}

function pintarIngreso() {
  const cuerpo = document.getElementById('tablaIngreso');
  const vacio = document.getElementById('vacioIngreso');
  const items = estado.stock.ingreso;

  const t = calcularCompra();
  document.getElementById('ingSubtotal').textContent = pesos(t.subtotal, true);

  // Sin articulos, mostrar el flete como "total de la compra" hace creer
  // que ya se cargo algo. Hasta que haya un renglon, el total es cero.
  document.getElementById('ingTotal').textContent =
    pesos(items.length ? t.total : 0, true);

  // Explicar en plata, no en concepto, qué se hace con los gastos.
  const aviso = document.getElementById('avisoProrrateo');
  const repartir = document.getElementById('ingRepartir').checked;
  if (t.gastos > 0 && items.length && repartir) {
    const metodo = document.getElementById('ingProrrateo').value;
    aviso.textContent = metodo === 'POR_UNIDADES'
      ? 'Se reparten ' + pesos(t.gastos, true) + ' entre ' + cantidad(t.unidades) +
        ' unidades: ' + pesos(r2(t.gastos / (t.unidades || 1)), true) + ' por unidad.'
      : 'Se reparten ' + pesos(t.gastos, true) +
        ' proporcionalmente al valor de cada producto.';
  } else if (t.gastos > 0 && items.length) {
    aviso.textContent = 'Se suman ' + pesos(t.gastos, true) + ' al total de la compra, sin ' +
      'repartirlos entre los productos: el costo de cada uno queda tal cual lo cargaste.';
  } else {
    aviso.textContent = '';
  }

  if (!items.length) {
    cuerpo.innerHTML = '';
    vacio.hidden = false;
    return;
  }
  vacio.hidden = true;

  cuerpo.innerHTML = items.map((i, idx) => `
      <tr>
        <td class="col-descripcion">
          <div class="desc-principal">${escapar(i.descripcion)}
            ${i.esNuevo ? '<span class="chip chip-ingreso">nuevo</span>' : ''}</div>
          <div class="desc-secundaria">${escapar(i.codigoBarras || 'sin código')}</div>
        </td>
        <td class="centro">
          <input type="number" class="celda-input chica" min="0.001" step="0.001"
                 value="${i.cantidad === null || i.cantidad === undefined ? '' : i.cantidad}"
                 placeholder="Cantidad" data-ing-cant="${idx}">
        </td>
        <td class="num">
          <input type="number" class="celda-input" min="0" step="0.01"
                 value="${i.costo}" data-ing-costo="${idx}">
        </td>
        <td class="num desc-secundaria">${i.gasto ? '+' + pesos(i.gasto, true) : '—'}</td>
        <td class="num"><strong>${pesos(i.costoReal, true)}</strong></td>
        <td class="centro">
          <input type="number" class="celda-input chica" step="0.1"
                 value="${i.margen}" data-ing-margen="${idx}"
                 ${i.precioManual !== null ? 'disabled' : ''}>
        </td>
        <td class="num">
          <input type="number" class="celda-input" min="0" step="0.01"
                 value="${i.precioCalculado}" data-ing-precio="${idx}"
                 title="Si lo escribís a mano, manda sobre el margen">
        </td>
        <td class="num">${pesos(i.subtotal, true)}</td>
        <td class="num">
          <button class="btn-icono btn-peligro" data-ing-quitar="${idx}"
                  title="Quitar" aria-label="Quitar">✕</button>
        </td>
      </tr>`).join('');

  // Mientras se escribe, las cuentas de la fila y los totales se actualizan
  // en vivo (sin redibujar la tabla, para no perder el cursor).
  const refrescarEnVivo = () => {
    const tt = calcularCompra();
    document.getElementById('ingSubtotal').textContent = pesos(tt.subtotal, true);
    document.getElementById('ingTotal').textContent = pesos(tt.total, true);
    cuerpo.querySelectorAll('tr').forEach((tr, k) => {
      const it = items[k];
      if (!it) return;
      const celdas = tr.children;
      celdas[3].textContent = it.gasto ? '+' + pesos(it.gasto, true) : '—';
      celdas[4].innerHTML = '<strong>' + pesos(it.costoReal, true) + '</strong>';
      const precio = celdas[6].querySelector('input');
      if (precio && precio !== document.activeElement) precio.value = it.precioCalculado;
      celdas[7].textContent = pesos(it.subtotal, true);
    });
  };
  cuerpo.querySelectorAll('[data-ing-cant]').forEach(inp => {
    inp.addEventListener('input', () => {
      const it = items[Number(inp.dataset.ingCant)];
      if (!it) return;
      it.cantidad = Number(inp.value) || 0;
      refrescarEnVivo();
    });
  });
  cuerpo.querySelectorAll('[data-ing-costo]').forEach(inp => {
    inp.addEventListener('input', () => {
      const it = items[Number(inp.dataset.ingCosto)];
      if (!it) return;
      it.costo = Number(inp.value) || 0;
      refrescarEnVivo();
    });
  });

  cuerpo.querySelectorAll('[data-ing-cant]').forEach(inp => {
    inp.addEventListener('change', () => {
      const idx = Number(inp.dataset.ingCant);
      const n = Number(inp.value);
      if (!(n > 0)) items.splice(idx, 1);
      else items[idx].cantidad = n;
      pintarIngreso();
    });
  });

  cuerpo.querySelectorAll('[data-ing-costo]').forEach(inp => {
    inp.addEventListener('change', () => {
      items[Number(inp.dataset.ingCosto)].costo = Number(inp.value) || 0;
      pintarIngreso();
    });
  });

  cuerpo.querySelectorAll('[data-ing-margen]').forEach(inp => {
    inp.addEventListener('change', () => {
      const i = items[Number(inp.dataset.ingMargen)];
      i.margen = Number(inp.value) || 0;
      i.precioManual = null;   // el margen vuelve a mandar
      pintarIngreso();
    });
  });

  // Escribir el precio a mano gana sobre el margen: es la forma natural
  // de decir "este va a 9.900 porque es el precio de la calle".
  cuerpo.querySelectorAll('[data-ing-precio]').forEach(inp => {
    inp.addEventListener('change', () => {
      const i = items[Number(inp.dataset.ingPrecio)];
      const v = Number(inp.value) || 0;
      i.precioManual = v > 0 ? v : null;
      if (v > 0 && i.costoReal > 0) {
        i.margen = Math.round(((v - i.costoReal) / i.costoReal) * 1000) / 10;
      }
      pintarIngreso();
    });
  });

  cuerpo.querySelectorAll('[data-ing-quitar]').forEach(b => {
    b.addEventListener('click', () => {
      items.splice(Number(b.dataset.ingQuitar), 1);
      pintarIngreso();
    });
  });
}

/* ---------- Compras en borrador ----------
 * Se guardan en localStorage (por computadora, no en el servidor): para
 * cuando se empieza a cargar una compra larga y hay que dejarla a medias
 * para seguir despues, sin perder lo ya tipeado. */
const CLAVE_BORRADORES_COMPRA = 'mostrador.borradoresCompra';

function leerBorradoresCompra() {
  try {
    const crudo = localStorage.getItem(CLAVE_BORRADORES_COMPRA);
    const lista = crudo ? JSON.parse(crudo) : [];
    return Array.isArray(lista) ? lista : [];
  } catch (e) {
    return [];
  }
}

function guardarBorradoresCompra(lista) {
  try {
    localStorage.setItem(CLAVE_BORRADORES_COMPRA, JSON.stringify(lista));
  } catch (e) {
    avisar('No se pudo guardar en esta computadora (¿espacio lleno?).', true);
  }
  actualizarConteoBorradoresCompra();
}

function actualizarConteoBorradoresCompra() {
  const n = leerBorradoresCompra().length;
  const el = document.getElementById('conteoBorradoresCompra');
  if (el) el.textContent = n ? ' (' + n + ')' : '';
}

async function guardarBorradorCompraActual() {
  if (!estado.stock.ingreso.length) {
    avisar('No hay nada cargado para guardar como borrador.', true);
    return;
  }
  const selProveedor = document.getElementById('ingProveedorSel');
  const proveedorNombre = selProveedor.value && selProveedor.selectedOptions[0] ? selProveedor.selectedOptions[0].textContent : '';
  const sugerido = 'Compra' + (proveedorNombre ? ' de ' + proveedorNombre : '') + ' - ' +
    new Date().toLocaleDateString('es-AR');
  const nombre = await pedirTexto('¿Con qué nombre lo guardamos, para reconocerlo después?', sugerido, { titulo: 'Guardar borrador' });
  if (nombre === null) return; // canceló

  const borrador = {
    id: 'b' + Date.now(),
    nombre: (nombre || sugerido).trim() || sugerido,
    fecha: new Date().toISOString(),
    proveedorId: selProveedor.value || null,
    remito: document.getElementById('ingRemito').value,
    observaciones: document.getElementById('ingObs').value,
    envio: numeroDesdeInput(document.getElementById('ingEnvio')),
    otros: numeroDesdeInput(document.getElementById('ingOtros')),
    repartir: document.getElementById('ingRepartir').checked,
    metodoProrrateo: document.getElementById('ingProrrateo').value,
    redondeo: document.getElementById('ingRedondeo').value,
    items: estado.stock.ingreso
  };

  const lista = leerBorradoresCompra();
  lista.unshift(borrador);
  guardarBorradoresCompra(lista);

  // Se vacia el formulario: el borrador ya quedo guardado aparte, y asi
  // la pantalla queda lista para lo que siga (otra compra, u otra cosa).
  estado.stock.ingreso = [];
  document.getElementById('ingRemito').value = '';
  document.getElementById('ingObs').value = '';
  document.getElementById('ingEnvio').value = 0;
  document.getElementById('ingOtros').value = 0;
  document.getElementById('ingRepartir').checked = false;
  document.getElementById('campoProrrateo').hidden = true;
  document.getElementById('ingRedondeo').value = REDONDEO_POR_DEFECTO;
  pintarIngreso();

  avisar('Guardado como borrador. Lo encontrás en "Borradores" cuando quieras seguirlo.');
}

function abrirBorradoresCompra() {
  pintarListaBorradoresCompra();
  document.getElementById('veloBorradoresCompra').hidden = false;
}

function cerrarBorradoresCompra() {
  document.getElementById('veloBorradoresCompra').hidden = true;
}

function pintarListaBorradoresCompra() {
  const caja = document.getElementById('listaBorradoresCompra');
  const lista = leerBorradoresCompra();
  if (!lista.length) {
    caja.innerHTML = '<div class="vacio-chico">No hay compras guardadas como borrador</div>';
    return;
  }
  caja.innerHTML = lista.map(b => {
    const totalItems = (b.items || []).reduce((acc, i) => acc + Number(i.cantidad) * Number(i.costo), 0);
    return `
    <div class="item-catalogo" data-id="${escapar(b.id)}">
      <span class="nombre">${escapar(b.nombre)}</span>
      <span class="uso">${(b.items || []).length} producto(s) · ${pesos(totalItems, true)} · ${fechaHora(b.fecha)}</span>
      <button class="btn btn-sutil" data-continuar-borrador>Continuar</button>
      <button class="btn-icono btn-peligro" data-borrar-borrador title="Borrar" aria-label="Borrar">✕</button>
    </div>`;
  }).join('');

  caja.querySelectorAll('[data-continuar-borrador]').forEach(b => {
    b.addEventListener('click', () => {
      const id = b.closest('[data-id]').dataset.id;
      continuarBorradorCompra(id);
    });
  });
  caja.querySelectorAll('[data-borrar-borrador]').forEach(b => {
    b.addEventListener('click', async () => {
      const fila = b.closest('[data-id]');
      const nombre = fila.querySelector('.nombre').textContent;
      if (!await confirmar('¿Borrar el borrador "' + nombre + '"? No se puede deshacer.')) return;
      const lista = leerBorradoresCompra().filter(x => x.id !== fila.dataset.id);
      guardarBorradoresCompra(lista);
      pintarListaBorradoresCompra();
    });
  });
}

async function continuarBorradorCompra(id) {
  const lista = leerBorradoresCompra();
  const b = lista.find(x => x.id === id);
  if (!b) return;

  if (estado.stock.ingreso.length && !await confirmar(
    'Ya hay una compra empezada en la pantalla: continuar este borrador la reemplaza.\n\n' +
    '¿Seguimos? Si preferís, guardá primero la que está en pantalla como otro borrador.'
  )) {
    return;
  }

  estado.stock.ingreso = b.items || [];
  document.getElementById('ingProveedorSel').value = b.proveedorId || '';
  document.getElementById('ingRemito').value = b.remito || '';
  document.getElementById('ingObs').value = b.observaciones || '';
  ponerValorMiles('ingEnvio', b.envio || 0);
  ponerValorMiles('ingOtros', b.otros || 0);
  document.getElementById('ingRepartir').checked = !!b.repartir;
  document.getElementById('campoProrrateo').hidden = !b.repartir;
  document.getElementById('ingProrrateo').value = b.metodoProrrateo || 'POR_UNIDADES';
  // Un borrador viejo del navegador puede traer "A_10", una opcion que ya
  // se saco de la lista (el billete de $10 dejo de circular): la
  // reemplazamos por A_50 en vez de dejar el <select> sin ninguna opcion
  // marcada.
  document.getElementById('ingRedondeo').value = b.redondeo === 'A_10' ? 'A_50' : (b.redondeo || 'SIN_REDONDEO');
  pintarIngreso();

  // Se saca de la lista: ya volvio a la pantalla, si se abandona de
  // nuevo se vuelve a guardar como borrador (posiblemente otro nombre).
  guardarBorradoresCompra(lista.filter(x => x.id !== id));

  cerrarBorradoresCompra();
  avisar('Borrador "' + b.nombre + '" cargado.');
}

async function confirmarIngreso() {
  const items = estado.stock.ingreso;
  if (!items.length) {
    avisar('No cargaste ningún artículo.', true);
    return;
  }
  const sinCantidad = items.find(i => !(Number(i.cantidad) > 0));
  if (sinCantidad) {
    avisar('Falta la cantidad de "' + sinCantidad.descripcion + '".', true);
    return;
  }
  // Sin proveedor la compra queda como una deuda sin dueño: se exige elegirlo (o crearlo con el "+").
  if (!document.getElementById('ingProveedorSel').value) {
    avisar('Elegí el proveedor de la compra (o creá uno con el +): así queda anotado a quién hay que pagarle.', true);
    document.getElementById('ingProveedorSel').focus();
    return;
  }
  const btn = document.getElementById('btnConfirmarIngreso');
  btn.disabled = true;
  try {
    const cuerpoIngreso = {
        proveedorId: document.getElementById('ingProveedorSel').value
          ? Number(document.getElementById('ingProveedorSel').value) : null,
        remito: document.getElementById('ingRemito').value.trim(),
        observaciones: document.getElementById('ingObs').value.trim(),
        costoEnvio: numeroDesdeInput(document.getElementById('ingEnvio')),
        otrosGastos: numeroDesdeInput(document.getElementById('ingOtros')),
        metodoProrrateo: document.getElementById('ingProrrateo').value,
        repartirGastos: document.getElementById('ingRepartir').checked,
        redondeo: document.getElementById('ingRedondeo').value,
        items: items.map(i => ({
          articuloId: i.articuloId,
          cantidad: i.cantidad,
          costoUnitario: i.costo,
          actualizarVenta: true,
          margen: Number(i.margen) || 0,
          precioVentaManual: i.precioManual,
          nuevo: i.articuloId ? null : i.nuevo
        }))
    };
    let resp;
    try {
      resp = await pedir(API + '/stock/ingresos', { method: 'POST', body: JSON.stringify(cuerpoIngreso) });
    } catch (e) {
      // v5.12.6: el mismo remito del mismo proveedor suele ser una compra cargada dos veces.
      if (e.status === 409 && String(e.message).startsWith('[REMITO_REPETIDO]')) {
        const detalle = e.message.replace('[REMITO_REPETIDO]', '').trim();
        if (!await confirmar(detalle + '\n\nSi la cargás de nuevo se suma otra vez el stock y la deuda con el proveedor. ¿Es otra compra y querés guardarla igual?')) {
          btn.disabled = false;
          return;
        }
        cuerpoIngreso.confirmarRemitoRepetido = true;
        resp = await pedir(API + '/stock/ingresos', { method: 'POST', body: JSON.stringify(cuerpoIngreso) });
      } else {
        throw e;
      }
    }

    estado.stock.ingreso = [];
    document.getElementById('ingRemito').value = '';
    document.getElementById('ingObs').value = '';
    document.getElementById('ingEnvio').value = 0;
    document.getElementById('ingOtros').value = 0;
    document.getElementById('ingRepartir').checked = false;
    document.getElementById('campoProrrateo').hidden = true;
    document.getElementById('ingRedondeo').value = REDONDEO_POR_DEFECTO;
    pintarIngreso();
    avisar('Compra #' + resp.id + ' registrada · ' + pesos(resp.total, true), false, 5000);
    cargarIngresos();
    await cargarListas();
    document.getElementById('ingBuscar').focus();
  } catch (e) {
    avisar(e.message, true, 6000);
  } finally {
    btn.disabled = false;
  }
}

async function cargarIngresos() {
  try {
    estado.stock.ingresosLista = await pedir(API + '/stock/ingresos');
    pintarIngresos();
  } catch (e) { /* la lista no es critica */ }
}

function pintarIngresos() {
  const lista = estado.stock.ingresosLista || [];
  const abiertos = estado.stock.ingresosAbiertos;
  document.getElementById('tablaIngresos').innerHTML = lista.map(i => {
    const gastos = r2((Number(i.costoEnvio) || 0) + (Number(i.otrosGastos) || 0));
    const abierta = abiertos.has(i.id);
    const cerrada = i.estado === 'CERRADA';
    const pagos = i.pagos || [];
    const filaDetalle = abierta ? `
      <tr class="fila-detalle">
        <td colspan="9">
          <table class="tabla-anidada">
            <thead>
              <tr>
                <th>Artículo</th>
                <th class="num">Cantidad</th>
                <th class="num">Costo unit.</th>
                <th class="num">Flete prorrateado</th>
                <th class="num">Costo real</th>
                <th class="num">Precio de venta</th>
              </tr>
            </thead>
            <tbody>
              ${i.detalles.map(d => `
                <tr>
                  <td>${escapar(d.descripcion || '—')}</td>
                  <td class="num">${cantidad(d.cantidad)}</td>
                  <td class="num">${pesos(d.costoUnitario, true)}</td>
                  <td class="num">${pesos(d.gastoProrrateado || 0, true)}</td>
                  <td class="num">${pesos(d.costoReal, true)}</td>
                  <td class="num">${d.precioVenta != null ? pesos(d.precioVenta, true) : '—'}</td>
                </tr>`).join('')}
            </tbody>
          </table>
          <p class="ayuda" style="margin-top:10px">
            Mercadería ${pesos(i.subtotal || 0, true)}${gastos ? ' · Gastos ' + pesos(gastos, true) : ''}
            · Total ${pesos(i.total, true)}
          </p>
          ${i.observaciones ? `<p class="ayuda">${escapar(i.observaciones)}</p>` : ''}

          <p class="ayuda" style="margin-top:4px">
            <button class="btn btn-sutil" data-corregir-ingreso="${escapar(i.id)}">Corregir esta compra</button>
          </p>

          <div class="seccion-titulo" style="margin-top:16px">
            <h3>Pagos al proveedor</h3>
            ${cerrada ? '' : `<button class="btn btn-sutil" data-registrar-pago="${escapar(i.id)}">Registrar pago</button>`}
          </div>
          ${pagos.length ? `
            <table class="tabla-anidada">
              <thead>
                <tr>
                  <th class="num">Fecha</th>
                  <th>Medio</th>
                  <th class="num">Monto</th>
                  <th>Quién</th>
                  <th>Observaciones</th>
                </tr>
              </thead>
              <tbody>
                ${pagos.map(p => `
                  <tr>
                    <td class="num">${fechaHora(p.fecha)}</td>
                    <td>${escapar(p.medioEtiqueta || p.medio)}</td>
                    <td class="num">${pesos(p.monto, true)}</td>
                    <td>${escapar(p.responsable || '—')}</td>
                    <td>${escapar(p.observaciones || '—')}</td>
                  </tr>`).join('')}
              </tbody>
            </table>` : `<p class="ayuda">Todavía no se registró ningún pago.</p>`}
        </td>
      </tr>` : '';
    return `
      <tr class="fila-expandible" data-ingreso="${escapar(i.id)}">
        <td class="num">${abierta ? '▾' : '▸'} #${escapar(i.id)}</td>
        <td class="num">${fechaHora(i.fecha)}</td>
        <td>${escapar(i.proveedor || '—')}</td>
        <td class="num">${escapar(i.remito || '—')}</td>
        <td class="num">${i.detalles.length}</td>
        <td class="num">${pesos(i.total, true)}</td>
        <td class="num">${pesos(i.totalPagado || 0, true)}</td>
        <td class="num">${pesos(i.saldoPendiente || 0, true)}</td>
        <td><span class="chip ${cerrada ? 'chip-ok' : 'chip-alerta'}">${cerrada ? 'Cerrada' : 'Pendiente'}</span></td>
      </tr>${filaDetalle}`;
  }).join('');

  document.querySelectorAll('#tablaIngresos [data-ingreso]').forEach(fila => {
    fila.addEventListener('click', () => {
      const id = Number(fila.dataset.ingreso);
      if (abiertos.has(id)) abiertos.delete(id);
      else abiertos.add(id);
      pintarIngresos();
    });
  });

  document.querySelectorAll('#tablaIngresos [data-registrar-pago]').forEach(b => {
    b.addEventListener('click', ev => {
      ev.stopPropagation();
      abrirPagoCompra(Number(b.dataset.registrarPago));
    });
  });

  document.querySelectorAll('#tablaIngresos [data-corregir-ingreso]').forEach(b => {
    b.addEventListener('click', ev => {
      ev.stopPropagation();
      abrirCorregirIngreso(Number(b.dataset.corregirIngreso));
    });
  });
}

/* ---------- Pagos a proveedor ---------- */

async function abrirPagoCompra(ingresoId) {
  const ing = (estado.stock.ingresosLista || []).find(i => i.id === ingresoId);
  if (!ing) return;
  estado.stock.pagoCompraIngresoId = ingresoId;
  document.getElementById('pagoCompraTitulo').textContent = 'Registrar pago — compra #' + ingresoId;
  document.getElementById('pagoCompraSaldo').textContent =
    'Saldo pendiente: ' + pesos(ing.saldoPendiente || 0, true);
  // Propone pagar todo lo que falta; se puede achicar si es un pago parcial.
  ponerValorMiles('pagoCompraMonto', Number(ing.saldoPendiente) > 0 ? Number(ing.saldoPendiente) : 0);
  document.getElementById('pagoCompraMedio').value = 'EFECTIVO';
  document.getElementById('pagoCompraObs').value = '';
  document.getElementById('pagoCompraResponsable').value = '';
  await completarSelectorUsuario('pagoCompraResponsable');
  document.getElementById('veloPagoCompra').hidden = false;
  document.getElementById('pagoCompraMonto').focus();
  document.getElementById('pagoCompraMonto').select();
}

function cerrarPagoCompra() {
  document.getElementById('veloPagoCompra').hidden = true;
}

async function guardarPagoCompra() {
  const ingresoId = estado.stock.pagoCompraIngresoId;
  if (!ingresoId) return;
  const monto = numeroDesdeInput(document.getElementById('pagoCompraMonto'));
  if (monto <= 0) {
    avisar('El monto tiene que ser mayor a cero.', true);
    return;
  }
  const responsable = document.getElementById('pagoCompraResponsable').value;
  if (!responsable) {
    avisar('Elegí quién registra este pago.', true);
    return;
  }
  try {
    const resPago = await pedirConfirmandoSaldo(API + '/stock/ingresos/' + ingresoId + '/pagos', {
      monto,
      medio: document.getElementById('pagoCompraMedio').value,
      observaciones: document.getElementById('pagoCompraObs').value.trim(),
      responsable
    });
    if (resPago === CANCELADO) return;
    cerrarPagoCompra();
    avisar('Pago registrado.');
    await cargarIngresos();
    if (document.getElementById('vista-finanzas').hidden === false) {
      await cargarResumenFinanzas();
      await cargarMovimientosFinancieros();
    }
  } catch (e) {
    avisar(e.message, true, 6000);
  }
}

/* ---------- Corregir una compra ya guardada ---------- */

/**
 * Se pide el detalle fresco (no el de la lista) porque ahi vienen el
 * detalleId real de cada renglon y el historial de correcciones
 * anteriores, que la lista no trae para no pagar esa consulta en cada
 * fila.
 */
async function abrirCorregirIngreso(ingresoId) {
  let ing;
  try {
    ing = await pedir(API + '/stock/ingresos/' + ingresoId);
  } catch (e) {
    avisar(e.message, true, 6000);
    return;
  }

  estado.stock.corregirIngresoId = ingresoId;
  document.getElementById('corregirIngTitulo').textContent = 'Corregir compra #' + ingresoId;
  document.getElementById('corregirIngMotivo').value = '';
  document.getElementById('corregirIngResponsable').value = '';
  await completarSelectorUsuario('corregirIngResponsable');

  document.getElementById('tablaCorregirIngreso').innerHTML = (ing.detalles || []).map(d => `
    <tr>
      <td>${escapar(d.descripcion || '—')}</td>
      <td class="num">
        <input type="number" class="celda-input chica" min="0.001" step="0.001"
               value="${escapar(d.cantidad)}" data-corr-cant="${escapar(d.detalleId)}">
      </td>
      <td class="num">
        <input type="number" class="celda-input" min="0" step="0.01"
               value="${d.costoUnitario}" data-corr-costo="${escapar(d.detalleId)}">
      </td>
    </tr>`).join('');

  const historial = document.getElementById('corregirIngHistorial');
  if (ing.ediciones && ing.ediciones.length) {
    historial.hidden = false;
    historial.innerHTML = '<p class="ayuda"><strong>Correcciones anteriores</strong></p>' +
      ing.ediciones.map(e => `
        <p class="ayuda">
          ${fechaHora(e.fecha)} · ${escapar(e.responsable || '—')} · ${escapar(e.motivo)}<br>
          ${escapar(e.detalleCambios || '')}
        </p>`).join('');
  } else {
    historial.hidden = true;
    historial.innerHTML = '';
  }

  document.getElementById('veloCorregirIngreso').hidden = false;
}

function cerrarCorregirIngreso() {
  document.getElementById('veloCorregirIngreso').hidden = true;
}

async function guardarCorreccionIngreso() {
  const ingresoId = estado.stock.corregirIngresoId;
  if (!ingresoId) return;

  const motivo = document.getElementById('corregirIngMotivo').value.trim();
  if (!motivo) {
    avisar('Contá por qué corregís esta compra.', true);
    return;
  }
  const responsable = document.getElementById('corregirIngResponsable').value;
  if (!responsable) {
    avisar('Elegí quién hace la corrección.', true);
    return;
  }

  const items = [];
  document.querySelectorAll('#tablaCorregirIngreso [data-corr-cant]').forEach(inp => {
    const detalleId = Number(inp.dataset.corrCant);
    const costoInp = document.querySelector('#tablaCorregirIngreso [data-corr-costo="' + detalleId + '"]');
    items.push({
      detalleId,
      cantidad: Number(inp.value) || 0,
      costoUnitario: costoInp ? (Number(costoInp.value) || 0) : null
    });
  });

  const btn = document.getElementById('btnGuardarCorregirIngreso');
  btn.disabled = true;
  try {
    const r = await pedirConfirmando(API + '/stock/ingresos/' + ingresoId, 'PUT', { motivo, responsable, items });
    if (r === CANCELADO) return;
    cerrarCorregirIngreso();
    avisar('Compra corregida.');
    await cargarIngresos();
  } catch (e) {
    avisar(e.message, true, 6000);
  } finally {
    btn.disabled = false;
  }
}

/* ---------- Ajuste manual de saldo (Finanzas) ---------- */

async function abrirAjusteFinanzas() {
  ponerValorMiles('ajusteFinMonto', 0);
  document.getElementById('ajusteFinMedio').value = 'EFECTIVO';
  // Sin opción por defecto: antes arrancaba siempre en "Sumar al saldo" y,
  // si no se cambiaba a mano, un retiro terminaba sumando en vez de restar
  // sin que se notara.
  document.getElementById('ajusteFinOperacion').value = '';
  document.getElementById('ajusteFinMotivo').value = '';
  document.getElementById('ajusteFinResponsable').value = '';
  await completarSelectorUsuario('ajusteFinResponsable');
  document.getElementById('veloAjusteFinanzas').hidden = false;
  document.getElementById('ajusteFinMonto').focus();
}

function cerrarAjusteFinanzas() {
  document.getElementById('veloAjusteFinanzas').hidden = true;
}

async function guardarAjusteFinanzas() {
  const monto = numeroDesdeInput(document.getElementById('ajusteFinMonto'));
  if (monto <= 0) {
    avisar('El monto tiene que ser mayor a cero.', true);
    return;
  }
  const responsable = document.getElementById('ajusteFinResponsable').value;
  if (!responsable) {
    avisar('Elegí quién hace el ajuste.', true);
    return;
  }
  const operacion = document.getElementById('ajusteFinOperacion').value;
  if (!operacion) {
    avisar('Elegí si el ajuste suma o resta del saldo.', true);
    return;
  }
  const restar = operacion === 'RESTAR';
  const motivoAjuste = document.getElementById('ajusteFinMotivo').value.trim();
  if (!motivoAjuste) {
    avisar('Escribí el motivo del ajuste: sin eso después nadie sabe por qué se tocó el saldo.', true);
    document.getElementById('ajusteFinMotivo').focus();
    return;
  }
  try {
    await pedir(API + '/finanzas/ajustes', {
      method: 'POST',
      body: JSON.stringify({
        medio: document.getElementById('ajusteFinMedio').value,
        monto: restar ? -monto : monto,
        motivo: document.getElementById('ajusteFinMotivo').value.trim(),
        responsable
      })
    });
    cerrarAjusteFinanzas();
    avisar('Ajuste guardado.');
    await cargarResumenFinanzas();
    await cargarMovimientosFinancieros();
  } catch (e) {
    avisar(e.message, true, 6000);
  }
}

/* ---------- Producto nuevo desde la compra ---------- */

function abrirArtCompra(codigoODescripcion) {
  const esCodigo = pareceCodigoBarras(codigoODescripcion);
  document.getElementById('acDescripcion').value = esCodigo ? '' : (codigoODescripcion || '');
  document.getElementById('acCodigo').value = esCodigo ? codigoODescripcion : '';
  document.getElementById('acMinimo').value = 0;
  // Vacío a propósito (no 1 por defecto): así hay que escribir la cantidad
  // real a propósito, en vez de arrastrar sin darse cuenta un "1" que no
  // corresponde a lo que realmente se está comprando.
  document.getElementById('acCantidad').value = '';
  document.getElementById('acCosto').value = 0;
  document.getElementById('acVenta').value = 0;
  document.getElementById('acMargen').value = '';

  document.getElementById('acRubro').innerHTML = '<option value="">Sin rubro</option>' +
    estado.rubros.map(r => `<option value="${r.id}">${escapar(r.nombre)}</option>`).join('');
  document.getElementById('acMarca').innerHTML = '<option value="">Sin marca</option>' +
    estado.marcas.map(m => `<option value="${escapar(m.id)}">${escapar(m.nombre)}</option>`).join('');

  actualizarAvisoMargen();
  sincronizarMargenDesdeRubro();
  document.getElementById('veloArtCompra').hidden = false;
  document.getElementById('acDescripcion').focus();
}

/* Toma el margen sugerido del rubro y recalcula la venta. */
function sincronizarMargenDesdeRubro() {
  const id = Number(document.getElementById('acRubro').value);
  const rubro = estado.rubros.find(r => r.id === id);
  const campoMargen = document.getElementById('acMargen');
  if (rubro && rubro.margenSugerido != null) {
    campoMargen.value = rubro.margenSugerido;
  }
  recalcularVentaArtCompra();
}

/* venta = costo + costo * margen/100. Sin margen cargado, NO se toca el
 * precio de venta: queda para completarlo a mano (antes se autocompletaba
 * igual al costo, lo que pisaba cualquier precio que se hubiera escrito).
 * Usa el mismo redondeo elegido en la compra (Sin redondeo/A 50/A 100)
 * para que lo que se ve en este modal sea igual a lo que despues queda
 * guardado en la grilla (calcularCompra() aplica ese mismo redondeo). */
function recalcularVentaArtCompra() {
  const margenRaw = document.getElementById('acMargen').value;
  if (margenRaw === '') {
    return;
  }
  const costo = numeroDesdeInput(document.getElementById('acCosto'));
  const redondeo = document.getElementById('ingRedondeo').value;
  const margen = Number(margenRaw) || 0;
  ponerValorMiles('acVenta', redondearPrecio(costo * (1 + margen / 100), redondeo));
}

/* Si tocan la venta a mano, recalculamos el margen para que sea coherente. */
function recalcularMargenArtCompra() {
  const costo = numeroDesdeInput(document.getElementById('acCosto'));
  const venta = numeroDesdeInput(document.getElementById('acVenta'));
  if (costo > 0) {
    const m = ((venta - costo) / costo) * 100;
    document.getElementById('acMargen').value = Math.round(m * 10) / 10;
  }
}

/* Redondeo a peso entero: mas prolijo para mostrador.
 * OJO: nombre distinto de redondearPrecio(valor, modo) (linea 72) a
 * proposito. Antes las dos funciones se llamaban igual y, por hoisting
 * de declaraciones, esta (la de un solo argumento) pisaba a la otra en
 * TODO el archivo — asi que el selector de redondeo de Compras
 * (Sin redondeo/A 50/A 100) quedaba ignorado en la grilla, que
 * siempre terminaba redondeando a peso entero. */
function redondearAPesoEntero(v) {
  return Math.round(v);
}

function actualizarAvisoMargen() {
  const id = Number(document.getElementById('acRubro').value);
  const rubro = estado.rubros.find(r => r.id === id);
  const aviso = document.getElementById('acAvisoMargen');
  if (rubro && rubro.margenSugerido !== null && rubro.margenSugerido !== undefined) {
    aviso.textContent = 'El rubro "' + rubro.nombre + '" sugiere ' +
      rubro.margenSugerido + '% de ganancia. Se aplica solo, y lo podés cambiar.';
  } else if (rubro) {
    // Sin margen, el precio de venta arranca igual al costo. Conviene
    // decirlo antes y no que lo descubra mirando la fila.
    aviso.textContent = '"' + rubro.nombre + '" no tiene margen cargado, así que el ' +
      'precio de venta va a arrancar igual al costo. Ponelo a mano en la fila, ' +
      'o cargale el margen al rubro desde Artículos → Rubros y marcas.';
  } else {
    aviso.textContent = 'Sin rubro no hay margen sugerido: vas a tener que poner ' +
      'el precio de venta a mano en la fila.';
  }
}

function cerrarArtCompra() {
  document.getElementById('veloArtCompra').hidden = true;
}

function agregarArtNuevoACompra() {
  const desc = document.getElementById('acDescripcion').value.trim();
  if (!desc) {
    avisar('Poné la descripción del producto.', true);
    document.getElementById('acDescripcion').focus();
    return;
  }
  if (!(Number(document.getElementById('acCantidad').value) > 0)) {
    avisar('Poné cuántas unidades estás comprando.', true);
    document.getElementById('acCantidad').focus();
    return;
  }

  const rubroId = document.getElementById('acRubro').value
    ? Number(document.getElementById('acRubro').value) : null;

  const costo = numeroDesdeInput(document.getElementById('acCosto'));
  const venta = numeroDesdeInput(document.getElementById('acVenta'));
  const margenRaw = document.getElementById('acMargen').value;
  const margen = margenRaw === '' ? 0 : (Number(margenRaw) || 0);
  const cantidad = Number(document.getElementById('acCantidad').value) || 1;

  // Si puso un precio de venta a mano distinto del calculado, se respeta
  // ese (precioManual). Si no, la fila lo deriva del margen (calcularCompra()
  // se encarga de aplicar el redondeo elegido, igual que a cualquier otra fila).
  const redondeo = document.getElementById('ingRedondeo').value;
  const ventaCalculada = redondearPrecio(costo * (1 + margen / 100), redondeo);
  const precioManual = (venta > 0 && venta !== ventaCalculada) ? venta : null;

  estado.stock.ingreso.push({
    articuloId: null,
    descripcion: desc,
    codigoBarras: document.getElementById('acCodigo').value.trim(),
    cantidad: cantidad,
    costo: costo,
    ventaActual: venta,
    margen: margen,
    precioManual: precioManual,
    unidadAbreviatura: '',
    esNuevo: true,
    nuevo: {
      descripcion: desc,
      codigoBarras: document.getElementById('acCodigo').value.trim() || null,
      rubroId: rubroId,
      marcaId: document.getElementById('acMarca').value
        ? Number(document.getElementById('acMarca').value) : null,
      unidadMedida: document.getElementById('acUnidad').value,
      stockMinimo: Number(document.getElementById('acMinimo').value) || 0
    }
  });

  cerrarArtCompra();
  pintarIngreso();
  avisar('"' + desc + '" agregado a la compra.');
  document.getElementById('ingBuscar').focus();
}

/* ---------- Proveedores ---------- */

async function cargarProveedores() {
  try {
    estado.proveedores = await pedir(API + '/proveedores');
    const sel = document.getElementById('ingProveedorSel');
    const elegido = sel.value;
    sel.innerHTML = '<option value="">Elegí un proveedor…</option>' +
      estado.proveedores.map(p => `<option value="${p.id}">${escapar(p.nombre)}</option>`).join('');
    if (elegido) sel.value = elegido;
  } catch (e) { /* no critico */ }
}

function abrirProveedores() {
  limpiarFormProveedor();
  pintarListaProveedores();
  document.getElementById('veloProveedores').hidden = false;
  document.getElementById('pvNombre').focus();
}

function limpiarFormProveedor() {
  estado.proveedorEditando = null;
  ['pvNombre', 'pvCuit', 'pvTelefono', 'pvContacto', 'pvEmail', 'pvObs']
    .forEach(id => { document.getElementById(id).value = ''; });
  const titulo = document.getElementById('provTitulo');
  if (titulo) titulo.textContent = 'Proveedor nuevo';
  const btn = document.getElementById('btnGuardarProv');
  if (btn) btn.textContent = 'Guardar proveedor';
}

function cargarProveedorEnForm(p) {
  estado.proveedorEditando = p.id;
  document.getElementById('pvNombre').value = p.nombre || '';
  document.getElementById('pvCuit').value = p.cuit || '';
  document.getElementById('pvTelefono').value = p.telefono || '';
  document.getElementById('pvContacto').value = p.contacto || '';
  document.getElementById('pvEmail').value = p.email || '';
  document.getElementById('pvObs').value = p.observaciones || '';
  document.getElementById('provTitulo').textContent = 'Editar proveedor';
  document.getElementById('btnGuardarProv').textContent = 'Guardar cambios';
  document.getElementById('pvNombre').focus();
}

function cerrarProveedores() {
  document.getElementById('veloProveedores').hidden = true;
}

function pintarListaProveedores() {
  const caja = document.getElementById('listaProveedores');
  const lista = estado.proveedores || [];
  if (!lista.length) {
    caja.innerHTML = '<div class="vacio-chico">Todavía no cargaste ninguno</div>';
    return;
  }
  caja.innerHTML = lista.map(p => `
    <div class="item-catalogo" data-id="${p.id}">
      <span class="nombre">${escapar(p.nombre)}</span>
      <span class="uso">${escapar(p.telefono || p.contacto || '')}</span>
      <button class="btn-icono" data-editar-prov title="Editar"
              aria-label="Editar">✎</button>
      <button class="btn-icono btn-peligro" data-borrar-prov title="Dar de baja"
              aria-label="Dar de baja">✕</button>
    </div>`).join('');

  caja.querySelectorAll('[data-editar-prov]').forEach(b => {
    b.addEventListener('click', () => {
      const id = Number(b.closest('[data-id]').dataset.id);
      const prov = (estado.proveedores || []).find(x => x.id === id);
      if (prov) cargarProveedorEnForm(prov);
    });
  });

  caja.querySelectorAll('[data-borrar-prov]').forEach(b => {
    b.addEventListener('click', async () => {
      const fila = b.closest('[data-id]');
      const nombre = fila.querySelector('.nombre').textContent;
      if (!await confirmar('¿Dar de baja a "' + nombre + '"?\n\n' +
                   'Las compras que ya tiene se conservan.')) return;
      try {
        await pedir(API + '/proveedores/' + fila.dataset.id, { method: 'DELETE' });
        await cargarProveedores();
        pintarListaProveedores();
        avisar('"' + nombre + '" dado de baja.');
      } catch (e) {
        avisar(e.message, true);
      }
    });
  });
}

async function guardarProveedor() {
  const nombre = document.getElementById('pvNombre').value.trim();
  if (!nombre) {
    avisar('Poné el nombre del proveedor.', true);
    document.getElementById('pvNombre').focus();
    return;
  }

  const cuerpo = {
    nombre,
    cuit: document.getElementById('pvCuit').value.trim(),
    telefono: document.getElementById('pvTelefono').value.trim(),
    contacto: document.getElementById('pvContacto').value.trim(),
    email: document.getElementById('pvEmail').value.trim(),
    observaciones: document.getElementById('pvObs').value.trim()
  };

  if (!emailValido(cuerpo.email)) {
    avisar('El email no tiene un formato válido.', true);
    document.getElementById('pvEmail').focus();
    return;
  }

  const editando = estado.proveedorEditando;

  try {
    const guardado = await pedir(
      API + '/proveedores' + (editando ? '/' + editando : ''),
      { method: editando ? 'PUT' : 'POST', body: JSON.stringify(cuerpo) }
    );
    await cargarProveedores();
    if (!editando) document.getElementById('ingProveedorSel').value = guardado.id;
    limpiarFormProveedor();
    pintarListaProveedores();
    avisar(editando ? 'Proveedor actualizado.'
                    : '"' + guardado.nombre + '" guardado y seleccionado.');
    document.getElementById('pvNombre').focus();
  } catch (e) {
    avisar(e.message, true, 5000);
  }
}

/* ---------- Usuarios ---------- */

async function cargarUsuarios() {
  try {
    const url = estado.usrVerBajas ? API + '/usuarios?incluirBajas=true' : API + '/usuarios';
    estado.usuarios = await pedir(url);
  } catch (e) { /* no critico */ }
}

/* ---------- Selector de "quién lo hizo", reusado en varios formularios ----------
 * Varios movimientos de plata (gastos, pagos a proveedor, ajustes de
 * Finanzas, retiros/ingresos de caja, anular una venta) exigen elegir
 * quién lo hace, de la lista de usuarios activos. Sin usuarios cargados
 * el selector queda solo con el placeholder: no se puede guardar hasta
 * que haya al menos uno en Ajustes > Usuarios. */
async function completarSelectorUsuario(selectId) {
  if (!estado.usuarios) await cargarUsuarios();
  const sel = document.getElementById(selectId);
  if (!sel) return;
  const valorPrevio = sel.value;
  sel.innerHTML = '<option value="">Elegí quién...</option>' +
    (estado.usuarios || [])
      .filter(u => u.activo)
      .map(u => `<option value="${escapar(u.nombre)}">${escapar(u.nombre)}</option>`).join('');
  // Si el valor anterior sigue siendo una opcion valida, se mantiene.
  if ([...sel.options].some(o => o.value === valorPrevio)) sel.value = valorPrevio;

  // Quien hace la operacion ya se sabe: es quien tiene la sesion iniciada, y el
  // servidor lo sella igual. Se preselecciona y se esconde el desplegable para no
  // pedirle a la persona algo que el sistema ya conoce.
  const yo = estado.sesion && estado.sesion.nombre;
  if (yo) {
    if (![...sel.options].some(o => o.value === yo)) {
      sel.insertAdjacentHTML('beforeend', `<option value="${escapar(yo)}">${escapar(yo)}</option>`);
    }
    sel.value = yo;
    const campo = sel.closest('.campo');
    if (campo) campo.hidden = true;
  }
}

function abrirUsuarios() {
  limpiarFormUsuario();
  pintarListaUsuarios();
  document.getElementById('veloUsuarios').hidden = false;
  document.getElementById('usrUsuario').focus();
}

function limpiarFormUsuario() {
  estado.usuarioEditando = null;
  document.getElementById('usrUsuario').value = '';
  document.getElementById('usrNombre').value = '';
  document.getElementById('usrClave').value = '';
  document.getElementById('usrClave').placeholder = 'Mínimo 8 caracteres';
  document.getElementById('usrRol').value = 'CAJERO';
  document.getElementById('usrTitulo').textContent = 'Usuario nuevo';
  document.getElementById('btnGuardarUsr').textContent = 'Guardar usuario';
}

function cargarUsuarioEnForm(u) {
  estado.usuarioEditando = u.id;
  document.getElementById('usrUsuario').value = u.nombreUsuario || '';
  document.getElementById('usrNombre').value = u.nombre || '';
  document.getElementById('usrClave').value = '';
  document.getElementById('usrClave').placeholder = 'Mínimo 8 (vacío = no cambiarla)';
  document.getElementById('usrRol').value = u.rol === 'ADMIN' ? 'ADMIN' : 'CAJERO';
  document.getElementById('usrTitulo').textContent = 'Editar usuario';
  document.getElementById('btnGuardarUsr').textContent = 'Guardar cambios';
  document.getElementById('usrUsuario').focus();
}

function cerrarUsuarios() {
  document.getElementById('veloUsuarios').hidden = true;
}

function pintarListaUsuarios() {
  const caja = document.getElementById('listaUsuarios');
  const lista = estado.usuarios || [];
  if (!lista.length) {
    caja.innerHTML = '<div class="vacio-chico">Todavía no cargaste ninguno</div>';
    return;
  }
  caja.innerHTML = lista.map(u => {
    if (u.activo === false) {
      return `
      <div class="item-catalogo fila-dada-baja" data-id="${u.id}">
        <span class="nombre" style="text-decoration:line-through">${escapar(u.nombre)}</span>
        <span class="uso">usuario ${escapar(u.nombreUsuario || '—')} · ${u.rol === 'ADMIN' ? 'administrador' : 'cajero'} · dado de baja</span>
        <button class="btn-icono" data-reactivar-usr title="Reactivar" aria-label="Reactivar">↺</button>
      </div>`;
    }
    return `
    <div class="item-catalogo" data-id="${u.id}">
      <span class="nombre">${escapar(u.nombre)}</span>
      <span class="uso">usuario ${escapar(u.nombreUsuario || '—')} · ${u.rol === 'ADMIN' ? 'administrador' : 'cajero'}</span>
      <button class="btn-icono" data-editar-usr title="Editar"
              aria-label="Editar">✎</button>
      <button class="btn-icono btn-peligro" data-borrar-usr title="Dar de baja"
              aria-label="Dar de baja">✕</button>
    </div>`;
  }).join('');

  caja.querySelectorAll('[data-editar-usr]').forEach(b => {
    b.addEventListener('click', () => {
      const id = Number(b.closest('[data-id]').dataset.id);
      const u = (estado.usuarios || []).find(x => x.id === id);
      if (u) cargarUsuarioEnForm(u);
    });
  });

  caja.querySelectorAll('[data-borrar-usr]').forEach(b => {
    b.addEventListener('click', async () => {
      const fila = b.closest('[data-id]');
      const nombre = fila.querySelector('.nombre').textContent;
      if (!await confirmar('¿Dar de baja a "' + nombre + '"?\n\n' +
                   'Los turnos y ventas que ya hizo se conservan.')) return;
      try {
        await pedir(API + '/usuarios/' + fila.dataset.id, { method: 'DELETE' });
        await cargarUsuarios();
        pintarListaUsuarios();
        avisar('"' + nombre + '" dado de baja.');
      } catch (e) {
        avisar(e.message, true);
      }
    });
  });

  caja.querySelectorAll('[data-reactivar-usr]').forEach(b => {
    b.addEventListener('click', async () => {
      const fila = b.closest('[data-id]');
      const nombre = fila.querySelector('.nombre').textContent;
      try {
        await pedir(API + '/usuarios/' + fila.dataset.id + '/reactivar', { method: 'POST' });
        await cargarUsuarios();
        pintarListaUsuarios();
        avisar('"' + nombre + '" reactivado.');
      } catch (e) {
        avisar(e.message, true);
      }
    });
  });
}

async function guardarUsuario() {
  const nombreUsuario = document.getElementById('usrUsuario').value.trim();
  const nombre = document.getElementById('usrNombre').value.trim();
  const clave = document.getElementById('usrClave').value;
  const editando = estado.usuarioEditando;

  if (!nombreUsuario) {
    avisar('Poné el usuario (sin espacios).', true);
    document.getElementById('usrUsuario').focus();
    return;
  }
  if (nombreUsuario.includes(' ')) {
    avisar('El usuario no puede tener espacios.', true);
    document.getElementById('usrUsuario').focus();
    return;
  }
  if (!nombre) {
    avisar('Poné el nombre del usuario.', true);
    document.getElementById('usrNombre').focus();
    return;
  }
  if (!editando && !clave) {
    avisar('Poné una clave para el usuario nuevo.', true);
    document.getElementById('usrClave').focus();
    return;
  }

  const cuerpo = { nombreUsuario, nombre, clave, rol: document.getElementById('usrRol').value };

  try {
    await pedir(
      API + '/usuarios' + (editando ? '/' + editando : ''),
      { method: editando ? 'PUT' : 'POST', body: JSON.stringify(cuerpo) }
    );
    await cargarUsuarios();
    limpiarFormUsuario();
    pintarListaUsuarios();
    // Si se cambio el tipo o el nombre de quien esta adentro, la pantalla lo tiene que reflejar.
    if (editando && estado.sesion && editando === estado.sesion.id) {
      try {
        estado.sesion = await pedir(API + '/sesion');
        aplicarSesion();
      } catch (e) { /* si ya no puede entrar, lo avisa el login */ }
    }
    avisar(editando ? 'Usuario actualizado.' : '"' + nombre + '" guardado.');
    document.getElementById('usrUsuario').focus();
  } catch (e) {
    avisar(e.message, true, 5000);
  }
}

/* ==========================================================
   Ajuste por recuento
   ========================================================== */

function agregarAAjuste(a) {
  if (a.controlaStock === false) {
    avisar('"' + a.descripcion + '" es un servicio: no tiene stock que contar.', true);
    return;
  }
  if (estado.stock.ajuste.some(i => i.articuloId === a.id)) {
    avisar('Ese artículo ya está en la lista.', true);
    return;
  }
  estado.stock.ajuste.push({
    articuloId: a.id,
    descripcion: a.descripcion,
    codigoBarras: a.codigoBarras,
    stockSistema: Number(a.stock) || 0,
    stockReal: Number(a.stock) || 0,
    costo: Number(a.precioCosto) || 0,
    unidadAbreviatura: a.unidadAbreviatura || ''
  });
  pintarAjuste();
}

function pintarAjuste() {
  const cuerpo = document.getElementById('tablaAjuste');
  const vacio = document.getElementById('vacioAjuste');
  const items = estado.stock.ajuste;

  if (!items.length) {
    cuerpo.innerHTML = '';
    vacio.hidden = false;
    document.getElementById('ajTotal').textContent = pesos(0, true);
    return;
  }
  vacio.hidden = true;

  cuerpo.innerHTML = items.map((i, idx) => {
    const dif = r2(i.stockReal - i.stockSistema);
    const clase = dif > 0 ? 'dif-positiva' : dif < 0 ? 'dif-negativa' : '';
    return `
      <tr>
        <td class="col-descripcion">
          <div class="desc-principal">${escapar(i.descripcion)}</div>
          <div class="desc-secundaria">${escapar(i.codigoBarras || 'sin código')}</div>
        </td>
        <td class="num">${cantidad(i.stockSistema)} ${escapar(i.unidadAbreviatura)}</td>
        <td class="centro">
          <input type="number" class="celda-input chica" step="0.001"
                 value="${i.stockReal}" data-aj-real="${idx}">
        </td>
        <td class="num ${clase}">${dif > 0 ? '+' : ''}${cantidad(dif)}</td>
        <td class="num ${clase}">${dif > 0 ? '+' : ''}${pesos(r2(dif * i.costo), true)}</td>
        <td class="num">
          <button class="btn-icono btn-peligro" data-aj-quitar="${idx}"
                  title="Quitar" aria-label="Quitar">✕</button>
        </td>
      </tr>`;
  }).join('');

  const total = items.reduce((acc, i) => acc + r2((i.stockReal - i.stockSistema) * i.costo), 0);
  const el = document.getElementById('ajTotal');
  el.textContent = (total > 0 ? '+' : '') + pesos(r2(total), true);
  el.classList.toggle('monto-negativo', total < 0);

  cuerpo.querySelectorAll('[data-aj-real]').forEach(inp => {
    inp.addEventListener('change', () => {
      items[Number(inp.dataset.ajReal)].stockReal = Number(inp.value) || 0;
      pintarAjuste();
    });
  });
  cuerpo.querySelectorAll('[data-aj-quitar]').forEach(b => {
    b.addEventListener('click', () => {
      items.splice(Number(b.dataset.ajQuitar), 1);
      pintarAjuste();
    });
  });
}

async function confirmarAjuste() {
  const items = estado.stock.ajuste;
  const motivo = document.getElementById('ajMotivo').value.trim();

  if (!items.length) {
    avisar('No cargaste ningún artículo.', true);
    return;
  }
  if (!motivo) {
    avisar('Escribí el motivo del ajuste. Sin motivo el historial no sirve.', true);
    document.getElementById('ajMotivo').focus();
    return;
  }

  const conCambio = items.filter(i => r2(i.stockReal - i.stockSistema) !== 0).length;
  if (!conCambio) {
    avisar('Ningún artículo tiene diferencia: no hay nada que ajustar.', true);
    return;
  }
  if (!await confirmar('Vas a ajustar ' + conCambio + (conCambio === 1 ? ' artículo' : ' artículos') +
               '.\n\nQueda asentado en el historial y no se puede deshacer.')) {
    return;
  }

  try {
    const r = await pedir(API + '/stock/ajustes', {
      method: 'POST',
      body: JSON.stringify({
        motivo,
        items: items.map(i => ({ articuloId: i.articuloId, stockReal: i.stockReal }))
      })
    });
    estado.stock.ajuste = [];
    document.getElementById('ajMotivo').value = '';
    pintarAjuste();
    avisar(r.articulosAjustados + ' ajustado(s) · diferencia ' +
           pesos(r.diferenciaValorizada, true), false, 5000);
    document.getElementById('ajBuscar').focus();
  } catch (e) {
    avisar(e.message, true, 5000);
  }
}

/* ==========================================================
   Recuento de stock
   ========================================================== */

/** Trae todos los artículos activos que controlan stock, de una. */
async function cargarRecuento() {
  const vacio = document.getElementById('vacioRecuento');
  vacio.querySelector('.titulo').textContent = 'Cargando artículos...';
  vacio.hidden = false;
  try {
    const todos = await pedir(API + '/articulos');
    estado.stock.recuentoTodos = todos.filter(a => a.controlaStock !== false && a.activo !== false);
    estado.stock.recuentoContado = {};

    const sel = document.getElementById('recRubro');
    const elegido = sel.value;
    const rubros = [...new Set(estado.stock.recuentoTodos.map(a => a.rubroNombre).filter(Boolean))].sort();
    sel.innerHTML = '<option value="">Todos</option>' +
      rubros.map(r => `<option value="${escapar(r)}">${escapar(r)}</option>`).join('');
    sel.value = elegido;

    if (!document.getElementById('recMotivo').value.trim()) {
      document.getElementById('recMotivo').value =
        'Recuento de stock (' + fmtFecha.format(new Date()) + ')';
    }

    pintarRecuento();
  } catch (e) {
    vacio.querySelector('.titulo').textContent = 'No se pudieron cargar los artículos';
    avisar('No se pudo cargar el recuento: ' + e.message, true);
  }
}

function filtrarRecuento() {
  const texto = document.getElementById('recBuscar').value.trim().toLowerCase();
  const rubro = document.getElementById('recRubro').value;
  return estado.stock.recuentoTodos.filter(a => {
    if (rubro && a.rubroNombre !== rubro) return false;
    if (!texto) return true;
    return (a.descripcion || '').toLowerCase().includes(texto)
        || (a.marcaNombre || '').toLowerCase().includes(texto)
        || (a.codigoBarras || '').toLowerCase().includes(texto);
  });
}

function pintarRecuento() {
  const cuerpo = document.getElementById('tablaRecuento');
  const vacio = document.getElementById('vacioRecuento');
  const items = filtrarRecuento();

  if (!items.length) {
    cuerpo.innerHTML = '';
    vacio.querySelector('.titulo').textContent = 'Ningún artículo para mostrar';
    vacio.hidden = false;
    document.getElementById('recCantidad').textContent = '0';
    return;
  }
  vacio.hidden = true;

  const contados = estado.stock.recuentoContado;
  cuerpo.innerHTML = items.map(a => {
    const contado = contados[a.id];
    const tieneContado = contado !== undefined && contado !== '';
    const dif = tieneContado ? r2(Number(contado) - Number(a.stock)) : null;
    const clase = dif > 0 ? 'dif-positiva' : dif < 0 ? 'dif-negativa' : '';
    return `
      <tr>
        <td class="col-descripcion">
          <div class="desc-principal">${escapar(a.descripcion)}</div>
          <div class="desc-secundaria">${escapar(a.codigoBarras || 'sin código')}</div>
        </td>
        <td>${escapar(a.rubroNombre || '—')} · ${escapar(a.marcaNombre || '—')}</td>
        <td class="num">${cantidad(a.stock)} ${escapar(a.unidadAbreviatura || '')}</td>
        <td class="centro">
          <input type="number" class="celda-input chica" step="0.001"
                 placeholder="${cantidad(a.stock)}"
                 value="${tieneContado ? contado : ''}" data-rec-contado="${escapar(a.id)}">
        </td>
        <td class="num ${clase}">${dif === null ? '—' : (dif > 0 ? '+' : '') + cantidad(dif)}</td>
      </tr>`;
  }).join('');

  cuerpo.querySelectorAll('[data-rec-contado]').forEach(inp => {
    inp.addEventListener('input', () => {
      const id = Number(inp.dataset.recContado);
      if (inp.value === '') delete contados[id];
      else contados[id] = inp.value;
      actualizarContadorRecuento();
    });
  });

  actualizarContadorRecuento();
}

function actualizarContadorRecuento() {
  const todos = estado.stock.recuentoTodos;
  const contados = estado.stock.recuentoContado;
  let conDiferencia = 0;
  for (const a of todos) {
    const c = contados[a.id];
    if (c === undefined || c === '') continue;
    if (r2(Number(c) - Number(a.stock)) !== 0) conDiferencia++;
  }
  document.getElementById('recCantidad').textContent = String(conDiferencia);
}

async function aplicarRecuento() {
  const motivo = document.getElementById('recMotivo').value.trim();
  if (!motivo) {
    avisar('Escribí el motivo del recuento.', true);
    document.getElementById('recMotivo').focus();
    return;
  }

  const contados = estado.stock.recuentoContado;
  const items = estado.stock.recuentoTodos
    .filter(a => contados[a.id] !== undefined && contados[a.id] !== ''
                 && r2(Number(contados[a.id]) - Number(a.stock)) !== 0)
    .map(a => ({ articuloId: a.id, stockReal: Number(contados[a.id]) }));

  if (!items.length) {
    avisar('No hay ningún artículo contado con diferencia.', true);
    return;
  }

  if (!await confirmar('Vas a ajustar ' + items.length + (items.length === 1 ? ' artículo' : ' artículos') +
               ' según lo contado.\n\nQueda asentado en el historial y no se puede deshacer.')) {
    return;
  }

  try {
    const r = await pedir(API + '/stock/ajustes', {
      method: 'POST',
      body: JSON.stringify({ motivo, items })
    });
    avisar(r.articulosAjustados + ' ajustado(s) · diferencia ' +
           pesos(r.diferenciaValorizada, true), false, 5000);
    await cargarRecuento();
  } catch (e) {
    avisar(e.message, true, 5000);
  }
}

/* ==========================================================
   Salida de mercadería
   ========================================================== */

function agregarASalida(a) {
  const existente = estado.stock.salida.find(i => i.articuloId === a.id);
  if (existente) {
    existente.cantidad = r2(existente.cantidad + 1);
  } else {
    estado.stock.salida.push({
      articuloId: a.id,
      descripcion: a.descripcion,
      codigoBarras: a.codigoBarras,
      stock: Number(a.stock) || 0,
      cantidad: 1,
      costo: Number(a.precioCosto) || 0,
      unidadAbreviatura: a.unidadAbreviatura || ''
    });
  }
  pintarSalida();
}

function pintarSalida() {
  const cuerpo = document.getElementById('tablaSalida');
  const vacio = document.getElementById('vacioSalida');
  const items = estado.stock.salida;

  if (!items.length) {
    cuerpo.innerHTML = '';
    vacio.hidden = false;
    document.getElementById('salTotal').textContent = pesos(0, true);
    return;
  }
  vacio.hidden = true;

  cuerpo.innerHTML = items.map((i, idx) => `
      <tr>
        <td class="col-descripcion">
          <div class="desc-principal">${escapar(i.descripcion)}</div>
          <div class="desc-secundaria">${escapar(i.codigoBarras || 'sin código')}</div>
        </td>
        <td class="num ${i.cantidad > i.stock ? 'stock-bajo' : ''}">
          ${cantidad(i.stock)} ${escapar(i.unidadAbreviatura)}
        </td>
        <td class="centro">
          <input type="number" class="celda-input chica" min="0.001" step="0.001"
                 value="${escapar(i.cantidad)}" data-sal-cant="${idx}">
        </td>
        <td class="num" data-sal-linea="${idx}">${pesos(r2(i.cantidad * i.costo), true)}</td>
        <td class="num">
          <button class="btn-icono btn-peligro" data-sal-quitar="${idx}"
                  title="Quitar" aria-label="Quitar">✕</button>
        </td>
      </tr>`).join('');

  const total = items.reduce((acc, i) => acc + r2(i.cantidad * i.costo), 0);
  document.getElementById('salTotal').textContent = pesos(r2(total), true);

  cuerpo.querySelectorAll('[data-sal-cant]').forEach(inp => {
    // Mientras se escribe, el costo de la linea y el total se actualizan al instante
    // (sin volver a dibujar la tabla, para no perder el cursor).
    inp.addEventListener('input', () => {
      const idx = Number(inp.dataset.salCant);
      const n = Number(inp.value);
      if (!(n > 0) || !items[idx]) return;
      items[idx].cantidad = n;
      const celda = cuerpo.querySelector('[data-sal-linea="' + idx + '"]');
      if (celda) celda.textContent = pesos(r2(n * items[idx].costo), true);
      document.getElementById('salTotal').textContent =
        pesos(r2(items.reduce((acc, i) => acc + r2(i.cantidad * i.costo), 0)), true);
    });
    inp.addEventListener('change', () => {
      const idx = Number(inp.dataset.salCant);
      const n = Number(inp.value);
      if (!(n > 0)) items.splice(idx, 1);
      else items[idx].cantidad = n;
      pintarSalida();
    });
  });
  cuerpo.querySelectorAll('[data-sal-quitar]').forEach(b => {
    b.addEventListener('click', () => {
      items.splice(Number(b.dataset.salQuitar), 1);
      pintarSalida();
    });
  });
}

async function confirmarSalida() {
  const items = estado.stock.salida;
  if (!items.length) {
    avisar('No cargaste ningún artículo.', true);
    return;
  }
  const demas = items.find(i => Number(i.cantidad) > Number(i.stock));
  if (demas) {
    avisar('De "' + demas.descripcion + '" hay ' + cantidad(demas.stock) + ' y querés dar de baja ' +
           cantidad(demas.cantidad) + '. No se puede dar de baja más de lo que hay.', true, 6000);
    return;
  }
  const motivo = document.getElementById('salMotivo').value;
  const detalle = document.getElementById('salDetalle').value.trim();

  if (motivo === 'OTRO' && !detalle) {
    avisar('Si el motivo es "Otro", explicá de qué se trata.', true);
    document.getElementById('salDetalle').focus();
    return;
  }

  try {
    const r = await pedir(API + '/stock/salidas', {
      method: 'POST',
      body: JSON.stringify({
        motivo, detalle,
        items: items.map(i => ({ articuloId: i.articuloId, cantidad: i.cantidad }))
      })
    });
    estado.stock.salida = [];
    document.getElementById('salDetalle').value = '';
    pintarSalida();
    avisar('Salida registrada · se perdieron ' + pesos(r.costoPerdido, true), false, 5000);
    cargarPerdidas();
    document.getElementById('salBuscar').focus();
  } catch (e) {
    avisar(e.message, true, 5000);
  }
}

async function cargarPerdidas() {
  const desde = document.getElementById('perDesde').value;
  const hasta = document.getElementById('perHasta').value;
  if (!desde || !hasta) return;

  try {
    const d = await pedir(`${API}/stock/perdidas?desde=${desde}&hasta=${hasta}`);
    document.getElementById('perTotal').textContent = pesos(d.costoTotal);

    const cuerpo = document.getElementById('tablaPerdidas');
    const vacio = document.getElementById('vacioPerdidas');

    if (!d.filas.length) {
      cuerpo.innerHTML = '';
      vacio.hidden = false;
      return;
    }
    vacio.hidden = true;
    cuerpo.innerHTML = d.filas.map(f => `
      <tr>
        <td>${escapar(f.motivo)}</td>
        <td class="num">${cantidad(f.unidades)}</td>
        <td class="num">${pesos(f.costo, true)}</td>
      </tr>`).join('');
  } catch (e) {
    avisar('No se pudieron cargar las pérdidas: ' + e.message, true);
  }
}

/* ==========================================================
   Movimientos de stock
   ========================================================== */

function chipTipo(tipo, etiqueta) {
  const clase = {
    VENTA: 'chip-venta', INGRESO: 'chip-ingreso',
    SALIDA: 'chip-salida', AJUSTE: 'chip-ajuste', ANULACION: 'chip-ajuste',
    CORRECCION: 'chip-ajuste'
  }[tipo] || '';
  return '<span class="chip ' + clase + '">' + escapar(etiqueta) + '</span>';
}

function celdaCantidad(m) {
  const n = Number(m.cantidad) || 0;
  const clase = n > 0 ? 'cant-entra' : n < 0 ? 'cant-sale' : '';
  return `<span class="${clase}">${n > 0 ? '+' : ''}${cantidad(n)} ${escapar(m.unidadAbreviatura || '')}</span>`;
}

function filaMovimiento(m, conArticulo) {
  return `
    <tr>
      <td class="num">${fechaHora(m.fechaHora)}</td>
      ${conArticulo ? `<td class="col-descripcion">
        <div class="desc-principal">${escapar(m.articulo)}</div>
        <div class="desc-secundaria">${escapar(m.codigoBarras || 'sin código')}</div>
      </td>` : ''}
      <td>${chipTipo(m.tipo, m.tipoEtiqueta)}</td>
      <td class="num">${celdaCantidad(m)}</td>
      <td class="num">${cantidad(m.stockPrevio)}</td>
      <td class="num">${cantidad(m.stockResultante)}</td>
      <td><span class="mini-lista">${escapar(m.motivo || '—')}</span></td>
      <td><span class="mini-lista">${escapar(m.responsable || '—')}</span></td>
    </tr>`;
}

async function cargarMovimientosStock() {
  const params = new URLSearchParams();
  const desde = document.getElementById('movDesde').value;
  const hasta = document.getElementById('movHasta').value;
  const tipo = document.getElementById('movTipo').value;

  if (desde) params.set('desde', desde);
  if (hasta) params.set('hasta', hasta);
  if (tipo && tipo !== 'TODOS') params.set('tipo', tipo);
  if (estado.filtroArticuloId) params.set('articuloId', estado.filtroArticuloId);

  try {
    const lista = await pedir(API + '/stock/movimientos?' + params.toString());
    const cuerpo = document.getElementById('tablaMovStock');
    const vacio = document.getElementById('vacioMovStock');

    document.getElementById('movFiltroActivo').textContent =
      lista.length + (lista.length === 1 ? ' movimiento' : ' movimientos') +
      (estado.filtroArticuloNombre ? ' · ' + estado.filtroArticuloNombre : '');

    if (!lista.length) {
      cuerpo.innerHTML = '';
      vacio.hidden = false;
      return;
    }
    vacio.hidden = true;
    cuerpo.innerHTML = lista.map(m => filaMovimiento(m, true)).join('');
  } catch (e) {
    avisar('No se pudieron cargar los movimientos: ' + e.message, true);
  }
}

/** Historial de un artículo puntual, desde su ficha. */
async function abrirHistorial(articuloId, descripcion) {
  try {
    const lista = await pedir(API + '/stock/movimientos/articulo/' + articuloId);
    document.getElementById('histTitulo').textContent = 'Historial de stock';
    document.getElementById('histSub').textContent = descripcion;

    const cuerpo = document.getElementById('histTabla');
    const vacio = document.getElementById('histVacio');

    if (!lista.length) {
      cuerpo.innerHTML = '';
      vacio.hidden = false;
    } else {
      vacio.hidden = true;
      cuerpo.innerHTML = lista.map(m => filaMovimiento(m, false)).join('');
    }
    document.getElementById('veloHistorial').hidden = false;
  } catch (e) {
    avisar(e.message, true);
  }
}

/* ==========================================================
   Actualización masiva de precios
   ========================================================== */

function leerFiltroPrecios() {
  return {
    rubroId: document.getElementById('pmRubro').value
      ? Number(document.getElementById('pmRubro').value) : null,
    marcaId: document.getElementById('pmMarca').value
      ? Number(document.getElementById('pmMarca').value) : null,
    porcentaje: Number(document.getElementById('pmPorcentaje').value) || 0,
    aplicarA: document.getElementById('pmAplicarA').value,
    redondeo: document.getElementById('pmRedondeo').value
  };
}

function abrirPrecios() {
  document.getElementById('pmRubro').innerHTML = '<option value="">Cualquiera</option>' +
    estado.rubros.map(r => `<option value="${r.id}">${escapar(r.nombre)}</option>`).join('');
  document.getElementById('pmMarca').innerHTML = '<option value="">Cualquiera</option>' +
    estado.marcas.map(m => `<option value="${escapar(m.id)}">${escapar(m.nombre)}</option>`).join('');

  // Que no quede el recuerdo de la última corrida: cada vez que se abre
  // esta pantalla arranca en blanco, no con lo último que se probó.
  document.getElementById('pmPorcentaje').value = '10';
  document.getElementById('pmAplicarA').value = 'VENTA';
  document.getElementById('pmRedondeo').value = 'SIN_REDONDEO';

  document.getElementById('pmResultado').hidden = true;
  document.getElementById('btnAplicarPrecios').disabled = true;
  document.getElementById('veloPrecios').hidden = false;
}

function cerrarPrecios() {
  document.getElementById('veloPrecios').hidden = true;
}

/** Cambiar rubro o marca invalida lo ya previsualizado. */
function invalidarPreviaPrecios() {
  document.getElementById('pmResultado').hidden = true;
  document.getElementById('btnAplicarPrecios').disabled = true;
}

function pintarPrevisualizacion(d) {
  document.getElementById('pmResumen').textContent =
    d.afectados + (d.afectados === 1 ? ' artículo cambia' : ' artículos cambian') +
    ' · ' + d.descripcionFiltro;

  document.getElementById('pmTabla').innerHTML = d.filas.map(f => `
    <tr class="${f.cambia ? '' : 'sin-cambio'}">
      <td class="col-descripcion">
        <div class="desc-principal">${escapar(f.descripcion)}</div>
        <div class="desc-secundaria">${escapar(f.marca)}</div>
      </td>
      <td class="num ${f.costoActual !== f.costoNuevo ? 'tachado' : ''}">${pesos(f.costoActual, true)}</td>
      <td class="num ${f.costoActual !== f.costoNuevo ? 'precio-nuevo' : ''}">${pesos(f.costoNuevo, true)}</td>
      <td class="num ${f.ventaActual !== f.ventaNueva ? 'tachado' : ''}">${pesos(f.ventaActual, true)}</td>
      <td class="num ${f.ventaActual !== f.ventaNueva ? 'precio-nuevo' : ''}">${pesos(f.ventaNueva, true)}</td>
    </tr>`).join('');

  document.getElementById('pmAdvertencia').textContent = d.afectados
    ? 'Todavía no se guardó nada. Revisá la lista y recién ahí aplicá.'
    : 'Con estos parámetros no cambia ningún precio.';

  document.getElementById('pmResultado').hidden = false;
  document.getElementById('btnAplicarPrecios').disabled = d.afectados === 0;
}

async function previsualizarPrecios() {
  try {
    const d = await pedir(API + '/stock/precios/previsualizar', {
      method: 'POST', body: JSON.stringify(leerFiltroPrecios())
    });
    pintarPrevisualizacion(d);
  } catch (e) {
    avisar(e.message, true, 5000);
  }
}

async function aplicarPrecios() {
  const f = leerFiltroPrecios();
  const cuantos = document.getElementById('pmResumen').textContent;
  if (!await confirmar('Vas a cambiar los precios.\n\n' + cuantos +
               '\n\nEsta acción no se puede deshacer.')) {
    return;
  }
  const btn = document.getElementById('btnAplicarPrecios');
  btn.disabled = true;
  try {
    const d = await pedir(API + '/stock/precios/aplicar', {
      method: 'POST', body: JSON.stringify(f)
    });
    cerrarPrecios();
    avisar('Listo: ' + d.afectados + ' artículo(s) actualizados.', false, 5000);
    cargarArticulos(document.getElementById('buscar').value.trim());
  } catch (e) {
    avisar(e.message, true, 5000);
    btn.disabled = false;
  }
}

/* ==========================================================
   Arranque del módulo
   ========================================================== */

function iniciarStock() {
  const hoy = new Date();
  const primero = new Date(hoy.getFullYear(), hoy.getMonth(), 1);
  document.getElementById('perDesde').value = aInput(primero);
  document.getElementById('perHasta').value = aInput(hoy);
  document.getElementById('movDesde').value = aInput(primero);
  document.getElementById('movHasta').value = aInput(hoy);

  document.querySelectorAll('.pestana[data-stock]').forEach(b => {
    b.addEventListener('click', () => mostrarSolapaStock(b.dataset.stock));
  });

  conectarBuscadorStock('ingBuscar', 'ingSugerencias', agregarAIngreso, true);
  conectarBuscadorStock('ajBuscar', 'ajSugerencias', agregarAAjuste);
  conectarBuscadorStock('salBuscar', 'salSugerencias', agregarASalida);

  document.getElementById('btnConfirmarIngreso').addEventListener('click', confirmarIngreso);

  // Los gastos cambian el costo real de cada renglón: hay que repintar.
  ['ingEnvio', 'ingOtros', 'ingProrrateo', 'ingRedondeo'].forEach(id => {
    document.getElementById(id).addEventListener('change', pintarIngreso);
    document.getElementById(id).addEventListener('input', pintarIngreso);
  });

  // Repartir gastos es opt-in: por defecto solo suman al total, sin
  // recalcular el costo de cada producto (ver InventarioService).
  document.getElementById('ingRepartir').addEventListener('change', () => {
    document.getElementById('campoProrrateo').hidden =
      !document.getElementById('ingRepartir').checked;
    pintarIngreso();
  });

  document.getElementById('btnNuevoProveedor').addEventListener('click', abrirProveedores);
  document.getElementById('btnGuardarProv').addEventListener('click', guardarProveedor);
  document.getElementById('btnCerrarProv').addEventListener('click', cerrarProveedores);
  document.getElementById('btnCancelarProv').addEventListener('click', cerrarProveedores);
  document.getElementById('veloProveedores').addEventListener('click', ev => {
    if (ev.target.id === 'veloProveedores') cerrarProveedores();
  });

  document.getElementById('btnAbrirUsuarios').addEventListener('click', () => {
    cargarUsuarios().then(() => abrirUsuarios());
  });
  document.getElementById('btnGuardarUsr').addEventListener('click', guardarUsuario);
  document.getElementById('btnCerrarUsr').addEventListener('click', cerrarUsuarios);
  document.getElementById('btnCancelarUsr').addEventListener('click', cerrarUsuarios);
  document.getElementById('veloUsuarios').addEventListener('click', ev => {
    if (ev.target.id === 'veloUsuarios') cerrarUsuarios();
  });
  document.getElementById('usrVerBajas').addEventListener('change', async ev => {
    estado.usrVerBajas = ev.target.checked;
    await cargarUsuarios();
    pintarListaUsuarios();
  });

  document.getElementById('btnProductoNuevo').addEventListener('click', () => {
    // Se lleva lo que ya haya escrito en el buscador, para no repetirlo.
    const escrito = document.getElementById('ingBuscar').value.trim();
    document.getElementById('ingBuscar').value = '';
    abrirArtCompra(escrito);
  });
  document.getElementById('btnAgregarArtCompra').addEventListener('click', agregarArtNuevoACompra);
  document.getElementById('btnCerrarArtCompra').addEventListener('click', cerrarArtCompra);
  document.getElementById('btnCancelarArtCompra').addEventListener('click', cerrarArtCompra);
  document.getElementById('acRubro').addEventListener('change', () => {
    actualizarAvisoMargen();
    sincronizarMargenDesdeRubro();
  });
  document.getElementById('acCosto').addEventListener('input', recalcularVentaArtCompra);
  document.getElementById('acMargen').addEventListener('input', recalcularVentaArtCompra);
  document.getElementById('acVenta').addEventListener('input', recalcularMargenArtCompra);
  document.getElementById('btnRubroDesdeCompra')
    .addEventListener('click', () => altaRapida('rubro', 'acRubro'));
  document.getElementById('btnMarcaDesdeCompra')
    .addEventListener('click', () => altaRapida('marca', 'acMarca'));
  document.getElementById('acDescripcion').addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); agregarArtNuevoACompra(); }
  });
  document.getElementById('veloArtCompra').addEventListener('click', ev => {
    if (ev.target.id === 'veloArtCompra') cerrarArtCompra();
  });

  document.getElementById('btnGuardarPagoCompra').addEventListener('click', guardarPagoCompra);
  document.getElementById('btnCerrarPagoCompra').addEventListener('click', cerrarPagoCompra);
  document.getElementById('btnCancelarPagoCompra').addEventListener('click', cerrarPagoCompra);
  document.getElementById('veloPagoCompra').addEventListener('click', ev => {
    if (ev.target.id === 'veloPagoCompra') cerrarPagoCompra();
  });

  document.getElementById('btnGuardarCorregirIngreso').addEventListener('click', guardarCorreccionIngreso);
  document.getElementById('btnCerrarCorregirIngreso').addEventListener('click', cerrarCorregirIngreso);
  document.getElementById('btnCancelarCorregirIngreso').addEventListener('click', cerrarCorregirIngreso);
  document.getElementById('veloCorregirIngreso').addEventListener('click', ev => {
    if (ev.target.id === 'veloCorregirIngreso') cerrarCorregirIngreso();
  });

  document.getElementById('btnVaciarIngreso').addEventListener('click', () => {
    estado.stock.ingreso = []; pintarIngreso();
  });

  document.getElementById('btnGuardarBorradorCompra').addEventListener('click', guardarBorradorCompraActual);
  document.getElementById('btnBorradoresCompra').addEventListener('click', abrirBorradoresCompra);
  document.getElementById('btnCerrarBorradoresCompra').addEventListener('click', cerrarBorradoresCompra);
  document.getElementById('btnCerrarBorradoresCompra2').addEventListener('click', cerrarBorradoresCompra);
  document.getElementById('veloBorradoresCompra').addEventListener('click', ev => {
    if (ev.target.id === 'veloBorradoresCompra') cerrarBorradoresCompra();
  });
  actualizarConteoBorradoresCompra();

  document.getElementById('btnConfirmarAjuste').addEventListener('click', confirmarAjuste);
  document.getElementById('btnVaciarAjuste').addEventListener('click', () => {
    estado.stock.ajuste = []; pintarAjuste();
  });

  document.getElementById('btnAplicarRecuento').addEventListener('click', aplicarRecuento);
  document.getElementById('btnRefrescarRecuento').addEventListener('click', async () => {
    // Volver a cargar trae los artículos de nuevo y pisa todo lo tipeado
    // en "Contado": si ya hay algo cargado, mejor confirmar antes de
    // perderlo (puede ser un rato entero de conteo).
    const contados = Object.keys(estado.stock.recuentoContado || {});
    if (contados.length && !await confirmar(
      'Todavía tenés ' + contados.length + ' artículo(s) contado(s) sin aplicar.\n\n' +
      'Volver a cargar los borra. ¿Seguís?'
    )) {
      return;
    }
    cargarRecuento();
  });
  document.getElementById('recBuscar').addEventListener('input', pintarRecuento);
  document.getElementById('recRubro').addEventListener('change', pintarRecuento);

  document.getElementById('btnConfirmarSalida').addEventListener('click', confirmarSalida);
  document.getElementById('btnVaciarSalida').addEventListener('click', () => {
    estado.stock.salida = []; pintarSalida();
  });
  document.getElementById('btnVerPerdidas').addEventListener('click', cargarPerdidas);

  document.getElementById('btnFiltrarMov').addEventListener('click', cargarMovimientosStock);
  document.getElementById('movTipo').addEventListener('change', cargarMovimientosStock);
  document.getElementById('btnLimpiarMov').addEventListener('click', () => {
    estado.filtroArticuloId = null;
    estado.filtroArticuloNombre = null;
    document.getElementById('movBuscarArt').value = '';
    document.getElementById('movTipo').value = 'TODOS';
    cargarMovimientosStock();
  });

  // El filtro por artículo también acepta el lector de código de barras.
  // Antes solo aplicaba si el texto matcheaba un único artículo exacto:
  // con 0 o varios resultados no pasaba nada, sin ningún aviso. Ahora
  // muestra una lista de sugerencias clickeables, como los demás
  // buscadores de la app.
  const inpArt = document.getElementById('movBuscarArt');
  const sugArt = document.getElementById('movSugerenciasArt');
  let temp = null;

  function ocultarSugerenciasMov() { sugArt.hidden = true; }

  function elegirArticuloMov(a) {
    estado.filtroArticuloId = a.id;
    estado.filtroArticuloNombre = a.descripcion;
    inpArt.value = a.descripcion;
    ocultarSugerenciasMov();
    cargarMovimientosStock();
  }

  inpArt.addEventListener('input', () => {
    clearTimeout(temp);
    const texto = inpArt.value.trim();
    if (!texto) {
      estado.filtroArticuloId = null;
      estado.filtroArticuloNombre = null;
      ocultarSugerenciasMov();
      temp = setTimeout(cargarMovimientosStock, 250);
      return;
    }
    if (texto.length < 2) { ocultarSugerenciasMov(); return; }
    temp = setTimeout(async () => {
      try {
        const lista = await pedir(API + '/articulos?q=' + encodeURIComponent(texto));
        if (!lista.length) {
          sugArt.innerHTML = '<div class="sugerencia sugerencia-vacia">No hay ningún artículo que coincida.</div>';
          sugArt.hidden = false;
          return;
        }
        sugArt.innerHTML = lista.slice(0, 8).map((a, i) => `
          <div class="sugerencia" data-i="${i}">
            <div class="izq">
              <div class="nombre">${escapar(a.descripcion)}</div>
              <div class="meta">${escapar(a.codigoBarras || 'sin código')}</div>
            </div>
          </div>`).join('');
        sugArt.hidden = false;
        sugArt.querySelectorAll('[data-i]').forEach(el => {
          el.addEventListener('click', () => elegirArticuloMov(lista[Number(el.dataset.i)]));
        });
      } catch (e) { /* silencio */ }
    }, 300);
  });

  inpArt.addEventListener('keydown', async ev => {
    if (ev.key === 'Escape') { ocultarSugerenciasMov(); return; }
    if (ev.key !== 'Enter') return;
    ev.preventDefault();
    clearTimeout(temp);
    const texto = inpArt.value.trim();
    if (!texto) return;
    try {
      const a = await pedir(API + '/articulos/codigo/' + encodeURIComponent(texto));
      elegirArticuloMov(a);
    } catch (e) { /* si no matchea un código exacto, se sigue eligiendo de la lista */ }
  });

  document.addEventListener('click', ev => {
    if (!sugArt.hidden && !sugArt.contains(ev.target) && ev.target !== inpArt) {
      ocultarSugerenciasMov();
    }
  });

  // Precios masivos
  document.getElementById('btnActualizarPrecios').addEventListener('click', abrirPrecios);
  document.getElementById('btnCerrarPrecios').addEventListener('click', cerrarPrecios);
  document.getElementById('btnCancelarPrecios').addEventListener('click', cerrarPrecios);
  document.getElementById('pmRubro').addEventListener('change', invalidarPreviaPrecios);
  document.getElementById('pmMarca').addEventListener('change', invalidarPreviaPrecios);
  document.getElementById('btnPrevisualizar').addEventListener('click', previsualizarPrecios);
  document.getElementById('btnAplicarPrecios').addEventListener('click', aplicarPrecios);
  document.getElementById('veloPrecios').addEventListener('click', ev => {
    if (ev.target.id === 'veloPrecios') cerrarPrecios();
  });

  // Cambiar cualquier parámetro invalida la previsualización.
  ['pmPorcentaje', 'pmAplicarA', 'pmRedondeo', 'pmRubro', 'pmMarca'].forEach(id => {
    document.getElementById(id).addEventListener('change', () => {
      document.getElementById('pmResultado').hidden = true;
      document.getElementById('btnAplicarPrecios').disabled = true;
    });
  });

  // Historial
  const cerrarHist = () => { document.getElementById('veloHistorial').hidden = true; };
  document.getElementById('btnCerrarHist').addEventListener('click', cerrarHist);
  document.getElementById('btnCerrarHist2').addEventListener('click', cerrarHist);
  document.getElementById('veloHistorial').addEventListener('click', ev => {
    if (ev.target.id === 'veloHistorial') cerrarHist();
  });

  pintarIngreso();
  pintarAjuste();
  pintarSalida();
}

/* =============================================================
   COPIAS DE SEGURIDAD
   ============================================================= */

/** "hace 3 horas", "ayer", "hace 5 días": lo que importa es la antigüedad. */
function antiguedad(iso) {
  if (!iso) return '';
  const p = String(iso).replace('T', ' ').split(/[- :]/).map(Number);
  const fecha = new Date(p[0], p[1] - 1, p[2], p[3] || 0, p[4] || 0, p[5] || 0);
  const minutos = Math.round((Date.now() - fecha.getTime()) / 60000);

  if (minutos < 2) return 'recién';
  if (minutos < 60) return 'hace ' + minutos + ' minutos';
  const horas = Math.round(minutos / 60);
  if (horas < 24) return 'hace ' + horas + (horas === 1 ? ' hora' : ' horas');
  const dias = Math.round(horas / 24);
  if (dias === 1) return 'ayer';
  return 'hace ' + dias + ' días';
}

async function cargarBackups() {
  try {
    const e = await pedir(API + '/backups');

    // --- Última copia ---
    const caja = document.getElementById('bkCajaUltima');
    if (e.ultima) {
      document.getElementById('bkUltima').textContent = antiguedad(e.ultima);
      document.getElementById('bkUltimaNota').textContent = fechaHora(e.ultima);
      // Más de dos días sin copia merece que se note.
      const dias = (Date.now() - new Date(e.ultima.replace('T', ' ')).getTime()) / 86400000;
      caja.classList.toggle('alarma', dias > 2);
    } else {
      document.getElementById('bkUltima').textContent = 'Nunca';
      document.getElementById('bkUltimaNota').textContent = 'No hay ninguna copia todavía';
      caja.classList.add('alarma');
    }

    // --- Cantidad ---
    document.getElementById('bkCantidad').textContent = e.cantidad;
    document.getElementById('bkEspacio').textContent =
      // v5.12.6: ademas de las ultimas N se guarda una por dia y una por semana;
      // sin decirlo parecia que no se estaba borrando lo viejo.
      e.espacioLegible + ' · las últimas ' + e.maximo + ', más una por día y una por semana';

    // --- Copia externa ---
    const tieneExterna = !!(e.carpetaExterna && e.carpetaExterna.trim());
    document.getElementById('bkExterna').textContent = tieneExterna ? 'Sí' : 'No';
    document.getElementById('bkExternaNota').textContent = tieneExterna
      ? e.carpetaExterna
      : 'Todas las copias están en esta misma máquina';

    // --- Almacenamiento externo (nube) ---
    const cajaNube = document.getElementById('bkCajaNube');
    if (!e.nubeConfigurada) {
      document.getElementById('bkNube').textContent = 'No configurado';
      document.getElementById('bkNubeNota').textContent =
        'Sin esto, todas las copias están en el mismo disco que la base';
      cajaNube.classList.add('alarma');
    } else if (e.nubeError) {
      document.getElementById('bkNube').textContent = 'Con error';
      document.getElementById('bkNubeNota').textContent = e.nubeError;
      cajaNube.classList.add('alarma');
    } else {
      document.getElementById('bkNube').textContent = e.nubeUltimaSubida ? 'Sí' : 'Configurado';
      document.getElementById('bkNubeNota').textContent =
        (e.nubeUltimaSubida ? 'Última subida ' + antiguedad(e.nubeUltimaSubida) + ' · ' : 'Se sube con la próxima copia · ')
        + e.nubeDestino;
      cajaNube.classList.remove('alarma');
      if (!e.claveMaestraEnEntorno) {
        document.getElementById('bkNubeNota').textContent +=
          ' · ATENCIÓN: las copias externas van cifradas con una clave que está en el mismo disco. ' +
          'Definí MOSTRADOR_CLAVE_MAESTRA en el servidor y guardala aparte, o no vas a poder abrirlas si se pierde.';
      }
    }

    // --- Preferencias ---
    document.getElementById('bkAutomatico').checked = e.automatico;
    document.getElementById('bkMaximo').value = e.maximo;
    document.getElementById('bkCarpeta').value = e.carpetaExterna || '';
    document.getElementById('bkCarpetaLocal').textContent = 'Las copias se guardan en ' + e.carpeta;

    // --- Listado ---
    const cuerpo = document.getElementById('tablaBackups');
    const vacio = document.getElementById('vacioBackups');
    document.getElementById('bkConteo').textContent =
      e.cantidad ? e.cantidad + (e.cantidad === 1 ? ' copia' : ' copias') : '';

    if (!e.copias.length) {
      cuerpo.innerHTML = '';
      vacio.hidden = false;
      return;
    }
    vacio.hidden = true;
    cuerpo.innerHTML = e.copias.map(c => `
      <tr>
        <td><span class="mono">${escapar(c.nombre)}</span></td>
        <td class="num">${fechaHora(c.fecha)}<br>
            <span class="desc-secundaria">${antiguedad(c.fecha)}</span></td>
        <td class="num">${escapar(c.tamanoLegible)}</td>
        <td class="num"><a class="btn btn-sutil" download
            href="${API}/backups/${encodeURIComponent(c.nombre)}/descargar">Descargar</a>
          <button class="btn btn-sutil" data-restaurar="${escapar(c.nombre)}">Restaurar</button></td>
      </tr>`).join('');

    cuerpo.querySelectorAll('[data-restaurar]').forEach(b =>
      b.addEventListener('click', () => restaurarCopia(b.dataset.restaurar)));

  } catch (err) {
    avisar('No se pudo leer el estado de las copias: ' + err.message, true);
  }
}

/**
 * Vuelve el sistema al estado de una copia. Es lo más destructivo que hay:
 * todo lo cargado después de esa copia se pierde. Por eso pide confirmar dos
 * veces, el servidor guarda antes una copia del estado actual, y recién
 * después se reinicia.
 */
async function restaurarCopia(nombre) {
  const ok1 = await confirmar(
    'Vas a volver el sistema al estado de esta copia:\n' + nombre + '\n\n' +
    'Todo lo que se cargó DESPUÉS de esa copia (ventas, cobros, cambios de stock) se pierde.\n\n' +
    'Antes de restaurar se guarda automáticamente una copia de cómo está ahora, por si te arrepentís.',
    { titulo: 'Restaurar copia de seguridad', aceptar: 'Continuar' });
  if (!ok1) return;
  const ok2 = await confirmar(
    'Última confirmación. El sistema se va a reiniciar y vas a tener que volver a entrar.\n' +
    'Asegurate de que nadie esté cobrando en este momento.',
    { titulo: '¿Restaurar ahora?', aceptar: 'Sí, restaurar' });
  if (!ok2) return;

  try {
    await pedir(API + '/backups/' + encodeURIComponent(nombre) + '/restaurar', {
      method: 'POST',
      body: JSON.stringify({ confirmacion: 'RESTAURAR' })
    });
  } catch (err) {
    avisar('No se pudo restaurar: ' + err.message, true, 7000);
    return;
  }
  esperarReinicio();
}

/** Tapa la pantalla y espera a que el sistema vuelva a estar arriba. */
function esperarReinicio() {
  const velo = document.createElement('div');
  velo.className = 'velo';
  velo.innerHTML = '<div class="modal modal-chico"><div class="modal-cabecera"><h3>Restaurando…</h3></div>' +
    '<div class="modal-cuerpo"><p class="confirmar-texto" id="reinicioTexto">' +
    'El sistema se está reiniciando con la copia elegida. No cierres esta ventana.</p></div></div>';
  document.body.appendChild(velo);

  let cayo = false;
  let intentos = 0;
  const sondear = async () => {
    intentos++;
    try {
      const r = await fetch(API + '/publico/estado', { cache: 'no-store' });
      if (r.ok && cayo) { location.reload(); return; }
      // Si tras 12 segundos nunca se cayó, el reinicio fue tan rápido que no lo vimos.
      if (r.ok && intentos > 6) { location.reload(); return; }
    } catch (e) {
      cayo = true;
    }
    if (intentos > 90) {
      document.getElementById('reinicioTexto').textContent =
        'El sistema tarda más de lo normal en volver. Si estás en tu computadora, fijate que la ventana negra siga abierta; si no, abrilo de nuevo.';
    }
    setTimeout(sondear, 2000);
  };
  setTimeout(sondear, 2000);
}

async function copiarAhora() {
  const btn = document.getElementById('btnCopiarAhora');
  btn.disabled = true;
  const original = btn.textContent;
  btn.textContent = 'Copiando…';
  try {
    const r = await pedir(API + '/backups', { method: 'POST' });

    let msg = 'Copia hecha: ' + r.nombre;
    if (r.copiaExterna) msg += ' · también en la carpeta externa';
    if (r.subidaNube) msg += ' · subida al almacenamiento externo';
    if (r.avisoNube) avisar('La copia local se hizo, pero NO se pudo subir al almacenamiento externo: ' + r.avisoNube, true, 9000);
    if (r.borradas) msg += ' · se borraron ' + r.borradas + ' copias viejas';
    avisar(msg, false, 6000);

    // La copia local salió bien aunque la externa haya fallado: el aviso
    // va aparte para que no parezca que se perdió todo.
    if (r.avisoExterno) {
      setTimeout(() => avisar(r.avisoExterno, true, 8000), 800);
    }
    cargarBackups();
  } catch (e) {
    avisar(e.message, true, 6000);
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
}

async function guardarAjustesBackup() {
  try {
    await pedir(API + '/backups/ajustes', {
      method: 'PUT',
      body: JSON.stringify({
        automatico: document.getElementById('bkAutomatico').checked,
        maximo: Number(document.getElementById('bkMaximo').value) || 30,
        carpetaExterna: document.getElementById('bkCarpeta').value.trim()
      })
    });
    avisar('Preferencias de copia guardadas.');
    cargarBackups();
  } catch (e) {
    avisar(e.message, true, 6000);
  }
}

async function importarCopia(ev) {
  const archivo = ev.target.files[0];
  ev.target.value = '';
  if (!archivo) return;
  const datos = new FormData();
  datos.append('archivo', archivo);
  try {
    // Sin 'Content-Type' a mano: el navegador arma el de multipart con su límite.
    const resp = await fetch(API + '/backups/importar', {
      method: 'POST', body: datos, headers: { 'X-Caja': String(cajaActual()) }
    });
    if (!resp.ok) {
      let msg = 'No se pudo importar la copia.';
      try { msg = (await resp.json()).message || msg; } catch (e) { /* sin cuerpo */ }
      throw new Error(msg);
    }
    avisar('Copia importada. Ya aparece en la lista: apretá "Restaurar" para usarla.', false, 6000);
    cargarBackups();
  } catch (err) {
    avisar(err.message, true, 7000);
  }
}

function iniciarBackups() {
  document.getElementById('bkImportar').addEventListener('change', importarCopia);
  document.getElementById('btnCopiarAhora').addEventListener('click', copiarAhora);
  document.getElementById('btnGuardarBackup').addEventListener('click', guardarAjustesBackup);
}

/* =============================================================
   FACTURACIÓN ELECTRÓNICA (ARCA): credenciales y prueba de conexión
   ============================================================= */

async function cargarArca() {
  try {
    const e = await pedir(API + '/arca/estado');
    const homo = e.ambiente !== 'PRODUCCION';
    document.getElementById('arcaAmbiente').value = homo ? 'HOMOLOGACION' : 'PRODUCCION';
    document.getElementById('arcaAmbienteKpi').textContent = homo ? 'Pruebas' : 'Producción';
    document.getElementById('arcaAmbienteNota').textContent = homo
      ? 'Homologación: no tiene efecto fiscal' : 'Facturas reales';

    const kc = document.getElementById('arcaCertKpi');
    const nc = document.getElementById('arcaCertNota');
    if (e.error) {
      kc.textContent = 'Con problemas';
      nc.textContent = e.error;
    } else if (e.tieneCertificado && e.tieneClave) {
      kc.textContent = 'Cargado';
      nc.textContent = e.venceCertificado
        ? 'Vence el ' + new Date(e.venceCertificado).toLocaleDateString('es-AR') : '—';
    } else {
      kc.textContent = 'Sin cargar';
      nc.textContent = 'Seguí los pasos 1 y 2';
    }

    document.getElementById('arcaCuitKpi').textContent = e.cuitUsado || 'Sin CUIT';
    document.getElementById('arcaCuitNota').textContent =
      e.puntoVenta ? 'Punto de venta ' + e.puntoVenta : 'Falta el punto de venta (Datos del comercio)';

    estado.arca = e;
    pintarProduccionArca(e);
    pintarChipProduccion();

    // Paso 1: el CUIT sale de los datos del comercio; si ya hay un pedido a la espera, se vuelve a mostrar.
    const cuitIn = document.getElementById('arcaPedidoCuit');
    if (!cuitIn.value) cuitIn.value = e.cuitUsado || '';
    const caja = document.getElementById('arcaPedidoCaja');
    caja.hidden = !e.csrPendiente;
    if (e.csrPendiente) document.getElementById('arcaPedidoCsr').value = e.csrPendiente;

    document.getElementById('arcaClavePista').textContent = e.tieneClave
      ? 'Ya hay una clave guardada (no se muestra). Dejá este campo vacío para conservarla.'
      : 'La clave nunca se vuelve a mostrar una vez guardada.';
  } catch (err) {
    avisar('No se pudo leer el estado de ARCA: ' + err.message, true);
  }
}

/** Marca de "facturas reales" en el menu: que nadie emita una factura real sin darse cuenta. */
function pintarChipProduccion() {
  const chip = document.getElementById('chipProduccion');
  if (!chip) return;
  chip.hidden = !(estado.arca && estado.arca.produccionHabilitada && estado.arca.ambiente === 'PRODUCCION');
}

/** Lee el estado de ARCA al arrancar, sin hacer ruido si falla. */
function conArca() {
  return !(estado.publico && estado.publico.arca === false);
}

async function cargarEstadoArcaSilencioso() {
  if (!conArca()) return;
  try {
    estado.arca = await pedir(API + '/arca/estado');
    pintarChipProduccion();
  } catch (e) { /* no es critico para vender */ }
}

/** Paso 3 de Ajustes: la tarjeta que habilita (o vuelve a bloquear) las facturas reales. */
function pintarProduccionArca(e) {
  const habil = !!e.produccionHabilitada;
  document.getElementById('arcaProdBloqueada').hidden = habil;
  document.getElementById('arcaProdHabilitada').hidden = !habil;
  const opcion = document.querySelector('#arcaAmbiente option[value="PRODUCCION"]');
  if (opcion) {
    opcion.disabled = !habil;
    opcion.textContent = habil
      ? 'Producción (facturas REALES, con validez fiscal)'
      : 'Producción (facturas reales) — bloqueado, se habilita en el paso 3';
  }
  const falta = e.faltaParaProduccion || [];
  document.getElementById('arcaProdFaltan').innerHTML = falta.length
    ? falta.map(t => '<li>✖ ' + escapar(t) + '</li>').join('')
    : '<li>✔ Está todo listo para habilitar.</li>';
  document.getElementById('arcaProdConfirmar').hidden = habil || falta.length > 0;
}

async function habilitarProduccionArca() {
  const cuit = document.getElementById('arcaProdCuit').value.replace(/\D/g, '');
  if (cuit.length !== 11) {
    avisar('Escribí el CUIT del comercio (11 números) para confirmar.', true);
    return;
  }
  if (!await confirmar('Vas a habilitar las FACTURAS REALES.\n\nCon el ambiente en Producción, cada factura '
      + 'que se emita tiene validez fiscal y solo se corrige con una nota de crédito.\n\n¿Habilitar?')) {
    return;
  }
  try {
    await pedir(API + '/arca/produccion/habilitar', { method: 'POST', body: JSON.stringify({ cuit }) });
    document.getElementById('arcaProdCuit').value = '';
    avisar('Producción habilitada. Elegila en el paso 2 y cargá el certificado de producción.', false, 6000);
    cargarArca();
  } catch (e) {
    avisar(e.message, true, 8000);
  }
}

async function deshabilitarProduccionArca() {
  if (!await confirmar('El sistema vuelve a Pruebas: las facturas dejan de ser reales hasta que lo vuelvas a habilitar.'
      + '\n\n¿Volver a pruebas?')) {
    return;
  }
  try {
    await pedir(API + '/arca/produccion/deshabilitar', { method: 'POST' });
    avisar('El sistema volvió a Pruebas (Homologación).');
    cargarArca();
  } catch (e) {
    avisar(e.message, true, 8000);
  }
}

async function guardarArca() {
  const btn = document.getElementById('btnGuardarArca');
  btn.disabled = true;
  try {
    await pedir(API + '/arca/credenciales', {
      method: 'PUT',
      body: JSON.stringify({
        ambiente: document.getElementById('arcaAmbiente').value,
        certificado: document.getElementById('arcaCertificado').value,
        clavePrivada: document.getElementById('arcaClave').value
      })
    });
    // La clave no se deja en pantalla una vez guardada.
    document.getElementById('arcaClave').value = '';
    document.getElementById('arcaCertificado').value = '';
    avisar('Datos de ARCA guardados. Probá la conexión.');
    cargarArca();
  } catch (e) {
    avisar(e.message, true, 8000);
  } finally {
    btn.disabled = false;
  }
}

async function generarPedidoArca() {
  const cuit = document.getElementById('arcaPedidoCuit').value.replace(/\D/g, '');
  const nombre = document.getElementById('arcaPedidoNombre').value.trim();
  if (cuit.length !== 11) {
    avisar('Escribí el CUIT del comercio (11 números).', true);
    return;
  }
  if (document.getElementById('arcaPedidoCaja').hidden === false
      && !await confirmar('Ya hay un pedido generado. Si generás otro, el anterior deja de servir: '
        + 'el certificado que ARCA te dé tiene que ser el del pedido nuevo. ¿Generar uno nuevo?')) {
    return;
  }
  const btn = document.getElementById('btnGenerarPedidoArca');
  btn.disabled = true;
  try {
    const r = await pedir(API + '/arca/pedido-certificado', {
      method: 'POST',
      body: JSON.stringify({ cuit, nombre, alias: nombre })
    });
    document.getElementById('arcaPedidoCsr').value = r.csr;
    document.getElementById('arcaPedidoCaja').hidden = false;
    document.getElementById('arcaPedidoCsr').dataset.archivo = r.archivo;
    avisar('Pedido generado. Copialo y seguí los pasos de abajo.');
  } catch (e) {
    avisar(e.message, true, 8000);
  } finally {
    btn.disabled = false;
  }
}

async function copiarCsrArca() {
  const ta = document.getElementById('arcaPedidoCsr');
  try {
    await navigator.clipboard.writeText(ta.value);
  } catch (e) {
    ta.focus();
    ta.select();
    document.execCommand('copy');
  }
  avisar('Pedido copiado.');
}

function descargarCsrArca() {
  const ta = document.getElementById('arcaPedidoCsr');
  const blob = new Blob([ta.value], { type: 'application/x-pem-file' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = ta.dataset.archivo || 'pedido-certificado.csr';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function probarArca() {
  const btn = document.getElementById('btnProbarArca');
  btn.disabled = true;
  const original = btn.textContent;
  btn.textContent = 'Probando…';
  try {
    const r = await pedir(API + '/arca/probar', { method: 'POST' });
    document.getElementById('arcaPruebaVacia').hidden = true;
    const res = document.getElementById('arcaPruebaResumen');
    res.hidden = false;
    res.textContent = (r.ok ? '✔ ' : '✖ ') + r.resumen;
    res.style.color = r.ok ? 'var(--ok, #1a7f37)' : 'var(--alarma, #b42318)';
    document.getElementById('arcaPruebaPasos').innerHTML = r.pasos.map(p => `
      <div style="padding:10px 0;border-bottom:1px solid var(--linea)">
        <div style="font-weight:600">${p.ok ? '✔' : '✖'} ${escapar(p.nombre)}</div>
        <div class="desc-secundaria" style="white-space:pre-wrap;word-break:break-word">${escapar(p.detalle)}</div>
      </div>`).join('');
    // v5.12.14: el resultado queda al final de la pagina, lejos del boton. Se avisa arriba
    // y se baja hasta el cuadro, para que se vea que la prueba termino.
    avisar((r.ok ? '✔ Conexión con ARCA correcta. ' : '✖ La prueba encontró un problema: ') + r.resumen,
      !r.ok, r.ok ? 5000 : 9000);
    res.scrollIntoView({ behavior: 'smooth', block: 'center' });
    cargarArca();
  } catch (e) {
    avisar(e.message, true, 8000);
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
}

function iniciarArca() {
  document.getElementById('btnGuardarArca').addEventListener('click', guardarArca);
  document.getElementById('btnProbarArca').addEventListener('click', probarArca);
  document.getElementById('btnHabilitarProduccion').addEventListener('click', habilitarProduccionArca);
  document.getElementById('btnDeshabilitarProduccion').addEventListener('click', deshabilitarProduccionArca);
  document.getElementById('btnGenerarPedidoArca').addEventListener('click', generarPedidoArca);
  document.getElementById('btnCopiarCsrArca').addEventListener('click', copiarCsrArca);
  document.getElementById('btnDescargarCsrArca').addEventListener('click', descargarCsrArca);
}

/* =============================================================
   RUBROS Y MARCAS
   ============================================================= */

function abrirCatalogo() {
  document.getElementById('veloCatalogo').hidden = false;
  cargarCatalogo();
  document.getElementById('catNuevoRubro').focus();
}

function cerrarCatalogo() {
  document.getElementById('veloCatalogo').hidden = true;
}

async function cargarCatalogo() {
  try {
    const [rubros, marcas] = await Promise.all([
      pedir(API + '/rubros/uso'),
      pedir(API + '/marcas/uso')
    ]);
    pintarListaCatalogo('rubro', rubros);
    pintarListaCatalogo('marca', marcas);

    document.getElementById('catConteoRubros').textContent =
      rubros.length ? rubros.length + '' : '';
    document.getElementById('catConteoMarcas').textContent =
      marcas.length ? marcas.length + '' : '';
  } catch (e) {
    avisar('No se pudo cargar la lista: ' + e.message, true);
  }
}

function pintarListaCatalogo(tipo, lista) {
  const caja = document.getElementById(tipo === 'rubro' ? 'listaRubros' : 'listaMarcas');

  if (!lista.length) {
    caja.innerHTML = '<div class="vacio-chico">Todavía no cargaste ninguno</div>';
    return;
  }

  caja.innerHTML = lista.map(x => `
    <div class="item-catalogo" data-id="${escapar(x.id)}">
      <span class="nombre" data-editar-nombre title="Tocá para cambiarle el nombre">${escapar(x.nombre)}</span>
      ${tipo === 'rubro' ? `<input type="number" class="celda-input chica" step="1"
              data-margen value="${x.margenSugerido != null ? x.margenSugerido : ''}"
              placeholder="%" title="Ganancia sugerida para este rubro">` : ''}
      ${tipo === 'rubro' ? `<input type="number" class="celda-input chica solo-arca" step="0.1" min="0" max="100"
              data-alicuota value="${x.alicuotaIvaSugerida != null ? x.alicuotaIvaSugerida : ''}"
              placeholder="IVA %" title="Alícuota de IVA sugerida para este rubro">` : ''}
      <span class="uso">${x.enUso ? x.enUso + (x.enUso === 1 ? ' art.' : ' arts.') : 'sin uso'}</span>
      <button class="btn-icono btn-peligro" data-borrar
              title="${x.enUsoTotal ? 'Está en uso: no se puede borrar' : 'Borrar'}"
              aria-label="Borrar">✕</button>
    </div>`).join('');

  // El margen se guarda al salir del campo, sin botón aparte.
  caja.querySelectorAll('[data-margen]').forEach(inp => {
    inp.addEventListener('change', async () => {
      const fila = inp.closest('[data-id]');
      const nombre = fila.querySelector('.nombre').textContent;
      try {
        await pedir(API + '/rubros/' + fila.dataset.id, {
          method: 'PUT',
          body: JSON.stringify({
            nombre,
            margenSugerido: inp.value === '' ? null : Number(inp.value)
          })
        });
        await cargarListas();
        avisar('Margen de "' + nombre + '" actualizado.');
      } catch (e) {
        avisar(e.message, true);
        cargarCatalogo();
      }
    });
  });

  // Misma mecánica que el margen, para la alícuota de IVA sugerida.
  caja.querySelectorAll('[data-alicuota]').forEach(inp => {
    inp.addEventListener('change', async () => {
      const fila = inp.closest('[data-id]');
      const nombre = fila.querySelector('.nombre').textContent;
      try {
        await pedir(API + '/rubros/' + fila.dataset.id, {
          method: 'PUT',
          body: JSON.stringify({
            nombre,
            alicuotaIvaSugerida: inp.value === '' ? null : Number(inp.value)
          })
        });
        await cargarListas();
        avisar('Alícuota de IVA de "' + nombre + '" actualizada.');
      } catch (e) {
        avisar(e.message, true);
        cargarCatalogo();
      }
    });
  });

  caja.querySelectorAll('[data-editar-nombre]').forEach(span => {
    span.addEventListener('click', () => editarNombreCatalogo(tipo, span));
  });

  caja.querySelectorAll('[data-borrar]').forEach(b => {
    b.addEventListener('click', () => {
      const fila = b.closest('[data-id]');
      const nombre = fila.querySelector('.nombre').textContent;
      borrarDelCatalogo(tipo, Number(fila.dataset.id), nombre);
    });
  });
}

/** Edición en el lugar: se toca el nombre y se convierte en un campo. */
function editarNombreCatalogo(tipo, span) {
  const fila = span.closest('[data-id]');
  const id = Number(fila.dataset.id);
  const original = span.textContent;

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'editando';
  input.value = original;
  span.replaceWith(input);
  input.focus();
  input.select();

  let cerrado = false;

  async function guardar() {
    if (cerrado) return;
    cerrado = true;
    const nuevo = input.value.trim();

    if (!nuevo || nuevo === original) {
      cargarCatalogo();
      return;
    }
    try {
      await pedir(API + (tipo === 'rubro' ? '/rubros/' : '/marcas/') + id, {
        method: 'PUT',
        body: JSON.stringify({ nombre: nuevo })
      });
      avisar('Cambiado a "' + nuevo + '".');
      await cargarCatalogo();
      await cargarListas();
      cargarArticulos(document.getElementById('buscar').value.trim());
    } catch (e) {
      avisar(e.message, true, 5000);
      cargarCatalogo();
    }
  }

  input.addEventListener('blur', ev => {
    // En Rubros hay, al lado del nombre, dos campos numéricos enfocables
    // (margen y alícuota de IVA). Si el foco se va justo a alguno de
    // ellos (un click que cae un poco corrido, algo facil que pase con
    // doble click), esto NO es un blur real: seguimos editando el
    // nombre en vez de cancelarlo solo.
    const margen = fila.querySelector('[data-margen]');
    const alicuota = fila.querySelector('[data-alicuota]');
    if ((margen && ev.relatedTarget === margen) || (alicuota && ev.relatedTarget === alicuota)) {
      input.focus();
      return;
    }
    guardar();
  });
  input.addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); input.blur(); }
    if (ev.key === 'Escape') { cerrado = true; cargarCatalogo(); }
  });
}

async function agregarAlCatalogo(tipo) {
  const input = document.getElementById(tipo === 'rubro' ? 'catNuevoRubro' : 'catNuevaMarca');
  const nombre = input.value.trim();

  if (!nombre) {
    avisar('Escribí un nombre primero.', true);
    input.focus();
    return;
  }
  // El margen sugerido y la alícuota de IVA sugerida son opcionales y
  // solo existen para rubros.
  const inputMargen = tipo === 'rubro' ? document.getElementById('catNuevoRubroMargen') : null;
  const inputAlicuota = tipo === 'rubro' ? document.getElementById('catNuevoRubroAlicuota') : null;
  const cuerpo = { nombre };
  if (inputMargen && inputMargen.value !== '') {
    cuerpo.margenSugerido = Number(inputMargen.value);
  }
  if (inputAlicuota && inputAlicuota.value !== '') {
    cuerpo.alicuotaIvaSugerida = Number(inputAlicuota.value);
  }
  try {
    await pedir(API + (tipo === 'rubro' ? '/rubros' : '/marcas'), {
      method: 'POST',
      body: JSON.stringify(cuerpo)
    });
    input.value = '';
    if (inputMargen) inputMargen.value = '';
    if (inputAlicuota) inputAlicuota.value = '';
    avisar((tipo === 'rubro' ? 'Rubro' : 'Marca') + ' "' + nombre + '" agregado.');
    await cargarCatalogo();
    await cargarListas();
    input.focus();
  } catch (e) {
    avisar(e.message, true, 5000);
  }
}

async function borrarDelCatalogo(tipo, id, nombre) {
  if (!await confirmar('¿Borrar "' + nombre + '"?')) return;
  try {
    await pedir(API + (tipo === 'rubro' ? '/rubros/' : '/marcas/') + id, { method: 'DELETE' });
    avisar('"' + nombre + '" borrado.');
    await cargarCatalogo();
    await cargarListas();
  } catch (e) {
    // El mensaje del servidor ya explica cuántos artículos lo usan.
    avisar(e.message, true, 7000);
  }
}

/**
 * Alta al vuelo desde el formulario de artículo, con el botón "+".
 * Evita tener que abandonar la carga a mitad de camino para ir a crear
 * un rubro que falta.
 */
/**
 * Crea un rubro o una marca sin salir de donde estás.
 *
 * Sirve para cualquier desplegable: se le pasa el id del select que
 * hay que actualizar. Sin esto habría que abandonar la carga a medio
 * camino para ir a crear un rubro que falta, y volver.
 */
async function altaRapida(tipo, idSelect) {
  const que = tipo === 'rubro' ? 'rubro' : 'marca';
  const nombre = await pedirTexto(tipo === 'rubro' ? 'Nombre del rubro nuevo:' : 'Nombre de la marca nueva:', '', { titulo: tipo === 'rubro' ? 'Nuevo rubro' : 'Nueva marca' });
  if (nombre === null) return;

  if (!nombre.trim()) {
    avisar('El nombre no puede estar vacío.', true);
    return;
  }
  try {
    const creado = await pedir(API + (tipo === 'rubro' ? '/rubros' : '/marcas'), {
      method: 'POST',
      body: JSON.stringify({ nombre: nombre.trim() })
    });

    await cargarListas();
    repoblarSelectsDeCompra();

    // Queda seleccionado, que es lo que la persona venía a hacer.
    const sel = document.getElementById(idSelect);
    if (sel) sel.value = creado.id;
    if (idSelect === 'acRubro') actualizarAvisoMargen();

    avisar('"' + creado.nombre + '" creado y seleccionado.');
  } catch (e) {
    avisar(e.message, true, 5000);
  }
}

/**
 * Los desplegables de la ficha de producto nuevo se llenan al abrirla,
 * así que hay que rellenarlos cuando se crea algo con el modal abierto.
 */
function repoblarSelectsDeCompra() {
  const rubro = document.getElementById('acRubro');
  const marca = document.getElementById('acMarca');
  if (!rubro || !marca) return;

  const rElegido = rubro.value;
  const mElegido = marca.value;

  rubro.innerHTML = '<option value="">Sin rubro</option>' +
    estado.rubros.map(r => `<option value="${r.id}">${escapar(r.nombre)}</option>`).join('');
  marca.innerHTML = '<option value="">Sin marca</option>' +
    estado.marcas.map(m => `<option value="${escapar(m.id)}">${escapar(m.nombre)}</option>`).join('');

  rubro.value = rElegido;
  marca.value = mElegido;
}

function iniciarCatalogo() {
  document.getElementById('btnRubrosMarcas').addEventListener('click', abrirCatalogo);
  document.getElementById('btnCerrarCatalogo').addEventListener('click', cerrarCatalogo);
  document.getElementById('btnCerrarCatalogo2').addEventListener('click', cerrarCatalogo);
  document.getElementById('veloCatalogo').addEventListener('click', ev => {
    if (ev.target.id === 'veloCatalogo') cerrarCatalogo();
  });

  document.getElementById('btnAgregarRubro')
    .addEventListener('click', () => agregarAlCatalogo('rubro'));
  document.getElementById('btnAgregarMarca')
    .addEventListener('click', () => agregarAlCatalogo('marca'));

  document.getElementById('catNuevoRubro').addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); agregarAlCatalogo('rubro'); }
  });
  document.getElementById('catNuevoRubroMargen').addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); agregarAlCatalogo('rubro'); }
  });
  document.getElementById('catNuevoRubroAlicuota').addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); agregarAlCatalogo('rubro'); }
  });
  document.getElementById('catNuevaMarca').addEventListener('keydown', ev => {
    if (ev.key === 'Enter') { ev.preventDefault(); agregarAlCatalogo('marca'); }
  });

  document.getElementById('btnNuevoRubro')
    .addEventListener('click', () => altaRapida('rubro', 'fRubro'));
  document.getElementById('btnNuevaMarca')
    .addEventListener('click', () => altaRapida('marca', 'fMarca'));
}

/* =============================================================
   LECTOR DE CÓDIGO DE BARRAS

   Un lector se comporta como un teclado: "escribe" los dígitos muy
   rápido y termina con Enter. No hace falta driver ni configuración.

   El problema no es leer el código sino DÓNDE cae. Si el cursor
   quedó en cualquier otro lado, los dígitos se pierden. Esto lo
   resuelve de dos formas: manteniendo el foco donde corresponde, y
   capturando el escaneo aunque el cursor no esté en ningún campo.
   ============================================================= */

/** Los códigos de barras son solo dígitos y no bajan de 6. */
function pareceCodigoBarras(texto) {
  return /^\d{6,}$/.test(String(texto).trim());
}

/**
 * A dónde mandar lo escaneado según lo que esté abierto.
 * El orden importa: primero los modales, que tapan todo lo demás.
 */
function campoParaEscaneo() {
  const visible = id => {
    const el = document.getElementById(id);
    return el && !el.hidden;
  };

  if (visible('velo')) return 'fCodigo';
  if (visible('vista-venta') && !visible('bloqueoVenta')) return 'posBuscar';

  if (visible('vista-stock')) {
    if (!document.getElementById('stock-ingreso').hidden) return 'ingBuscar';
    if (!document.getElementById('stock-ajuste').hidden) return 'ajBuscar';
    if (!document.getElementById('stock-salida').hidden) return 'salBuscar';
    if (!document.getElementById('stock-movimientos').hidden) return 'movBuscarArt';
  }

  if (visible('vista-articulos')) return 'buscar';
  return null;
}

function iniciarLector() {
  let acumulado = '';
  let ultimaTecla = 0;

  // Una persona no escribe dos teclas en menos de 50 ms de forma
  // sostenida; un lector tarda entre 5 y 20 ms.
  const PAUSA_MAXIMA = 50;

  document.addEventListener('keydown', ev => {
    const activo = document.activeElement;
    const escribiendo = activo && ['INPUT', 'TEXTAREA', 'SELECT'].includes(activo.tagName);

    // Si ya está tipeando en un campo, no nos metemos: el campo lo
    // recibe solo y el Enter lo maneja el buscador de esa pantalla.
    if (escribiendo) return;

    const ahora = Date.now();
    if (ahora - ultimaTecla > PAUSA_MAXIMA) acumulado = '';
    ultimaTecla = ahora;

    if (ev.key === 'Enter') {
      const codigo = acumulado.trim();
      acumulado = '';
      if (!pareceCodigoBarras(codigo)) return;

      const destino = campoParaEscaneo();
      if (!destino) return;

      ev.preventDefault();
      const campo = document.getElementById(destino);
      campo.focus();
      campo.value = codigo;
      // Se dispara el mismo Enter que si lo hubiera escrito a mano,
      // así reutiliza toda la lógica del buscador de esa pantalla.
      campo.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      return;
    }

    if (ev.key.length === 1) acumulado += ev.key;
  });

  /*
   * Disciplina de foco en el punto de venta.
   * Si se toca cualquier parte vacía de la pantalla, el cursor vuelve
   * al buscador. Sin esto, alcanza un clic al pasar para que el
   * próximo escaneo se pierda.
   */
  document.getElementById('vista-venta').addEventListener('click', ev => {
    if (!estado.turno) return;
    if (ev.target.closest('input, select, textarea, button, .sugerencia')) return;
    const buscador = document.getElementById('posBuscar');
    if (buscador && !document.getElementById('pos').hidden) buscador.focus();
  });
}

/* =============================================================
   CAJA DE ESTA COMPUTADORA

   Con dos puestos de cobro, cada uno tiene su cajón de plata y por
   lo tanto su propio turno. El sistema es uno solo (corre en una
   máquina y la otra lo mira por la red), así que necesita saber
   desde qué puesto viene cada operación.
   ============================================================= */

function pintarChipCaja() {
  const chip = document.getElementById('chipCaja');
  if (chip) chip.textContent = 'Caja ' + cajaActual();
}

async function abrirSelectorCaja() {
  document.getElementById('selCaja').value = String(cajaActual());

  // Mostrar qué cajas ya están abiertas ayuda a no elegir la del compañero.
  const aviso = document.getElementById('cajasAbiertas');
  aviso.textContent = '';
  try {
    const abiertos = await pedir(API + '/caja/turnos/abiertos');
    if (abiertos.length) {
      aviso.textContent = 'Con turno abierto ahora: ' +
        abiertos.map(t => 'caja ' + t.caja + ' (' + t.responsable + ')').join(' · ');
    } else {
      aviso.textContent = 'No hay ninguna caja con turno abierto.';
    }
  } catch (e) { /* el aviso no es crítico */ }

  document.getElementById('veloCaja').hidden = false;
}

function cerrarSelectorCaja() {
  document.getElementById('veloCaja').hidden = true;
}

async function guardarCaja() {
  const nueva = Number(document.getElementById('selCaja').value) || 1;
  const anterior = cajaActual();

  if (nueva === anterior) {
    cerrarSelectorCaja();
    return;
  }

  // Cambiar de caja con un carrito a medio armar mezclaría dos puestos.
  if (estado.carrito.length &&
      !await confirmar('Tenés ' + estado.carrito.length + ' artículo(s) en el carrito.\n\n' +
               'Si cambiás de caja se vacía. ¿Seguís?')) {
    return;
  }

  // Esta computadora tiene su propio turno abierto: cambiar de caja no lo
  // cierra (sigue corriendo tal cual), pero esta pantalla deja de
  // mostrarlo, así que hay que avisar para que no parezca que se cerró.
  if (estado.turno) {
    const t = estado.turno.turno;
    if (!await confirmar(
      'La caja ' + anterior + ' tiene un turno abierto a nombre de ' + t.responsable + '.\n\n' +
      'Si pasás esta computadora a la caja ' + nueva + ', ese turno NO se cierra: la caja ' + anterior +
      ' sigue abierta y se cierra desde la caja ' + anterior + '. Acá vas a ver la caja ' + nueva +
      ' (si no tiene turno abierto, va a figurar como cerrada). ¿Seguís?'
    )) {
      return;
    }
  }

  fijarCaja(nueva);
  estado.carrito = [];
  pintarCarrito();
  pintarChipCaja();
  cerrarSelectorCaja();

  await cargarTurno();
  avisar('Esta computadora ahora es la caja ' + nueva + '.');
}

function iniciarCaja2() {
  pintarChipCaja();

  const chip = document.getElementById('chipCaja');
  if (chip) chip.addEventListener('click', abrirSelectorCaja);

  document.getElementById('btnGuardarCaja').addEventListener('click', guardarCaja);
  document.getElementById('btnCerrarCaja').addEventListener('click', cerrarSelectorCaja);
  document.getElementById('btnCancelarCaja').addEventListener('click', cerrarSelectorCaja);
  document.getElementById('veloCaja').addEventListener('click', ev => {
    if (ev.target.id === 'veloCaja') cerrarSelectorCaja();
  });
}

/* =============================================================
   Teclado global
   ============================================================= */

function iniciarTeclado() {
  document.addEventListener('keydown', ev => {
    // F2 cobra, desde cualquier lado
    if (ev.key === 'F2') {
      ev.preventDefault();
      if (document.getElementById('vista-venta').hidden) mostrarVista('venta');
      else abrirCobro();
      return;
    }

    if (ev.key !== 'Escape') return;

    // v5.12.6: el ticket se abre encima del detalle de la venta: Escape cierra solo el ticket.
    const ticket = document.getElementById('veloTicket');
    if (ticket && !ticket.hidden) {
      ev.preventDefault();
      cerrarTicket();
      return;
    }

    // Escape cierra el modal que este abierto
    const abiertos = ['veloCobro', 'veloMovimiento', 'veloCierre', 'veloTurno',
                      'veloPrecios', 'veloHistorial', 'veloCatalogo', 'veloCaja',
                      'veloArtCompra', 'veloProveedores', 'veloUsuarios', 'veloClientes',
                      'veloBuscarVale', 'veloVentaDetalle', 'veloPagoCompra',
                      'veloAjusteFinanzas', 'veloAnular', 'veloBorradoresCompra',
                      'veloCorregirIngreso', 'veloPrecioCarrito', 'velo']
      .map(id => document.getElementById(id))
      .filter(el => el && !el.hidden);

    if (abiertos.length) {
      ev.preventDefault();
      abiertos.forEach(el => { el.hidden = true; });
    }
  });
}

/* =============================================================
   v5.12.6 - Cada pantalla dividida en tarjetas separadas
   =============================================================
   Antes cada pantalla era una sola tarjeta grande de arriba abajo. Ahora
   el encabezado (titulo y botones) es una tarjeta, los numeros otra, y cada
   titulo de seccion con su tabla o formulario, otra; entre una y otra se ve
   el fondo. Se arma una sola vez al abrir el sistema, agrupando lo que ya
   esta en index.html: no cambia ningun id ni lo que hace cada pantalla.
   En el celular, cada tarjeta con titulo se puede plegar tocando el titulo. */

function esTituloSeccion(el) {
  return el.classList.contains('seccion-titulo') || el.classList.contains('paso-titulo');
}

/** Lo que empieza una tarjeta nueva aunque no sea un titulo (el paso 2 de
 *  Compras, los totales con el boton de confirmar). */
function empiezaTarjeta(el) {
  return esTituloSeccion(el) || el.classList.contains('paso-carga') || el.classList.contains('pie-operacion');
}

function tieneSecciones(el) {
  return !!el.querySelector('.seccion-titulo, .paso-titulo, .kpis');
}

function envolverEnTarjeta(nodos, extra) {
  const tarjeta = document.createElement('div');
  tarjeta.className = 'bloque' + (extra ? ' ' + extra : '');
  nodos[0].before(tarjeta);
  nodos.forEach(n => tarjeta.appendChild(n));
  return tarjeta;
}

function partirEnTarjetas(contenedor) {
  contenedor.classList.add('separado');
  let grupo = [];
  const cerrar = () => {
    if (grupo.length) envolverEnTarjeta(grupo);
    grupo = [];
  };
  for (const hijo of [...contenedor.children]) {
    if (hijo.classList.contains('dos-columnas')) {
      // Dos tarjetas lado a lado en la compu (una debajo de la otra en el celular).
      cerrar();
      hijo.classList.add('columnas-separadas');
      [...hijo.children].forEach(c => c.classList.add('bloque'));
      continue;
    }
    if (hijo.classList.contains('kpis')) {
      // Numeros que van debajo de un titulo (ej. "Pérdidas del período") quedan
      // en la tarjeta de ese titulo; los de arriba de la pantalla, en la suya.
      if (grupo.length && esTituloSeccion(grupo[0])) { grupo.push(hijo); continue; }
      cerrar();
      envolverEnTarjeta([hijo], 'bloque-numeros');
      continue;
    }
    const subhoja = hijo.tagName === 'DIV' && hijo.id && !esTituloSeccion(hijo)
      && !hijo.classList.contains('tabla-marco') && tieneSecciones(hijo);
    if (subhoja) {
      // Una sub-pantalla (pestaña de Stock, de Reportes...): se parte por dentro.
      cerrar();
      partirEnTarjetas(hijo);
      continue;
    }
    if (empiezaTarjeta(hijo)) cerrar();
    grupo.push(hijo);
  }
  cerrar();
}

function claveTarjeta(tarjeta) {
  const vista = tarjeta.closest('.vista');
  const titulo = tarjeta.querySelector(':scope > .seccion-titulo h3, :scope > .paso-titulo h3, :scope > .seccion-titulo, :scope > .paso-titulo');
  const texto = titulo ? titulo.textContent.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
  return 'plegada:' + (vista ? vista.id : '') + ':' + texto;
}

function iniciarTarjetasSeparadas() {
  document.querySelectorAll('main section.vista, section.vista').forEach(vista => {
    if (vista.classList.contains('separada')) return;
    vista.classList.add('separada');
    [...vista.children].forEach(hijo => {
      if (hijo.classList.contains('panel')) partirEnTarjetas(hijo);
    });
  });

  // Plegar en el celular: tocar el titulo de una tarjeta la cierra o la abre.
  // Los botones del titulo (Exportar, Actualizar...) siguen funcionando igual.
  document.querySelectorAll('.bloque').forEach(tarjeta => {
    const titulo = tarjeta.firstElementChild;
    if (!titulo || !esTituloSeccion(titulo)) return;
    tarjeta.classList.add('plegable');
    try {
      if (localStorage.getItem(claveTarjeta(tarjeta)) === '1') tarjeta.classList.add('plegada');
    } catch (e) { /* sin almacenamiento: arranca abierta */ }
    titulo.addEventListener('click', ev => {
      if (!window.matchMedia('(max-width: 640px)').matches) return;
      if (ev.target.closest('button, a, input, select, textarea, label')) return;
      const plegada = tarjeta.classList.toggle('plegada');
      try { localStorage.setItem(claveTarjeta(tarjeta), plegada ? '1' : '0'); } catch (e) { /* nada */ }
    });
  });
}

/* =============================================================
   Arranque
   ============================================================= */

async function iniciar() {
  iniciarTarjetasSeparadas();
  iniciarTema();
  iniciarNavegacion();
  iniciarMenuMovil();
  iniciarTablasTarjetas();
  iniciarBuscador();
  iniciarModal();
  iniciarConfiguracion();
  iniciarPos();
  iniciarCobro();
  iniciarCaja();
  iniciarReportes();
  iniciarStock();
  iniciarCambios();
  iniciarGastos();
  iniciarBackups();
  iniciarArca();
  iniciarLicencia();
  agregarOjitosClave();
  iniciarPrimerUso();
  iniciarCatalogo();
  iniciarLector();
  iniciarCaja2();
  iniciarTeclado();
  iniciarValidaciones();
  iniciarSeparadoresDeMiles();
  iniciarSeleccionAlEnfocar();

  document.getElementById('fechaHoy').textContent =
    fmtFecha.format(new Date()).replace(/^\w/, c => c.toUpperCase());

  document.getElementById('btnRefrescarPanel').addEventListener('click', cargarPanel);

  iniciarSesion();

  // Antes que nada: ¿hay que configurar el sistema? ¿hay alguien adentro?
  if (await arrancarSesion()) await cargarDatos();
}

/* =============================================================
   LICENCIA (v5.13.0)
   Solo en la compu del comercio (pago unico o abono mensual). En la nube no aparece.
   ============================================================= */

async function cargarLicencia() {
  try {
    estado.licencia = await pedir(API + '/licencia/estado');
  } catch (e) {
    estado.licencia = null;
  }
  pintarLicencia();
  return estado.licencia;
}

function pintarLicencia() {
  const l = estado.licencia;
  const con = !!(l && l.requiere);
  document.documentElement.classList.toggle('con-licencia', con);

  // Cartel de arriba: prueba, vencimiento cerca, otra compu o "solo para mirar".
  const aviso = document.getElementById('avisoLicencia');
  const texto = l ? (l.aviso || (!l.puedeVender ? l.mensaje : null)) : null;
  aviso.hidden = !con || !texto;
  if (!aviso.hidden) {
    document.getElementById('avisoLicenciaTexto').textContent =
      (l.puedeVender ? '' : 'Solo para mirar: ') + texto;
    aviso.classList.toggle('grave', !!l.avisoGrave || !l.puedeVender);
  }

  // Pie del ticket: a nombre de quien esta la licencia.
  const tl = document.getElementById('ticketLicencia');
  if (tl) {
    tl.hidden = !(con && l.negocio);
    tl.textContent = con && l.negocio ? 'Licencia: ' + l.negocio : '';
  }

  // Ajustes > Licencia
  let mensaje = l ? (l.mensaje || '') : '';
  if (l && l.claveCargada === false) {
    mensaje += ' Este sistema no trae la clave para comprobar licencias: avisale a LYNXA Sistemas.';
  }
  document.getElementById('licMensaje').textContent = mensaje;
  const cod = (l && l.codigoCompu) || '';
  document.getElementById('licCodigo').textContent = cod;
  document.getElementById('veloLicCodigo').textContent = cod;
  const dl = document.getElementById('licDatos');
  const filas = [];
  if (l && l.negocio) {
    filas.push(['Negocio', l.negocio]);
    if (l.cuit) filas.push(['CUIT', l.cuit]);
    filas.push(['Versión', l.conArca ? 'Con facturación electrónica (ARCA)' : 'mostrador lynxa']);
    filas.push(['Tipo', !l.vence ? 'Pago único, sin vencimiento'
      : l.alVencer === 'BLOQUEAR' ? 'Abono, válida hasta el ' + fechaCorta(l.vence)
        : 'Pago único, mantenimiento hasta el ' + fechaCorta(l.vence)]);
    if (l.numero) filas.push(['Licencia N°', l.numero]);
    if (l.emitida) filas.push(['Emitida', fechaCorta(l.emitida)]);
  }
  dl.innerHTML = filas.map(([k, v]) => '<dt>' + escapar(k) + '</dt><dd>' + escapar(v) + '</dd>').join('');
  dl.hidden = !filas.length;
}

let resolverVeloLicencia = null;

/** Abre la ventana para activar. Devuelve una promesa que se cumple si la cierran sin activar. */
function abrirVeloLicencia(opciones = {}) {
  const l = estado.licencia || {};
  let mensaje = l.mensaje || 'Para usar mostrador hay que activar la licencia.';
  if (l.claveCargada === false) {
    mensaje += ' (Este sistema no trae la clave para comprobar licencias: avisale a LYNXA Sistemas.)';
  }
  document.getElementById('veloLicMensaje').textContent = mensaje;
  document.getElementById('btnLicSoloMirar').hidden = !opciones.soloMirar;
  document.getElementById('btnLicSeguir').hidden = !opciones.seguir;
  document.getElementById('btnCerrarLicencia').hidden = !opciones.cerrable;
  document.getElementById('veloLicTexto').value = '';
  document.getElementById('veloLicencia').hidden = false;
  return new Promise(res => { resolverVeloLicencia = res; });
}

function cerrarVeloLicencia() {
  document.getElementById('veloLicencia').hidden = true;
  if (resolverVeloLicencia) {
    const r = resolverVeloLicencia;
    resolverVeloLicencia = null;
    r();
  }
}

async function activarLicencia(texto, boton) {
  if (!texto || !texto.trim()) {
    avisar('Pegá el texto de la licencia que te mandó LYNXA Sistemas.', true);
    return;
  }
  boton.disabled = true;
  try {
    estado.licencia = await pedir(API + '/licencia/activar', { method: 'POST', body: JSON.stringify({ texto }) });
    pintarLicencia();
    // v5.13.2: en vez de un aviso chico, un cartel que confirma el tipo de licencia y hasta
    // cuando vale. Al tocar "Listo" se recarga, para que todo (por ejemplo ARCA) quede segun la licencia.
    document.getElementById('veloLicencia').hidden = true;
    mostrarLicenciaActivada(estado.licencia);
  } catch (e) {
    avisar(e.message, true, 10000);
  } finally {
    boton.disabled = false;
  }
}

/** v5.13.2: "Licencia anual activa", "Licencia mensual activa", "para siempre", etc. */
function describirLicencia(l) {
  const fecha = iso => { const [a, m, d] = String(iso).split('-'); return d + '/' + m + '/' + a; };
  if (!l.vence) {
    return { titulo: 'Licencia para siempre activa', detalle: 'Pago único: no vence nunca.' };
  }
  let meses = 0;
  if (l.emitida) {
    const dias = (new Date(l.vence + 'T12:00:00') - new Date(l.emitida + 'T12:00:00')) / 86400000;
    meses = Math.round(dias / 30.44);
  }
  const plazo = meses >= 12 && meses % 12 === 0 ? (meses === 12 ? 'anual' : 'de ' + (meses / 12) + ' años')
    : meses === 1 ? 'mensual' : meses > 1 ? 'de ' + meses + ' meses' : '';
  if (l.alVencer === 'BLOQUEAR') {
    return { titulo: 'Licencia ' + (plazo ? plazo + ' ' : '') + 'activa',
      detalle: 'Vale hasta el ' + fecha(l.vence) + '. Antes de esa fecha pedile la renovación a LYNXA Sistemas.' };
  }
  return { titulo: 'Licencia de pago único activa',
    detalle: 'Incluye las versiones nuevas que salgan hasta el ' + fecha(l.vence) + (plazo ? ' (mantenimiento ' + plazo + ')' : '')
      + '. Después sigue andando igual, sin versiones nuevas.' };
}

function mostrarLicenciaActivada(l) {
  const d = describirLicencia(l || {});
  document.getElementById('licOkTitulo').textContent = d.titulo;
  document.getElementById('licOkNegocio').textContent = l && l.negocio ? 'Para ' + l.negocio : '';
  document.getElementById('licOkDetalle').textContent = d.detalle;
  document.getElementById('veloLicOk').hidden = false;
  document.getElementById('btnLicOkListo').focus();
}

/* v5.13.2: botón con un ojito al lado de cada campo de contraseña, para ver lo que se
   escribió y darse cuenta si hay un error. Vuelve a ocultarse al enviar el formulario. */
const OJO_ABIERTO = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const OJO_TACHADO = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7c2 0 3.7.7 5.1 1.6M22 12s-3.6 7-10 7c-2 0-3.7-.7-5.1-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M3 3l18 18"/></svg>';

function agregarOjitosClave() {
  document.querySelectorAll('input[type="password"]').forEach(input => {
    if (input.dataset.ojito) return;
    input.dataset.ojito = '1';
    const caja = document.createElement('span');
    caja.className = 'clave-con-ojo';
    input.parentNode.insertBefore(caja, input);
    caja.appendChild(input);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn-ojo';
    b.tabIndex = -1;
    const pintar = () => {
      const visible = input.type === 'text';
      b.innerHTML = visible ? OJO_TACHADO : OJO_ABIERTO;
      b.setAttribute('aria-label', visible ? 'Ocultar contraseña' : 'Mostrar contraseña');
      b.title = visible ? 'Ocultar' : 'Mostrar';
    };
    b.addEventListener('click', () => {
      input.type = input.type === 'password' ? 'text' : 'password';
      pintar();
      input.focus();
    });
    input._ocultarClave = () => { input.type = 'password'; pintar(); };
    const form = input.closest('form');
    if (form) form.addEventListener('submit', () => input._ocultarClave());
    pintar();
    caja.appendChild(b);
  });
}

function ocultarClaves() {
  document.querySelectorAll('input[data-ojito]').forEach(i => i._ocultarClave && i._ocultarClave());
}

async function copiarTexto(texto, boton) {
  try {
    await navigator.clipboard.writeText(texto);
  } catch (e) {
    // Sin permiso para el portapapeles (por ejemplo, desde otra PC de la red): se copia a mano.
    avisar('Seleccioná el código y copialo con Ctrl+C.', true, 5000);
    return;
  }
  const antes = boton.textContent;
  boton.textContent = 'Copiado';
  setTimeout(() => { boton.textContent = antes; }, 1500);
}

function iniciarLicencia() {
  document.getElementById('btnLicOkListo').addEventListener('click', () => location.reload());
  document.getElementById('btnLicActivar').addEventListener('click', ev =>
    activarLicencia(document.getElementById('veloLicTexto').value, ev.currentTarget));
  document.getElementById('btnActivarLicencia').addEventListener('click', ev =>
    activarLicencia(document.getElementById('licTexto').value, ev.currentTarget));
  document.getElementById('btnLicSoloMirar').addEventListener('click', cerrarVeloLicencia);
  document.getElementById('btnLicSeguir').addEventListener('click', cerrarVeloLicencia);
  document.getElementById('btnCerrarLicencia').addEventListener('click', cerrarVeloLicencia);
  document.getElementById('btnAvisoLicencia').addEventListener('click', () => {
    const l = estado.licencia || {};
    abrirVeloLicencia({ seguir: !!l.puedeVender, soloMirar: !l.puedeVender, cerrable: true });
  });
  document.getElementById('btnCopiarCodigoLic').addEventListener('click', ev =>
    copiarTexto(document.getElementById('licCodigo').textContent, ev.currentTarget));
  document.getElementById('btnCopiarCodigoVelo').addEventListener('click', ev =>
    copiarTexto(document.getElementById('veloLicCodigo').textContent, ev.currentTarget));
}

/* v5.12.7: aviso de version nueva. Una caja que queda abierta todo el dia
   seguia con la version anterior despues de una actualizacion, sin que nadie
   lo notara. Cada 5 minutos (y al volver a la pestaña) se mira la version
   publicada; si cambio, aparece un aviso para recargar. No recarga solo:
   puede haber una venta a medio cargar. */
let versionVigilada = false;

function versionCargada() {
  const v = document.querySelector('.version');
  return v ? v.textContent.trim() : '';
}

async function hayVersionNueva() {
  try {
    const r = await fetch('/index.html?v=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) return false;
    const m = (await r.text()).match(/class="version">\s*([^<\s]+)/);
    return !!(m && versionCargada() && m[1] !== versionCargada());
  } catch (e) {
    return false;
  }
}

async function revisarVersion() {
  if (document.getElementById('avisoVersion')) return;
  if (!await hayVersionNueva()) return;
  const aviso = document.createElement('div');
  aviso.id = 'avisoVersion';
  aviso.className = 'aviso-version';
  aviso.setAttribute('role', 'status');
  aviso.innerHTML = '<span>Hay una versión nueva del sistema.</span>'
    + '<button type="button" class="btn btn-principal" id="btnActualizarVersion">Actualizar</button>';
  document.body.appendChild(aviso);
  document.getElementById('btnActualizarVersion').addEventListener('click', async () => {
    if (estado.carrito && estado.carrito.length
        && !await confirmar('Hay una venta cargada sin cobrar. Si actualizás ahora, se pierde. ¿Actualizar igual?')) {
      return;
    }
    location.reload();
  });
}

function vigilarVersionNueva() {
  if (versionVigilada) return;
  versionVigilada = true;
  setInterval(revisarVersion, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') revisarVersion();
  });
}

/** Todo lo que se carga una vez que hay alguien adentro. */
async function cargarDatos() {
  await cargarConfiguracion();
  vigilarVersionNueva();
  cargarEstadoArcaSilencioso();
  // Proveedores y usuarios se piden recien ahora (antes de entrar no hay permiso para verlos).
  cargarProveedores();
  cargarUsuarios();
  await cargarListas();
  await cargarTurno();
  pintarCarrito();
  await cargarPanel();
}

document.addEventListener('DOMContentLoaded', iniciar);



/* Demo: botones para entrar con un usuario de ejemplo. */
document.querySelectorAll('.demo-entrar').forEach(b => b.addEventListener('click', () => {
  document.getElementById('loginUsuario').value = b.dataset.u;
  document.getElementById('loginClave').value = 'demo';
  document.getElementById('formLogin').requestSubmit();
}));
document.getElementById('demoReiniciar')?.addEventListener('click', () => window.MostradorDemo.reiniciar());
