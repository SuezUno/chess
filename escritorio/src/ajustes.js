// Ajustes en un JSON dentro de %APPDATA%\Chess Escritorio.
const fs = require('fs');
const path = require('path');

const PREDETERMINADOS = {
  usuario: '',
  notificar: true,
  avisarTerminadas: true,
  intervaloMin: 2,
  avisoTiempoHoras: 3,
  cerrarABandeja: true,
  inicioConWindows: false,
  atajoGlobal: 'CommandOrControl+Alt+C',
  zoom: 0,
  ventana: { width: 1280, height: 860, maximizada: false },
  estadoVigilante: {},
};

class Ajustes {
  constructor(carpeta) {
    this.ruta = path.join(carpeta, 'ajustes.json');
    this.datos = { ...PREDETERMINADOS };
    try {
      this.datos = { ...PREDETERMINADOS, ...JSON.parse(fs.readFileSync(this.ruta, 'utf8')) };
    } catch { /* primera vez o archivo dañado: predeterminados */ }
  }

  get(clave) { return this.datos[clave]; }

  set(cambios) {
    Object.assign(this.datos, cambios);
    this.guardar();
  }

  guardar() {
    try {
      fs.mkdirSync(path.dirname(this.ruta), { recursive: true });
      const tmp = `${this.ruta}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.datos, null, 2));
      fs.renameSync(tmp, this.ruta);
    } catch (e) {
      console.error('No se pudieron guardar los ajustes:', e);
    }
  }
}

module.exports = { Ajustes, PREDETERMINADOS };
