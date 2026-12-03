// electron-builder (afterPack): pone icono y datos de versión al .exe sin wine,
// para poder compilar la versión de Windows desde Linux.
const fs = require('fs');
const path = require('path');

exports.default = async function despuesDeEmpaquetar(ctx) {
  if (ctx.electronPlatformName !== 'win32') return;
  const ResEdit = await import('resedit');
  const { productFilename } = ctx.packager.appInfo;
  const version = ctx.packager.appInfo.version;
  const exe = path.join(ctx.appOutDir, `${productFilename}.exe`);
  const ico = path.join(ctx.packager.info.projectDir, 'build', 'icon.ico');

  const datos = ResEdit.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true });
  const res = ResEdit.NtExecutableResource.from(datos);
  const icono = ResEdit.Data.IconFile.from(fs.readFileSync(ico));
  // Electron trae su icono con id 1: lo sustituimos.
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries, 1, 1033, icono.icons.map((i) => i.data),
  );
  const [info] = ResEdit.Resource.VersionInfo.fromEntries(res.entries);
  const v = version.split('.').map(Number);
  info.setFileVersion(v[0], v[1], v[2], 0, 1033);
  info.setProductVersion(v[0], v[1], v[2], 0, 1033);
  info.setStringValues({ lang: 1033, codepage: 1200 }, {
    FileDescription: 'Chess Escritorio', ProductName: 'Chess Escritorio',
    OriginalFilename: `${productFilename}.exe`, InternalName: productFilename, CompanyName: 'SuezUno',
  });
  info.outputToResourceEntries(res.entries);
  res.outputResource(datos);
  fs.writeFileSync(exe, Buffer.from(datos.generate()));
  console.log('  • icono y versión puestos en', path.basename(exe));
};
