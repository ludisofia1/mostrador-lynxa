(function () {
/*
 * Mostrador — backend de demostración.
 *
 * El sistema real corre un servidor Java (Spring Boot + H2) en la compu del comercio.
 * Para poder mostrarlo en GitHub Pages, este archivo reemplaza al servidor dentro del
 * navegador: atiende las mismas rutas /api/... con las mismas reglas de negocio (portadas
 * de los servicios Java) y guarda los datos de prueba en el navegador.
 * La facturación electrónica (ARCA), las copias de seguridad y la licencia no se simulan.
 */
'use strict';

const GLOBAL = typeof window !== 'undefined' ? window : globalThis;
const CLAVE = 'mostrador-demo-datos-v1';
const VERSION_DATOS = 3;

/* ---------------- Almacenamiento (navegador o memoria, para pruebas en Node) ---------------- */
const memoria = {};
const almacen = {
  get(k) { try { return GLOBAL.localStorage ? GLOBAL.localStorage.getItem(k) : (memoria[k] ?? null); } catch (e) { return memoria[k] ?? null; } },
  set(k, v) { try { if (GLOBAL.localStorage) GLOBAL.localStorage.setItem(k, v); else memoria[k] = v; } catch (e) { memoria[k] = v; } },
  del(k) { try { if (GLOBAL.localStorage) GLOBAL.localStorage.removeItem(k); else delete memoria[k]; } catch (e) { delete memoria[k]; } }
};
const sesionTab = {
  get(k) { try { return GLOBAL.sessionStorage ? GLOBAL.sessionStorage.getItem(k) : (memoria['s:' + k] ?? null); } catch (e) { return memoria['s:' + k] ?? null; } },
  set(k, v) { try { if (GLOBAL.sessionStorage) GLOBAL.sessionStorage.setItem(k, v); else memoria['s:' + k] = v; } catch (e) { memoria['s:' + k] = v; } },
  del(k) { try { if (GLOBAL.sessionStorage) GLOBAL.sessionStorage.removeItem(k); else delete memoria['s:' + k]; } catch (e) { delete memoria['s:' + k]; } }
};

/* ---------------- Fechas: LocalDateTime como "AAAA-MM-DDTHH:mm:ss" (hora local) ---------------- */
let RELOJ = null; // para pruebas: fija "ahora"
const pad = (n, l = 2) => String(n).padStart(l, '0');
const fechaDe = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const momentoDe = d => fechaDe(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
const ahoraDate = () => (RELOJ ? new Date(RELOJ) : new Date());
const ahora = () => momentoDe(ahoraDate());
const hoy = () => fechaDe(ahoraDate());
const aDate = s => {
  const [f, h] = String(s).split('T');
  const [y, m, d] = f.split('-').map(Number);
  const [hh, mm, ss] = (h || '00:00:00').split(':').map(x => parseInt(x, 10) || 0);
  return new Date(y, m - 1, d, hh, mm, ss);
};
const sumarDias = (f, n) => { const d = aDate(f); d.setDate(d.getDate() + n); return fechaDe(d); };
const inicioDia = f => f + 'T00:00:00';
const finDia = f => f + 'T23:59:59.999';
const fmtDDMMAAAA = f => { const [y, m, d] = f.slice(0, 10).split('-'); return d + '/' + m + '/' + y; };

/* ---------------- Números con la misma regla que BigDecimal HALF_UP ---------------- */
const num = v => (v === null || v === undefined || v === '' || isNaN(Number(v))) ? 0 : Number(v);
function redondearA(v, dec) {
  const x = num(v);
  const f = Math.pow(10, dec);
  const s = x < 0 ? -1 : 1;
  const r = Math.round(Math.abs(x) * f + 1e-7) / f;
  return s * r === 0 ? 0 : s * r;
}
const r2 = v => redondearA(v, 2);
const r3 = v => redondearA(v, 3);
const signo = v => (num(v) > 0 ? 1 : num(v) < 0 ? -1 : 0);
// BigDecimal.stripTrailingZeros().toPlainString()
const plano = v => { const x = r3(v); return String(Number.isInteger(x) ? x : x); };
// BigDecimal.toPlainString() con escala 2
const plano2 = v => r2(v).toFixed(2);
const sumar = (lista, f) => lista.reduce((s, x) => s + num(f ? f(x) : x), 0);

/* ---------------- Errores con el formato del ManejadorErrores ---------------- */
class ErrorApi extends Error { constructor(status, message) { super(message); this.status = status; } }
const err400 = m => new ErrorApi(400, m);
const err404 = m => new ErrorApi(404, m);
const err409 = m => new ErrorApi(409, m);
const err403 = m => new ErrorApi(403, m);
const limpiar = v => { if (v === null || v === undefined) return null; const t = String(v).trim(); return t === '' ? null : t; };
const enBlanco = v => v === null || v === undefined || String(v).trim() === '';

/* ---------------- Datos ---------------- */
let D = null;
function cargar() {
  if (D) return D;
  let d = null;
  try { d = JSON.parse(almacen.get(CLAVE)); } catch (e) { d = null; }
  D = (d && d.version === VERSION_DATOS && d.sembradoEl === hoy()) ? d : sembrar();
  if (D !== d) guardar();
  return D;
}
function guardar() { almacen.set(CLAVE, JSON.stringify(D)); }
const nuevoId = t => (D.seq[t] = (D.seq[t] || 0) + 1);
const porId = (tabla, id) => D[tabla].find(x => x.id === Number(id));

/* ---------------- Sesión (por pestaña) ---------------- */
let USUARIO = null; // usuario de la petición en curso
let CAJA = 1;
const nombreSesion = () => (USUARIO ? USUARIO.nombre : null);
const esAdmin = () => !!USUARIO && USUARIO.rol === 'ADMIN';

/* ---------------- Enums con etiqueta ---------------- */
const MEDIO_PAGO = { EFECTIVO: 'Efectivo', TARJETA: 'Tarjeta', TRANSFERENCIA: 'Transferencia', VALE: 'Vale' };
const TIPO_MOV_CAJA = { APERTURA: 'Fondo de caja', VENTA: 'Venta en efectivo', ANULACION: 'Anulación de venta', INGRESO: 'Ingreso de dinero', EGRESO: 'Retiro de dinero', DEVOLUCION: 'Devolución a un cliente' };
const TIPO_MOV_STOCK = { VENTA: 'Venta', ANULACION: 'Anulación de venta', INGRESO: 'Ingreso de mercadería', AJUSTE: 'Ajuste por recuento', SALIDA: 'Salida de mercadería', DEVOLUCION: 'Devolución de un cliente', CORRECCION: 'Corrección de compra' };
const TIPO_MOV_FIN = { VENTA: 'Venta', ANULACION: 'Anulación de venta', DEVOLUCION: 'Devolución a un cliente', CAMBIO: 'Diferencia cobrada en un cambio', GASTO: 'Gasto del negocio', PAGO_COMPRA: 'Pago a un proveedor', AJUSTE: 'Ajuste manual' };
const MEDIO_FIN = { EFECTIVO: 'Efectivo', DIGITAL: 'Digital' };
const UNIDADES = { UNIDAD: ['Unidad', 'un'], KG: ['Kilogramo', 'kg'], LITRO: ['Litro', 'l'], ML: ['Mililitro', 'ml'] };
const MOTIVO_SALIDA = { ROTURA: 'Rotura', VENCIMIENTO: 'Vencimiento', TESTER: 'Tester abierto', USO_INTERNO: 'Uso interno', REGALO: 'Regalo', OTRO: 'Otro' };
const COND_IVA = { RESPONSABLE_INSCRIPTO: 'Responsable Inscripto', MONOTRIBUTO: 'Monotributo', EXENTO: 'Exento', CONSUMIDOR_FINAL: 'Consumidor Final' };
const abrevUnidad = u => (UNIDADES[u] ? UNIDADES[u][1] : '');
const medioFinDe = medioPago => (medioPago === 'EFECTIVO' ? 'EFECTIVO' : 'DIGITAL');

/* ---------------- Router ---------------- */
const RUTAS = [];
function ruta(metodo, patron, fn) {
  RUTAS.push({ metodo, re: new RegExp('^' + patron.replace(/\{(\w+)\}/g, '([^/]+)') + '$'), fn });
}
const RESP = (status, body) => ({ __resp: true, status, body });
/* =====================================================================
 * Finanzas (FinanzasService)
 * ===================================================================== */
function finRegistrar(tipo, medio, monto, concepto, responsable) {
  if (monto === null || monto === undefined || signo(monto) === 0) return;
  D.movFin.push({ id: nuevoId('movFin'), fecha: ahora(), tipo, medio, monto: r2(monto), concepto, responsable: responsable ?? null });
}
const finSaldo = medio => r2(sumar(D.movFin.filter(m => m.medio === medio), m => m.monto));
function finVerificarSaldo(medio, monto, confirmar, queEs) {
  if (!medio || monto === null || monto === undefined || signo(monto) <= 0 || confirmar === true) return;
  const saldo = finSaldo(medio);
  if (signo(saldo - monto) < 0) {
    throw err409('[SALDO_NEGATIVO] ' + queEs + ' es de $' + plano2(monto) + ' y en '
      + (medio === 'EFECTIVO' ? 'efectivo' : 'digital') + ' el sistema tiene $' + plano2(saldo)
      + '. El saldo quedaría en negativo.');
  }
}
const finMovDTO = m => ({ id: m.id, fecha: m.fecha, tipo: m.tipo, tipoEtiqueta: TIPO_MOV_FIN[m.tipo], medio: m.medio,
  medioEtiqueta: MEDIO_FIN[m.medio], monto: m.monto, concepto: m.concepto, responsable: m.responsable });

ruta('GET', '/finanzas/resumen', () => ({
  totalVendidoHistorico: r2(sumar(D.ventas.filter(v => v.estado === 'COBRADA'), v => v.total)),
  saldoEfectivo: finSaldo('EFECTIVO'), saldoDigital: finSaldo('DIGITAL')
}));
ruta('GET', '/finanzas/movimientos', () => D.movFin.slice().sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id).slice(0, 200).map(finMovDTO));
ruta('POST', '/finanzas/ajustes', (m, q, b) => {
  b = b || {};
  const responsable = nombreSesion() || b.responsable;
  if (!b.medio) throw err400('Falta indicar efectivo o digital.');
  if (b.monto === null || b.monto === undefined || signo(b.monto) === 0) throw err400('El ajuste no puede ser cero.');
  if (enBlanco(responsable)) throw err400('Elegi quien hace el ajuste.');
  if (enBlanco(b.motivo)) throw err400('Escribí el motivo del ajuste: sin eso después nadie sabe por qué se tocó el saldo.');
  finRegistrar('AJUSTE', b.medio, b.monto, 'Ajuste manual: ' + b.motivo.trim(), responsable.trim());
  return RESP(201, null);
});

/* =====================================================================
 * Caja (CajaService)
 * ===================================================================== */
const turnoAbierto = caja => D.turnos.filter(t => t.caja === caja && t.estado === 'ABIERTO')
  .sort((a, b) => b.fechaApertura.localeCompare(a.fechaApertura))[0] || null;
function turnoAbiertoObligatorio(caja) {
  const t = turnoAbierto(caja);
  if (!t) throw err409('La caja ' + caja + ' no tiene ningun turno abierto. Abrila antes de vender.');
  return t;
}
const turnosAbiertos = () => D.turnos.filter(t => t.estado === 'ABIERTO').sort((a, b) => a.caja - b.caja);
const saldoDelTurno = id => sumar(D.movCaja.filter(m => m.turnoId === id), m => m.monto);

// v5.14.4: avisa si sacar efectivo del cajón (devolución, pago de un vale) deja el turno en negativo.
function verificarCajon(t, monto, confirmado, queEs) {
  if (confirmado === true || monto == null || signo(monto) <= 0) return;
  const enCajon = r2(saldoDelTurno(t.id));
  if (signo(enCajon - monto) < 0)
    throw err409('[SALDO_NEGATIVO] ' + queEs + ' es de $' + plano2(monto) + ' y en el cajón de esta caja debería haber $'
      + plano2(enCajon) + '. El efectivo esperado del turno quedaría en negativo.');
}
function cajaMovimiento(turno, tipo, concepto, monto, venta, responsable) {
  const m = { id: nuevoId('movCaja'), turnoId: turno.id, fechaHora: ahora(), tipo, concepto, monto: r2(monto),
    ventaId: venta ? venta.id : null, responsable: responsable === undefined ? nombreSesion() : responsable };
  D.movCaja.push(m);
  return m;
}
const turnoDTO = t => ({ id: t.id, caja: t.caja, responsable: t.responsable, usuarioId: t.usuarioId ?? null,
  fechaApertura: t.fechaApertura, fechaCierre: t.fechaCierre ?? null, montoInicial: t.montoInicial,
  montoDeclarado: t.montoDeclarado ?? null, montoEsperado: t.montoEsperado ?? null, diferencia: t.diferencia ?? null,
  estado: t.estado, observaciones: t.observaciones ?? null });
function movCajaDTO(m) {
  const v = m.ventaId ? porId('ventas', m.ventaId) : null;
  return { id: m.id, fechaHora: m.fechaHora, tipo: m.tipo, tipoEtiqueta: TIPO_MOV_CAJA[m.tipo], concepto: m.concepto,
    monto: m.monto, ventaId: v ? v.id : null, ventaNumero: v ? v.numero : null, responsable: m.responsable ?? null };
}
function resumenTurno(t) {
  const ventas = D.ventas.filter(v => v.turnoId === t.id);
  const cobradas = ventas.filter(v => v.estado === 'COBRADA');
  const r = { turno: turnoDTO(t), cantidadVentas: cobradas.length, cantidadAnuladas: ventas.length - cobradas.length,
    totalVendido: r2(sumar(cobradas, v => v.total)), totalEfectivo: 0, totalTarjeta: 0, totalTransferencia: 0, totalVale: 0,
    ingresosExtra: 0, egresos: 0, efectivoEsperado: 0, totalDevoluciones: 0, rentabilidadNeta: 0 };
  r.rentabilidadNeta = r2(r.totalVendido - r2(sumar(cobradas, v => v.ivaDiscriminado)));
  const porMedio = {};
  cobradas.forEach(v => v.pagos.forEach(p => { porMedio[p.medio] = (porMedio[p.medio] || 0) + p.monto; }));
  r.totalEfectivo = r2(porMedio.EFECTIVO || 0); r.totalTarjeta = r2(porMedio.TARJETA || 0);
  r.totalTransferencia = r2(porMedio.TRANSFERENCIA || 0); r.totalVale = r2(porMedio.VALE || 0);
  const movs = D.movCaja.filter(m => m.turnoId === t.id);
  r.ingresosExtra = r2(sumar(movs.filter(m => m.tipo === 'INGRESO'), m => m.monto));
  r.egresos = r2(sumar(movs.filter(m => m.tipo === 'EGRESO'), m => Math.abs(m.monto)));
  r.efectivoEsperado = r2(saldoDelTurno(t.id));
  r.totalDevoluciones = r2(Math.abs(sumar(movs.filter(m => m.tipo === 'DEVOLUCION'), m => m.monto)));
  return r;
}
function cajaEgresoPorGasto(caja, concepto, monto, responsable) {
  const t = turnoAbierto(caja);
  if (!t) throw err409('La caja ' + caja + ' no tiene ningún turno abierto, así que no se puede sacar plata de su cajón. '
    + 'Abrí el turno de esa caja, o en "Con qué billetes se pagó" elegí "De la caja fuerte".');
  cajaMovimiento(t, 'EGRESO', 'Gasto: ' + concepto, -Math.abs(r2(monto)), null, responsable);
  return t.id;
}
function cajaRevertirEgresoPorGasto(turnoId, concepto, monto, responsable) {
  const t = porId('turnos', turnoId);
  if (!t) throw err404('No existe el turno del gasto.');
  if (t.estado !== 'ABIERTO') throw err409('Este gasto se pagó del cajón de un turno que ya está cerrado, así que no se puede borrar sin romper ese cierre.');
  cajaMovimiento(t, 'INGRESO', 'Baja de gasto: ' + concepto, Math.abs(r2(monto)), null, responsable);
}
const responsableActual = () => nombreSesion() || (turnosAbiertos()[0] ? turnosAbiertos()[0].responsable : 'Sistema');

ruta('GET', '/caja/turno', () => { const t = turnoAbierto(CAJA); return t ? resumenTurno(t) : RESP(204, null); });
ruta('POST', '/caja/turno/abrir', (m, q, b) => {
  b = b || {};
  if (turnoAbierto(CAJA)) throw err409('La caja ' + CAJA + ' ya tiene un turno abierto. Cerra el actual antes de abrir otro.');
  const usuarioId = USUARIO ? USUARIO.id : b.usuarioId;
  if (usuarioId === null || usuarioId === undefined) throw err400('Iniciá sesión con tu usuario antes de abrir la caja.');
  const u = usuarioActivo(usuarioId);
  const inicial = r2(b.montoInicial);
  if (inicial < 0) throw err400('El fondo de caja no puede ser negativo.');
  const t = { id: nuevoId('turno'), caja: CAJA, usuarioId: u.id, responsable: u.nombre, montoInicial: inicial,
    fechaApertura: ahora(), fechaCierre: null, estado: 'ABIERTO', montoDeclarado: null, montoEsperado: null, diferencia: null, observaciones: null };
  D.turnos.push(t);
  cajaMovimiento(t, 'APERTURA', 'Fondo de caja inicial', inicial, null);
  return resumenTurno(t);
});
ruta('GET', '/caja/turnos/abiertos', () => turnosAbiertos().map(turnoDTO));
ruta('POST', '/caja/turno/cerrar', (m, q, b) => {
  b = b || {};
  const t = turnoAbiertoObligatorio(CAJA);
  if (USUARIO && !esAdmin() && t.usuarioId != null && t.usuarioId !== USUARIO.id)
    throw err403('Este turno lo abrió ' + t.responsable + '. Lo puede cerrar esa persona o un administrador.');
  if (b.montoDeclarado === null || b.montoDeclarado === undefined || b.montoDeclarado === '')
    throw err400('Falta indicar cuanto efectivo hay contado en la caja.');
  const declarado = r2(b.montoDeclarado);
  if (declarado < 0) throw err400('Lo contado en caja no puede ser negativo.');
  const esperado = r2(saldoDelTurno(t.id));
  Object.assign(t, { montoDeclarado: declarado, montoEsperado: esperado, diferencia: r2(declarado - esperado),
    observaciones: limpiar(b.observaciones), fechaCierre: ahora(), estado: 'CERRADO' });
  return turnoDTO(t);
});
ruta('GET', '/caja/turnos', () => D.turnos.slice().sort((a, b) => b.fechaApertura.localeCompare(a.fechaApertura)).slice(0, 30).map(turnoDTO));
const movsDeTurno = id => D.movCaja.filter(x => x.turnoId === id).sort((a, b) => b.fechaHora.localeCompare(a.fechaHora) || b.id - a.id);
ruta('GET', '/caja/movimientos', () => { const t = turnoAbierto(CAJA); return t ? movsDeTurno(t.id).map(movCajaDTO) : []; });
ruta('GET', '/caja/turnos/{id}/movimientos', m => movsDeTurno(Number(m[1])).map(movCajaDTO));
ruta('POST', '/caja/movimientos', (m, q, b) => {
  b = b || {};
  if (nombreSesion()) b.responsable = nombreSesion();
  const t = turnoAbiertoObligatorio(CAJA);
  const tipo = String(b.tipo || '').trim().toUpperCase();
  if (!TIPO_MOV_CAJA[tipo]) throw err400('Tipo de movimiento invalido.');
  if (tipo !== 'INGRESO' && tipo !== 'EGRESO') throw err400('A mano solo se pueden cargar ingresos o egresos.');
  if (enBlanco(b.concepto)) throw err400('Escribi de que se trata el movimiento.');
  if (enBlanco(b.responsable)) throw err400('Elegi quien hace este movimiento.');
  let monto = r2(b.monto);
  if (monto <= 0) throw err400('El monto tiene que ser mayor a cero.');
  const externo = String(b.destino || '').toUpperCase() === 'EXTERNO';
  if (tipo === 'EGRESO' && externo) finVerificarSaldo('EFECTIVO', monto, b.confirmarSaldoNegativo, 'El retiro');
  if (tipo === 'EGRESO' && !externo && b.confirmarSaldoNegativo !== true) {
    const enCajon = r2(saldoDelTurno(t.id));
    if (enCajon - monto < 0) throw err409('[SALDO_NEGATIVO] El retiro es de $' + plano2(monto)
      + ' y en el cajón de esta caja debería haber $' + plano2(enCajon) + '. El efectivo esperado del turno quedaría en negativo.');
  }
  if (tipo === 'EGRESO') monto = -monto;
  const mov = cajaMovimiento(t, tipo, b.concepto.trim(), monto, null, b.responsable.trim());
  if (externo) finRegistrar('AJUSTE', 'EFECTIVO', monto, (tipo === 'EGRESO' ? 'Retiro de caja: ' : 'Ingreso a caja: ') + b.concepto.trim(), b.responsable.trim());
  return movCajaDTO(mov);
});

/* =====================================================================
 * Stock (StockService)
 * ===================================================================== */
function stockMovimiento(art, tipo, cantidad, motivo, venta, ingreso, extra) {
  if (art.controlaStock !== true) return null;
  const previo = num(art.stock);
  const delta = r3(cantidad);
  const resultante = r3(previo + delta);
  if (delta !== 0) art.stock = resultante;
  const m = { id: nuevoId('movStock'), articuloId: art.id, tipo, cantidad: delta, stockPrevio: previo, stockResultante: resultante,
    motivo, ventaId: venta ? venta.id : null, ingresoId: ingreso ? ingreso.id : null, responsable: responsableActual(),
    fechaHora: ahora(), ...(extra || {}) };
  D.movStock.push(m);
  return m;
}
function movStockDTO(m) {
  const a = porId('articulos', m.articuloId);
  const v = m.ventaId ? porId('ventas', m.ventaId) : null;
  return { id: m.id, fechaHora: m.fechaHora, articuloId: a ? a.id : null, articulo: a ? a.descripcion : null,
    codigoBarras: a ? a.codigoBarras ?? null : null, tipo: m.tipo, tipoEtiqueta: TIPO_MOV_STOCK[m.tipo], cantidad: m.cantidad,
    stockPrevio: m.stockPrevio, stockResultante: m.stockResultante, motivo: m.motivo, responsable: m.responsable,
    ventaId: v ? v.id : null, ventaNumero: v ? v.numero : null, ingresoId: m.ingresoId ?? null,
    unidadAbreviatura: a ? abrevUnidad(a.unidadMedida) : null };
}

/* =====================================================================
 * Vales (ValeService)
 * ===================================================================== */
const valePorNumero = n => D.vales.find(v => v.numero === Number(n)) || null;
function consumosDeVale(numero) {
  const out = [];
  D.ventas.filter(v => v.estado === 'COBRADA').forEach(v => v.pagos.forEach(p => {
    if (p.medio === 'VALE' && p.valeNumero === Number(numero)) out.push({ venta: v, pago: p });
  }));
  return out.sort((a, b) => b.venta.fechaHora.localeCompare(a.venta.fechaHora));
}
function resumenRenglonesDev(dev, nuevos) {
  return dev.detalles.filter(d => (d.esNuevo === true) === nuevos).map(d => plano(d.cantidad) + 'x ' + d.descripcion).join(', ');
}
function detalleDevolucion(dev) {
  const devueltos = resumenRenglonesDev(dev, false);
  const nuevos = dev.tipo === 'CAMBIO' ? resumenRenglonesDev(dev, true) : '';
  let sb = '';
  if (devueltos) sb += 'Trajo ' + devueltos;
  if (nuevos) { if (sb) sb += ' · '; sb += 'se llevó ' + nuevos; }
  if (!enBlanco(dev.motivo)) { if (sb) sb += ' '; sb += '(' + dev.motivo + ')'; }
  return sb || null;
}
function valeDTO(v, conConsumos) {
  const c = v.clienteId ? porId('clientes', v.clienteId) : null;
  const consumos = conConsumos ? consumosDeVale(v.numero) : [];
  return { id: v.id, numero: v.numero, montoOriginal: v.montoOriginal, saldo: v.saldo, clienteId: c ? c.id : null,
    clienteNombre: c ? c.nombre : null, clienteTelefono: c ? c.telefono ?? null : null, estado: v.estado, fechaEmision: v.fechaEmision,
    aportes: (v.aportes || []).slice().sort((a, b) => b.fecha.localeCompare(a.fecha)).map(a => {
      const dev = a.devolucionId ? porId('devoluciones', a.devolucionId) : null;
      return { monto: a.monto, fecha: a.fecha, devolucionNumero: dev ? dev.numero : null, detalle: dev ? detalleDevolucion(dev) : null };
    }),
    consumos: consumos.map(x => ({ ventaNumero: x.venta.numero, fecha: x.venta.fechaHora, monto: x.pago.monto })),
    totalConsumido: r2(sumar(consumos, x => x.pago.monto)) };
}
function valeBloquearYValidar(numero, monto) {
  const v = valePorNumero(numero);
  if (!v) throw err400('No existe el vale ' + numero + '.');
  if (v.estado !== 'ACTIVO') throw err400('El vale ' + numero + ' no está activo.');
  if (v.saldo < monto) throw err400('El vale ' + numero + ' tiene $' + plano2(v.saldo) + ' de saldo, no alcanza para $' + plano2(monto) + '.');
  return v;
}
function valeReactivarSaldo(numero, monto) {
  if (numero === null || numero === undefined || !(monto > 0)) return;
  const v = valePorNumero(numero);
  if (!v) return;
  v.saldo = Math.min(r2(v.saldo + monto), v.montoOriginal);
  if (v.saldo > 0) v.estado = 'ACTIVO';
}
ruta('GET', '/vales', () => D.vales.slice().sort((a, b) => b.fechaEmision.localeCompare(a.fechaEmision)).filter(v => v.estado === 'ACTIVO').map(v => valeDTO(v, false)));
ruta('GET', '/vales/{n}', m => { const v = valePorNumero(m[1]); if (!v) throw err404('No existe el vale ' + m[1] + '.'); return valeDTO(v, true); });
ruta('POST', '/vales/{n}/liquidar', (m, q, b) => {
  if (!esAdmin()) throw err403('Esta acción la puede hacer solo un administrador.');
  const numero = Number(m[1]);
  const turno = turnoAbiertoObligatorio(CAJA);
  const v = valePorNumero(numero);
  if (!v) throw err404('No existe el vale ' + numero + '.');
  if (v.estado !== 'ACTIVO') throw err400('El vale ' + numero + ' no está activo.');
  if (v.saldo <= 0) throw err400('El vale ' + numero + ' no tiene saldo.');
  let medio = 'EFECTIVO';
  if (b && !enBlanco(b.medio)) {
    medio = String(b.medio).trim().toUpperCase();
    if (!MEDIO_PAGO[medio]) throw err400('Medio de pago inválido: ' + b.medio);
    if (medio === 'VALE') throw err400('No se puede liquidar un vale con otro vale.');
  }
  const saldo = v.saldo;
  if (medio === 'EFECTIVO') verificarCajon(turno, saldo, b ? b.confirmarSaldoNegativo : null, 'El pago del vale');
  v.saldo = 0; v.estado = 'USADO';
  if (medio === 'EFECTIVO') cajaMovimiento(turno, 'DEVOLUCION', 'Liquidación de vale #' + numero, -saldo, null);
  finRegistrar('DEVOLUCION', medioFinDe(medio), -saldo, 'Liquidación de vale #' + numero, nombreSesion());
  return valeDTO(v, false);
});

/* =====================================================================
 * Ventas (VentaService)
 * ===================================================================== */
const contador = nombre => {
  if (D.contadores[nombre] === undefined) D.contadores[nombre] = nombre === 'venta' ? Math.max(0, ...D.ventas.map(v => v.numero || 0)) : 0;
  return ++D.contadores[nombre];
};
function totalParaCantidad(a, cantidad) {
  const base = num(a.precioVenta);
  if (a.promo2x1 === true && cantidad >= 2) {
    const enteras = Math.floor(cantidad + 1e-9);
    const aPagar = Math.floor(enteras / 2) + enteras % 2;
    return r2(base * (aPagar + (cantidad - enteras)));
  }
  if (a.promoCantidadMinima != null && a.promoPrecioUnidad != null && cantidad >= a.promoCantidadMinima)
    return r2(a.promoPrecioUnidad * cantidad);
  return r2(base * cantidad);
}
const ALICUOTA_DEFAULT = 21;
function alicuotaEfectiva(a) {
  if (a.alicuotaIva != null) return a.alicuotaIva;
  const rub = a.rubroId ? porId('rubros', a.rubroId) : null;
  if (rub && rub.alicuotaIvaSugerida != null) return rub.alicuotaIvaSugerida;
  return ALICUOTA_DEFAULT;
}
function discriminarIva(renglones, subtotal, total) {
  const factor = subtotal === 0 ? 1 : redondearA(total / subtotal, 6);
  let iva = 0;
  renglones.forEach(([renglon, ali]) => {
    const pos = r2(renglon * factor);
    const neto = r2(pos / (1 + redondearA(ali / 100, 6)));
    iva += pos - neto;
  });
  iva = r2(iva);
  return [r2(total - iva), iva];
}
function valorUnitarioNeto(d, v) {
  if (!(d.cantidad > 0)) return 0;
  let linea = num(d.subtotal);
  if (v && v.subtotal > 0 && v.total !== v.subtotal) linea = redondearA(linea * v.total / v.subtotal, 8);
  return redondearA(linea / d.cantidad, 6);
}
function ventaDTO(v) {
  const t = porId('turnos', v.turnoId);
  const c = v.clienteId ? porId('clientes', v.clienteId) : null;
  return {
    id: v.id, numero: v.numero, fechaHora: v.fechaHora, subtotal: v.subtotal, descuento: v.descuento, total: v.total, vuelto: v.vuelto,
    estado: v.estado, motivoAnulacion: v.motivoAnulacion ?? null, fechaAnulacion: v.fechaAnulacion ?? null, usuarioAnulo: v.usuarioAnulo ?? null,
    turnoId: t ? t.id : null, responsable: t ? t.responsable : null, vendedor: v.vendedor ?? null,
    clienteId: c ? c.id : null, clienteNombre: c ? c.nombre : 'Genérico', clienteCuit: c ? c.cuit ?? null : null,
    detalles: v.detalles.map(d => ({ id: d.id, articuloId: d.articuloId ?? null, descripcion: d.descripcion, codigoBarras: d.codigoBarras ?? null,
      precioUnitario: d.precioUnitario, cantidad: d.cantidad, subtotal: d.subtotal, valorUnitarioNeto: valorUnitarioNeto(d, v),
      unidadAbreviatura: abrevUnidad(d.unidadMedida), cantidadDevuelta: null, devoluciones: null })),
    pagos: v.pagos.map(p => ({ medio: p.medio, medioEtiqueta: MEDIO_PAGO[p.medio], monto: p.monto, valeNumero: p.valeNumero ?? null })),
    advertencias: [], seguimiento: null, tipoComprobante: v.tipoComprobante ?? null,
    netoGravado: v.tipoComprobante ? v.netoGravado ?? null : null, ivaDiscriminado: v.tipoComprobante ? v.ivaDiscriminado ?? null : null,
    cae: null, caeVencimiento: null, arcaPuntoVenta: null, arcaCbteTipo: null, arcaNumero: null, arcaAmbiente: null, arcaQrUrl: null,
    ncCae: null, ncCaeVencimiento: null, ncPuntoVenta: null, ncCbteTipo: null, ncNumero: null, ncQrUrl: null
  };
}
function conHistorialDeDevoluciones(r) {
  r.detalles.forEach(d => {
    const previas = [];
    D.devoluciones.slice().sort((a, b) => a.fechaHora.localeCompare(b.fechaHora)).forEach(dev => dev.detalles.forEach(dd => {
      if (dd.ventaDetalleId === d.id && dd.esNuevo !== true) previas.push({ cantidad: dd.cantidad, fechaHora: dev.fechaHora });
    }));
    if (!previas.length) return;
    d.cantidadDevuelta = r3(sumar(previas, p => p.cantidad));
    d.devoluciones = previas;
  });
  return r;
}
function marcarConSeguimiento(lista) {
  lista.forEach(r => {
    const devs = D.devoluciones.filter(d => d.ventaOrigenId === r.id);
    if (devs.some(d => d.tipo === 'CAMBIO')) r.seguimiento = 'CAMBIO';
    else if (devs.some(d => d.tipo === 'DEVOLUCION')) r.seguimiento = 'DEVOLUCION';
  });
  return lista;
}

function cobrar(req) {
  const turno = turnoAbiertoObligatorio(CAJA);
  if (!req.items || !req.items.length) throw err400('No hay nada cargado en la venta.');
  const advertencias = [], aDescontar = [];
  const venta = { id: null, numero: null, turnoId: turno.id, clienteId: null, vendedorId: USUARIO ? USUARIO.id : null,
    vendedor: USUARIO ? USUARIO.nombre : null, fechaHora: ahora(), subtotal: 0, descuento: 0, total: 0, vuelto: 0, estado: 'COBRADA',
    fechaAnulacion: null, motivoAnulacion: null, usuarioAnulo: null, tipoComprobante: null, netoGravado: null, ivaDiscriminado: null,
    detalles: [], pagos: [] };
  if (req.clienteId != null) {
    const c = porId('clientes', req.clienteId);
    if (!c) throw err400('El cliente ' + req.clienteId + ' no existe.');
    venta.clienteId = c.id;
  }
  if (!enBlanco(req.tipoComprobante))
    throw err400('En la demo no se emiten facturas electrónicas: la venta se cobra sin factura.');
  let subtotal = 0;
  for (const item of req.items) {
    if (item.articuloId == null) throw err400('Hay un renglon sin articulo.');
    const a = porId('articulos', item.articuloId);
    if (!a) throw err400('El articulo ' + item.articuloId + ' no existe.');
    if (a.activo === false) throw err400('"' + a.descripcion + '" está dado de baja: no se puede vender.');
    const cantidad = r3(item.cantidad == null ? 1 : item.cantidad);
    if (cantidad <= 0) throw err400('La cantidad de "' + a.descripcion + '" tiene que ser mayor a cero.');
    if (a.unidadMedida === 'UNIDAD' && !Number.isInteger(cantidad))
      throw err400('"' + a.descripcion + '" se vende por unidad: la cantidad tiene que ser un número entero.');
    const renglon = totalParaCantidad(a, cantidad);
    const precio = r2(renglon / cantidad);
    subtotal += renglon;
    if (a.controlaStock === true) {
      const previo = num(a.stock);
      if (previo < cantidad) {
        if (req.confirmarSinStock !== true)
          throw err409('[SIN_STOCK] "' + a.descripcion + '": hay ' + plano(previo) + ' y estas vendiendo ' + plano(cantidad) + '.');
        advertencias.push('"' + a.descripcion + '": habia ' + plano(previo) + ' y se vendieron ' + plano(cantidad) + '. El stock quedo en negativo.');
      }
    }
    aDescontar.push([a, cantidad]);
    venta.detalles.push({ id: nuevoId('ventaDetalle'), articuloId: a.id, descripcion: a.descripcion, codigoBarras: a.codigoBarras ?? null,
      precioUnitario: precio, costoUnitario: a.precioCosto, cantidad, subtotal: renglon, unidadMedida: a.unidadMedida,
      controlabaStock: a.controlaStock === true });
  }
  subtotal = r2(subtotal);
  const descuento = r2(req.descuento);
  if (descuento < 0) throw err400('El descuento no puede ser negativo.');
  if (descuento > subtotal) throw err400('El descuento no puede ser mayor que el subtotal.');
  const total = r2(subtotal - descuento);
  Object.assign(venta, { subtotal, descuento, total });
  // v5.14.4: una venta en $0 (regalo, muestra) no lleva pagos.
  const sinCargo = total === 0;
  if (!sinCargo && (!req.pagos || !req.pagos.length)) throw err400('Falta indicar como se paga la venta.');
  const porMedio = {}; let valeNumero = null;
  for (const p of (req.pagos || [])) {
    const medio = String(p.medio || '').trim().toUpperCase();
    if (!MEDIO_PAGO[medio]) throw err400('Medio de pago invalido: ' + p.medio);
    const monto = r2(p.monto);
    if (monto <= 0) continue;
    if (medio === 'VALE') {
      if (p.valeNumero == null) throw err400('Falta el número de vale.');
      if (valeNumero != null && valeNumero !== Number(p.valeNumero)) throw err400('Una venta solo puede pagarse con un vale a la vez.');
      valeNumero = Number(p.valeNumero);
    }
    porMedio[medio] = r2((porMedio[medio] || 0) + monto);
  }
  const medios = ['EFECTIVO', 'TARJETA', 'TRANSFERENCIA', 'VALE'].filter(k => porMedio[k] !== undefined);
  if (!medios.length && !sinCargo) throw err400('Falta indicar como se paga la venta.');
  const suma = r2(sumar(medios, k => porMedio[k]));
  if (suma !== total) throw err400('Los pagos suman ' + plano2(suma) + ' y el total es ' + plano2(total) + '.');
  if ((porMedio.VALE || 0) > 0) {
    const vale = valeBloquearYValidar(valeNumero, porMedio.VALE);
    vale.saldo = r2(vale.saldo - porMedio.VALE);
    if (vale.saldo === 0) vale.estado = 'USADO';
  }
  medios.forEach(k => venta.pagos.push({ medio: k, monto: porMedio[k], valeNumero: k === 'VALE' ? valeNumero : null }));
  venta.numero = contador('venta');
  venta.id = nuevoId('venta');
  const resp = responsableActual();
  medios.forEach(k => { if (k !== 'VALE') finRegistrar('VENTA', medioFinDe(k), porMedio[k], 'Venta #' + venta.numero, resp); });
  const enEfectivo = porMedio.EFECTIVO || 0;
  const recibido = r2(req.recibido);
  venta.vuelto = enEfectivo > 0 && recibido > enEfectivo ? r2(recibido - enEfectivo) : 0;
  D.ventas.push(venta);
  aDescontar.forEach(([a, cant]) => stockMovimiento(a, 'VENTA', -cant, 'Venta #' + venta.numero, venta, null));
  if (enEfectivo > 0) {
    let concepto = 'Venta #' + venta.numero;
    const otros = medios.filter(k => k !== 'EFECTIVO').map(k => MEDIO_PAGO[k]);
    if (otros.length) concepto += ' (+ ' + otros.join(' + ') + ')';
    cajaMovimiento(turno, 'VENTA', concepto, enEfectivo, venta);
  }
  const r = ventaDTO(venta);
  r.advertencias = advertencias;
  return r;
}
function anularVenta(id, req) {
  const v = porId('ventas', id);
  if (!v) throw err404('No existe la venta ' + id);
  if (v.estado === 'ANULADA') throw err409('La venta #' + v.numero + ' ya estaba anulada.');
  if (!req || enBlanco(req.motivo)) throw err400('Escribí el motivo de la anulación.');
  if (enBlanco(req.responsable)) throw err400('Elegí quién anula la venta.');
  // v5.14.4: una venta de un turno ya cerrado solo la anula un administrador.
  const turnoVenta = v.turnoId != null ? porId('turnos', v.turnoId) : null;
  if (turnoVenta && turnoVenta.estado !== 'ABIERTO' && !esAdmin())
    throw err403('La venta #' + v.numero + ' es de un turno ya cerrado: la tiene que anular un administrador.');
  if (D.devoluciones.some(d => d.ventaOrigenId === v.id)) throw err409('No se puede anular una venta que ya tiene devolucion/cambio.');
  const enEfectivo = sumar(v.pagos.filter(p => p.medio === 'EFECTIVO'), p => p.monto);
  let turnoDestino = null;
  if (enEfectivo > 0) {
    turnoDestino = turnoAbierto(CAJA);
    if (!turnoDestino) throw err409('La venta #' + v.numero + ' se cobro en efectivo. Abri un turno de caja para poder devolver el dinero.');
  }
  const quien = req.responsable.trim(), motivo = req.motivo.trim();
  v.detalles.forEach(d => {
    if (d.controlabaStock !== true || d.articuloId == null) return;
    const a = porId('articulos', d.articuloId);
    if (a) stockMovimiento(a, 'ANULACION', d.cantidad, 'Anulación venta #' + v.numero + ' - ' + motivo, v, null);
  });
  v.pagos.forEach(p => {
    if (p.medio === 'VALE' && p.valeNumero != null) valeReactivarSaldo(p.valeNumero, p.monto);
    else if (p.medio !== 'VALE') finRegistrar('ANULACION', medioFinDe(p.medio), -p.monto, 'Anulación venta #' + v.numero, quien);
  });
  Object.assign(v, { estado: 'ANULADA', fechaAnulacion: ahora(), motivoAnulacion: motivo, usuarioAnulo: quien });
  if (turnoDestino) cajaMovimiento(turnoDestino, 'ANULACION', 'Anulación venta #' + v.numero + ' - ' + motivo, -enEfectivo, v);
  return ventaDTO(v);
}
const ventasOrdenadas = l => l.slice().sort((a, b) => b.fechaHora.localeCompare(a.fechaHora) || b.id - a.id);
ruta('POST', '/ventas', (m, q, b) => RESP(201, cobrar(b || {})));
ruta('GET', '/ventas', () => ventasOrdenadas(D.ventas).slice(0, 50).map(ventaDTO));
ruta('GET', '/ventas/numero/{n}', m => {
  const v = D.ventas.find(x => x.numero === Number(m[1]));
  if (!v) throw err404('No existe la venta número ' + m[1]);
  return conHistorialDeDevoluciones(ventaDTO(v));
});
ruta('GET', '/ventas/por-articulo/{id}', (m, q) => {
  const id = Number(m[1]);
  let l = D.ventas.filter(v => v.detalles.some(d => d.articuloId === id));
  if (!enBlanco(q.mes)) {
    if (!/^\d{4}-\d{2}$/.test(q.mes.trim())) throw err400('El mes tiene que tener formato AAAA-MM.');
    const desde = q.mes.trim() + '-01T00:00:00';
    const hasta = sumarMes(q.mes.trim(), 1) + '-01T00:00:00';
    l = l.filter(v => v.fechaHora >= desde && v.fechaHora < hasta);
    return ventasOrdenadas(l).slice(0, 300).map(ventaDTO);
  }
  return ventasOrdenadas(l).slice(0, 30).map(ventaDTO);
});
ruta('GET', '/ventas/turno/{id}', m => marcarConSeguimiento(ventasOrdenadas(D.ventas.filter(v => v.turnoId === Number(m[1]))).map(ventaDTO)));
ruta('GET', '/ventas/{id}', m => { const v = porId('ventas', m[1]); if (!v) throw err404('No existe la venta ' + m[1]); return conHistorialDeDevoluciones(ventaDTO(v)); });
ruta('POST', '/ventas/{id}/anular', (m, q, b) => { b = b || null; if (b && nombreSesion()) b.responsable = nombreSesion(); return anularVenta(Number(m[1]), b); });

function sumarMes(ym, n) { const [y, mo] = ym.split('-').map(Number); const d = new Date(y, mo - 1 + n, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); }
/* =====================================================================
 * Usuarios y sesión (UsuarioService, SesionController)
 * ===================================================================== */
const usuarioDTO = u => ({ id: u.id, nombreUsuario: u.nombreUsuario, nombre: u.nombre, activo: u.activo === true, rol: u.rol === 'ADMIN' ? 'ADMIN' : 'CAJERO' });
function usuarioBuscar(id) { const u = porId('usuarios', id); if (!u) throw err404('No existe el usuario ' + id); return u; }
function usuarioActivo(id) { const u = usuarioBuscar(id); if (u.activo !== true) throw err400('Ese usuario esta dado de baja.'); return u; }
function validarNombreUsuario(v) {
  if (enBlanco(v)) throw err400('El nombre de usuario es obligatorio.');
  const l = String(v).trim();
  if (l.includes(' ')) throw err400('El nombre de usuario no puede tener espacios.');
  if (l.length > 60) throw err400('El nombre de usuario no puede pasar de 60 caracteres.');
  return l;
}
function validarNombre(v) {
  if (enBlanco(v)) throw err400('El nombre del usuario es obligatorio.');
  const l = String(v).trim();
  if (l.length > 80) throw err400('El nombre no puede pasar de 80 caracteres.');
  return l;
}
function validarRol(r, def) {
  if (enBlanco(r)) return def;
  const x = String(r).trim().toUpperCase();
  if (x !== 'ADMIN' && x !== 'CAJERO') throw err400('El tipo de usuario tiene que ser Administrador o Cajero.');
  return x;
}
function validarClave(c) {
  if (enBlanco(c)) throw err400('La clave es obligatoria.');
  if (c.length < 8) throw err400('La clave tiene que tener al menos 8 caracteres.');
  return c;
}
function exigirOtroAdmin(u) {
  const activos = D.usuarios.filter(x => x.rol === 'ADMIN' && x.activo === true).length;
  const cuenta = u.activo === true && u.rol === 'ADMIN';
  if (activos - (cuenta ? 1 : 0) < 1) throw err409('Tiene que quedar al menos un administrador. Primero dale ese permiso a otra persona.');
}
const usuariosOrdenados = () => D.usuarios.slice().sort((a, b) => a.codigo - b.codigo);

ruta('GET', '/usuarios', (m, q) => usuariosOrdenados().filter(u => q.incluirBajas === 'true' || u.activo === true).map(usuarioDTO));
ruta('POST', '/usuarios', (m, q, b) => {
  b = b || {};
  const nu = validarNombreUsuario(b.nombreUsuario);
  if (D.usuarios.some(u => u.nombreUsuario.toLowerCase() === nu.toLowerCase())) throw err409('Ya existe un usuario "' + nu + '".');
  const nombre = validarNombre(b.nombre), rol = validarRol(b.rol, 'CAJERO');
  validarClave(b.clave);
  const u = { id: nuevoId('usuario'), codigo: Math.max(0, ...D.usuarios.map(x => x.codigo)) + 1, nombreUsuario: nu, nombre, rol, activo: true };
  D.usuarios.push(u);
  return RESP(201, usuarioDTO(u));
});
ruta('PUT', '/usuarios/{id}', (m, q, b) => {
  b = b || {};
  const u = usuarioBuscar(m[1]);
  const nu = validarNombreUsuario(b.nombreUsuario), nombre = validarNombre(b.nombre);
  if (D.usuarios.some(x => x.id !== u.id && x.nombreUsuario.toLowerCase() === nu.toLowerCase())) throw err409('Ya hay otro usuario "' + nu + '".');
  u.nombreUsuario = nu; u.nombre = nombre;
  if (!enBlanco(b.rol)) {
    const nuevo = validarRol(b.rol, 'CAJERO');
    if (u.rol === 'ADMIN' && nuevo !== 'ADMIN') exigirOtroAdmin(u);
    u.rol = nuevo;
  }
  if (!enBlanco(b.clave)) validarClave(b.clave);
  return usuarioDTO(u);
});
ruta('DELETE', '/usuarios/{id}', m => {
  const u = usuarioBuscar(m[1]);
  if (u.rol === 'ADMIN' && u.activo === true) exigirOtroAdmin(u);
  u.activo = false;
  return RESP(204, null);
});
ruta('POST', '/usuarios/{id}/reactivar', m => { const u = usuarioBuscar(m[1]); u.activo = true; return usuarioDTO(u); });

ruta('POST', '/sesion/login', (m, q, b) => {
  b = b || {};
  if (enBlanco(b.nombreUsuario) || enBlanco(b.clave)) throw err400('Falta el usuario o la clave.');
  const u = D.usuarios.find(x => x.activo === true && x.nombreUsuario.toLowerCase() === String(b.nombreUsuario).trim().toLowerCase());
  if (!u) throw new ErrorApi(401, 'Usuario o clave incorrectos.');
  sesionTab.set('mostrador-demo-usuario', String(u.id));
  USUARIO = u;
  return usuarioDTO(u);
});
ruta('GET', '/sesion', () => { if (!USUARIO) { const e = new ErrorApi(401, 'Tenés que iniciar sesión.'); e.filtro = true; throw e; } return usuarioDTO(USUARIO); });
ruta('POST', '/sesion/logout', () => { sesionTab.del('mostrador-demo-usuario'); USUARIO = null; return RESP(204, null); });

/* =====================================================================
 * Configuración, licencia y lo que en la demo no se simula
 * ===================================================================== */
const configDTO = () => {
  const c = D.config;
  return { id: 1, nombreComercio: c.nombreComercio, cuit: c.cuit ?? null, condicionIva: c.condicionIva ?? null, puntoVenta: c.puntoVenta ?? null,
    direccion: c.direccion ?? null, telefono: c.telefono ?? null, colorAcento: c.colorAcento, tema: c.tema, colorFondo: c.colorFondo ?? null,
    colorTarjeta: c.colorTarjeta ?? null, colorTexto: c.colorTexto ?? null, configurado: true, backupAutomatico: false, backupMaximo: 30,
    backupCarpetaExterna: null, fondoLoginUrl: c.fondoLoginBase64 || null, logoUrl: c.logoBase64 || null, fondoSistemaUrl: c.fondoSistemaBase64 || null };
};
ruta('GET', '/publico/estado', () => {
  const c = D.config;
  const m = { configurado: true, nombreComercio: c.nombreComercio, tema: c.tema, colorAcento: c.colorAcento, colorFondo: c.colorFondo ?? null,
    colorTarjeta: c.colorTarjeta ?? null, colorTexto: c.colorTexto ?? null, requiereCodigoInstalacion: false, arca: false };
  if (c.fondoLoginBase64) m.fondoLogin = c.fondoLoginBase64;
  return m;
});
ruta('GET', '/licencia/estado', () => ({ requiere: false, estado: 'ACTIVA', puedeVender: true, mensaje: null, aviso: null, avisoGrave: false,
  diasRestantes: null, codigoCompu: 'DEMO', claveCargada: true }));
ruta('POST', '/licencia/activar', () => { throw err400('En la demo no hace falta activar la licencia.'); });
ruta('GET', '/configuracion', configDTO);
ruta('POST', '/configuracion/primer-uso', () => { throw err409('Este sistema ya fue configurado. Los datos se cambian desde Ajustes.'); });
ruta('POST', '/configuracion/verificar-codigo', () => { throw err409('Este sistema ya fue configurado.'); });
const esColor = v => typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v);
const esImagenSegura = s => typeof s === 'string' && /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s);
ruta('PUT', '/configuracion', (m, q, b) => {
  b = b || {};
  const c = D.config;
  if (!enBlanco(b.nombreComercio)) c.nombreComercio = b.nombreComercio.trim();
  const cuit = limpiar(b.cuit);
  if (cuit !== null) {
    const mm = /^(\d{2})-?(\d{8})-?(\d)$/.exec(cuit);
    if (!mm) throw err400('El CUIT tiene que tener 11 números, con el formato XX-XXXXXXXX-X.');
    if (!cuitValido(cuit)) throw err400('Ese CUIT no es válido: revisá los números (el último dígito no coincide).');
    c.cuit = mm[1] + '-' + mm[2] + '-' + mm[3];
  } else c.cuit = null;
  c.condicionIva = b.condicionIva ?? null;
  if (b.puntoVenta != null && (b.puntoVenta < 1 || b.puntoVenta > 9999)) throw err400('El punto de venta tiene que ser un número entre 1 y 9999.');
  c.puntoVenta = b.puntoVenta ?? null;
  c.direccion = limpiar(b.direccion);
  const tel = limpiar(b.telefono);
  if (tel !== null && (!/^[0-9+()\-\s]+$/.test(tel) || tel.replace(/[^0-9]/g, '').length < 6))
    throw err400('El teléfono no parece válido: usá solo números, espacios, guiones o paréntesis, con al menos 6 dígitos.');
  c.telefono = tel;
  if (esColor(b.colorAcento)) c.colorAcento = b.colorAcento;
  if (!enBlanco(b.tema)) c.tema = b.tema.trim();
  if (esColor(b.colorFondo)) c.colorFondo = b.colorFondo;
  if (esColor(b.colorTarjeta)) c.colorTarjeta = b.colorTarjeta;
  if (esColor(b.colorTexto)) c.colorTexto = b.colorTexto;
  [['logoBase64', 'El logo no es una imagen válida.'], ['fondoLoginBase64', 'El fondo no es una imagen válida.'], ['fondoSistemaBase64', 'El fondo no es una imagen válida.']]
    .forEach(([k, msg]) => {
      if (b[k] === null || b[k] === undefined) return;
      const v = String(b[k]).trim();
      if (!v) { c[k] = null; return; }
      if (!esImagenSegura(v)) throw err400(msg);
      if (v.length > 1500000) throw err400('La imagen es muy pesada: probá con una más chica.');
      c[k] = v;
    });
  return configDTO();
});
function cuitValido(c) {
  const d = String(c).replace(/\D/g, '');
  if (d.length !== 11) return false;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  let s = 0;
  for (let i = 0; i < 10; i++) s += Number(d[i]) * pesos[i];
  let v = 11 - (s % 11);
  if (v === 11) v = 0; else if (v === 10) v = 9;
  return v === Number(d[10]);
}

