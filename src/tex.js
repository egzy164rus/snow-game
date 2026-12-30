import { ASPHALT_SRC, GRASS_SRC } from './assets/tex-data.js';
/* текстуры земли: грузятся один раз до построения города, потом рисуются узором на холсте */
export const TEX = { asphalt: null, grass: null };
const load = src => new Promise(res => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
/* в тестах (Node) нет Image: там текстуры не нужны */
export const texReady = typeof Image === 'undefined' ? Promise.resolve() : Promise.all([load(ASPHALT_SRC), load(GRASS_SRC)]).then(([a, g]) => { TEX.asphalt = a; TEX.grass = g; });
