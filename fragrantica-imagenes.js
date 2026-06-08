// fragrantica-imagenes.js
// Descarga imágenes oficiales de Fragrantica para cada perfume del catálogo
// Requisitos: npm install playwright && npx playwright install chromium
// Uso: node fragrantica-imagenes.js

const { chromium } = require('playwright');
const https = require('https');
const http  = require('http');
const fs    = require('fs');
const path  = require('path');

const HTML_FILE  = path.join(__dirname, 'nf-fragancias.html');
const ASSETS_DIR = path.join(__dirname, 'assets');
const DELAY_MS   = 2500;

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ── Descarga directa desde fimgs.net (sin Cloudflare) ──────────────────────
function downloadFile(urlStr) {
    return new Promise((resolve, reject) => {
        const url = new URL(urlStr);
        const mod = url.protocol === 'https:' ? https : http;
        const req = mod.get({
            hostname: url.hostname,
            path: url.pathname + url.search,
            headers: {
                'User-Agent': 'Mozilla/5.0 (compatible)',
                'Referer': 'https://www.fragrantica.com/'
            }
        }, res => {
            if ([301, 302, 303].includes(res.statusCode) && res.headers.location) {
                res.resume();
                return resolve(downloadFile(res.headers.location));
            }
            const chunks = [];
            res.on('data', c => chunks.push(c));
            res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
        });
        req.on('error', reject);
        req.setTimeout(20000, () => { req.destroy(); reject(new Error('Timeout descarga')); });
    });
}

// ── Normaliza nombre → archivo (igual que en nf-fragancias.html) ────────────
function slug(nombre) {
    return nombre.toLowerCase()
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
}

// ── Extrae productos del CATALOG (nombre + marca) ──────────────────────────
function extraerProductos(html) {
    const m = html.match(/const CATALOG\s*=\s*\[([\s\S]*?)\];/);
    if (!m) throw new Error('No se encontró CATALOG en el HTML');
    const productos = [];
    const re = /\{n:"([^"]+)",p:\d+,b:"([^"]+)"\}/g;
    let r;
    while ((r = re.exec(m[1])) !== null) productos.push({ n: r[1], b: r[2] });
    return productos;
}

