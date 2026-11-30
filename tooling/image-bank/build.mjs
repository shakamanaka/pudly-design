// Builds image-bank/manifest.json and image-bank/contact-sheet.html from curated Openverse queries.
// Run once: npm run image-bank:build. Review the output before committing.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile, stat, unlink } from 'node:fs/promises';
import {
  BANK_DIR, FILES_DIR, CONTACT_SHEET_PATH, MANIFEST_PATH, USER_AGENT, sleep, jpegSize, sha256, orientationOf,
  dominantColor, atomicWrite, downloadJpeg, writeManifest, listFiles,
} from './lib.mjs';

const API = 'https://api.openverse.org/v1/images/';
const API_GAP_MS = 4000;
const DOWNLOAD_GAP_MS = 300;
const TARGET_PER_THEME = 5;
const MAX_PER_ORIENTATION = 3;

// Curated themes. `match` tokens score candidates; `q` are the English search queries (one request each).
const THEMES = [
  { slug: 'montanas-paisaje', title: 'Montañas y paisaje', alt: 'Paisaje de montaña', q: ['mountain landscape', 'mountain peak sunrise'],
    match: ['mountain', 'mountains', 'peak', 'peaks', 'alps', 'landscape', 'hills', 'range', 'summit'], tagsEs: ['montaña', 'paisaje'], tagsEn: ['mountain', 'landscape'] },
  { slug: 'niebla', title: 'Niebla', alt: 'Paisaje envuelto en niebla', q: ['morning fog', 'misty forest fog'],
    match: ['fog', 'foggy', 'mist', 'misty', 'haze', 'cloudy', 'cloud', 'clouds'], tagsEs: ['niebla', 'bruma'], tagsEn: ['fog', 'mist'] },
  { slug: 'bosque', title: 'Bosque', alt: 'Bosque', q: ['forest trees', 'forest path'],
    match: ['forest', 'woods', 'trees', 'tree', 'pine', 'jungle', 'woodland'], tagsEs: ['bosque', 'árboles'], tagsEn: ['forest', 'trees'] },
  { slug: 'oceano-costa', title: 'Océano y costa', alt: 'Costa y océano', q: ['ocean waves coast', 'beach sea'],
    match: ['ocean', 'sea', 'coast', 'beach', 'waves', 'shore', 'seaside', 'water'], tagsEs: ['océano', 'costa'], tagsEn: ['ocean', 'coast'] },
  { slug: 'ciudad-noche', title: 'Ciudad de noche', alt: 'Ciudad de noche', q: ['city night skyline', 'urban street night'],
    match: ['city', 'night', 'skyline', 'urban', 'downtown', 'street', 'lights'], tagsEs: ['ciudad', 'noche'], tagsEn: ['city', 'night'] },
  { slug: 'arquitectura', title: 'Arquitectura', alt: 'Arquitectura', q: ['modern architecture building', 'architecture detail'],
    match: ['architecture', 'building', 'buildings', 'facade', 'bridge', 'modern', 'tower', 'structure'], tagsEs: ['arquitectura', 'edificio'], tagsEn: ['architecture', 'building'] },
  { slug: 'interiores', title: 'Interiores', alt: 'Interior de espacio', q: ['interior design room', 'minimal interior home'],
    match: ['interior', 'room', 'living', 'home', 'furniture', 'apartment', 'sofa', 'kitchen'], tagsEs: ['interior', 'hogar'], tagsEn: ['interior', 'room'] },
  { slug: 'cafe-comida', title: 'Café y comida', alt: 'Café y comida', q: ['coffee cafe', 'food table'],
    match: ['coffee', 'cafe', 'food', 'bread', 'breakfast', 'restaurant', 'meal', 'drink'], tagsEs: ['café', 'comida'], tagsEn: ['coffee', 'food'] },
  { slug: 'mercados', title: 'Mercados', alt: 'Mercado', q: ['farmers market', 'fruit vegetables market'],
    match: ['market', 'markets', 'vegetables', 'fruit', 'fruits', 'produce', 'stall', 'farmers'], tagsEs: ['mercado', 'frutas'], tagsEn: ['market', 'fruit'] },
  { slug: 'musica-conciertos', title: 'Música y conciertos', alt: 'Música en vivo', q: ['concert stage lights music', 'guitar music'],
    match: ['music', 'concert', 'band', 'guitar', 'stage', 'musician', 'instrument', 'live', 'piano', 'drums'], tagsEs: ['música', 'concierto'], tagsEn: ['music', 'concert'] },
  { slug: 'festivales-luces', title: 'Festivales y luces', alt: 'Festival con luces', q: ['festival lights night', 'celebration fireworks'],
    match: ['festival', 'celebration', 'fireworks', 'lanterns', 'party', 'lights', 'parade', 'carnival'], tagsEs: ['festival', 'luces'], tagsEn: ['festival', 'lights'] },
  { slug: 'cine', title: 'Cine', alt: 'Cine y proyección', q: ['cinema', 'film camera'],
    match: ['cinema', 'film', 'movie', 'movies', 'projector', 'theater', 'theatre', 'screen', 'cinematic'], tagsEs: ['cine', 'película'], tagsEn: ['cinema', 'film'] },
  { slug: 'arte-museo', title: 'Arte y museo', alt: 'Arte y museo', q: ['museum', 'art gallery'],
    match: ['art', 'museum', 'gallery', 'painting', 'paintings', 'sculpture', 'exhibition', 'artwork'], tagsEs: ['arte', 'museo'], tagsEn: ['art', 'museum'] },
  { slug: 'taller-artesania', title: 'Taller y artesanía', alt: 'Taller artesanal', q: ['woodworking', 'pottery'],
    match: ['workshop', 'craft', 'crafts', 'handmade', 'woodwork', 'pottery', 'carpentry', 'tools', 'artisan'], tagsEs: ['taller', 'artesanía'], tagsEn: ['workshop', 'craft'] },
  { slug: 'tecnologia-trabajo', title: 'Tecnología y espacio de trabajo', alt: 'Espacio de trabajo', q: ['laptop workspace desk', 'technology office'],
    match: ['technology', 'laptop', 'computer', 'workspace', 'desk', 'office', 'coding', 'code', 'software', 'tech', 'work'], tagsEs: ['tecnología', 'trabajo'], tagsEn: ['technology', 'workspace'] },
  { slug: 'educacion', title: 'Educación', alt: 'Estudio y aprendizaje', q: ['library books study', 'classroom education'],
    match: ['education', 'classroom', 'books', 'book', 'study', 'school', 'library', 'learning', 'students', 'university'], tagsEs: ['educación', 'libros'], tagsEn: ['education', 'books'] },
  { slug: 'ciencia', title: 'Ciencia', alt: 'Ciencia y laboratorio', q: ['laboratory', 'chemistry'],
    match: ['science', 'laboratory', 'lab', 'microscope', 'research', 'chemistry', 'experiment', 'glass'], tagsEs: ['ciencia', 'laboratorio'], tagsEn: ['science', 'laboratory'] },
  { slug: 'deporte', title: 'Deporte', alt: 'Deporte al aire libre', q: ['running', 'cycling'],
    match: ['sport', 'sports', 'running', 'runner', 'athlete', 'fitness', 'bike', 'cycling', 'training', 'gym'], tagsEs: ['deporte', 'movimiento'], tagsEn: ['sport', 'fitness'] },
  { slug: 'viaje', title: 'Viaje', alt: 'Viaje', q: ['travel road trip', 'train station travel'],
    match: ['travel', 'airport', 'train', 'road', 'trip', 'journey', 'vacation', 'tourism', 'suitcase', 'plane', 'highway'], tagsEs: ['viaje', 'carretera'], tagsEn: ['travel', 'road'] },
  { slug: 'personas-distancia', title: 'Personas de espaldas o a distancia', alt: 'Personas de espaldas a distancia', q: ['people walking street silhouette', 'crowd back view'],
    match: ['silhouette', 'silhouettes', 'walking', 'walk', 'crowd', 'back', 'distance', 'pedestrians', 'people'], tagsEs: ['siluetas', 'calle'], tagsEn: ['silhouette', 'people'] },
  { slug: 'texturas-abstractos', title: 'Texturas y abstractos', alt: 'Textura abstracta', q: ['texture abstract background', 'abstract pattern'],
    match: ['texture', 'textures', 'abstract', 'pattern', 'patterns', 'background', 'backgrounds', 'surface', 'minimal', 'gradient', 'paper', 'wood'], tagsEs: ['textura', 'abstracto'], tagsEn: ['texture', 'abstract'] },
  { slug: 'plantas', title: 'Plantas', alt: 'Plantas y hojas', q: ['plant leaves', 'houseplant green'],
    match: ['plant', 'plants', 'leaf', 'leaves', 'botanical', 'flower', 'flowers', 'succulent', 'houseplant', 'garden', 'green'], tagsEs: ['plantas', 'hojas'], tagsEn: ['plants', 'leaves'] },
  { slug: 'campo-rural', title: 'Campo rural', alt: 'Paisaje rural', q: ['rural countryside farm', 'coffee plantation'],
    match: ['rural', 'farm', 'countryside', 'field', 'fields', 'coffee', 'plantation', 'farmland', 'village', 'agriculture', 'crops'], tagsEs: ['campo', 'rural'], tagsEn: ['countryside', 'farm'] },
  { slug: 'luz-neon', title: 'Luz y neón', alt: 'Luz de neón', q: ['neon lights', 'neon glow dark'],
    match: ['neon', 'light', 'glow', 'lights', 'colorful', 'reflection', 'bokeh', 'laser', 'glowing'], tagsEs: ['neón', 'luz'], tagsEn: ['neon', 'light'] },
];