const NO_DEMO = 'Esto no está disponible en la demo: en el sistema real funciona en la computadora del comercio.';
ruta('GET', '/arca/estado', () => ({ ambiente: 'HOMOLOGACION', tieneCertificado: false, tieneClave: false, cuitCertificado: null, titular: null,
  venceCertificado: null, cuitUsado: null, puntoVenta: D.config.puntoVenta ?? 1, error: null, csrPendiente: null, produccionHabilitada: false,
  faltaParaProduccion: ['La facturación electrónica con ARCA no se puede probar en la demo.'] }));
ruta('GET', '/backups', () => ({ carpeta: '(en la demo no se guardan copias)', carpetaExterna: null, nubeConfigurada: false, nubeDestino: null,
  nubeUltimaSubida: null, nubeError: null, claveMaestraEnEntorno: false, automatico: false, maximo: 30, cantidad: 0, espacioTotal: 0,
  espacioLegible: '0 B', ultima: null, ultimaNombre: null, copias: [] }));
/* =====================================================================
 * Artículos, rubros, marcas, proveedores y clientes
 * ===================================================================== */
function articuloDTO(a) {
  const rub = a.rubroId ? porId('rubros', a.rubroId) : null;
  const mar = a.marcaId ? porId('marcas', a.marcaId) : null;
  return { id: a.id, codigoBarras: a.codigoBarras ?? null, descripcion: a.descripcion, rubroId: rub ? rub.id : null, rubroNombre: rub ? rub.nombre : null,
    marcaId: mar ? mar.id : null, marcaNombre: mar ? mar.nombre : null, precioCosto: a.precioCosto, precioVenta: a.precioVenta, stock: a.stock,
    stockMinimo: a.stockMinimo, unidadMedida: a.unidadMedida, unidadAbreviatura: abrevUnidad(a.unidadMedida), controlaStock: a.controlaStock,
    activo: a.activo, bajoStock: esBajoStock(a), promoCantidadMinima: a.promoCantidadMinima ?? null, promoPrecioUnidad: a.promoPrecioUnidad ?? null,
    promo2x1: a.promo2x1 === true, alicuotaIva: a.alicuotaIva ?? null };
}
const esBajoStock = a => a.controlaStock !== false && a.stock != null && a.stockMinimo != null && a.stock <= a.stockMinimo;
const porDescripcion = (x, y) => x.descripcion.localeCompare(y.descripcion, 'es', { sensitivity: 'base' });
const articulosActivos = () => D.articulos.filter(a => a.activo === true).sort(porDescripcion);
const bajoStock = () => D.articulos.filter(a => a.activo === true && a.controlaStock === true && a.stock <= a.stockMinimo)
  .sort((x, y) => x.stock - y.stock || porDescripcion(x, y));
