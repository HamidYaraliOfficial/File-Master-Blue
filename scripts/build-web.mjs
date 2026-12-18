// Bundles the web UI for old Android WebView (target Chrome 61 / ES2018) into the APK assets folder.
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const out = join(root, 'android/app/src/main/assets/www');
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
  entryPoints: [join(root, 'web/js/main.js')], outfile: join(out, 'app.js'),
  bundle: true, minify: true, format: 'iife', target: 'chrome61', legalComments: 'none', logLevel: 'info'
});
await build({
  entryPoints: [join(root, 'web/app.css')], outfile: join(out, 'app.css'),
  bundle: true, minify: true, target: 'chrome61', loader: { '.woff2': 'file' }, external: ['fonts/*'], logLevel: 'info'
});
cpSync(join(root, 'web/index.html'), join(out, 'index.html'));
cpSync(join(root, 'web/boot.js'), join(out, 'boot.js'));
cpSync(join(root, 'web/fonts'), join(out, 'fonts'), { recursive: true });
if (process.env.EXTRA_WWW) cpSync(process.env.EXTRA_WWW, out, { recursive: true });
console.log('web build ->', out);