// Metadata tokens that disqualify a candidate (portraits, faces, text, logos, nudity).
const BLOCK = new Set([
  'portrait', 'portraits', 'face', 'faces', 'selfie', 'selfies', 'headshot', 'closeup', 'model', 'models',
  'woman', 'women', 'man', 'men', 'girl', 'girls', 'boy', 'boys', 'baby', 'child', 'children', 'kid', 'kids',
  'smile', 'smiling', 'nude', 'naked', 'sexy', 'logo', 'logos', 'brand', 'branding', 'text', 'typography',
  'quote', 'quotes', 'poster', 'lettering', 'font', 'fonts', 'sign', 'signs', 'word', 'words', 'infographic',
  'icon', 'icons', 'mockup', 'celebrity', 'wedding',
]);

// Spanish glosses for common English metadata words (used for alt text and tags only).
const ES = {
  mountain: 'montaña', mountains: 'montañas', fog: 'niebla', mist: 'bruma', forest: 'bosque', trees: 'árboles', tree: 'árbol',
  ocean: 'océano', sea: 'mar', beach: 'playa', coast: 'costa', waves: 'olas', city: 'ciudad', night: 'noche', skyline: 'horizonte urbano',
  street: 'calle', architecture: 'arquitectura', building: 'edificio', interior: 'interior', room: 'habitación', home: 'hogar',
  coffee: 'café', food: 'comida', bread: 'pan', market: 'mercado', fruit: 'fruta', vegetables: 'verduras', music: 'música',
  concert: 'concierto', guitar: 'guitarra', stage: 'escenario', festival: 'festival', lights: 'luces', light: 'luz',
  fireworks: 'fuegos artificiales', cinema: 'cine', film: 'película', movie: 'película', art: 'arte', museum: 'museo',
  painting: 'pintura', workshop: 'taller', craft: 'artesanía', handmade: 'artesanal', laptop: 'portátil', desk: 'escritorio',
  office: 'oficina', technology: 'tecnología', book: 'libro', books: 'libros', library: 'biblioteca', classroom: 'aula',
  science: 'ciencia', laboratory: 'laboratorio', microscope: 'microscopio', sport: 'deporte', running: 'carrera', bike: 'bicicleta',
  cycling: 'ciclismo', travel: 'viaje', airport: 'aeropuerto', train: 'tren', road: 'carretera', silhouette: 'silueta',
  texture: 'textura', abstract: 'abstracto', pattern: 'patrón', plant: 'planta', plants: 'plantas', leaf: 'hoja', leaves: 'hojas',
  flower: 'flor', flowers: 'flores', garden: 'jardín', farm: 'granja', countryside: 'campo', rural: 'rural', field: 'campo',
  neon: 'neón', glow: 'resplandor', reflection: 'reflejo', ocean_view: 'vista al mar', sunset: 'atardecer', sunrise: 'amanecer',
  wood: 'madera', paper: 'papel', water: 'agua', hills: 'colinas', peak: 'pico', clouds: 'nubes', cloud: 'nube',
};