function articuloBuscar(id) { const a = porId('articulos', id); if (!a) throw err404('No existe el articulo ' + id); return a; }
const ALICUOTAS = [0, 2.5, 5, 10.5, 21, 27];
function validarAlicuota(v) { if (v === null || v === undefined) return; if (!ALICUOTAS.includes(Number(v))) throw err400('La alícuota de IVA tiene que ser una de estas: 0, 2,5, 5, 10,5, 21 o 27.'); }
function aplicarArticulo(req, a, idActual) {
  if (enBlanco(req.descripcion)) throw err400('La descripcion es obligatoria');
  a.descripcion = req.descripcion.trim();
  const codigo = limpiar(req.codigoBarras);
  if (codigo !== null) {
    const otro = D.articulos.find(x => x.codigoBarras === codigo);
    if (otro && otro.id !== idActual) {
      if (otro.activo === false) throw err409('El codigo ' + codigo + ' lo tiene "' + otro.descripcion + '", que esta dado de baja. Reactivalo desde el filtro "mostrar dados de baja", o usa otro codigo.');
      throw err409('El codigo ' + codigo + ' ya lo tiene "' + otro.descripcion + '".');
    }
  }
  a.codigoBarras = codigo;
  if (req.rubroId != null) { if (!porId('rubros', req.rubroId)) throw err400('Rubro inexistente'); a.rubroId = Number(req.rubroId); } else a.rubroId = null;
  if (req.marcaId != null) { if (!porId('marcas', req.marcaId)) throw err400('Marca inexistente'); a.marcaId = Number(req.marcaId); } else a.marcaId = null;
  const costo = num(req.precioCosto), venta = num(req.precioVenta);
  if (costo < 0 || venta < 0) throw err400('Los precios no pueden ser negativos.');
  if (costo > 0 && venta < costo) throw err400('El precio de venta ($' + plano(venta) + ') es menor al de costo ($' + plano(costo) + '). Si es a propósito, poné el mismo precio en los dos para vender sin ganancia.');
  a.precioCosto = costo; a.precioVenta = venta;
  if (num(req.stockMinimo) < 0) throw err400('El stock minimo no puede ser negativo.');
  const controla = req.controlaStock === null || req.controlaStock === undefined || req.controlaStock === true;
  a.controlaStock = controla;
  a.stockMinimo = controla ? num(req.stockMinimo) : 0;
  const u = enBlanco(req.unidadMedida) ? 'UNIDAD' : String(req.unidadMedida).trim().toUpperCase();
  if (!UNIDADES[u]) throw err400('Unidad de medida invalida: ' + req.unidadMedida);
  a.unidadMedida = u;
  const tieneCant = req.promoCantidadMinima !== null && req.promoCantidadMinima !== undefined;
  const tienePrecio = req.promoPrecioUnidad !== null && req.promoPrecioUnidad !== undefined;
  const p2x1 = req.promo2x1 === true;
  if (tieneCant !== tienePrecio) throw err400('Para la promoción por cantidad hacen falta los dos datos: desde cuántas unidades, y a qué precio.');
  if (p2x1 && (tieneCant || tienePrecio)) throw err400('Un artículo no puede tener el 2x1 y la promoción por cantidad activas a la vez. Elegí una.');
  if (tieneCant) {
    if (req.promoCantidadMinima < 2) throw err400('La promoción tiene que ser desde 2 unidades o más.');
    if (req.promoPrecioUnidad < 0) throw err400('El precio de la promoción no puede ser negativo.');
    if (req.promoPrecioUnidad >= venta) throw err400('El precio de la promoción tiene que ser menor que el precio de venta normal.');
    a.promoCantidadMinima = Number(req.promoCantidadMinima); a.promoPrecioUnidad = r2(req.promoPrecioUnidad);
  } else { a.promoCantidadMinima = null; a.promoPrecioUnidad = null; }
  a.promo2x1 = p2x1;
  validarAlicuota(req.alicuotaIva);
  a.alicuotaIva = req.alicuotaIva ?? null;
  if (a.activo === undefined || a.activo === null) a.activo = true;
}
ruta('GET', '/articulos', (m, q) => {
  const texto = (q.q || '').trim().toLowerCase();
  if (q.incluirBajas === 'true' && !texto) return D.articulos.slice().sort((x, y) => (y.activo === true) - (x.activo === true) || porDescripcion(x, y)).map(articuloDTO);
  if (!texto) return articulosActivos().map(articuloDTO);
  return articulosActivos().filter(a => {
    const mar = a.marcaId ? porId('marcas', a.marcaId) : null;
    return a.descripcion.toLowerCase().includes(texto) || (a.codigoBarras || '').toLowerCase().includes(texto) || (mar ? mar.nombre.toLowerCase() : '').includes(texto);
  }).map(articuloDTO);
});
ruta('GET', '/articulos/codigo/{c}', m => {
  const c = decodeURIComponent(m[1]).trim();
  const a = D.articulos.find(x => x.activo === true && x.codigoBarras === c);
  if (!a) throw err404('No hay ningun articulo con el codigo ' + c);
  return articuloDTO(a);
});
ruta('GET', '/articulos/bajo-stock', () => bajoStock().map(articuloDTO));
ruta('GET', '/articulos/panel', () => {
  const act = D.articulos.filter(a => a.activo === true && a.controlaStock === true);
  return { totalArticulos: D.articulos.filter(a => a.activo === true).length, cantidadBajoStock: bajoStock().length,
    valorizadoCosto: redondearA(sumar(act, a => Math.max(0, a.stock) * a.precioCosto), 6), valorizadoVenta: redondearA(sumar(act, a => Math.max(0, a.stock) * a.precioVenta), 6),
    totalHistorico: r2(sumar(D.ventas.filter(v => v.estado === 'COBRADA'), v => v.total)), bajoStock: bajoStock().map(articuloDTO) };
});
ruta('GET', '/articulos/{id}', m => articuloDTO(articuloBuscar(m[1])));
ruta('POST', '/articulos', (m, q, b) => {
  const a = { id: null, stock: 0, activo: true, fechaAlta: ahora() };
  aplicarArticulo(b || {}, a, null);
  a.stock = 0; a.id = nuevoId('articulo');
  D.articulos.push(a);
  return RESP(201, articuloDTO(a));
});
ruta('PUT', '/articulos/{id}', (m, q, b) => { const a = articuloBuscar(m[1]); aplicarArticulo(b || {}, a, a.id); return articuloDTO(a); });
ruta('DELETE', '/articulos/{id}', m => { articuloBuscar(m[1]).activo = false; return RESP(204, null); });
ruta('POST', '/articulos/{id}/reactivar', m => { const a = articuloBuscar(m[1]); a.activo = true; return articuloDTO(a); });

