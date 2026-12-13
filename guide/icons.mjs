// Run with --check to validate the committed PNG grid without a graphics
// dependency. Regeneration uses @napi-rs/canvas 0.1.100 (development only).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const themes = {
  light: { ink: '#132F47', teal: '#008777', coral: '#DE492D' },
  dark: { ink: '#F5FBFF', teal: '#46D8BD', coral: '#FF8065' }
};
const root = new URL('../plugin/resources/', import.meta.url);
const scales = [1, 1.25, 1.5, 1.75, 2];

// A single continuous clip is open at the upper left. Three short rays
// follow that end, with extra space around the mark in the store card.
function mark(g, { ink, teal, coral }) {
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.save();
  g.translate(13.6, 13.25);
  g.rotate(Math.PI * 0.22);
  g.lineWidth = 2.55;
  g.strokeStyle = ink;
  g.beginPath();
  g.moveTo(-7.2, -1.25);
  g.lineTo(-7.2, 6);
  g.arc(0, 6, 7.2, Math.PI, 0, true);
  g.lineTo(7.2, -6);
  g.arc(2.4, -6, 4.8, 0, -Math.PI, true);
  g.lineTo(-2.4, 6);
  g.arc(0, 6, 2.4, Math.PI, 0, true);
  g.lineTo(2.4, -5.85);
  g.stroke();
  g.strokeStyle = teal;
  g.beginPath();
  g.moveTo(-7.2, -1.25);
  g.lineTo(-7.2, 6);
  g.arc(0, 6, 7.2, Math.PI, Math.PI * 0.5, true);
  g.stroke();
  g.restore();
  g.strokeStyle = coral;
  g.lineWidth = 2.05;
  for (const [x, y, dx, dy] of [[4.85,7.1,-2.4,0.35], [6.25,4.65,-1.7,-1.9], [9.2,4.15,0.6,-2.1]]) {
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + dx, y + dy);
    g.stroke();
  }
}

function render(createCanvas, width, height, palette) {
  const canvas = createCanvas(width, height);
  const g = canvas.getContext('2d');
  const size = width === height ? width : height * 0.94;
  g.translate((width - size) / 2, (height - size) / 2);
  g.scale(size / 28, size / 28);
  mark(g, palette);
  return canvas.toBuffer('image/png');
}

const check = process.argv.includes('--check');
const canvas = check ? null : createRequire(import.meta.url)('@napi-rs/canvas');
const pngSignature = '89504e470d0a1a0a';
let count = 0;
for (const [theme, palette] of Object.entries(themes)) {
  for (const [path, w, h] of [[theme, 28, 28], ['store/icons/' + theme, 120, 60]]) {
    const folder = new URL(path + '/', root);
    if (!check) await mkdir(folder, { recursive: true });
    for (const scale of scales) {
      const file = new URL('icon' + (scale === 1 ? '' : '@' + scale + 'x') + '.png', folder);
      const width = w * scale, height = h * scale;
      if (!check) await writeFile(file, render(canvas.createCanvas, width, height, palette));
      const png = await readFile(file);
      assert.equal(png.toString('hex', 0, 8), pngSignature, file.pathname);
      assert.equal(png.readUInt32BE(16), width, file.pathname);
      assert.equal(png.readUInt32BE(20), height, file.pathname);
      assert.equal(png[25], 6, 'Expected an RGBA icon at ' + file.pathname);
      count++;
    }
  }
}
console.log('Verified ' + count + ' light and dark icons for the editor and Marketplace.');