const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const tokenize = (s) => norm(s).split(/[^a-z0-9ñ]+/).filter(Boolean);

function metaTokens(r) {
  const set = new Set(tokenize(r.title));
  for (const t of r.tags ?? []) {
    const name = norm(t.name);
    for (const tok of tokenize(name)) set.add(tok);
    set.add(name.replace(/[^a-z0-9]/g, '')); // "close-up" -> "closeup"
  }
  return set;
}

// Stats for the run.
const stats = { apiRequests: 0, rateLimited: 0, downloads: 0, downloadFailures: [] };
let lastApiAt = 0;

// Search responses are cached (gitignored) so a rerun after a rate limit or bot challenge resumes without re-querying.
const CACHE_DIR = path.join(BANK_DIR, '.cache');
const cachePath = (q) => path.join(CACHE_DIR, `${q.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`);

async function searchOpenverse(q) {
  try { return JSON.parse(await readFile(cachePath(q), 'utf8')); } catch { /* not cached */ }
  const results = await searchOpenverseRemote(q);
  await mkdir(CACHE_DIR, { recursive: true });
  await atomicWrite(cachePath(q), Buffer.from(JSON.stringify(results), 'utf8'));
  return results;
}

async function searchOpenverseRemote(q) {
  const url = new URL(API);
  url.search = new URLSearchParams({ q, license: 'cc0', source: 'stocksnap', page_size: '20', mature: 'false' }).toString();
  for (let attempt = 0; attempt < 6; attempt++) {
    const wait = lastApiAt + API_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastApiAt = Date.now();
    stats.apiRequests++;
    const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
    if (res.status === 429) {
      stats.rateLimited++;
      const ra = Number(res.headers.get('retry-after'));
      const backoff = Number.isFinite(ra) && ra > 0 ? ra * 1000 : 5000 * 2 ** attempt;
      console.warn(`  429 for "${q}", backing off ${Math.round(backoff / 1000)}s`);
      await sleep(backoff);
      continue;
    }
    if (res.status === 403) throw new Error(`Openverse returned 403 for "${q}" (possible bot challenge); stopping, retry later`);
    if (!res.ok) throw new Error(`Openverse HTTP ${res.status} for "${q}"`);
    const body = await res.json();
    return body.results ?? [];
  }
  throw new Error(`Openverse rate-limited repeatedly for "${q}"`);
}