/* ---------- Rubros y marcas ---------- */
const porNombre = (x, y) => x.nombre.localeCompare(y.nombre, 'es', { sensitivity: 'base' });
const rubroDTO = r => ({ id: r.id, nombre: r.nombre, activo: r.activo, margenSugerido: r.margenSugerido ?? null, alicuotaIvaSugerida: r.alicuotaIvaSugerida ?? null });
const marcaDTO = r => ({ id: r.id, nombre: r.nombre, activo: r.activo });
function catalogo(tabla, campo, extra) {
  return D[tabla].filter(x => x.activo === true).sort(porNombre).map(x => ({ id: x.id, nombre: x.nombre,
    enUso: D.articulos.filter(a => a.activo === true && a[campo] === x.id).length, enUsoTotal: D.articulos.filter(a => a[campo] === x.id).length,
    margenSugerido: extra ? x.margenSugerido ?? null : null, alicuotaIvaSugerida: extra ? x.alicuotaIvaSugerida ?? null : null }));
}
function nombreCatalogo(v, que, max) {
  if (enBlanco(v)) throw err400('El nombre ' + que + ' es obligatorio.');
  const l = String(v).trim();
  if (l.length > max) throw err400('El nombre ' + que + ' no puede pasar de ' + max + ' caracteres.');
  return l;
}
function validarMargen(mg) {
  if (mg != null && mg < 0) throw err400('El margen no puede ser negativo.');
  if (mg != null && mg > 1000) throw err400('El margen no puede ser mayor a 1000%. Revisá que no sea un error de tipeo.');
}
const numeroOpc = (v, que) => {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return v;
  const t = String(v).trim(); if (!t) return null;
  const n = Number(t.replace(',', '.')); if (isNaN(n)) throw err400(que + ' tiene que ser un número.');
  return n;
};
ruta('GET', '/rubros', () => D.rubros.filter(r => r.activo === true).sort(porNombre).map(rubroDTO));
ruta('GET', '/rubros/uso', () => catalogo('rubros', 'rubroId', true));
ruta('POST', '/rubros', (m, q, b) => {
  b = b || {};
  const nombre = nombreCatalogo(b.nombre, 'del rubro', 80);
  const margen = numeroOpc(b.margenSugerido, 'El margen'), ali = numeroOpc(b.alicuotaIvaSugerida, 'La alícuota de IVA');
  validarMargen(margen); validarAlicuota(ali);
  const ex = D.rubros.find(r => r.nombre.toLowerCase() === nombre.toLowerCase());
  if (ex) {
    if (ex.activo === true) throw err409('Ya existe el rubro "' + ex.nombre + '".');
    Object.assign(ex, { activo: true, nombre, margenSugerido: margen, alicuotaIvaSugerida: ali });
    return RESP(201, rubroDTO(ex));
  }
  const r = { id: nuevoId('rubro'), nombre, activo: true, margenSugerido: margen, alicuotaIvaSugerida: ali };
  D.rubros.push(r);
  return RESP(201, rubroDTO(r));
});
ruta('PUT', '/rubros/{id}', (m, q, b) => {
  b = b || {};
  const nombre = nombreCatalogo(b.nombre, 'del rubro', 80);
  const r = porId('rubros', m[1]);
  if (!r) throw err404('No existe el rubro ' + m[1]);
  const otro = D.rubros.find(x => x.nombre.toLowerCase() === nombre.toLowerCase());
  if (otro && otro.id !== r.id) throw err409('Ya hay otro rubro que se llama "' + otro.nombre + '".');
  r.nombre = nombre;
  if ('margenSugerido' in b) { const mg = numeroOpc(b.margenSugerido, 'El margen'); validarMargen(mg); r.margenSugerido = mg; }
  if ('alicuotaIvaSugerida' in b) { const al = numeroOpc(b.alicuotaIvaSugerida, 'La alícuota de IVA'); validarAlicuota(al); r.alicuotaIvaSugerida = al; }
  return rubroDTO(r);
});
ruta('DELETE', '/rubros/{id}', m => {
  const r = porId('rubros', m[1]);
  if (!r) throw err404('No existe el rubro ' + m[1]);
  const usos = D.articulos.filter(a => a.rubroId === r.id).length;
  if (usos > 0) throw err409('No puedo borrar "' + r.nombre + '" porque lo usan ' + usos + (usos === 1 ? ' articulo' : ' articulos') + '. Cambiales el rubro primero, o renombralo si lo que queres es que se llame distinto.');
  D.rubros = D.rubros.filter(x => x.id !== r.id);
  return RESP(204, null);
});
ruta('GET', '/marcas', () => D.marcas.filter(r => r.activo === true).sort(porNombre).map(marcaDTO));
ruta('GET', '/marcas/uso', () => catalogo('marcas', 'marcaId', false));
ruta('POST', '/marcas', (m, q, b) => {
  const nombre = nombreCatalogo((b || {}).nombre, 'de la marca', 80);
  const ex = D.marcas.find(r => r.nombre.toLowerCase() === nombre.toLowerCase());
  if (ex) { if (ex.activo === true) throw err409('Ya existe la marca "' + ex.nombre + '".'); ex.activo = true; ex.nombre = nombre; return RESP(201, marcaDTO(ex)); }
  const r = { id: nuevoId('marca'), nombre, activo: true };
  D.marcas.push(r);
  return RESP(201, marcaDTO(r));
});
ruta('PUT', '/marcas/{id}', (m, q, b) => {
  const nombre = nombreCatalogo((b || {}).nombre, 'de la marca', 80);
  const r = porId('marcas', m[1]);
  if (!r) throw err404('No existe la marca ' + m[1]);
  const otra = D.marcas.find(x => x.nombre.toLowerCase() === nombre.toLowerCase());
  if (otra && otra.id !== r.id) throw err409('Ya hay otra marca que se llama "' + otra.nombre + '".');
  r.nombre = nombre;
  return marcaDTO(r);
});
ruta('DELETE', '/marcas/{id}', m => {
  const r = porId('marcas', m[1]);
  if (!r) throw err404('No existe la marca ' + m[1]);
  const usos = D.articulos.filter(a => a.marcaId === r.id).length;
  if (usos > 0) throw err409('No puedo borrar "' + r.nombre + '" porque la usan ' + usos + (usos === 1 ? ' articulo' : ' articulos') + '. Cambiales la marca primero, o renombrala si lo que queres es que se llame distinto.');
  D.marcas = D.marcas.filter(x => x.id !== r.id);
  return RESP(204, null);
});

/* ---------- Proveedores ---------- */
function cuitOpcional(v) {
  if (enBlanco(v)) return null;
  const mm = /^(\d{2})-?(\d{8})-?(\d)$/.exec(String(v).trim());
  if (!mm) throw err400('El CUIT tiene que tener 11 números, con el formato XX-XXXXXXXX-X.');
  if (!cuitValido(v)) throw err400('Ese CUIT no es válido: revisá los números (el último dígito no coincide).');
  return mm[1] + '-' + mm[2] + '-' + mm[3];
}
const proveedorDTO = p => ({ id: p.id, nombre: p.nombre, cuit: p.cuit ?? null, telefono: p.telefono ?? null, email: p.email ?? null,
  contacto: p.contacto ?? null, observaciones: p.observaciones ?? null, activo: p.activo });
ruta('GET', '/proveedores', () => D.proveedores.filter(p => p.activo === true).sort(porNombre).map(proveedorDTO));
ruta('POST', '/proveedores', (m, q, b) => {
  b = b || {};
  const nombre = nombreCatalogo(b.nombre, 'del proveedor', 120);
  const ex = D.proveedores.find(p => p.nombre.toLowerCase() === nombre.toLowerCase());
  if (ex) { if (ex.activo === true) throw err409('Ya existe el proveedor "' + ex.nombre + '".'); ex.activo = true; return RESP(201, proveedorDTO(ex)); }
  const p = { id: nuevoId('proveedor'), nombre, cuit: cuitOpcional(b.cuit), telefono: b.telefono ?? null, email: b.email ?? null,
    contacto: b.contacto ?? null, observaciones: b.observaciones ?? null, activo: true };
  D.proveedores.push(p);
  return RESP(201, proveedorDTO(p));
});
ruta('PUT', '/proveedores/{id}', (m, q, b) => {
  b = b || {};
  const nombre = nombreCatalogo(b.nombre, 'del proveedor', 120);
  const p = porId('proveedores', m[1]);
  if (!p) throw err404('No existe el proveedor ' + m[1]);
  const otro = D.proveedores.find(x => x.nombre.toLowerCase() === nombre.toLowerCase());
  if (otro && otro.id !== p.id) throw err409('Ya hay otro proveedor con ese nombre.');
  Object.assign(p, { nombre, cuit: cuitOpcional(b.cuit), telefono: b.telefono ?? null, email: b.email ?? null, contacto: b.contacto ?? null, observaciones: b.observaciones ?? null });
  return proveedorDTO(p);
});
ruta('DELETE', '/proveedores/{id}', m => { const p = porId('proveedores', m[1]); if (!p) throw err404('No existe el proveedor ' + m[1]); p.activo = false; return RESP(204, null); });

/* ---------- Clientes ---------- */
const clienteDTO = c => ({ id: c.id, nombre: c.nombre, telefono: c.telefono ?? null, direccion: c.direccion ?? null, email: c.email ?? null,
  confirmarDuplicado: null, cuit: c.cuit ?? null, condicionIva: c.condicionIva ?? null, activo: c.activo });
function clienteNombre(v) { if (enBlanco(v)) throw err400('El nombre del cliente es obligatorio.'); const l = v.trim(); if (l.length > 120) throw err400('El nombre no puede pasar de 120 caracteres.'); return l; }
function clienteEmail(v) { if (enBlanco(v)) return null; const l = v.trim(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(l)) throw err400('El email no parece válido (tiene que ser algo como nombre@dominio.com).'); return l; }
function clienteDuplicado(nombre, idPropio, confirmado) {
  if (confirmado === true) return;
  if (D.clientes.some(c => c.activo === true && c.nombre.toLowerCase() === nombre.toLowerCase() && (idPropio === null || c.id !== idPropio)))
    throw err409('[CLIENTE_DUPLICADO] Ya hay un cliente llamado "' + nombre + '".');
}
ruta('GET', '/clientes', (m, q) => {
  const t = (q.q || '').trim().toLowerCase();
  let l = D.clientes.filter(c => c.activo === true).sort(porNombre);
  if (t) l = l.filter(c => [c.nombre, c.telefono, c.cuit, c.email].some(x => (x || '').toLowerCase().includes(t)));
  return l.map(clienteDTO);
});
ruta('POST', '/clientes', (m, q, b) => {
  b = b || {};
  const nombre = clienteNombre(b.nombre), cuit = cuitOpcional(b.cuit), email = clienteEmail(b.email);
  clienteDuplicado(nombre, null, b.confirmarDuplicado);
  // v5.14.4: si hay alguien dado de baja con ese nombre, se ofrece reactivarlo.
  if (b.confirmarDuplicado !== true) {
    const viejo = D.clientes.filter(x => x.activo !== true && x.nombre.toLowerCase() === nombre.toLowerCase()).sort((x, y) => x.id - y.id)[0];
    if (viejo) throw err409('[CLIENTE_DE_BAJA:' + viejo.id + '] Hay un cliente dado de baja que se llama "' + viejo.nombre + '"'
      + (enBlanco(viejo.telefono) ? '' : ' (tel. ' + viejo.telefono + ')') + '.');
  }
  const c = { id: nuevoId('cliente'), nombre, telefono: b.telefono ?? null, direccion: b.direccion ?? null, email, cuit, condicionIva: b.condicionIva ?? null, activo: true };
  D.clientes.push(c);
  return RESP(201, clienteDTO(c));
});
ruta('PUT', '/clientes/{id}', (m, q, b) => {
  b = b || {};
  const c = porId('clientes', m[1]);
  if (!c) throw err404('No existe el cliente ' + m[1]);
  const nombre = clienteNombre(b.nombre);
  if (nombre.toLowerCase() !== c.nombre.toLowerCase()) clienteDuplicado(nombre, c.id, b.confirmarDuplicado);
  Object.assign(c, { nombre, telefono: b.telefono ?? null, direccion: b.direccion ?? null, email: clienteEmail(b.email), cuit: cuitOpcional(b.cuit), condicionIva: b.condicionIva ?? null });
  return clienteDTO(c);
});
ruta('POST', '/clientes/{id}/reactivar', m => { const c = porId('clientes', m[1]); if (!c) throw err404('No existe el cliente ' + m[1]); c.activo = true; return clienteDTO(c); });
ruta('DELETE', '/clientes/{id}', m => { const c = porId('clientes', m[1]); if (!c) throw err404('No existe el cliente ' + m[1]); c.activo = false; return RESP(204, null); });

/* =====================================================================
 * Stock: compras, ajustes, salidas, pérdidas, precios (InventarioService, PrecioService)
 * ===================================================================== */
