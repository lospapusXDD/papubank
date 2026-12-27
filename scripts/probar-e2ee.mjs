// Revisión rápida del cifrado: node scripts/probar-e2ee.mjs [ruta de papuwhats-web]
// - OpenPGP.js es, byte por byte, la versión publicada.
// - El núcleo se deja leer sin errores.
// - Los archivos de PapusWhats son iguales a los de aquí (si se da la ruta).
// Las pruebas de verdad (servidor y mensajes) están en backend-patches/e2ee/pruebas.cjs
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const raiz = join(fileURLToPath(import.meta.url), '../..');
const huella = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
let mal = 0;
const ver = (bien, texto) => { console.log((bien ? 'ok   ' : 'MAL  ') + texto); if (!bien) mal++; };

ver(huella(join(raiz, 'js/vendor/openpgp.min.mjs')) === '5d63085d570ae5daf5541ea1fa862f49b051444f96650a03b640671fea739da7', 'OpenPGP.js 6.3.3 sin cambios');
for (const f of ['js/e2ee/papu-e2ee.mjs', 'js/e2ee/papu-e2ee-ui.mjs', 'js/e2ee/papusbank-e2ee.js', 'backend-patches/routes/e2ee_v4.js']) {
  try { execFileSync(process.execPath, ['--check', join(raiz, f)], { stdio: 'pipe' }); ver(true, f); } catch (e) { ver(false, f + '\n' + e.stderr); }
}
const otra = process.argv[2];
if (otra) {
  for (const [a, b] of [['js/e2ee/papu-e2ee.mjs', 'e2ee/papu-e2ee.mjs'], ['js/e2ee/papu-e2ee-ui.mjs', 'e2ee/papu-e2ee-ui.mjs'], ['js/vendor/openpgp.min.mjs', 'e2ee/openpgp.min.mjs']])
    ver(huella(join(raiz, a)) === huella(join(otra, b)), b + ' es igual en las dos webs');
}
process.exit(mal ? 1 : 0);
