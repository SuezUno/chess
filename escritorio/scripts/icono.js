// Genera el icono (peón blanco sobre cuadrado verde) en PNG e ICO, sin dependencias.
// Uso: node scripts/icono.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c; const tabla = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabla[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = tabla[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function png(lado, rgba) {
  const trozo = (tipo, datos) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(datos.length);
    const td = Buffer.concat([Buffer.from(tipo), datos]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(lado, 0); ihdr.writeUInt32BE(lado, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const filas = Buffer.alloc(lado * (lado * 4 + 1));
  for (let y = 0; y < lado; y++) {
    filas[y * (lado * 4 + 1)] = 0;
    rgba.copy(filas, y * (lado * 4 + 1) + 1, y * lado * 4, (y + 1) * lado * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    trozo('IHDR', ihdr), trozo('IDAT', zlib.deflateSync(filas)), trozo('IEND', Buffer.alloc(0)),
  ]);
}

// Cobertura (0..1) de cada forma en el punto (u,v) normalizado 0..1.
function dentroFondo(u, v) {
  const r = 0.18; const m = 0.03;
  const cx = Math.min(Math.max(u, m + r), 1 - m - r);
  const cy = Math.min(Math.max(v, m + r), 1 - m - r);
  return Math.hypot(u - cx, v - cy) <= r;
}
function dentroPeon(u, v) {
  if (Math.hypot(u - 0.5, v - 0.30) <= 0.115) return true; // cabeza
  if (v >= 0.42 && v <= 0.46 && Math.abs(u - 0.5) <= 0.14) return true; // collar
  if (v > 0.46 && v <= 0.70) { // cuerpo trapecio
    const t = (v - 0.46) / 0.24;
    if (Math.abs(u - 0.5) <= 0.075 + t * 0.12) return true;
  }
  if (v > 0.70 && v <= 0.80 && Math.abs(u - 0.5) <= 0.25) return true; // base
  return false;
}

function dibujar(lado) {
  const buf = Buffer.alloc(lado * lado * 4);
  const ss = 4; // supermuestreo
  for (let y = 0; y < lado; y++) {
    for (let x = 0; x < lado; x++) {
      let fondo = 0; let peon = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = (x + (sx + 0.5) / ss) / lado;
          const v = (y + (sy + 0.5) / ss) / lado;
          if (dentroFondo(u, v)) fondo++;
          if (dentroPeon(u, v)) peon++;
        }
      }
      fondo /= ss * ss; peon /= ss * ss;
      const i = (y * lado + x) * 4;
      const verde = [0x5d, 0x9b, 0x3a]; const blanco = [0xf8, 0xf8, 0xf4];
      for (let k = 0; k < 3; k++) buf[i + k] = Math.round(verde[k] * (1 - peon) + blanco[k] * peon);
      buf[i + 3] = Math.round(255 * fondo);
    }
  }
  return buf;
}

function ico(pngs) { // ICO con PNG dentro (válido desde Vista)
  const cab = Buffer.alloc(6); cab.writeUInt16LE(0, 0); cab.writeUInt16LE(1, 2); cab.writeUInt16LE(pngs.length, 4);
  let desplaz = 6 + 16 * pngs.length;
  const entradas = pngs.map(({ lado, datos }) => {
    const e = Buffer.alloc(16);
    e[0] = lado >= 256 ? 0 : lado; e[1] = lado >= 256 ? 0 : lado;
    e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
    e.writeUInt32LE(datos.length, 8); e.writeUInt32LE(desplaz, 12);
    desplaz += datos.length;
    return e;
  });
  return Buffer.concat([cab, ...entradas, ...pngs.map((p) => p.datos)]);
}

const raiz = path.join(__dirname, '..');
const tamanos = [16, 24, 32, 48, 64, 128, 256];
const pngs = tamanos.map((lado) => ({ lado, datos: png(lado, dibujar(lado)) }));
fs.mkdirSync(path.join(raiz, 'build'), { recursive: true });
fs.mkdirSync(path.join(raiz, 'src', 'iconos'), { recursive: true });
fs.writeFileSync(path.join(raiz, 'build', 'icon.ico'), ico(pngs));
fs.writeFileSync(path.join(raiz, 'build', 'icon.png'), pngs.at(-1).datos);
fs.writeFileSync(path.join(raiz, 'src', 'iconos', 'icono.png'), pngs.at(-1).datos);
fs.writeFileSync(path.join(raiz, 'src', 'iconos', 'bandeja.png'), pngs.find((p) => p.lado === 32).datos);
console.log('Iconos generados en build/ y src/iconos/');