function redondearModo(v, modo) {
  if (modo === 'SIN_REDONDEO') return r2(v);
  const mul = modo === 'A_50' ? 50 : modo === 'A_100' ? 100 : 1;
  return r2(redondearA(v / mul, 0) * mul);
}
const margenEntre = (costo, venta) => (!(costo > 0) || venta == null) ? 0 : r2((venta - costo) * 100 / costo);
function margenSugerido(a) { const r = a.rubroId ? porId('rubros', a.rubroId) : null; return r && r.margenSugerido != null ? r.margenSugerido : margenEntre(a.precioCosto, a.precioVenta); }
const pagosDeIngreso = id => D.pagosCompra.filter(p => p.ingresoId === id).sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id);
function ingresoDTO(i, conEdiciones) {
  const prov = i.proveedorId ? porId('proveedores', i.proveedorId) : null;
  const pagos = pagosDeIngreso(i.id);
  const pagado = r2(sumar(pagos, p => p.monto));
  const saldo = r2(num(i.total) - pagado);
  return { id: i.id, fecha: i.fecha, proveedor: prov ? prov.nombre : i.proveedor, proveedorId: prov ? prov.id : null, remito: i.remito ?? null,
    observaciones: i.observaciones ?? null, subtotal: i.subtotal, costoEnvio: i.costoEnvio, otrosGastos: i.otrosGastos, metodoProrrateo: i.metodoProrrateo,
    repartioGastos: i.repartioGastos === true, total: i.total, responsable: i.responsable,
    detalles: i.detalles.map(d => ({ detalleId: d.id, articuloId: d.articuloId ?? null, descripcion: d.descripcion, cantidad: d.cantidad,
      costoUnitario: d.costoUnitario, subtotal: d.subtotal, gastoProrrateado: d.gastoProrrateado, costoReal: d.costoReal, precioVenta: d.precioVenta ?? null,
      actualizoVenta: d.actualizoVenta === true, margenAplicado: d.margenAplicado ?? null })),
    avisos: [], totalPagado: pagado, saldoPendiente: saldo, estado: saldo <= 0 ? 'CERRADA' : 'PENDIENTE',
    pagos: pagos.map(p => ({ id: p.id, fecha: p.fecha, monto: p.monto, medio: p.medio, medioEtiqueta: MEDIO_FIN[p.medio], observaciones: p.observaciones ?? null, responsable: p.responsable })),
    ediciones: conEdiciones ? D.edicionesIngreso.filter(e => e.ingresoId === i.id).sort((a, b) => b.fecha.localeCompare(a.fecha))
      .map(e => ({ id: e.id, fecha: e.fecha, responsable: e.responsable, motivo: e.motivo, detalleCambios: e.detalleCambios })) : [] };
}
function repartirGastos(detalles, gastos, repartir, metodo) {
  const unidades = sumar(detalles, d => d.cantidad), subtotal = sumar(detalles, d => d.subtotal);
  let repartido = 0;
  detalles.forEach((d, i) => {
    let g;
    if (!repartir || gastos === 0) g = 0;
    else if (i === detalles.length - 1) g = r2(gastos - repartido);
    else if (metodo === 'POR_UNIDADES') g = unidades === 0 ? 0 : r2(redondearA(gastos * d.cantidad / unidades, 6));
    else g = subtotal === 0 ? 0 : r2(redondearA(gastos * d.subtotal / subtotal, 6));
    repartido += g;
    d.gastoProrrateado = g;
    d.costoReal = r2(redondearA((d.subtotal + g) / d.cantidad, 6));
  });
}
function crearDesdeCompra(n) {
  if (!n || enBlanco(n.descripcion)) throw err400('Hay un renglon sin articulo y sin datos para crearlo.');
  const codigo = limpiar(n.codigoBarras);
  if (codigo !== null) { const otro = D.articulos.find(x => x.codigoBarras === codigo); if (otro) throw err409('El codigo ' + codigo + ' ya lo tiene "' + otro.descripcion + '".'); }
  const u = enBlanco(n.unidadMedida) ? 'UNIDAD' : String(n.unidadMedida).trim().toUpperCase();
  const a = { id: nuevoId('articulo'), descripcion: n.descripcion.trim(), codigoBarras: codigo, stock: 0, stockMinimo: num(n.stockMinimo), controlaStock: true,
    activo: true, precioCosto: 0, precioVenta: 0, unidadMedida: UNIDADES[u] ? u : 'UNIDAD', rubroId: n.rubroId && porId('rubros', n.rubroId) ? Number(n.rubroId) : null,
    marcaId: n.marcaId && porId('marcas', n.marcaId) ? Number(n.marcaId) : null, promo2x1: false, promoCantidadMinima: null, promoPrecioUnidad: null,
    alicuotaIva: null, fechaAlta: ahora() };
  D.articulos.push(a);
  return a;
}
function buscarArticuloRenglon(id) { if (id == null) throw err400('Hay un renglon sin articulo.'); const a = porId('articulos', id); if (!a) throw err400('El articulo ' + id + ' no existe.'); return a; }
function registrarIngreso(req) {
  if (!req.items || !req.items.length) throw err400('La compra no tiene ningun renglon cargado.');
  const ing = { id: null, fecha: ahora(), remito: limpiar(req.remito), observaciones: limpiar(req.observaciones), responsable: responsableActual(),
    proveedorId: null, proveedor: null, detalles: [] };
  if (req.proveedorId != null) {
    const p = porId('proveedores', req.proveedorId);
    if (!p) throw err400('El proveedor no existe.');
    ing.proveedorId = p.id; ing.proveedor = p.nombre;
  } else ing.proveedor = limpiar(req.proveedor);
  if (ing.proveedorId === null && ing.proveedor === null) throw err400('Elegí el proveedor de la compra: así queda anotado a quién hay que pagarle.');
  if (ing.remito !== null && req.confirmarRemitoRepetido !== true) {
    const previa = D.ingresos.filter(i => i.remito === ing.remito && (ing.proveedorId ? i.proveedorId === ing.proveedorId : i.proveedor === ing.proveedor))
      .sort((a, b) => b.fecha.localeCompare(a.fecha))[0];
    if (previa) throw err409('[REMITO_REPETIDO] La compra #' + previa.id + ' del ' + fmtDDMMAAAA(previa.fecha) + ' ya tiene el remito ' + ing.remito + ' de ' + ing.proveedor + '.');
  }
  const envio = r2(req.costoEnvio), otros = r2(req.otrosGastos);
  if (envio < 0 || otros < 0) throw err400('Los gastos no pueden ser negativos.');
  const metodo = enBlanco(req.metodoProrrateo) ? 'POR_UNIDADES' : req.metodoProrrateo.trim().toUpperCase();
  if (metodo !== 'POR_UNIDADES' && metodo !== 'POR_VALOR') throw err400('El reparto de gastos tiene que ser POR_UNIDADES o POR_VALOR.');
  const redondeo = enBlanco(req.redondeo) ? 'SIN_REDONDEO' : req.redondeo.trim().toUpperCase();
  if (!['SIN_REDONDEO', 'A_50', 'A_100'].includes(redondeo)) throw err400('El redondeo tiene que ser SIN_REDONDEO, A_50 o A_100.');
  const repartir = req.repartirGastos === true;
  const renglones = req.items.map(item => {
    const a = item.articuloId != null ? buscarArticuloRenglon(item.articuloId) : crearDesdeCompra(item.nuevo);
    const cantidad = r3(item.cantidad);
    if (cantidad <= 0) throw err400('La cantidad de "' + a.descripcion + '" tiene que ser mayor a cero.');
    exigirEnteroSiPorUnidad(a, cantidad);
    const costo = r2(item.costoUnitario);
    if (costo < 0) throw err400('El costo de "' + a.descripcion + '" no puede ser negativo.');
    return { a, item, d: { id: nuevoId('ingresoDetalle'), articuloId: a.id, descripcion: a.descripcion, cantidad, costoUnitario: costo, subtotal: r2(costo * cantidad) } };
  });
  repartirGastos(renglones.map(r => r.d), r2(envio + otros), repartir, metodo);
  renglones.forEach(({ a, item, d }) => {
    if (d.costoReal > 0) a.precioCosto = d.costoReal;
    const manual = item.precioVentaManual;
    if (manual != null && manual > 0) {
      a.precioVenta = r2(manual); Object.assign(d, { precioVenta: a.precioVenta, actualizoVenta: true, margenAplicado: margenEntre(d.costoReal, a.precioVenta) });
    } else if (item.actualizarVenta === true && d.costoReal > 0) {
      const margen = item.margen != null ? Number(item.margen) : margenSugerido(a);
      const nuevo = redondearModo(d.costoReal * (1 + redondearA(margen / 100, 6)), redondeo);
      a.precioVenta = nuevo; Object.assign(d, { precioVenta: nuevo, actualizoVenta: true, margenAplicado: r2(margen) });
    } else Object.assign(d, { precioVenta: a.precioVenta, actualizoVenta: false, margenAplicado: null });
    ing.detalles.push(d);
  });
  const sub = r2(sumar(ing.detalles, d => d.subtotal));
  Object.assign(ing, { subtotal: sub, costoEnvio: envio, otrosGastos: otros, metodoProrrateo: metodo, repartioGastos: repartir, total: r2(sub + envio + otros) });
  ing.id = nuevoId('ingreso');
  D.ingresos.push(ing);
  renglones.forEach(({ a, d }) => stockMovimiento(a, 'INGRESO', d.cantidad, 'Compra #' + ing.id + (ing.proveedor ? ' - ' + ing.proveedor : ''), null, ing));
  return ingresoDTO(ing, false);
}
// v5.14.4: lo que se vende por unidad no se parte (compras, correcciones, ajustes y salidas).
function exigirEnteroSiPorUnidad(a, cantidad) {
  if (a && a.unidadMedida === 'UNIDAD' && !Number.isInteger(r3(cantidad)))
    throw err400('"' + a.descripcion + '" se vende por unidad: la cantidad tiene que ser un número entero.');
}
ruta('POST', '/stock/ingresos', (m, q, b) => RESP(201, registrarIngreso(b || {})));
ruta('GET', '/stock/ingresos', (m, q) => {
  let l = D.ingresos.slice().sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id);
  if (q.desde && q.hasta) l = l.filter(i => i.fecha >= inicioDia(q.desde) && i.fecha <= finDia(q.hasta)); else l = l.slice(0, 50);
  return l.map(i => ingresoDTO(i, false));
});
const ingresoBuscar = id => { const i = porId('ingresos', id); if (!i) throw err404('No existe el ingreso ' + id); return i; };
ruta('GET', '/stock/ingresos/{id}', m => ingresoDTO(ingresoBuscar(m[1]), true));
ruta('POST', '/stock/ingresos/{id}/pagos', (m, q, b) => {
  b = b || {};
  if (nombreSesion()) b.responsable = nombreSesion();
  const ing = ingresoBuscar(m[1]);
  if (!(num(b.monto) > 0)) throw err400('El monto del pago tiene que ser mayor a cero.');
  if (!b.medio) throw err400('Elegi con que se pago: efectivo o digital.');
  const resp = limpiar(b.responsable);
  if (resp === null) throw err400('Elegi quien registra este pago.');
  const saldo = r2(num(ing.total) - sumar(pagosDeIngreso(ing.id), p => p.monto));
  const monto = r2(b.monto);
  if (monto > saldo) throw err400('Ese pago es mayor al saldo pendiente ($' + plano2(saldo) + ').');
  finVerificarSaldo(b.medio, monto, b.confirmarSaldoNegativo, 'El pago al proveedor');
  D.pagosCompra.push({ id: nuevoId('pagoCompra'), ingresoId: ing.id, fecha: ahora(), monto, medio: b.medio, observaciones: limpiar(b.observaciones), responsable: resp });
  finRegistrar('PAGO_COMPRA', b.medio, -monto, 'Pago a proveedor' + (ing.proveedor ? ' (' + ing.proveedor + ')' : '') + ' - compra #' + ing.id, resp);
  return ingresoDTO(ing, false);
});
ruta('PUT', '/stock/ingresos/{id}', (m, q, b) => {
  b = b || {};
  if (nombreSesion()) b.responsable = nombreSesion();
  const ing = ingresoBuscar(m[1]);
  const motivo = limpiar(b.motivo);
  if (motivo === null) throw err400('Conta por que corregis esta compra: sin motivo el historial no explica nada.');
  if (!b.items || !b.items.length) throw err400('No marcaste ningun renglon para corregir.');
  const responsable = limpiar(b.responsable) || responsableActual();
  const cambios = [], deltas = [];
  b.items.forEach(it => {
    if (it.detalleId == null) throw err400('Hay un renglon sin identificar en la correccion.');
    const d = ing.detalles.find(x => x.id === Number(it.detalleId));
    if (!d) throw err400('El renglon ' + it.detalleId + ' no pertenece a esta compra.');
    const cv = d.cantidad, kv = d.costoUnitario;
    const cn = it.cantidad == null ? cv : r3(it.cantidad), kn = it.costoUnitario == null ? kv : r2(it.costoUnitario);
    if (cn <= 0) throw err400('La cantidad de "' + d.descripcion + '" tiene que ser mayor a cero.');
    exigirEnteroSiPorUnidad(d.articuloId ? porId('articulos', d.articuloId) : null, cn);
    if (kn < 0) throw err400('El costo de "' + d.descripcion + '" no puede ser negativo.');
    const cc = cn !== cv, ck = kn !== kv;
    if (cc || ck) {
      let t = d.descripcion + ': ';
      if (cc) t += 'cantidad ' + cv.toFixed(3) + ' -> ' + cn.toFixed(3);
      if (ck) { if (cc) t += ', '; t += 'costo ' + kv.toFixed(2) + ' -> ' + kn.toFixed(2); }
      cambios.push(t);
    }
    if (cn - cv !== 0) deltas.push([d, r3(cn - cv)]);
    d.cantidad = cn; d.costoUnitario = kn;
  });
  if (!cambios.length) throw err400('No cambiaste nada: la cantidad y el costo son los mismos que ya estaban.');
  // v5.14.4: si el stock queda en negativo, se avisa y se pide confirmación (como en la venta).
  if (b.confirmarSinStock !== true) {
    const negativos = [];
    deltas.forEach(([d, delta]) => {
      const a = d.articuloId ? porId('articulos', d.articuloId) : null;
      if (!a || delta >= 0 || a.controlaStock !== true) return;
      const actual = num(a.stock), queda = r3(actual + delta);
      if (queda < 0) negativos.push('"' + a.descripcion + '": hay ' + plano(actual) + ' y el stock quedaria en ' + plano(queda));
    });
    if (negativos.length) throw err409('[SIN_STOCK] ' + negativos.join('; ') + '.');
  }
  ing.detalles.forEach(d => { d.subtotal = r2(d.costoUnitario * d.cantidad); });
  repartirGastos(ing.detalles, r2(ing.costoEnvio + ing.otrosGastos), ing.repartioGastos === true, ing.metodoProrrateo || 'POR_UNIDADES');
  const sub = r2(sumar(ing.detalles, d => d.subtotal));
  const totalNuevo = r2(sub + ing.costoEnvio + ing.otrosGastos);
  const pagado = r2(sumar(pagosDeIngreso(ing.id), p => p.monto));
  if (totalNuevo < pagado) throw err400('El nuevo total ($' + plano2(totalNuevo) + ') queda por debajo de lo que ya se le pago al proveedor ($' + plano2(pagado) + '). Corregi primero los pagos.');
  ing.subtotal = sub; ing.total = totalNuevo;
  deltas.forEach(([d, delta]) => { const a = d.articuloId ? porId('articulos', d.articuloId) : null; if (a) stockMovimiento(a, 'CORRECCION', delta, 'Corrección compra #' + ing.id + ' - ' + motivo, null, ing); });
  D.edicionesIngreso.push({ id: nuevoId('edicion'), ingresoId: ing.id, fecha: ahora(), responsable, motivo, detalleCambios: cambios.join('; ') });
  return ingresoDTO(ing, true);
});
ruta('POST', '/stock/ajustes', (m, q, b) => {
  b = b || {};
  if (enBlanco(b.motivo)) throw err400('Escribi el motivo del ajuste. Sin motivo el historial no sirve de nada.');
  if (!b.items || !b.items.length) throw err400('No cargaste ningun articulo para ajustar.');
  const r = { articulosAjustados: 0, sinCambios: 0, diferenciaValorizada: 0, movimientos: [] };
  let val = 0;
  b.items.forEach(it => {
    const a = buscarArticuloRenglon(it.articuloId);
    if (a.controlaStock !== true) throw err400('"' + a.descripcion + '" es un servicio: los servicios no llevan stock.');
    const real = r3(it.stockReal);
    if (real < 0) throw err400('El stock contado de "' + a.descripcion + '" no puede ser negativo.');
    exigirEnteroSiPorUnidad(a, real);
    const dif = r3(real - num(a.stock));
    if (dif === 0) { r.sinCambios++; return; }
    const mov = stockMovimiento(a, 'AJUSTE', dif, b.motivo.trim());
    val += dif * a.precioCosto;
    r.articulosAjustados++;
    r.movimientos.push(movStockDTO(mov));
  });
  r.diferenciaValorizada = r2(val);
  return r;
});
ruta('POST', '/stock/salidas', (m, q, b) => {
  b = b || {};
  const motivo = String(b.motivo || '').trim().toUpperCase();
  if (!MOTIVO_SALIDA[motivo]) throw err400('Elegi un motivo valido para la salida.');
  if (!b.items || !b.items.length) throw err400('No cargaste ningun articulo.');
  if (motivo === 'OTRO' && enBlanco(b.detalle)) throw err400('Si el motivo es "Otro", explica de que se trata.');
  const texto = MOTIVO_SALIDA[motivo] + (!enBlanco(b.detalle) ? ' - ' + b.detalle.trim() : '');
  const r = { articulos: 0, unidades: 0, costoPerdido: 0, movimientos: [] };
  let unidades = 0, costo = 0;
  b.items.forEach(it => {
    const a = buscarArticuloRenglon(it.articuloId);
    if (a.controlaStock !== true) throw err400('"' + a.descripcion + '" es un servicio: no tiene mercadería que dar de baja.');
    const cant = r3(it.cantidad);
    if (cant <= 0) throw err400('La cantidad de "' + a.descripcion + '" tiene que ser mayor a cero.');
    exigirEnteroSiPorUnidad(a, cant);
    const hay = num(a.stock);
    if (cant > hay) throw err409('De "' + a.descripcion + '" hay ' + plano(Math.max(0, hay)) + ' y querés dar de baja ' + plano(cant) + '. Si el stock del sistema está mal, corregilo primero con un ajuste por recuento.');
    const mov = stockMovimiento(a, 'SALIDA', -cant, texto);
    unidades += cant; costo += cant * a.precioCosto;
    r.articulos++;
    r.movimientos.push(movStockDTO(mov));
  });
  r.unidades = r3(unidades); r.costoPerdido = r2(costo);
  return r;
});
const movsStockOrdenados = l => l.slice().sort((a, b) => b.fechaHora.localeCompare(a.fechaHora) || b.id - a.id);
ruta('GET', '/stock/perdidas', (m, q) => {
  const d = inicioDia(q.desde), h = finDia(q.hasta);
  const salidas = D.movStock.filter(x => x.tipo === 'SALIDA' && x.fechaHora >= d && x.fechaHora <= h);
  const costoDe = x => { const a = porId('articulos', x.articuloId); return x.cantidad * (a ? a.precioCosto : 0); };
  const grupos = {};
  salidas.forEach(x => { const k = x.motivo; grupos[k] = grupos[k] || { motivo: k == null ? 'Sin motivo' : k, u: 0, c: 0 }; grupos[k].u += x.cantidad; grupos[k].c += costoDe(x); });
  return { desde: q.desde, hasta: q.hasta, costoTotal: r2(Math.abs(sumar(salidas, costoDe))),
    filas: Object.values(grupos).sort((a, b) => a.c - b.c).map(g => ({ motivo: g.motivo, unidades: r3(Math.abs(g.u)), costo: r2(Math.abs(g.c)) })),
    movimientos: movsStockOrdenados(salidas).map(movStockDTO) };
});
ruta('GET', '/stock/movimientos', (m, q) => {
  const d = q.desde ? inicioDia(q.desde) : '0000', h = q.hasta ? finDia(q.hasta) : '9999';
  let tipo = null;
  if (!enBlanco(q.tipo) && q.tipo.toUpperCase() !== 'TODOS') { tipo = q.tipo.trim().toUpperCase(); if (!TIPO_MOV_STOCK[tipo]) throw err400('Tipo de movimiento invalido: ' + q.tipo); }
  return movsStockOrdenados(D.movStock.filter(x => x.fechaHora >= d && x.fechaHora <= h && (q.articuloId == null || x.articuloId === Number(q.articuloId)) && (!tipo || x.tipo === tipo))).map(movStockDTO);
});
ruta('GET', '/stock/movimientos/articulo/{id}', m => movsStockOrdenados(D.movStock.filter(x => x.articuloId === Number(m[1]))).map(movStockDTO));
function calcularPrecios(req, guardar) {
  const pct = req.porcentaje;
  if (pct === null || pct === undefined || pct === '') throw err400('Indica el porcentaje a aplicar.');
  if (pct <= -100) throw err400('Una baja del 100% o mas dejaria los precios en cero o negativos.');
  if (pct > 500) throw err400('Un aumento de mas del 500% casi seguro es un error de tipeo. Revisa el porcentaje.');
  const aplicarA = enBlanco(req.aplicarA) ? 'VENTA' : req.aplicarA.trim().toUpperCase();
  if (!['COSTO', 'VENTA', 'AMBOS'].includes(aplicarA)) throw err400('El campo aplicarA tiene que ser COSTO, VENTA o AMBOS.');
  const redondeo = enBlanco(req.redondeo) ? 'SIN_REDONDEO' : req.redondeo.trim().toUpperCase();
  if (!['SIN_REDONDEO', 'A_50', 'A_100'].includes(redondeo)) throw err400('El redondeo tiene que ser SIN_REDONDEO, A_50 o A_100.');
  const resp = { afectados: 0, descripcionFiltro: null, porcentaje: Number(pct), aplicado: guardar, filas: [] };
  let l = articulosActivos();
  const rub = req.rubroId != null ? porId('rubros', req.rubroId) : null, mar = req.marcaId != null ? porId('marcas', req.marcaId) : null;
  if (req.rubroId != null && !rub) throw err400('El rubro no existe.');
  if (req.marcaId != null && !mar) throw err400('La marca no existe.');
  if (rub && mar) { resp.descripcionFiltro = 'Rubro: ' + rub.nombre + ' · Marca: ' + mar.nombre; l = l.filter(a => a.rubroId === rub.id && a.marcaId === mar.id); }
  else if (rub) { resp.descripcionFiltro = 'Rubro: ' + rub.nombre; l = l.filter(a => a.rubroId === rub.id); }
  else if (mar) { resp.descripcionFiltro = 'Marca: ' + mar.nombre; l = l.filter(a => a.marcaId === mar.id); }
  else resp.descripcionFiltro = 'Todos los artículos';
  const factor = 1 + redondearA(pct / 100, 6);
  const tocaCosto = aplicarA !== 'VENTA', tocaVenta = aplicarA !== 'COSTO';
  l.forEach(a => {
    const rb = a.rubroId ? porId('rubros', a.rubroId) : null, mb = a.marcaId ? porId('marcas', a.marcaId) : null;
    const costoNuevo = tocaCosto ? redondearModo(a.precioCosto * factor, redondeo) : a.precioCosto;
    const ventaNueva = tocaVenta ? redondearModo(a.precioVenta * factor, redondeo) : a.precioVenta;
    const f = { articuloId: a.id, descripcion: a.descripcion, rubro: rb ? rb.nombre : 'Sin rubro', marca: mb ? mb.nombre : 'Sin marca',
      costoActual: a.precioCosto, costoNuevo, ventaActual: a.precioVenta, ventaNueva, cambia: costoNuevo !== a.precioCosto || ventaNueva !== a.precioVenta };
    if (guardar && f.cambia) { a.precioCosto = costoNuevo; a.precioVenta = ventaNueva; }
    resp.filas.push(f);
  });
  resp.afectados = resp.filas.filter(f => f.cambia).length;
  return resp;
}
ruta('POST', '/stock/precios/previsualizar', (m, q, b) => calcularPrecios(b || {}, false));
ruta('POST', '/stock/precios/aplicar', (m, q, b) => calcularPrecios(b || {}, true));
/* =====================================================================
 * Gastos (GastoService)
 * ===================================================================== */