function codeOf(url) {
  const m = /^https:\/\/cdn\.stocksnap\.io\/img-thumbs\/960w\/([A-Za-z0-9]+)\.jpg$/.exec(url ?? '');
  return m ? m[1] : null;
}

function eligible(r) {
  if (!codeOf(r.url) || r.mature) return false;
  if (Array.isArray(r.unstable__sensitivity) && r.unstable__sensitivity.length > 0) return false;
  if (!r.width || !r.height) return false;
  const ratio = r.width / r.height;
  if (ratio > 2.2 || ratio < 0.45) return false;
  const tokens = metaTokens(r);
  for (const b of BLOCK) if (tokens.has(b)) return false;
  return true;
}

function scoreFor(theme, r) {
  const tagTokens = new Set();
  for (const t of r.tags ?? []) for (const tok of tokenize(t.name)) tagTokens.add(tok);
  const titleTokens = new Set(tokenize(r.title));
  let score = 0;
  for (const m of theme.match) {
    if (tagTokens.has(m)) score += 2;
    else if (titleTokens.has(m)) score += 1;
  }
  return score;
}

function orientationOfResult(r) {
  return orientationOf(r.width, r.height);
}

function buildAltAndTags(theme, r) {
  const meta = [...tokenize(r.title), ...(r.tags ?? []).flatMap((t) => tokenize(t.name))];
  const extras = [];
  for (const tok of meta) {
    const es = ES[tok];
    if (!es || extras.includes(es) || theme.tagsEs.includes(es) || theme.alt.toLowerCase().includes(es)) continue;
    extras.push(es);
    if (extras.length === 2) break;
  }
  const alt = extras.length ? `${theme.alt} con ${extras.join(' y ')}` : theme.alt;
  const tags = [...new Set([...theme.tagsEs, ...theme.tagsEn, ...extras, ...theme.match.slice(0, 2)])]
    .map((t) => t.replace(/\s+/g, '-'))
    .slice(0, 8);
  return { alt, tags };
}