// ── Limpia el nombre para mejor búsqueda (quita "100ML", "50ML", etc.) ──────
function limpiarNombre(nombre) {
    return nombre
        .replace(/\b\d+\s*ML\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
}

// ── Busca en Fragrantica y devuelve URL de imagen via ID del producto ────────
let _debugDone = false;

async function buscarEnFragrantica(page, nombre, marca) {
    const nombreLimpio = limpiarNombre(nombre);
    const queries = [nombreLimpio, `${marca} ${nombreLimpio}`];

    for (const query of queries) {
        try {
            await page.goto(
                `https://www.fragrantica.com/search/?q=${encodeURIComponent(query)}`,
                { waitUntil: 'networkidle', timeout: 40000 }
            );
            await sleep(1500);

            // Debug: solo en el primer producto
            if (!_debugDone) {
                _debugDone = true;
                await page.screenshot({ path: 'debug-fragrantica.png' });
                const debugLinks = await page.evaluate(() =>
                    Array.from(document.querySelectorAll('a[href]'))
                        .map(a => a.getAttribute('href'))
                        .filter(h => h && h.includes('perfume'))
                        .slice(0, 8)
                );
                console.log('\n── DEBUG ──────────────────────────────────');
                console.log('URL actual:', page.url());
                console.log('Links /perfume/ encontrados:', debugLinks.length ? debugLinks : '(ninguno)');
                console.log('Screenshot guardado: debug-fragrantica.png');
                console.log('────────────────────────────────────────\n');
            }

            // Esperar a que aparezcan links de perfumes
            try { await page.waitForSelector('a[href*="perfume"]', { timeout: 5000 }); } catch {}

            const href = await page.evaluate(() => {
                for (const a of document.querySelectorAll('a[href]')) {
                    const h = a.getAttribute('href') || '';
                    if (h.includes('/perfume/') && /-\d+\.html$/.test(h)) return h;
                }
                return null;
            });

            if (!href) continue;

            const idMatch = href.match(/-(\d+)\.html$/);
            if (!idMatch) continue;

            const imgUrl = `https://fimgs.net/mdimg/perfume/375x500.${idMatch[1]}.jpg`;
            return imgUrl;

        } catch {
            continue;
        }
    }

    return null;
}

// ── Main ────────────────────────────────────────────────────────────────────
async function main() {
    console.log('🌸 Fragrantica Imágenes — NF Fragancias\n');
    console.log('Iniciando navegador Chromium...\n');

    const html      = fs.readFileSync(HTML_FILE, 'utf8');
    const productos = extraerProductos(html);
    console.log(`📦 ${productos.length} perfumes en el catálogo\n`);

    const browser = await chromium.launch({ headless: false });
    const context = await browser.newContext({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        locale: 'en-US',
        viewport: { width: 1280, height: 800 }
    });
    const page = await context.newPage();

    // Visita la home primero para obtener cookies de sesión
    console.log('Conectando con Fragrantica...');
    await page.goto('https://www.fragrantica.com/', { waitUntil: 'domcontentloaded', timeout: 30000 });
    await sleep(2000);
    console.log('Conectado.\n');

    let descargados = 0, reemplazados = 0, fallidos = 0;
    const fallidos_nombres = [];

    for (let i = 0; i < productos.length; i++) {
        const { n: nombre, b: marca } = productos[i];
        const archivo = slug(nombre) + '.jpg';
        const ruta    = path.join(ASSETS_DIR, archivo);
        const tag     = `[${String(i + 1).padStart(3)}/${productos.length}]`;
        const existe  = fs.existsSync(ruta);

        process.stdout.write(`  ⬇ ${tag} ${nombre}... `);

        try {
            const imgUrl = await buscarEnFragrantica(page, nombre, marca);

            if (!imgUrl) {
                if (existe) {
                    console.log('— no en Fragrantica, se mantiene imagen actual');
                } else {
                    console.log('✗ no encontrado');
                    fallidos++; fallidos_nombres.push(nombre);
                }
                await sleep(DELAY_MS);
                continue;
            }

            const res = await downloadFile(imgUrl);
            if (res.status === 200 && res.body.length > 3000) {
                fs.writeFileSync(ruta, res.body);
                if (existe) {
                    console.log('↺ reemplazado');
                    reemplazados++;
                } else {
                    console.log('✓ descargado');
                    descargados++;
                }
            } else {
                console.log('✗ error al descargar imagen');
                fallidos++; fallidos_nombres.push(nombre);
            }

        } catch (err) {
            console.log(`✗ ${err.message}`);
            fallidos++; fallidos_nombres.push(nombre);
        }

        await sleep(DELAY_MS);
    }

    await browser.close();

    console.log('\n' + '─'.repeat(58));
    console.log(`✅ Nuevas:       ${descargados}`);
    console.log(`↺  Reemplazadas: ${reemplazados}`);
    if (fallidos > 0) {
        console.log(`\n⚠️  Sin imagen en Fragrantica (${fallidos}):`);
        fallidos_nombres.forEach(n => {
            const f = slug(n) + '.jpg';
            const tiene = fs.existsSync(path.join(ASSETS_DIR, f));
            console.log(`   - ${n}${tiene ? ' (mantiene imagen actual)' : ' (sin imagen)'}`);
        });
    }
    console.log('\n🚀 Arrastrá la carpeta kit-instagram-web a Netlify para actualizar.');
}

main().catch(err => {
    if (err.message.includes("Cannot find module 'playwright'")) {
        console.error('\n❌ Playwright no está instalado. Ejecutá:');
        console.error('   npm install playwright');
        console.error('   npx playwright install chromium\n');
    } else {
        console.error('\n❌ Error:', err.message);
    }
    process.exit(1);
});