const gastoDTO = g => ({ id: g.id, fecha: g.fecha, concepto: g.concepto, categoria: g.categoria ?? null, monto: g.monto, medio: g.medio ?? null,
  medioEtiqueta: g.medio ? MEDIO_FIN[g.medio] : '—', responsable: g.responsable, observaciones: g.observaciones ?? null, desdeCajon: g.turnoCajaId != null });
const gastosOrdenados = l => l.slice().sort((a, b) => b.fecha.localeCompare(a.fecha) || b.id - a.id);
const delMes = (l, campo, mes) => { const d = mes + '-01T00:00:00', h = sumarMes(mes, 1) + '-01T00:00:00'; return l.filter(x => x[campo] >= d && x[campo] < h); };
ruta('GET', '/gastos', (m, q) => (enBlanco(q.mes) ? gastosOrdenados(D.gastos) : gastosOrdenados(delMes(D.gastos, 'fecha', q.mes.trim()))).map(gastoDTO));
ruta('GET', '/gastos/total', (m, q) => r2(sumar(delMes(D.gastos, 'fecha', String(q.mes).trim()), g => g.monto)));
ruta('POST', '/gastos', (m, q, b) => {
  b = b || {};
  if (nombreSesion()) b.responsable = nombreSesion();
  const concepto = (b.concepto || '').trim();
  if (!concepto) throw err400('Escribí de qué se trata el gasto.');
  if (!(num(b.monto) > 0)) throw err400('El monto tiene que ser mayor a cero.');
  if (!b.medio) throw err400('Elegí de dónde sale la plata: efectivo o digital.');
  const responsable = limpiar(b.responsable);
  if (responsable === null) throw err400('Elegí quién carga este gasto.');
  const desdeCajon = b.desdeCajon === true;
  if (desdeCajon && b.medio !== 'EFECTIVO') throw err400('Solo un gasto en efectivo puede salir del cajón.');
  finVerificarSaldo(b.medio, Number(b.monto), b.confirmarSaldoNegativo, 'El gasto');
  const g = { id: null, fecha: ahora(), concepto, categoria: limpiar(b.categoria), monto: Number(b.monto), medio: b.medio, responsable,
    observaciones: limpiar(b.observaciones), turnoCajaId: null };
  if (desdeCajon) g.turnoCajaId = cajaEgresoPorGasto(CAJA, concepto, g.monto, responsable);
  g.id = nuevoId('gasto');
  D.gastos.push(g);
  finRegistrar('GASTO', g.medio, -g.monto, 'Gasto: ' + concepto, responsable);
  return RESP(201, gastoDTO(g));
});
ruta('DELETE', '/gastos/{id}', m => {
  const g = porId('gastos', m[1]);
  if (!g) throw err404('Ese gasto no existe.');
  if (g.turnoCajaId != null) cajaRevertirEgresoPorGasto(g.turnoCajaId, g.concepto, g.monto, g.responsable);
  if (g.medio) finRegistrar('GASTO', g.medio, g.monto, 'Baja de gasto: ' + g.concepto, g.responsable);
  D.gastos = D.gastos.filter(x => x.id !== g.id);
  return RESP(200, null);
});

/* =====================================================================
 * Devoluciones y cambios (DevolucionService)
 * ===================================================================== */
const MOTIVOS_FALLA = ['falla del producto', 'producto vencido'];
function medioPagoDe(texto, paraQue) {
  if (enBlanco(texto)) throw err400('Falta indicar el medio de pago para ' + paraQue + '.');
  const m = String(texto).trim().toUpperCase();
  if (!MEDIO_PAGO[m]) throw err400('Medio de pago inválido: ' + texto);
  if (m === 'VALE') throw err400('Un vale no puede usarse para ' + paraQue + '.');
  return m;
}
function resumenCorto(dev, nuevos) {
  const j = dev.detalles.filter(d => (d.esNuevo === true) === nuevos).map(d => plano(d.cantidad) + 'x ' + d.descripcion).join(', ');
  return j.length > 70 ? j.slice(0, 67) + '…' : j;
}
function conceptoCaja(dev, cliente) {
  let s = (dev.tipo === 'CAMBIO' ? 'Cambio #' : 'Devolución #') + dev.numero;
  if (cliente) s += ' - ' + cliente.nombre;
  const dv = resumenCorto(dev, false);
  if (dv) s += ': trajo ' + dv;
  if (dev.tipo === 'CAMBIO') { const nv = resumenCorto(dev, true); if (nv) s += ' · se llevó ' + nv; }
  if (!enBlanco(dev.motivo)) s += ' (' + dev.motivo + ')';
  if (dev.montoVale > 0) s += ' · vale $' + plano2(dev.montoVale);
  if (dev.tipo === 'CAMBIO' && dev.montoCobradoDiferencia > 0) s += ' · diferencia $' + plano2(dev.montoCobradoDiferencia);
  return s.length > 200 ? s.slice(0, 197) + '…' : s;
}
function generarOAcumularVale(cliente, monto, dev) {
  let v = D.vales.filter(x => x.clienteId === cliente.id).sort((a, b) => b.fechaEmision.localeCompare(a.fechaEmision))[0];
  if (!v) {
    v = { id: nuevoId('vale'), numero: contador('vale'), montoOriginal: 0, saldo: 0, clienteId: cliente.id, devolucionId: dev.id, estado: 'ACTIVO', fechaEmision: ahora(), aportes: [] };
    D.vales.push(v);
  }
  v.montoOriginal = r2(v.montoOriginal + monto);
  v.saldo = r2(v.saldo + monto);
  v.estado = 'ACTIVO';
  v.aportes.push({ id: nuevoId('aporte'), devolucionId: dev.id, monto, fecha: ahora() });
  return v;
}
function devolucionDTO(d) {
  const vo = d.ventaOrigenId ? porId('ventas', d.ventaOrigenId) : null;
  const c = d.clienteId ? porId('clientes', d.clienteId) : null;
  return { id: d.id, numero: d.numero, fechaHora: d.fechaHora, tipo: d.tipo, motivo: d.motivo ?? null, ventaOrigenNumero: vo ? vo.numero : null,
    clienteNombre: c ? c.nombre : 'Genérico', montoDevuelto: d.montoDevuelto, montoNuevo: d.montoNuevo, diferencia: d.diferencia,
    montoReintegrado: d.montoReintegrado, medioReintegro: d.medioReintegro ?? null, montoVale: d.montoVale, valeNumero: null,
    montoCobradoDiferencia: d.montoCobradoDiferencia, medioCobroDiferencia: d.medioCobroDiferencia ?? null, observaciones: d.observaciones ?? null,
    detalles: d.detalles.map(x => ({ articuloId: x.articuloId ?? null, descripcion: x.descripcion, cantidad: x.cantidad, precioUnitario: x.precioUnitario,
      subtotal: x.subtotal, esNuevo: x.esNuevo === true, reponeStock: x.reponeStock === true })) };
}
function registrarDevolucion(req) {
  const turno = turnoAbiertoObligatorio(CAJA);
  const tipo = String(req.tipo || '').trim().toUpperCase();
  if (tipo !== 'DEVOLUCION' && tipo !== 'CAMBIO') throw err400('El tipo tiene que ser DEVOLUCION o CAMBIO.');
  if (!req.items || !req.items.length) throw err400('No cargaste ningún artículo.');
  if (req.ventaOrigenId == null) throw err400('Falta la venta de origen: buscá la venta original para registrar la devolución o el cambio.');
  const vo = porId('ventas', req.ventaOrigenId);
  if (!vo) throw err400('La venta ' + req.ventaOrigenId + ' no existe.');
  if (vo.estado === 'ANULADA') throw err409('La venta #' + vo.numero + ' esta anulada: no se le puede cargar una devolucion ni un cambio.');
  let cliente = null;
  if (req.clienteId != null) { cliente = porId('clientes', req.clienteId); if (!cliente) throw err400('El cliente ' + req.clienteId + ' no existe.'); }
  const dev = { id: null, numero: null, turnoId: turno.id, fechaHora: ahora(), ventaOrigenId: vo.id, clienteId: cliente ? cliente.id : null, tipo,
    motivo: limpiar(req.motivo), observaciones: limpiar(req.observaciones), montoDevuelto: 0, montoNuevo: 0, diferencia: 0, montoReintegrado: 0,
    medioReintegro: null, montoVale: 0, montoCobradoDiferencia: 0, medioCobroDiferencia: null, detalles: [] };
  const numeroPrevio = (D.contadores.devolucion || 0) + 1;
  const movs = [], enEste = {}, lleva = {};
  let devuelto = 0, nuevo = 0;
  for (const it of req.items) {
    const esNuevo = it.esNuevo === true;
    if (esNuevo && tipo !== 'CAMBIO') throw err400('Solo un cambio puede tener artículos nuevos.');
    if (it.articuloId == null) throw err400('Hay un renglón sin artículo.');
    const cantidad = r3(it.cantidad == null ? 1 : it.cantidad);
    let a, precio, subtotal, vd = null;
    if (esNuevo) {
      a = porId('articulos', it.articuloId);
      if (!a) throw err400('El artículo ' + it.articuloId + ' no existe.');
      if (a.activo === false) throw err400('"' + a.descripcion + '" está dado de baja: no se puede llevar.');
      if (cantidad <= 0) throw err400('La cantidad de "' + a.descripcion + '" tiene que ser mayor a cero.');
      if (a.unidadMedida === 'UNIDAD' && !Number.isInteger(cantidad)) throw err400('"' + a.descripcion + '" se vende por unidad: la cantidad tiene que ser un número entero.');
      if (a.controlaStock === true) {
        lleva[a.id] = r3((lleva[a.id] || 0) + cantidad);
        if (num(a.stock) < lleva[a.id] && req.confirmarSinStock !== true)
          throw err409('[SIN_STOCK] "' + a.descripcion + '": hay ' + plano(a.stock) + ' y se van a entregar ' + plano(lleva[a.id]) + '.');
      }
      subtotal = totalParaCantidad(a, cantidad);
      precio = r2(subtotal / cantidad);
    } else {
      if (it.ventaDetalleId == null) throw err400('Cada producto devuelto tiene que salir de la venta #' + vo.numero + ': elegilo desde el detalle de esa venta.');
      let ventaDe = null;
      D.ventas.forEach(v => v.detalles.forEach(x => { if (x.id === Number(it.ventaDetalleId)) { vd = x; ventaDe = v; } }));
      if (!vd) throw err400('El renglón ' + it.ventaDetalleId + ' no existe.');
      if (ventaDe.id !== vo.id) throw err400('Ese renglón no pertenece a la venta #' + vo.numero + '.');
      a = vd.articuloId ? porId('articulos', vd.articuloId) : null;
      if (!a || a.id !== Number(it.articuloId)) throw err400('El artículo no coincide con el renglón de la venta.');
      if (cantidad <= 0) throw err400('La cantidad de "' + a.descripcion + '" tiene que ser mayor a cero.');
      let ya = 0;
      D.devoluciones.forEach(dd => dd.detalles.forEach(x => { if (x.ventaDetalleId === vd.id && x.esNuevo !== true) ya += x.cantidad; }));
      ya = r3(ya + (enEste[vd.id] || 0));
      const disponible = r3(vd.cantidad - ya);
      if (cantidad > disponible) throw err409('De "' + a.descripcion + '" ya devolviste ' + plano(ya) + ' de ' + plano(vd.cantidad) + ' en esta venta: solo queda ' + plano(Math.max(0, disponible)) + ' por devolver.');
      enEste[vd.id] = r3((enEste[vd.id] || 0) + cantidad);
      const neto = valorUnitarioNeto(vd, vo);
      subtotal = r2(neto * cantidad);
      precio = r2(neto);
    }
    const d = { id: nuevoId('devDetalle'), articuloId: a.id, ventaDetalleId: vd ? vd.id : null, descripcion: a.descripcion, cantidad, precioUnitario: precio,
      subtotal, esNuevo, costoUnitario: esNuevo ? a.precioCosto : (vd ? vd.costoUnitario : null), reponeStock: false };
    const etiqueta = '#' + numeroPrevio + (cliente ? ' - ' + cliente.nombre : '');
    if (esNuevo) { nuevo += subtotal; movs.push([a, -cantidad, 'Cambio ' + etiqueta]); }
    else {
      devuelto += subtotal;
      d.reponeStock = it.reponeStock === null || it.reponeStock === undefined || it.reponeStock === true;
      if (d.reponeStock) movs.push([a, cantidad, 'Devolución ' + etiqueta]);
    }
    dev.detalles.push(d);
  }
  dev.montoDevuelto = r2(devuelto); dev.montoNuevo = r2(nuevo); dev.diferencia = r2(dev.montoNuevo - dev.montoDevuelto);
  let aVale = 0, conVale = false;
  if (tipo === 'DEVOLUCION') {
    if (dev.montoNuevo !== 0) throw err400('Una devolución no lleva artículos nuevos. Para eso está "Cambio".');
    let reintegro = r2(req.montoReintegro); aVale = r2(req.montoVale);
    if (reintegro < 0 || aVale < 0) throw err400('Los montos no pueden ser negativos.');
    const desvio = Math.abs(r2(reintegro + aVale - dev.montoDevuelto));
    if (desvio > 0.02) throw err400('El reintegro más el vale tienen que sumar ' + plano2(dev.montoDevuelto) + ' (lo devuelto). Suman ' + plano2(reintegro + aVale) + '.');
    if (desvio !== 0) { if (reintegro >= dev.montoDevuelto) { reintegro = dev.montoDevuelto; aVale = 0; } else aVale = r2(dev.montoDevuelto - reintegro); }
    if (reintegro > 0 && !(dev.motivo && MOTIVOS_FALLA.includes(dev.motivo.trim().toLowerCase())))
      throw err400('Con ese motivo solo se puede generar vale, no reintegro en plata.');
    if (reintegro > 0) {
      const enPlata = sumar(vo.pagos.filter(p => p.medio !== 'VALE'), p => p.monto);
      const ya = sumar(D.devoluciones.filter(d => d.ventaOrigenId === vo.id), d => d.montoReintegrado);
      const maximo = Math.max(0, r2(enPlata - ya));
      if (reintegro > maximo) {
        const cv = sumar(vo.pagos.filter(p => p.medio === 'VALE'), p => p.monto);
        throw err400('La venta #' + vo.numero + ' se pagó $' + plano2(cv) + ' con vale: esa parte vuelve al vale, no en plata. '
          + (maximo > 0 ? 'En plata se pueden devolver como máximo $' + plano2(maximo) + '.' : 'Elegí devolverlo todo como vale.'));
      }
    }
    dev.montoReintegrado = reintegro; dev.montoVale = aVale;
    if (reintegro > 0) dev.medioReintegro = medioPagoDe(req.medioReintegro, 'el reintegro');
    if (aVale > 0) {
      if (!cliente) {
        const pv = vo.pagos.find(p => p.medio === 'VALE' && p.valeNumero != null);
        const v = pv ? valePorNumero(pv.valeNumero) : null;
        cliente = v && v.clienteId ? porId('clientes', v.clienteId) : null;
        if (cliente) dev.clienteId = cliente.id;
      }
      if (!cliente) throw err400('Para generar un vale hace falta elegir un cliente: así queda guardado a nombre de quien lo puede usar.');
      conVale = true;
    }
  } else {
    if (dev.montoNuevo === 0) throw err400('Un cambio tiene que tener al menos un artículo nuevo.');
    if (dev.diferencia > 0) { dev.montoVale = 0; dev.montoCobradoDiferencia = dev.diferencia; dev.medioCobroDiferencia = medioPagoDe(req.medioCobroDiferencia, 'la diferencia a cobrar'); }
    else if (dev.diferencia < 0) {
      if (!cliente) throw err400('Para generar un vale hace falta elegir un cliente: así queda guardado a nombre de quien lo puede usar.');
      aVale = -dev.diferencia; dev.montoVale = aVale; conVale = true;
    } else dev.montoVale = 0;
  }
  // v5.14.4: si sale efectivo del cajón, avisar antes si no alcanza (como el retiro).
  let salidaEfectivo = 0;
  if (dev.montoReintegrado > 0 && dev.medioReintegro === 'EFECTIVO') salidaEfectivo = dev.montoReintegrado;
  if (dev.montoCobradoDiferencia > 0 && dev.medioCobroDiferencia === 'EFECTIVO') salidaEfectivo = r2(salidaEfectivo - dev.montoCobradoDiferencia);
  verificarCajon(turno, salidaEfectivo, req.confirmarSaldoNegativo, 'La devolución en efectivo');
  dev.numero = contador('devolucion');
  dev.id = nuevoId('devolucion');
  D.devoluciones.push(dev);
  const vale = conVale ? generarOAcumularVale(cliente, aVale, dev) : null;
  movs.forEach(([a, cant, motivo]) => stockMovimiento(a, 'DEVOLUCION', cant, motivo));
  if (dev.montoReintegrado > 0 && dev.medioReintegro === 'EFECTIVO') cajaMovimiento(turno, 'DEVOLUCION', conceptoCaja(dev, cliente), -dev.montoReintegrado, null);
  if (dev.montoCobradoDiferencia > 0 && dev.medioCobroDiferencia === 'EFECTIVO') cajaMovimiento(turno, 'VENTA', conceptoCaja(dev, cliente), dev.montoCobradoDiferencia, null);
  const resp = responsableActual();
  if (dev.montoReintegrado > 0) finRegistrar('DEVOLUCION', medioFinDe(dev.medioReintegro), -dev.montoReintegrado, 'Devolución #' + dev.numero, resp);
  if (dev.montoCobradoDiferencia > 0) finRegistrar('CAMBIO', medioFinDe(dev.medioCobroDiferencia), dev.montoCobradoDiferencia, 'Cambio #' + dev.numero + ' - diferencia', resp);
  const r = devolucionDTO(dev);
  if (vale) r.valeNumero = vale.numero;
  return r;
}
ruta('POST', '/devoluciones', (m, q, b) => registrarDevolucion(b || {}));
/* =====================================================================
 * Reportes (ReporteService, ReporteController)
 * ===================================================================== */
