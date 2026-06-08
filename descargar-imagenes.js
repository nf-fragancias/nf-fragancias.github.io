// descargar-imagenes.js
// Descarga imágenes de perfumes automáticamente para el catálogo de NF Fragancias
// Uso: node descargar-imagenes.js

const https = require('https');
const http  = require('http');
const fs    = require('fs');
const path  = require('path');

const HTML_FILE  = path.join(__dirname, 'nf-fragancias.html');
const ASSETS_DIR = path.join(__dirname, 'assets');
const DELAY_MS   = 2000;

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ── HTTP GET con redirecciones ──────────────────────────────────────────────
function httpGet(urlStr, extraHeaders = {}, depth = 0) {
    if (depth > 6) return Promise.reject(new Error('Demasiadas redirecciones'));
    return new Promise((resolve, reject) => {
        try {
            const url  = new URL(urlStr);
            const mod  = url.protocol === 'https:' ? https : http;
            const req  = mod.get({
                hostname: url.hostname,
                path: url.pathname + url.search,
                headers: {
                    'User-Agent'     : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                    'Accept'         : 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
                    'Accept-Language': 'en-US,en;q=0.9',
                    'Cache-Control'  : 'no-cache',
                    ...extraHeaders
                }
            }, res => {
                if ([301,302,303,307,308].includes(res.statusCode) && res.headers.location) {
                    const loc  = res.headers.location;
                    const next = loc.startsWith('http') ? loc : `${url.protocol}//${url.hostname}${loc}`;
                    res.resume();
                    return resolve(httpGet(next, extraHeaders, depth + 1));
                }
                const chunks = [];
                res.on('data', c => chunks.push(c));
                res.on('end', () => resolve({
                    status : res.statusCode,
                    body   : Buffer.concat(chunks),
                    text() { return this.body.toString('utf8'); }
                }));
            });
            req.on('error', reject);
            req.setTimeout(20000, () => { req.destroy(); reject(new Error('Timeout')); });
        } catch (e) { reject(e); }
    });
}

// ── Busca imagen en Bing Images y devuelve URL directa ──────────────────────
async function buscarEnBing(nombre) {
    const q   = encodeURIComponent(nombre + ' perfume bottle');
    const url = `https://www.bing.com/images/search?q=${q}&first=1&count=5&form=HDRSC2`;

    const res  = await httpGet(url, { 'Referer': 'https://www.bing.com/' });
    const html = res.text();

    // Bing codifica los datos de imagen en el atributo m="..." como HTML entities
    // Ejemplo: &quot;murl&quot;:&quot;https://...jpg&quot;
    const encoded = [...html.matchAll(/&quot;murl&quot;:&quot;(https?[^&]+)&quot;/g)];
    for (const m of encoded) {
        const imgUrl = m[1];
        if (/\.(jpe?g|png|webp)/i.test(imgUrl)) return imgUrl;
    }

    // Fallback: buscar thumbnail (menor calidad pero más fiable)
    const thumb = [...html.matchAll(/&quot;turl&quot;:&quot;(https?[^&]+)&quot;/g)];
    if (thumb.length > 0) return thumb[0][1];

    return null;
}

// ── Descarga un archivo binario ─────────────────────────────────────────────
async function descargarArchivo(imgUrl, destPath) {
    const res = await httpGet(imgUrl, { 'Referer': 'https://www.bing.com/' });
    if (res.status === 200 && res.body.length > 2000) {
        fs.writeFileSync(destPath, res.body);
        return true;
    }
    return false;
}

// ── Normaliza nombre → nombre de archivo (igual que en el HTML) ─────────────
function slug(nombre) {
    return nombre.toLowerCase()
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
}

// ── Extrae todos los nombres del CATALOG ────────────────────────────────────
function extraerProductos(html) {
    const m = html.match(/const CATALOG\s*=\s*\[([\s\S]*?)\];/);
    if (!m) throw new Error('No se encontró CATALOG en el HTML');
    const nombres = [];
    const re = /\{n:"([^"]+)"/g;
    let r;
    while ((r = re.exec(m[1])) !== null) nombres.push(r[1]);
    return nombres;
}

// ── Main ────────────────────────────────────────────────────────────────────
async function main() {
    console.log('🌸 Descargador de imágenes — NF Fragancias\n');

    const html     = fs.readFileSync(HTML_FILE, 'utf8');
    const productos = extraerProductos(html);
    console.log(`📦 ${productos.length} perfumes encontrados\n`);

    let descargados = 0, existentes = 0, fallidos = 0;
    const fallidos_nombres = [];

    for (let i = 0; i < productos.length; i++) {
        const nombre  = productos[i];
        const archivo = slug(nombre) + '.jpg';
        const ruta    = path.join(ASSETS_DIR, archivo);
        const tag     = `[${String(i + 1).padStart(3)}/${productos.length}]`;

        if (fs.existsSync(ruta)) {
            console.log(`  ✓ ${tag} ${nombre}`);
            existentes++;
            continue;
        }

        process.stdout.write(`  ⬇ ${tag} ${nombre}... `);

        try {
            const imgUrl = await buscarEnBing(nombre);

            if (!imgUrl) {
                console.log('✗ no encontrado');
                fallidos++; fallidos_nombres.push(nombre);
            } else {
                const ok = await descargarArchivo(imgUrl, ruta);
                if (ok) {
                    console.log('✓');
                    descargados++;
                } else {
                    console.log('✗ error al descargar');
                    fallidos++; fallidos_nombres.push(nombre);
                }
            }
        } catch (err) {
            console.log(`✗ ${err.message}`);
            fallidos++; fallidos_nombres.push(nombre);
        }

        await sleep(DELAY_MS);
    }

    console.log('\n' + '─'.repeat(55));
    console.log(`✅ Descargados:  ${descargados}`);
    console.log(`⏭  Ya existían: ${existentes}`);
    if (fallidos > 0) {
        console.log(`\n❌ Fallidos (${fallidos}):`);
        fallidos_nombres.forEach(n => console.log(`  assets/${slug(n)}.jpg  ←  ${n}`));
        console.log('\nPodés buscarlos manualmente y guardarlos en assets/.');
        console.log('Al ejecutar el script de nuevo los saltea automáticamente.');
    }
    console.log('\n🚀 Arrastrá la carpeta kit-instagram-web a Netlify para actualizar.');
}

main().catch(err => {
    console.error('\n❌ Error fatal:', err.message);
    process.exit(1);
});
