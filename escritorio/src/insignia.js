// Dibuja la insignia roja con el número de partidas (para la barra de tareas y la bandeja).
// Sin dependencias: genera un mapa de bits BGRA de 32x32.

const FUENTE = { // 3x5
  0: ['111', '101', '101', '101', '111'],
  1: ['010', '110', '010', '010', '111'],
  2: ['111', '001', '111', '100', '111'],
  3: ['111', '001', '111', '001', '111'],
  4: ['101', '101', '111', '001', '001'],
  5: ['111', '100', '111', '001', '111'],
  6: ['111', '100', '111', '101', '111'],
  7: ['111', '001', '010', '010', '010'],
  8: ['111', '101', '111', '101', '111'],
  9: ['111', '101', '111', '001', '111'],
  '+': ['000', '010', '111', '010', '000'],
};

function bitmapInsignia(n, lado = 32) {
  const buf = Buffer.alloc(lado * lado * 4); // transparente
  const c = (lado - 1) / 2;
  const r = lado / 2;
  for (let y = 0; y < lado; y++) {
    for (let x = 0; x < lado; x++) {
      const d = Math.hypot(x - c, y - c);
      const alfa = Math.max(0, Math.min(1, r - d)); // borde suavizado
      if (alfa > 0) {
        const i = (y * lado + x) * 4;
        buf[i] = 0x2b; buf[i + 1] = 0x2b; buf[i + 2] = 0xe0; buf[i + 3] = Math.round(alfa * 255);
      }
    }
  }
  const texto = n > 9 ? '9+' : String(n);
  const escala = texto.length === 1 ? Math.floor(lado / 8) : Math.floor(lado / 11);
  const anchoCar = 3 * escala;
  const sep = escala;
  const total = texto.length * anchoCar + (texto.length - 1) * sep;
  let x0 = Math.round((lado - total) / 2);
  const y0 = Math.round((lado - 5 * escala) / 2);
  for (const car of texto) {
    const filas = FUENTE[car];
    filas.forEach((fila, fy) => {
      [...fila].forEach((bit, fx) => {
        if (bit !== '1') return;
        for (let dy = 0; dy < escala; dy++) {
          for (let dx = 0; dx < escala; dx++) {
            const i = ((y0 + fy * escala + dy) * lado + (x0 + fx * escala + dx)) * 4;
            buf[i] = 255; buf[i + 1] = 255; buf[i + 2] = 255; buf[i + 3] = 255;
          }
        }
      });
    });
    x0 += anchoCar + sep;
  }
  return buf;
}

function iconoContador(nativeImage, n) {
  return nativeImage.createFromBitmap(bitmapInsignia(n), { width: 32, height: 32 });
}

module.exports = { bitmapInsignia, iconoContador };