const ventasEntre = (d, h) => D.ventas.filter(v => v.fechaHora >= d && v.fechaHora <= h);
function rankingNeto(d, h) {
  const filas = new Map();
  ventasEntre(d, h).filter(v => v.estado === 'COBRADA').forEach(v => v.detalles.forEach(x => {
    if (x.articuloId == null) return;
    let f = filas.get(x.articuloId);
    if (!f) { f = [x.articuloId, x.descripcion, 0, 0, new Set(), 0, 0]; filas.set(x.articuloId, f); }
    if (x.descripcion > f[1]) f[1] = x.descripcion;
    f[2] += x.cantidad; f[3] += x.subtotal; f[4].add(v.id);
    if (x.costoUnitario != null) f[5] += x.cantidad * x.costoUnitario; else f[6] += x.cantidad;
    if (v.descuento > 0) f[3] -= x.subtotal - valorUnitarioNeto(x, v) * x.cantidad;
  }));
  filas.forEach(f => { f[4] = f[4].size; });
  const dev = new Map();
  D.devoluciones.filter(x => x.fechaHora >= d && x.fechaHora <= h).forEach(x => x.detalles.forEach(y => {
    if (y.articuloId == null) return;
    const k = y.articuloId + '|' + (y.esNuevo === true);
    let g = dev.get(k);
    if (!g) { g = { id: y.articuloId, desc: y.descripcion, nuevo: y.esNuevo === true, c: 0, s: 0, k: 0, sc: 0 }; dev.set(k, g); }
    g.c += y.cantidad; g.s += y.subtotal;
    if (y.costoUnitario != null) g.k += y.cantidad * y.costoUnitario; else g.sc += y.cantidad;
  }));
  dev.forEach(g => {
    let f = filas.get(g.id);
    if (!f) { f = [g.id, g.desc, 0, 0, 0, 0, 0]; filas.set(g.id, f); }
    const s = g.nuevo ? 1 : -1;
    f[2] += s * g.c; f[3] += s * g.s; f[5] += s * g.k;
    f[6] = Math.max(0, f[6] + s * g.sc);
  });
  return [...filas.values()].filter(f => f[2] > 0);
}
function ranking(desde, hasta, limite, orden) {
  const criterio = enBlanco(orden) ? 'UNIDADES' : orden.trim().toUpperCase();
  if (!['FACTURADO', 'UNIDADES', 'GANANCIA'].includes(criterio)) throw err400('El orden tiene que ser FACTURADO, UNIDADES o GANANCIA.');
  const filas = rankingNeto(inicioDia(desde), finDia(hasta));
  const total = sumar(filas, f => f[3]);
  const armadas = filas.map(f => ({ articuloId: f[0], descripcion: f[1], unidades: r3(f[2]), facturado: r2(f[3]), apariciones: f[4],
    participacion: total === 0 ? 0 : redondearA(f[3] * 100 / total, 1), ganancia: f[6] > 0 ? null : r2(f[3] - f[5]), unidadesSinCosto: r3(f[6]) }));
  const clave = criterio === 'FACTURADO' ? 'facturado' : criterio === 'GANANCIA' ? 'ganancia' : 'unidades';
  armadas.sort((a, b) => (b[clave] === null ? -Infinity : b[clave]) - (a[clave] === null ? -Infinity : a[clave]));
  const tope = limite <= 0 ? armadas.length : Math.min(limite, armadas.length);
  return { desde, hasta, totalFacturado: r2(total), orden: criterio, filas: armadas.slice(0, tope) };
}
function validarRango(desde, hasta) {
  if (desde && hasta && hasta < desde) throw err400('La fecha "Hasta" (' + fmtDDMMAAAA(hasta) + ') no puede ser anterior a "Desde" (' + fmtDDMMAAAA(desde) + ').');
}
ruta('GET', '/reportes/ranking', (m, q) => { validarRango(q.desde, q.hasta); return ranking(q.desde, q.hasta, q.limite == null ? 20 : Number(q.limite), q.orden); });
function valorizado() {
  const grupos = new Map();
  D.articulos.filter(a => a.activo === true && a.controlaStock === true).forEach(a => {
    const r = a.rubroId ? porId('rubros', a.rubroId) : null;
    const k = r ? r.nombre : 'Sin rubro';
    const g = grupos.get(k) || { rubro: k, articulos: 0, u: 0, c: 0, v: 0 };
    const st = Math.max(0, a.stock);
    g.articulos++; g.u += st; g.c += st * num(a.precioCosto); g.v += st * num(a.precioVenta);
    grupos.set(k, g);
  });
  const r = { totalCosto: 0, totalVenta: 0, totalMargen: 0, filas: [] };
  [...grupos.values()].sort((a, b) => b.c - a.c).forEach(g => {
    const f = { rubro: g.rubro, articulos: g.articulos, unidades: r3(g.u), costo: r2(g.c), venta: r2(g.v), margen: r2(g.v - g.c) };
    r.filas.push(f); r.totalCosto += f.costo; r.totalVenta += f.venta;
  });
  r.totalCosto = r2(r.totalCosto); r.totalVenta = r2(r.totalVenta); r.totalMargen = r2(r.totalVenta - r.totalCosto);
  return r;
}
ruta('GET', '/reportes/valorizado', valorizado);
function reposicion() {
  const r = { cantidad: 0, enNegativo: 0, costoTotal: 0, filas: [] };
  let costo = 0;
  bajoStock().forEach(a => {
    const rb = a.rubroId ? porId('rubros', a.rubroId) : null, mb = a.marcaId ? porId('marcas', a.marcaId) : null;
    const neg = a.stock < 0;
    if (neg) r.enNegativo++;
    let falta = a.stockMinimo - a.stock; if (falta <= 0) falta = 1;
    const f = { articuloId: a.id, descripcion: a.descripcion, rubro: rb ? rb.nombre : 'Sin rubro', marca: mb ? mb.nombre : 'Sin marca', stock: a.stock,
      stockMinimo: a.stockMinimo, aReponer: r3(falta), precioCosto: a.precioCosto, costoReposicion: r2(falta * a.precioCosto),
      unidadAbreviatura: abrevUnidad(a.unidadMedida), enNegativo: neg };
    costo += f.costoReposicion;
    r.filas.push(f);
  });
  r.cantidad = r.filas.length; r.costoTotal = r2(costo);
  return r;
}
ruta('GET', '/reportes/reposicion', reposicion);
function reporteVentas(desde, hasta, detalle) {
  const d = inicioDia(desde), h = finDia(hasta);
  const todas = ventasEntre(d, h), cobradas = todas.filter(v => v.estado === 'COBRADA');
  const r = { desde, hasta, cantidadVentas: cobradas.length, cantidadAnuladas: todas.length - cobradas.length, total: r2(sumar(cobradas, v => v.total)),
    ticketPromedio: 0, totalEfectivo: 0, totalTarjeta: 0, totalTransferencia: 0, totalVale: 0, totalDevuelto: 0, totalNuevoEnCambios: 0, totalNeto: 0, porDia: [], ventas: [] };
  const devs = D.devoluciones.filter(x => x.fechaHora >= d && x.fechaHora <= h);
  r.totalDevuelto = r2(sumar(devs, x => x.montoDevuelto)); r.totalNuevoEnCambios = r2(sumar(devs, x => x.montoNuevo));
  r.totalNeto = r2(r.total - r.totalDevuelto + r.totalNuevoEnCambios);
  // v5.14.4: el ticket promedio cuenta solo las ventas con importe (un regalo en $0 no lo baja).
  const conImporte = cobradas.filter(v => v.total > 0).length;
  if (conImporte > 0) r.ticketPromedio = r2(r.total / conImporte);
  const pm = {};
  cobradas.forEach(v => v.pagos.forEach(p => { pm[p.medio] = (pm[p.medio] || 0) + p.monto; }));
  r.totalEfectivo = r2(pm.EFECTIVO || 0); r.totalTarjeta = r2(pm.TARJETA || 0); r.totalTransferencia = r2(pm.TRANSFERENCIA || 0); r.totalVale = r2(pm.VALE || 0);
  const dias = new Map();
  cobradas.forEach(v => { const k = v.fechaHora.slice(0, 10); const x = dias.get(k) || { dia: k, ventas: 0, total: 0 }; x.ventas++; x.total += v.total; dias.set(k, x); });
  r.porDia = [...dias.values()].sort((a, b) => b.dia.localeCompare(a.dia)).map(x => ({ dia: x.dia, ventas: x.ventas, total: r2(x.total) }));
  if (detalle) r.ventas = ventasOrdenadas(todas).map(ventaDTO);
  return r;
}
ruta('GET', '/reportes/ventas', (m, q) => { validarRango(q.desde, q.hasta); return reporteVentas(q.desde, q.hasta, q.detalle !== 'false'); });
ruta('GET', '/reportes/turnos/{id}', m => {
  const t = porId('turnos', m[1]);
  if (!t) throw err404('No existe el turno ' + m[1]);
  const vs = D.ventas.filter(v => v.turnoId === t.id), cob = vs.filter(v => v.estado === 'COBRADA');
  const pm = {};
  cob.forEach(v => v.pagos.forEach(p => { pm[p.medio] = (pm[p.medio] || 0) + p.monto; }));
  return { turno: turnoDTO(t), cantidadVentas: cob.length, cantidadAnuladas: vs.length - cob.length, totalVendido: r2(sumar(cob, v => v.total)),
    totalEfectivo: r2(pm.EFECTIVO || 0), totalTarjeta: r2(pm.TARJETA || 0), totalTransferencia: r2(pm.TRANSFERENCIA || 0),
    movimientos: movsDeTurno(t.id).map(movCajaDTO), ventas: ventasOrdenadas(vs).map(ventaDTO) };
});
ruta('GET', '/reportes/libro-iva', () => { throw err400('Esta versión del sistema no emite facturas.'); });
ruta('GET', '/reportes/operativo', (m, q) => {
  let desde = String(q.desde), hasta = String(q.hasta);
  if (desde.length === 16) desde += ':00';
  if (hasta.length === 16) hasta += ':59.999';
  if (hasta < desde) throw err400('La fecha "Hasta" no puede ser anterior a "Desde".');
  const limite = q.limite == null ? 15 : Number(q.limite);
  const filas = rankingNeto(desde, hasta).sort((a, b) => b[2] - a[2]);
  const tope = limite <= 0 ? filas.length : Math.min(limite, filas.length);
  const cob = ventasEntre(desde, hasta).filter(v => v.estado === 'COBRADA');
  const porVend = new Map();
  cob.forEach(v => {
    const t = porId('turnos', v.turnoId), u = t && t.usuarioId ? porId('usuarios', t.usuarioId) : null;
    const id = v.vendedorId != null ? v.vendedorId : (u ? u.id : null);
    const nombre = v.vendedorId != null && !enBlanco(v.vendedor) ? v.vendedor : (u ? u.nombre : (t && t.responsable ? t.responsable : 'Sin usuario'));
    const k = id != null ? 'id:' + id : 'texto:' + nombre;
    const f = porVend.get(k) || { usuarioId: id, nombre, cantidadVentas: 0, totalVendido: 0 };
    f.cantidadVentas++; f.totalVendido = r2(f.totalVendido + v.total);
    porVend.set(k, f);
  });
  const porTurno = new Map();
  cob.forEach(v => {
    const t = porId('turnos', v.turnoId);
    const f = porTurno.get(t.id) || { turnoId: t.id, caja: t.caja, responsable: t.responsable || 'Sin usuario', fechaApertura: t.fechaApertura, cantidadVentas: 0, totalVendido: 0 };
    f.cantidadVentas++; f.totalVendido = r2(f.totalVendido + v.total);
    porTurno.set(t.id, f);
  });
  const porHora = new Map();
  cob.forEach(v => {
    const hh = Number(v.fechaHora.slice(11, 13));
    const f = porHora.get(hh) || { hora: hh, cantidadVentas: 0, totalVendido: 0 };
    f.cantidadVentas++; f.totalVendido = r2(f.totalVendido + v.total);
    porHora.set(hh, f);
  });
  return { desde, hasta,
    masVendidos: filas.slice(0, tope).map(f => ({ articuloId: f[0], descripcion: f[1], unidades: r3(f[2]), facturado: r2(f[3]), apariciones: f[4],
      participacion: null, ganancia: null, unidadesSinCosto: 0 })),
    porVendedor: [...porVend.values()].sort((a, b) => b.totalVendido - a.totalVendido),
    porTurno: [...porTurno.values()].sort((a, b) => b.fechaApertura.localeCompare(a.fechaApertura)),
    porHora: [...porHora.values()].sort((a, b) => a.hora - b.hora) };
});

