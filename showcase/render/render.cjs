// Renders the composition frame by frame with Playwright and encodes with FFmpeg.
// Usage:
//   node showcase/render/render.cjs --cut full   --out out/full-video.mp4 [--fps 30] [--from 0 --to 86]
//   node showcase/render/render.cjs --cut full   --stills 3,12.5,40 --outdir out/stills     (PNG check frames)
//   node showcase/render/render.cjs --cut cover  --png out/Trust-Match-Cover.png            (3840×2160 still)
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]] : a), []));
const cut = args.cut || 'full';
const fps = Number(args.fps || 30);
const url = 'file://' + path.resolve(__dirname, '../composition/index.html') + '?cut=' + cut;

(async () => {
  const browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--font-render-hinting=none', '--disable-lcd-text'] });
  const dsf = args.png ? 2 : 1;
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: dsf });
  page.on('pageerror', (e) => { console.error('page error:', e.message); process.exit(1); });
  await page.goto(url);
  await page.evaluate(() => window.SHOW.ready);
  const dur = await page.evaluate(() => window.SHOW.duration);
  const at = async (t) => { await page.evaluate((t) => window.SHOW.renderAt(t), t); };
  if (args.png) { await at(0.5); fs.mkdirSync(path.dirname(path.resolve(args.png)), { recursive: true }); await page.screenshot({ path: args.png }); console.log('✓', args.png); return browser.close(); }
  if (args.stills) {
    const dir = path.resolve(args.outdir || 'out/stills'); fs.mkdirSync(dir, { recursive: true });
    for (const s of String(args.stills).split(',').map(Number)) { await at(s); await page.screenshot({ path: path.join(dir, `${cut}-${s.toFixed(2)}.png`) }); }
    console.log('✓ stills in', dir); return browser.close();
  }
  const from = Number(args.from || 0), to = Math.min(Number(args.to || dur), dur);
  const out = path.resolve(args.out || `out/${cut}-video.mp4`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', args.preset || 'slow', '-crf', String(args.crf || 14), '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const n = Math.round((to - from) * fps);
  const t0 = Date.now();
  for (let i = 0; i < n; i++) {
    await at(from + i / fps);
    const buf = await page.screenshot({ type: 'jpeg', quality: 95 });
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
    if (i % 150 === 0) process.stdout.write(`frame ${i}/${n}  ${((Date.now() - t0) / 1000).toFixed(0)}s\n`);
  }
  ff.stdin.end();
  await new Promise((r) => ff.on('close', r));
  console.log('✓', out, `${n} frames in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