async function acquire(theme, index, cand, r) {
  const buf = await downloadJpeg(r.url);
  const dims = jpegSize(buf);
  if (!dims) throw new Error('could not read JPEG dimensions');
  const id = `${theme.slug}-${String(index).padStart(2, '0')}`;
  const file = `${id}.jpg`;
  const dest = path.join(FILES_DIR, file);
  await atomicWrite(dest, buf);
  const dominant = dominantColor(dest);
  const { alt, tags } = buildAltAndTags(theme, r);
  stats.downloads++;
  return {
    id,
    file,
    theme: theme.slug,
    width: dims.width,
    height: dims.height,
    orientation: orientationOf(dims.width, dims.height),
    alt,
    tags,
    dominant,
    license: 'CC0 1.0',
    creator: r.creator || 'Desconocido',
    sourceUrl: r.foreign_landing_url,
    openverseId: r.id,
    downloadUrl: r.url,
    sha256: sha256(buf),
    _code: codeOf(r.url),
  };
}

async function main() {
  await mkdir(FILES_DIR, { recursive: true });
  const used = new Set();
  const images = [];
  const themeReport = [];

  let stopped = null;
  for (const theme of THEMES) {
    console.log(`Theme ${theme.slug}`);
    const pool = new Map(); // code -> candidate
    const batches = [];
    try {
      for (const q of theme.q) batches.push(await searchOpenverse(q));
    } catch (err) {
      // Keep everything gathered so far; a rerun resumes from the cache.
      stopped = err.message;
      console.warn(`  stopping: ${err.message}`);
      break;
    }
    for (const results of batches) {
      for (const r of results) {
        const code = codeOf(r.url);
        if (!code || used.has(code) || !eligible(r)) continue;
        const score = scoreFor(theme, r);
        if (score < 1) continue;
        const prev = pool.get(code);
        if (!prev || score > prev.score) pool.set(code, { r, score, orientation: orientationOfResult(r) });
      }
    }
    const ordered = [...pool.values()].sort((a, b) => b.score - a.score);
    const accepted = [];
    const tried = new Set();
    const counts = {};

    const attempt = async (c) => {
      const code = codeOf(c.r.url);
      tried.add(code);
      await sleep(DOWNLOAD_GAP_MS);
      try {
        const img = await acquire(theme, accepted.length + 1, c, c.r);
        used.add(img._code);
        accepted.push(img);
        counts[c.orientation] = (counts[c.orientation] ?? 0) + 1;
      } catch (err) {
        stats.downloadFailures.push({ theme: theme.slug, code, reason: err.message });
        console.warn(`  skip ${code}: ${err.message}`);
      }
    };

    // Pass 1: keep orientation variety (cap per orientation).
    for (const c of ordered) {
      if (accepted.length >= TARGET_PER_THEME) break;
      if ((counts[c.orientation] ?? 0) >= MAX_PER_ORIENTATION) continue;
      await attempt(c);
    }
    // Pass 2: fill up with whatever remains.
    for (const c of ordered) {
      if (accepted.length >= TARGET_PER_THEME) break;
      if (tried.has(codeOf(c.r.url))) continue;
      await attempt(c);
    }
    themeReport.push({ theme: theme.slug, count: accepted.length, candidates: ordered.length, orientations: counts });
    console.log(`  accepted ${accepted.length} of ${ordered.length} candidates`);
    images.push(...accepted);
  }

  // Drop the internal field used for de-duplication.
  const manifestImages = images.map(({ _code, ...rest }) => rest);
  const manifest = {
    version: 1,
    generatedAt: new Date().toISOString(),
    source: 'Openverse · StockSnap (CC0 1.0)',
    images: manifestImages,
  };
  await writeManifest(manifest);
  await pruneOrphans(manifestImages);
  await atomicWrite(CONTACT_SHEET_PATH, Buffer.from(renderContactSheet(manifest), 'utf8'));

  const totalBytes = await sumBytes(manifestImages);
  console.log('\nPer theme:');
  for (const t of themeReport) console.log(`  ${t.theme.padEnd(22)} ${t.count}  orientations ${JSON.stringify(t.orientations)}`);
  console.log(`\nImages: ${manifestImages.length}  Bytes: ${totalBytes}`);
  console.log(`API requests: ${stats.apiRequests}  429s: ${stats.rateLimited}  Downloads: ${stats.downloads}`);
  if (stats.downloadFailures.length) console.log(`Download skips: ${stats.downloadFailures.length}`);
  const weak = themeReport.filter((t) => t.count < 3).map((t) => t.theme);
  if (weak.length) console.log(`Themes with fewer than 3 images: ${weak.join(', ')}`);
  console.log(`Manifest: ${MANIFEST_PATH}\nContact sheet: ${CONTACT_SHEET_PATH}`);
  if (stopped) { console.log(`INCOMPLETE: ${stopped}. Rerun later to add the remaining themes.`); process.exitCode = 2; }
}