/* ---------- Exportación a CSV (el archivo se arma en el navegador) ---------- */
const csvNum = v => (v === null || v === undefined ? '0,00' : String(v).replace('.', ','));
function csvTexto(v) {
  if (v === null || v === undefined) return '';
  v = String(v);
  if (v && '=+-@\t\r'.includes(v[0])) v = "'" + v;
  const l = v.replace(/"/g, '""');
  return /[;"\n]/.test(l) ? '"' + l + '"' : l;
}
const csvFila = (...c) => c.map(x => x ?? '').join(';') + '\r\n';
const fmtDiaHora = s => fmtDDMMAAAA(s) + ' ' + s.slice(11, 16);
const CSV = (texto, nombre) => ({ __csv: true, texto: '﻿' + texto, nombre });
ruta('GET', '/reportes/ventas.csv', (m, q) => {
  validarRango(q.desde, q.hasta);
  let sb = csvFila('Numero', 'Fecha', 'Estado', 'Responsable', 'Cliente', 'Articulo', 'Cantidad', 'Precio unitario', 'Subtotal renglon', 'Descuento venta', 'Total venta', 'Medios de pago');
  reporteVentas(q.desde, q.hasta, true).ventas.forEach(v => {
    const medios = v.pagos.map(p => p.medioEtiqueta + ' ' + csvNum(p.monto)).join(' + ');
    v.detalles.forEach(d => { sb += csvFila(String(v.numero), fmtDiaHora(v.fechaHora), v.estado, csvTexto(v.responsable), csvTexto(v.clienteNombre),
      csvTexto(d.descripcion), csvNum(d.cantidad), csvNum(d.precioUnitario), csvNum(d.subtotal), csvNum(v.descuento), csvNum(v.total), medios); });
  });
  return CSV(sb, 'ventas_' + q.desde + '_a_' + q.hasta + '.csv');
});
ruta('GET', '/reportes/ranking.csv', (m, q) => {
  validarRango(q.desde, q.hasta);
  let sb = csvFila('Puesto', 'Articulo', 'Unidades', 'Vendido', 'Ganancia', 'Participacion %', 'Ventas');
  ranking(q.desde, q.hasta, 0, q.orden).filas.forEach((f, i) => { sb += csvFila(String(i + 1), csvTexto(f.descripcion), csvNum(f.unidades), csvNum(f.facturado),
    f.ganancia === null ? 'No disponible' : csvNum(f.ganancia), csvNum(f.participacion), String(f.apariciones)); });
  return CSV(sb, 'ranking_' + q.desde + '_a_' + q.hasta + '.csv');
});
ruta('GET', '/reportes/reposicion.csv', () => {
  let sb = csvFila('Articulo', 'Rubro', 'Marca', 'Stock', 'Minimo', 'A reponer', 'Costo unitario', 'Costo reposicion');
  reposicion().filas.forEach(f => { sb += csvFila(csvTexto(f.descripcion), csvTexto(f.rubro), csvTexto(f.marca), csvNum(f.stock), csvNum(f.stockMinimo),
    csvNum(f.aReponer), csvNum(f.precioCosto), csvNum(f.costoReposicion)); });
  return CSV(sb, 'reposicion_' + hoy() + '.csv');
});
/* =====================================================================
 * Atención de pedidos: permisos (FiltroSeguridad/Permisos) y ruteo
 * ===================================================================== */
const PUBLICAS = { '/sesion': 'GET', '/sesion/login': 'POST', '/sesion/logout': 'POST', '/publico/estado': 'GET', '/licencia/estado': 'GET',
  '/licencia/activar': 'POST', '/configuracion/primer-uso': 'POST', '/configuracion/verificar-codigo': 'POST' };
const coincide = (r, base) => r === base || r.startsWith(base + '/');
function soloAdmin(metodo, r) {
  const lectura = metodo === 'GET';
  if (coincide(r, '/usuarios')) return !lectura;
  if (coincide(r, '/arca/credenciales') || coincide(r, '/arca/pedido-certificado') || coincide(r, '/arca/produccion') || coincide(r, '/arca/probar')) return true;
  if (coincide(r, '/backups')) return true;
  if (coincide(r, '/configuracion')) return !lectura;
  if (coincide(r, '/finanzas')) return true;
  if (coincide(r, '/stock/precios')) return true; // v5.14.4: precios masivos, solo administrador
  if (coincide(r, '/gastos')) return !lectura;
  if (r.startsWith('/vales/') && r.endsWith('/liquidar')) return true;
  if (coincide(r, '/reportes')) return !r.startsWith('/reportes/turnos/');
  return false;
}
const SOLO_SISTEMA_REAL = ['/backups', '/arca'];

function despachar(metodo, r, query, body) {
  for (const x of RUTAS) {
    if (x.metodo !== metodo) continue;
    const mm = x.re.exec(r);
    if (mm) return x.fn(mm, query, body);
  }
  if (SOLO_SISTEMA_REAL.some(b => coincide(r, b))) throw err400(NO_DEMO);
  throw new ErrorApi(405, 'Ese metodo no esta permitido en esta direccion.');
}
function atender(metodo, r, query, body, caja) {
  cargar();
  const id = sesionTab.get('mostrador-demo-usuario');
  USUARIO = id ? (D.usuarios.find(u => u.id === Number(id) && u.activo === true) || null) : null;
  CAJA = caja;
  if (!(PUBLICAS[r] === metodo)) {
    if (!USUARIO) { const e = new ErrorApi(401, 'Tenés que iniciar sesión.'); e.filtro = true; throw e; }
    if (soloAdmin(metodo, r) && !esAdmin()) { const e = err403('Esta acción es solo para el administrador.'); e.filtro = true; throw e; }
  }
  if (metodo === 'GET') return despachar(metodo, r, query, body);
  const antes = JSON.stringify(D);
  try {
    const out = despachar(metodo, r, query, body);
    guardar();
    return out;
  } catch (e) {
    D = JSON.parse(antes); // como una transacción: si algo falla no queda nada a medias
    throw e;
  }
}
/* Para los datos de ejemplo: ejecuta como si lo hiciera un usuario, en una fecha dada. */
function interno(usuario, caja, cuando, metodo, r, body, query) {
  USUARIO = usuario; CAJA = caja; RELOJ = cuando;
  try { return despachar(metodo, r, query || {}, body); } finally { RELOJ = null; }
}
function aRespuesta(out) {
  if (out && out.__resp) return { status: out.status, body: out.body };
  if (out && out.__csv) return { status: 200, body: out.texto, csv: out.nombre };
  return { status: 200, body: out };
}
function procesar(metodo, url, cuerpo, caja) {
  const u = new URL(url, 'http://demo/');
  const i = u.pathname.indexOf('/api/');
  const r = u.pathname.slice(i + 4).replace(/\/$/, '');
  try {
    return aRespuesta(atender(metodo, decodeURI(r), Object.fromEntries(u.searchParams), cuerpo, caja));
  } catch (e) {
    if (!(e instanceof ErrorApi)) { if (GLOBAL.console) console.error('[demo]', e); e = new ErrorApi(500, 'Error interno de la demo.'); }
    return { status: e.status, body: e.filtro ? { status: e.status, message: e.message } : { message: e.message } };
  }
}

/* =====================================================================
 * Datos de ejemplo: un comercio con una semana de movimiento
 * ===================================================================== */
function sembrar() {
  D = { version: VERSION_DATOS, sembradoEl: hoy(), seq: {}, contadores: {}, usuarios: [], rubros: [], marcas: [], proveedores: [], clientes: [], articulos: [],
    turnos: [], movCaja: [], ventas: [], vales: [], movFin: [], movStock: [], ingresos: [], pagosCompra: [], edicionesIngreso: [], gastos: [], devoluciones: [],
    config: { nombreComercio: 'Perfumería Anahí', cuit: null, condicionIva: 'MONOTRIBUTO', puntoVenta: 1, direccion: 'Urquiza 456, San José', telefono: '3447 123456',
      colorAcento: '#C9184A', tema: 'claro', colorFondo: null, colorTarjeta: null, colorTexto: null, logoBase64: null, fondoLoginBase64: null, fondoSistemaBase64: null } };
  const U = (nombreUsuario, nombre, rol) => { const u = { id: nuevoId('usuario'), codigo: D.usuarios.length, nombreUsuario, nombre, rol, activo: true }; D.usuarios.push(u); return u; };
  const laura = U('admin', 'Laura', 'ADMIN');
  if (GLOBAL.__SIN_DATOS__) return D;
  const martin = U('cajero', 'Martín', 'CAJERO'), carla = U('carla', 'Carla', 'CAJERO');
  const rubros = {}, marcas = {};
  [['Maquillaje', 90], ['Cuidado facial', 80], ['Cuidado capilar', 70], ['Uñas', 100], ['Fragancias', 85], ['Corporal', 75], ['Servicios', 0]].forEach(([n, mg]) => {
    rubros[n] = { id: nuevoId('rubro'), nombre: n, activo: true, margenSugerido: mg, alicuotaIvaSugerida: null }; D.rubros.push(rubros[n]);
  });
  ['Maybelline', "L'Oréal", 'Revlon', 'Vogue', 'Nivea', 'Dove', 'Sedal', 'Pantene', 'Natura', 'Avon', 'Cetaphil', 'La Roche-Posay'].forEach(n => {
    marcas[n] = { id: nuevoId('marca'), nombre: n, activo: true }; D.marcas.push(marcas[n]);
  });
  const P = (nombre, extra) => { const p = { id: nuevoId('proveedor'), nombre, cuit: null, telefono: null, email: null, contacto: null, observaciones: null, activo: true, ...extra }; D.proveedores.push(p); return p; };
  const provBelleza = P('Distribuidora Belleza Sur', { telefono: '0343 4221100', contacto: 'Romina' });
  const provFragancias = P('Fragancias del Litoral', { telefono: '0343 4559020', contacto: 'Gustavo' });
  const C = (nombre, telefono) => { const c = { id: nuevoId('cliente'), nombre, telefono, direccion: null, email: null, cuit: null, condicionIva: null, activo: true }; D.clientes.push(c); return c; };
  const maria = C('María González', '3447 556677'); C('Lucía Fernández', '3447 112233'); C('Ana Rodríguez', '3447 998877');
  const A = (cod, desc, rub, mar, costo, venta, stock, min, extra) => {
    const a = { id: nuevoId('articulo'), codigoBarras: cod, descripcion: desc, rubroId: rubros[rub].id, marcaId: mar ? marcas[mar].id : null, precioCosto: costo,
      precioVenta: venta, stock: 0, stockMinimo: min, unidadMedida: 'UNIDAD', controlaStock: true, activo: true, promoCantidadMinima: null, promoPrecioUnidad: null,
      promo2x1: false, alicuotaIva: null, fechaAlta: null, _inicial: stock, ...extra };
    D.articulos.push(a); return a;
  };
  const arts = [
    A('7795001234561', 'Máscara de pestañas Colossal negro', 'Maquillaje', 'Maybelline', 7800, 13900, 12, 4),
    A('7795001234578', 'Base líquida Fit Me 220 natural beige', 'Maquillaje', 'Maybelline', 11200, 19500, 8, 3),
    A('7795001234585', 'Labial mate Super Stay rojo', 'Maquillaje', 'Maybelline', 8400, 14900, 15, 5),
    A('7795001234592', 'Delineador líquido negro', 'Maquillaje', 'Vogue', 4300, 7900, 20, 6),
    A('7795001234608', 'Rubor compacto durazno', 'Maquillaje', 'Revlon', 9100, 16400, 6, 3),
    A('7795002234561', 'Crema hidratante facial 50 ml', 'Cuidado facial', 'Nivea', 9800, 17200, 10, 4),
    A('7795002234578', 'Limpiador facial suave 236 ml', 'Cuidado facial', 'Cetaphil', 18500, 31900, 7, 3),
    A('7795002234585', 'Protector solar facial FPS 50 - 50 ml', 'Cuidado facial', 'La Roche-Posay', 29400, 49900, 5, 2),
    A('7795002234592', 'Agua micelar 200 ml', 'Cuidado facial', "L'Oréal", 12600, 21800, 9, 4),
    A('7795003234561', 'Shampoo reparación total 400 ml', 'Cuidado capilar', 'Sedal', 5900, 10400, 18, 6, { promoCantidadMinima: 3, promoPrecioUnidad: 9200 }),
    A('7795003234578', 'Acondicionador hidratación 400 ml', 'Cuidado capilar', 'Pantene', 6400, 11200, 14, 6),
    A('7795003234585', 'Sérum capilar puntas 60 ml', 'Cuidado capilar', "L'Oréal", 10800, 18900, 4, 4),
    A('7795004234561', 'Esmalte Revlon Colorstay rojo carmín', 'Uñas', 'Revlon', 4900, 8900, 11, 4, { promo2x1: true }),
    A('7795004234578', 'Esmalte Revlon Colorstay rosa nude', 'Uñas', 'Revlon', 4900, 8900, 9, 4, { promo2x1: true }),
    A('7795004234585', 'Esmalte Revlon Colorstay negro', 'Uñas', 'Revlon', 4900, 8900, 3, 4, { promo2x1: true }),
    A('7795004234592', 'Quitaesmalte sin acetona 200 ml', 'Uñas', 'Vogue', 3200, 5900, 16, 5),
    A('7795005234561', 'Perfume Natura Essencial femenino 100 ml', 'Fragancias', 'Natura', 42000, 71500, 4, 2),
    A('7795005234578', 'Perfume Avon Far Away 50 ml', 'Fragancias', 'Avon', 24500, 41900, 6, 2),
    A('7795006234561', 'Crema corporal humectante 400 ml', 'Corporal', 'Dove', 7300, 12800, 13, 5),
    A('7795006234578', 'Sales de baño a granel', 'Corporal', null, 3800, 6900, 4.75, 1, { unidadMedida: 'KG' }),
    A(null, 'Aplicación de uñas esculpidas', 'Servicios', null, 0, 32000, 0, 0, { controlaStock: false }),
    A(null, 'Maquillaje social', 'Servicios', null, 0, 28000, 0, 0, { controlaStock: false })
  ];
  const dia = (diasAtras, h, mi) => { const d = ahoraDate(); d.setDate(d.getDate() - diasAtras); d.setHours(h, mi, 0, 0); return d.getTime(); };
  let rnd = 11;
  const azar = n => { rnd = (rnd * 9301 + 49297) % 233280; return Math.floor(rnd / 233280 * n); };
  const conStock = arts.filter(a => a.controlaStock);
  // Compras: llega la mercadería hace 10 días (dos proveedores).
  const compra = (prov, lista, cuando, envio) => interno(laura, 1, cuando, 'POST', '/stock/ingresos', {
    proveedorId: prov.id, remito: '0001-' + pad(1000 + D.ingresos.length * 37, 8), costoEnvio: envio, repartirGastos: envio > 0, metodoProrrateo: 'POR_UNIDADES',
    items: lista.map(a => ({ articuloId: a.id, cantidad: a.unidadMedida === 'KG' ? a._inicial + 3 : Math.round(a._inicial * 1.2) + 1, costoUnitario: a.precioCosto, precioVentaManual: a.precioVenta })) }).body;
  interno(laura, 1, dia(11, 9, 0), 'POST', '/finanzas/ajustes', { medio: 'DIGITAL', monto: 2500000, motivo: 'Saldo inicial de la cuenta del banco' });
  interno(laura, 1, dia(11, 9, 1), 'POST', '/finanzas/ajustes', { medio: 'EFECTIVO', monto: 150000, motivo: 'Saldo inicial de la caja fuerte' });
  const c1 = compra(provBelleza, conStock.filter(a => !['Fragancias'].includes(porId('rubros', a.rubroId).nombre)), dia(10, 10, 30), 0);
  const c2 = compra(provFragancias, conStock.filter(a => porId('rubros', a.rubroId).nombre === 'Fragancias'), dia(10, 11, 15), 4500);
  interno(laura, 1, dia(9, 18, 0), 'POST', '/stock/ingresos/' + c1.id + '/pagos', { monto: c1.total, medio: 'DIGITAL', confirmarSaldoNegativo: true, observaciones: 'Transferencia' });
  interno(laura, 1, dia(9, 18, 5), 'POST', '/stock/ingresos/' + c2.id + '/pagos', { monto: 100000, medio: 'DIGITAL', confirmarSaldoNegativo: true });
  conStock.forEach(a => { delete a._inicial; }); arts.forEach(a => { delete a._inicial; });

  const medios = ['EFECTIVO', 'EFECTIVO', 'TARJETA', 'TRANSFERENCIA'];
  const vender = (u, cuando, items, medio, extra) => {
    const art = items.map(([a, c]) => ({ articuloId: a.id, cantidad: c }));
    const total = r2(sumar(items, ([a, c]) => totalParaCantidad(a, c)) - ((extra && extra.descuento) || 0));
    const out = interno(u, 1, cuando, 'POST', '/ventas', { items: art, pagos: [{ medio, monto: total }], recibido: medio === 'EFECTIVO' ? Math.ceil(total / 1000) * 1000 : 0, ...(extra || {}) });
    return out.body;
  };
  const turnoDia = (diasAtras, u, cerrar, nVentas) => {
    interno(u, 1, dia(diasAtras, 9, 0), 'POST', '/caja/turno/abrir', { montoInicial: 20000 });
    const hechas = [];
    for (let i = 0; i < nVentas; i++) {
      const cuando = dia(diasAtras, 9, 30) + i * (38 + azar(25)) * 60000;
      if (cuando > ahoraDate().getTime() - 60000) break;
      const items = [];
      const n = 1 + azar(3);
      for (let k = 0; k < n; k++) {
        const a = arts[azar(arts.length)];
        const cant = a.unidadMedida === 'KG' ? 0.5 : (a.promo2x1 && azar(2) ? 2 : 1);
        if (a.controlaStock && a.stock - cant < 0) continue;
        if (items.some(([x]) => x.id === a.id)) continue;
        items.push([a, cant]);
      }
      if (!items.length) continue;
      hechas.push(vender(u, cuando, items, medios[azar(4)]));
    }
    if (cerrar) {
      const t = turnoAbierto(1);
      interno(u, 1, dia(diasAtras, 19, 30), 'POST', '/caja/turno/cerrar', { montoDeclarado: r2(saldoDelTurno(t.id) + [0, 0, -500, 0, 300][azar(5)]), observaciones: null });
    }
    return hechas;
  };
  for (let d = 7; d >= 1; d--) {
    if (aDate(fechaDe(new Date(dia(d, 12, 0)))).getDay() === 0) continue; // domingo cerrado
    const v = turnoDia(d, d % 2 ? martin : carla, true, 7 + azar(5));
    if (d === 5 && v.length) {
      // María devuelve una compra: queda un vale a su nombre.
      interno(laura, 1, dia(d, 19, 40), 'POST', '/caja/turno/abrir', { montoInicial: 0 });
      const venta = v[0], det = venta.detalles[0];
      interno(laura, 1, dia(d, 19, 45), 'POST', '/devoluciones', { tipo: 'DEVOLUCION', ventaOrigenId: venta.id, clienteId: maria.id, motivo: 'No le gustó el tono',
        items: [{ articuloId: det.articuloId, ventaDetalleId: det.id, cantidad: det.cantidad, reponeStock: true }], montoReintegro: 0, montoVale: det.subtotal });
      const t = turnoAbierto(1);
      interno(laura, 1, dia(d, 19, 50), 'POST', '/caja/turno/cerrar', { montoDeclarado: r2(saldoDelTurno(t.id)) });
    }
  }
  interno(laura, 1, dia(2, 12, 10), 'POST', '/stock/salidas', { motivo: 'TESTER', detalle: 'Probador para el mostrador', items: [{ articuloId: arts[2].id, cantidad: 1 }] });
  interno(laura, 1, dia(2, 13, 0), 'POST', '/gastos', { concepto: 'Bolsas y papel de regalo', categoria: 'Insumos', monto: 18500, medio: 'DIGITAL', confirmarSaldoNegativo: true });
  interno(laura, 1, dia(6, 10, 0), 'POST', '/gastos', { concepto: 'Alquiler del local', categoria: 'Alquiler', monto: 350000, medio: 'DIGITAL', confirmarSaldoNegativo: true });
  // Hoy: la caja 1 está abierta con algunas ventas.
  const h = ahoraDate().getHours();
  const desdeHoy = Math.max(0, Math.min(h - 1, 9));
  interno(martin, 1, dia(0, desdeHoy, 0), 'POST', '/caja/turno/abrir', { montoInicial: 20000 });
  const t0 = dia(0, desdeHoy, 20);
  [[[arts[0], 1], [arts[3], 1]], [[arts[12], 2]], [[arts[9], 3]], [[arts[17], 1]]].forEach((items, i) => {
    const cuando = t0 + i * 25 * 60000;
    if (cuando < ahoraDate().getTime() - 60000 && items.every(([a, c]) => a.stock >= c)) vender(martin, cuando, items, medios[i % 4]);
  });
  USUARIO = null; CAJA = 1;
  return D;
}
/* =====================================================================
 * En el navegador: las llamadas a /api las atiende la demo
 * ===================================================================== */
if (typeof window !== 'undefined' && window.fetch) {
  // Cada pestaña nueva empieza en el ingreso (así se puede probar con otro usuario).
  const fetchOriginal = window.fetch.bind(window);
  window.fetch = async function (entrada, opciones = {}) {
    const url = new URL(typeof entrada === 'string' ? entrada : entrada.url, location.href);
    if (url.origin !== location.origin || url.pathname.indexOf('/api/') < 0) return fetchOriginal(entrada, opciones);
    const metodo = (opciones.method || 'GET').toUpperCase();
    const h = new Headers(opciones.headers || {});
    let cuerpo = opciones.body;
    if (typeof cuerpo === 'string') { try { cuerpo = JSON.parse(cuerpo); } catch (e) { cuerpo = null; } }
    else if (cuerpo && typeof FormData !== 'undefined' && cuerpo instanceof FormData) cuerpo = null;
    await new Promise(r => setTimeout(r, 30 + Math.random() * 70));
    const caja = Number(h.get('X-Caja') || 1) || 1;
    const out = procesar(metodo, url.pathname + url.search, cuerpo, caja);
    if (out.csv) return new Response(out.body, { status: 200, headers: { 'Content-Type': 'text/csv; charset=UTF-8', 'Content-Disposition': 'attachment; filename="' + out.csv + '"' } });
    if (out.body === null || out.body === undefined) return new Response(null, { status: out.status });
    return new Response(JSON.stringify(out.body), { status: out.status, headers: { 'Content-Type': 'application/json' } });
  };
  window.MostradorDemo = {
    reiniciar() { almacen.del(CLAVE); sesionTab.del('mostrador-demo-usuario'); location.reload(); },
    async descargarCsv(ruta) {
      const r = await window.fetch(ruta);
      const nombre = (/filename="([^"]+)"/.exec(r.headers.get('Content-Disposition') || '') || [])[1] || 'reporte.csv';
      const blob = await r.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = nombre;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
  };
} else if (typeof module !== 'undefined') {
  module.exports = { procesar, cargar: () => cargar(), datos: () => D, fijarReloj: t => { RELOJ = t; }, sesion: sesionTab, reiniciar: () => { D = null; almacen.del(CLAVE); } };
}
})();
