// quitar-fondo.js
// Elimina fondos blancos/crema de imágenes del catálogo y las guarda como PNG transparente
// Requisito: npm install jimp@0.22
// Uso:       node quitar-fondo.js

const Jimp = require('jimp');
const fs   = require('fs');
const path = require('path');

const ASSETS_DIR = path.join(__dirname, 'assets');
const THRESHOLD  = 230; // Pixels >= este valor en R,G,B se consideran "blancos"

// ── ¿Es blanco/crema el pixel? ───────────────────────────────────────────────
function isWhite(data, idx) {
    return data[idx] >= THRESHOLD && data[idx+1] >= THRESHOLD && data[idx+2] >= THRESHOLD;
}

// ── ¿Ya tiene fondo transparente (esquinas con alpha=0)? ─────────────────────
function alreadyTransparent(image) {
    const { data, width: w, height: h } = image.bitmap;
    const corners = [[0,0],[w-1,0],[0,h-1],[w-1,h-1]];
    return corners.every(([x,y]) => data[(y * w + x) * 4 + 3] === 0);
}

// ── Flood fill BFS desde las 4 esquinas → elimina fondo blanco conectado ──────
function removeBackground(image) {
    const { data, width: w, height: h } = image.bitmap;
    const visited = new Uint8Array(w * h);
    const stack   = [[0,0],[w-1,0],[0,h-1],[w-1,h-1]];

    while (stack.length) {
        const [x, y] = stack.pop();
        if (x < 0 || x >= w || y < 0 || y >= h) continue;
        const key = y * w + x;
        if (visited[key]) continue;
        visited[key] = 1;
        const idx = key * 4;
        if (!isWhite(data, idx)) continue;
        data[idx + 3] = 0;
        stack.push([x+1,y],[x-1,y],[x,y+1],[x,y-1]);
    }
}

// ── ¿Tiene el borde exterior suficientes pixels blancos? ─────────────────────
// Solo descarta imágenes con fondo claramente oscuro/de color (como MANDARIN SKY)
function hasBrightBorder(image) {
    const { data, width: w, height: h } = image.bitmap;
    let white = 0, total = 0;
    const step = Math.max(1, Math.floor(Math.min(w, h) / 20));
    for (let x = 0; x < w; x += step) {
        const top = (0 * w + x) * 4, bot = ((h-1) * w + x) * 4;
        if (data[top] > 180 && data[top+1] > 180 && data[top+2] > 180)       white++;
        if (data[bot] > 180 && data[bot+1] > 180 && data[bot+2] > 180)       white++;
        total += 2;
    }
    for (let y = 0; y < h; y += step) {
        const lft = (y * w + 0) * 4, rgt = (y * w + (w-1)) * 4;
        if (data[lft] > 180 && data[lft+1] > 180 && data[lft+2] > 180)      white++;
        if (data[rgt] > 180 && data[rgt+1] > 180 && data[rgt+2] > 180)      white++;
        total += 2;
    }
    return total > 0 && (white / total) >= 0.40; // 40% del borde es claro
}

// ── Main ─────────────────────────────────────────────────────────────────────
async function main() {
    console.log('🎨 Quitador de fondo — NF Fragancias\n');

    const archivos = fs.readdirSync(ASSETS_DIR)
        .filter(f => /\.(jpe?g|png)$/i.test(f) && !f.startsWith('.'));

    console.log(`📁 ${archivos.length} imágenes a revisar\n`);

    let procesados = 0, saltados = 0, errores = 0;

    for (const archivo of archivos) {
        const rutaOrigen = path.join(ASSETS_DIR, archivo);
        const nombreBase = archivo.replace(/\.(jpe?g|png)$/i, '');
        const rutaDest   = path.join(ASSETS_DIR, nombreBase + '.png');

        process.stdout.write(`  → ${archivo}... `);

        try {
            const image = await Jimp.read(rutaOrigen);

            // Saltar si ya tiene fondo transparente
            if (alreadyTransparent(image)) {
                console.log('ya transparente, salteado');
                saltados++;
                continue;
            }

            // Saltar si el borde es oscuro/de color (foto lifestyle)
            if (!hasBrightBorder(image)) {
                console.log('fondo de color, salteado');
                saltados++;
                continue;
            }

            removeBackground(image);
            await image.writeAsync(rutaDest);

            if (rutaDest !== rutaOrigen) fs.unlinkSync(rutaOrigen);

            console.log('✓');
            procesados++;

        } catch (err) {
            console.log(`✗ ${err.message}`);
            errores++;
        }
    }

    console.log('\n' + '─'.repeat(50));
    console.log(`✅ Procesados:  ${procesados}`);
    console.log(`⏭  Saltados:   ${saltados}`);
    if (errores > 0) console.log(`❌ Errores:    ${errores}`);
    console.log('\n🚀 Arrastrá la carpeta a Netlify para actualizar.');
}

main().catch(err => {
    if (err.message?.includes("Cannot find module 'jimp'")) {
        console.error('\n❌ Ejecutá primero: npm install jimp@0.22\n');
    } else {
        console.error('\n❌ Error:', err.message);
    }
    process.exit(1);
});