async function pruneOrphans(images) {
  const keep = new Set(images.map((i) => i.file));
  for (const name of await listFiles()) {
    if (name.endsWith('.jpg') && !keep.has(name)) await unlink(path.join(FILES_DIR, name));
  }
}

async function sumBytes(images) {
  let total = 0;
  for (const img of images) total += (await stat(path.join(FILES_DIR, img.file))).size;
  return total;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function renderContactSheet(manifest) {
  const byTheme = new Map();
  for (const img of manifest.images) {
    if (!byTheme.has(img.theme)) byTheme.set(img.theme, []);
    byTheme.get(img.theme).push(img);
  }
  const sections = [...byTheme.entries()].map(([slug, imgs]) => {
    const title = THEMES.find((t) => t.slug === slug)?.title ?? slug;
    const cards = imgs.map((img) => `
      <figure class="card">
        <a href="files/${esc(img.file)}"><img src="files/${esc(img.file)}" alt="${esc(img.alt)}" loading="lazy" decoding="async"></a>
        <figcaption>
          <strong>${esc(img.id)}</strong> <span class="pill">${esc(img.orientation)}</span> <span class="dim">${img.width}×${img.height}</span>
          <p>${esc(img.alt)}</p>
          <p class="meta">${esc(img.creator)} · <a href="${esc(img.sourceUrl)}">fuente</a></p>
          <p class="tags">${img.tags.map(esc).join(' · ')}</p>
        </figcaption>
      </figure>`).join('');
    return `<section><h2>${esc(title)} <span class="dim">${esc(slug)} · ${imgs.length}</span></h2><div class="grid">${cards}</div></section>`;
  }).join('\n');
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Banco de imágenes Pudly · revisión</title>
<style>
:root { --bg:#f6f5f2; --fg:#1d1d1b; --muted:#6b6a65; --card:#fff; --line:#e1ded7; --pill:#ece9e2; }
@media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --bg:#141413; --fg:#eeeae2; --muted:#9b978d; --card:#1f1e1c; --line:#33312d; --pill:#2b2a27; } }
:root[data-theme="dark"] { --bg:#141413; --fg:#eeeae2; --muted:#9b978d; --card:#1f1e1c; --line:#33312d; --pill:#2b2a27; }
body { margin:0; padding:16px; background:var(--bg); color:var(--fg); font:14px/1.4 system-ui, sans-serif; }
h1 { font-size:20px; margin:0 0 4px; } .intro { color:var(--muted); margin:0 0 16px; }
h2 { font-size:16px; margin:28px 0 10px; border-bottom:1px solid var(--line); padding-bottom:6px; }
.dim { color:var(--muted); font-weight:400; font-size:12px; }
.grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(220px, 1fr)); gap:12px; }
.card { margin:0; background:var(--card); border:1px solid var(--line); border-radius:8px; overflow:hidden; }
.card img { display:block; width:100%; height:160px; object-fit:cover; background:var(--pill); }
figcaption { padding:8px 10px 10px; } figcaption p { margin:4px 0; }
.pill { background:var(--pill); border-radius:999px; padding:1px 7px; font-size:11px; }
.meta, .tags { color:var(--muted); font-size:12px; } a { color:inherit; }
</style></head>
<body>
<h1>Banco de imágenes Pudly (CC0)</h1>
<p class="intro">${manifest.images.length} imágenes · fuente: ${esc(manifest.source)} · generado ${esc(manifest.generatedAt)}. Revisar caras, texto, logos y encuadre antes de confirmar.</p>
${sections}
</body></html>
`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
