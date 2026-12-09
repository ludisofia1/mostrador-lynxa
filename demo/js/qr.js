/*
 * Generador de codigos QR, sin librerias y sin internet.
 *
 * Se usa para el QR que ARCA exige en las facturas electronicas. Hace lo
 * justo para eso: texto en modo "bytes" (UTF-8), correccion de errores
 * nivel L o M, versiones 1 a 40. Se verifico contra una libreria de
 * referencia (misma matriz, bit por bit) y leyendolo con un lector de QR.
 *
 * Uso:   const svg = qrSvg('https://...');   // devuelve un <svg> como texto
 */
(function (global) {
  'use strict';

  // Palabras de correccion por bloque y cantidad de bloques, por version
  // (indice 0 sin uso). Tablas del estandar ISO/IEC 18004.
  const ECC_POR_BLOQUE = {
    L: [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    M: [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28]
  };
  const BLOQUES = {
    L: [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
    M: [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49]
  };
  const BITS_FORMATO = { L: 1, M: 0 };

  function bit(x, i) {
    return ((x >>> i) & 1) !== 0;
  }

  function modulosBrutos(ver) {
    let r = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      const n = Math.floor(ver / 7) + 2;
      r -= (25 * n - 10) * n - 55;
      if (ver >= 7) r -= 36;
    }
    return r;
  }

  function palabrasDeDatos(ver, nivel) {
    return Math.floor(modulosBrutos(ver) / 8) - ECC_POR_BLOQUE[nivel][ver] * BLOQUES[nivel][ver];
  }

  /* ---------------- Reed-Solomon sobre GF(256) ---------------- */

  function mulGF(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11D);
      z ^= ((y >>> i) & 1) * x;
    }
    return z;
  }

  function divisorRS(grado) {
    const r = new Array(grado).fill(0);
    r[grado - 1] = 1;
    let raiz = 1;
    for (let i = 0; i < grado; i++) {
      for (let j = 0; j < r.length; j++) {
        r[j] = mulGF(r[j], raiz);
        if (j + 1 < r.length) r[j] ^= r[j + 1];
      }
      raiz = mulGF(raiz, 2);
    }
    return r;
  }

  function restoRS(datos, divisor) {
    const r = new Array(divisor.length).fill(0);
    for (const b of datos) {
      const factor = b ^ r.shift();
      r.push(0);
      divisor.forEach((coef, i) => { r[i] ^= mulGF(coef, factor); });
    }
    return r;
  }

  /* ---------------- Armado de la cadena de bits ---------------- */

  function aBytesUtf8(texto) {
    return Array.from(new TextEncoder().encode(texto));
  }

  function elegirVersion(bytes, nivel) {
    for (let ver = 1; ver <= 40; ver++) {
      const bitsLargo = ver <= 9 ? 8 : 16;
      const usados = 4 + bitsLargo + 8 * bytes.length;
      if (usados <= palabrasDeDatos(ver, nivel) * 8) return ver;
    }
    throw new Error('El texto es demasiado largo para un QR.');
  }

  function palabrasConDatos(bytes, ver, nivel) {
    const bits = [];
    const agregar = (valor, cantidad) => {
      for (let i = cantidad - 1; i >= 0; i--) bits.push((valor >>> i) & 1);
    };
    agregar(0x4, 4);                              // modo: bytes
    agregar(bytes.length, ver <= 9 ? 8 : 16);     // cantidad de caracteres
    bytes.forEach(b => agregar(b, 8));

    const capacidad = palabrasDeDatos(ver, nivel) * 8;
    agregar(0, Math.min(4, capacidad - bits.length));   // terminador
    agregar(0, (8 - (bits.length % 8)) % 8);            // alinear a byte
    for (let pad = 0xEC; bits.length < capacidad; pad ^= 0xEC ^ 0x11) agregar(pad, 8);

    const palabras = new Array(bits.length / 8).fill(0);
    bits.forEach((b, i) => { palabras[i >>> 3] |= b << (7 - (i & 7)); });
    return palabras;
  }

  function conCorreccion(datos, ver, nivel) {
    const nBloques = BLOQUES[nivel][ver];
    const largoEcc = ECC_POR_BLOQUE[nivel][ver];
    const brutas = Math.floor(modulosBrutos(ver) / 8);
    const nCortos = nBloques - (brutas % nBloques);
    const largoCorto = Math.floor(brutas / nBloques);

    const bloques = [];
    const divisor = divisorRS(largoEcc);
    for (let i = 0, k = 0; i < nBloques; i++) {
      const largo = largoCorto - largoEcc + (i < nCortos ? 0 : 1);
      const dat = datos.slice(k, k + largo);
      k += largo;
      const ecc = restoRS(dat, divisor);
      if (i < nCortos) dat.push(0);   // lugar vacio para alinear con los bloques largos
      bloques.push(dat.concat(ecc));
    }

    const resultado = [];
    for (let i = 0; i < bloques[0].length; i++) {
      bloques.forEach((b, j) => {
        if (i !== largoCorto - largoEcc || j >= nCortos) resultado.push(b[i]);
      });
    }
    return resultado;
  }

  /* ---------------- Dibujo de la matriz ---------------- */

  function crearMatriz(ver, nivel, palabras, mascaraFija) {
    const tam = ver * 4 + 17;
    const mod = Array.from({ length: tam }, () => new Array(tam).fill(false));
    const fun = Array.from({ length: tam }, () => new Array(tam).fill(false));

    const poner = (x, y, oscuro) => { mod[y][x] = oscuro; fun[y][x] = true; };

    function buscador(cx, cy) {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          const x = cx + dx, y = cy + dy;
          if (x >= 0 && x < tam && y >= 0 && y < tam) poner(x, y, dist !== 2 && dist !== 4);
        }
      }
    }

    function alineacion(cx, cy) {
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          poner(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    }

    function posicionesAlineacion() {
      if (ver === 1) return [];
      const n = Math.floor(ver / 7) + 2;
      const paso = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2;
      const r = [6];
      for (let pos = tam - 7; r.length < n; pos -= paso) r.splice(1, 0, pos);
      return r;
    }

    function formato(mascara) {
      const datos = (BITS_FORMATO[nivel] << 3) | mascara;
      let resto = datos;
      for (let i = 0; i < 10; i++) resto = (resto << 1) ^ ((resto >>> 9) * 0x537);
      const bits = ((datos << 10) | resto) ^ 0x5412;
      for (let i = 0; i <= 5; i++) poner(8, i, bit(bits, i));
      poner(8, 7, bit(bits, 6));
      poner(8, 8, bit(bits, 7));
      poner(7, 8, bit(bits, 8));
      for (let i = 9; i < 15; i++) poner(14 - i, 8, bit(bits, i));
      for (let i = 0; i < 8; i++) poner(tam - 1 - i, 8, bit(bits, i));
      for (let i = 8; i < 15; i++) poner(8, tam - 15 + i, bit(bits, i));
      poner(8, tam - 8, true);
    }

    function versionInfo() {
      if (ver < 7) return;
      let resto = ver;
      for (let i = 0; i < 12; i++) resto = (resto << 1) ^ ((resto >>> 11) * 0x1F25);
      const bits = (ver << 12) | resto;
      for (let i = 0; i < 18; i++) {
        const oscuro = bit(bits, i);
        const a = tam - 11 + (i % 3);
        const b = Math.floor(i / 3);
        poner(a, b, oscuro);
        poner(b, a, oscuro);
      }
    }

    // Patrones fijos
    for (let i = 0; i < tam; i++) {
      poner(6, i, i % 2 === 0);
      poner(i, 6, i % 2 === 0);
    }
    buscador(3, 3);
    buscador(tam - 4, 3);
    buscador(3, tam - 4);
    const alin = posicionesAlineacion();
    alin.forEach((cy, i) => {
      alin.forEach((cx, j) => {
        const esquina = (i === 0 && j === 0) || (i === 0 && j === alin.length - 1) || (i === alin.length - 1 && j === 0);
        if (!esquina) alineacion(cx, cy);
      });
    });
    formato(0);   // de prueba; se rehace con la mascara elegida
    versionInfo();

    // Datos, en zigzag
    let k = 0;
    for (let der = tam - 1; der >= 1; der -= 2) {
      if (der === 6) der = 5;
      for (let v = 0; v < tam; v++) {
        for (let j = 0; j < 2; j++) {
          const x = der - j;
          const arriba = ((der + 1) & 2) === 0;
          const y = arriba ? tam - 1 - v : v;
          if (!fun[y][x] && k < palabras.length * 8) {
            mod[y][x] = bit(palabras[k >>> 3], 7 - (k & 7));
            k++;
          }
        }
      }
    }

    function aplicarMascara(m) {
      for (let y = 0; y < tam; y++) {
        for (let x = 0; x < tam; x++) {
          let inv;
          switch (m) {
            case 0: inv = (x + y) % 2 === 0; break;
            case 1: inv = y % 2 === 0; break;
            case 2: inv = x % 3 === 0; break;
            case 3: inv = (x + y) % 3 === 0; break;
            case 4: inv = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
            case 5: inv = ((x * y) % 2) + ((x * y) % 3) === 0; break;
            case 6: inv = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
            default: inv = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
          }
          if (!fun[y][x] && inv) mod[y][x] = !mod[y][x];
        }
      }
    }

    function penalidad() {
      let p = 0;
      const lineas = [];
      for (let y = 0; y < tam; y++) lineas.push(mod[y]);
      for (let x = 0; x < tam; x++) lineas.push(mod.map(f => f[x]));
      for (const l of lineas) {
        let corrida = 1;
        for (let i = 1; i <= tam; i++) {
          if (i < tam && l[i] === l[i - 1]) {
            corrida++;
          } else {
            if (corrida >= 5) p += 3 + (corrida - 5);
            corrida = 1;
          }
        }
        // patron parecido a un buscador (1:1:3:1:1) con espacio claro
        for (let i = 0; i + 10 < tam + 1; i++) {
          const s = l.slice(i, i + 11).map(b => (b ? 1 : 0)).join('');
          if (s === '10111010000' || s === '00001011101') p += 40;
        }
      }
      for (let y = 0; y < tam - 1; y++) {
        for (let x = 0; x < tam - 1; x++) {
          const c = mod[y][x];
          if (c === mod[y][x + 1] && c === mod[y + 1][x] && c === mod[y + 1][x + 1]) p += 3;
        }
      }
      let oscuros = 0;
      mod.forEach(f => f.forEach(c => { if (c) oscuros++; }));
      const total = tam * tam;
      p += Math.floor(Math.abs(oscuros * 20 - total * 10) / total) * 10;
      return p;
    }

    let mejor = mascaraFija;
    if (mejor === undefined) {
      let menor = Infinity;
      for (let m = 0; m < 8; m++) {
        aplicarMascara(m);
        formato(m);
        const p = penalidad();
        if (p < menor) { menor = p; mejor = m; }
        aplicarMascara(m);   // deshacer
      }
    }
    aplicarMascara(mejor);
    formato(mejor);
    return { matriz: mod, tam, version: ver, mascara: mejor };
  }

  /**
   * Devuelve { matriz, tam, version, mascara } para un texto.
   * nivel: 'L' (por defecto, modulos mas grandes) o 'M'.
   */
  function qrMatriz(texto, nivel, mascaraFija) {
    nivel = nivel === 'M' ? 'M' : 'L';
    const bytes = aBytesUtf8(texto);
    const ver = elegirVersion(bytes, nivel);
    const palabras = conCorreccion(palabrasConDatos(bytes, ver, nivel), ver, nivel);
    return crearMatriz(ver, nivel, palabras, mascaraFija);
  }

  /** El QR como un <svg> (texto), con el margen blanco de 4 modulos que pide el estandar. */
  function qrSvg(texto, nivel) {
    const q = qrMatriz(texto, nivel);
    const borde = 4;
    const lado = q.tam + borde * 2;
    let trazo = '';
    for (let y = 0; y < q.tam; y++) {
      let x = 0;
      while (x < q.tam) {
        if (q.matriz[y][x]) {
          let fin = x;
          while (fin < q.tam && q.matriz[y][fin]) fin++;
          trazo += 'M' + (x + borde) + ' ' + (y + borde) + 'h' + (fin - x) + 'v1h-' + (fin - x) + 'z';
          x = fin;
        } else {
          x++;
        }
      }
    }
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + lado + ' ' + lado
      + '" shape-rendering="crispEdges" role="img" aria-label="Código QR de la factura">'
      + '<rect width="100%" height="100%" fill="#fff"/><path d="' + trazo + '" fill="#000"/></svg>';
  }

  global.qrMatriz = qrMatriz;
  global.qrSvg = qrSvg;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { qrMatriz, qrSvg };
  }
})(typeof window !== 'undefined' ? window : globalThis);
