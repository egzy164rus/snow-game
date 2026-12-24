import { build } from 'esbuild'; import fs from 'fs';
const r = await build({ entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'esm', write: false, target: 'es2021', legalComments: 'none' });
const js = r.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
fs.writeFileSync('snow-game.html', fs.readFileSync('src/template.html', 'utf8').replace('/*__JS__*/', () => js)); console.log('snow-game.html', (js.length / 1024 | 0) + ' KB');
