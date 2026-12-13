// Load test of the dynamic QR redirect (/q/:code). Simulates many phones (distinct client IPs via X-Forwarded-For,
// as seen behind the load balancer) scanning active, inactive and unknown plaques concurrently.
// Usage: node scripts/load-qr.mjs --base http://localhost:4000 --codes PLQ1,PLQ2 [--duration 20] [--concurrency 50]
// Exit code 1 if p95 exceeds the spec target (300 ms) or any 5xx occurs. Results are written to load-results/.
import fs from 'node:fs';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const BASE = arg('base', process.env.BASE ?? 'http://localhost:4000');
const CODES = arg('codes', process.env.CODES ?? '').split(',').filter(Boolean);
const DURATION = Number(arg('duration', 20)) * 1000;
const CONC = Number(arg('concurrency', 50));
const TARGET_P95 = Number(arg('target', 300));
const MAX_P99 = Number(arg('max-p99', 1000));
if (!CODES.length) { console.error('no plaque codes given (--codes)'); process.exit(2); }

const lat = [];
const status = {};
let errors = 0;
const ip = () => `10.${(Math.random() * 255) | 0}.${(Math.random() * 255) | 0}.${(Math.random() * 254 + 1) | 0}`;
const UA = ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 TMLoadTest', 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36 TMLoadTest'];

async function worker(end) {
  while (Date.now() < end) {
    const code = CODES[(Math.random() * CODES.length) | 0];
    const t = performance.now();
    try {
      const r = await fetch(`${BASE}/q/${code}`, { redirect: 'manual', headers: { 'x-forwarded-for': ip(), 'user-agent': UA[(Math.random() * 2) | 0] } });
      await r.arrayBuffer();
      lat.push(performance.now() - t);
      status[r.status] = (status[r.status] ?? 0) + 1;
    } catch { errors++; }
  }
}

const q = (p) => { const s = [...lat].sort((a, b) => a - b); return s.length ? +s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))].toFixed(1) : null; };
// warm-up (route cache) then measure
await Promise.all(CODES.map((c) => fetch(`${BASE}/q/${c}`, { redirect: 'manual', headers: { 'x-forwarded-for': ip() } }).catch(() => null)));
const started = Date.now();
await Promise.all(Array.from({ length: CONC }, () => worker(started + DURATION)));
const secs = (Date.now() - started) / 1000;
const res = {
  at: new Date().toISOString(), base: BASE, codes: CODES.length, concurrency: CONC, seconds: +secs.toFixed(1),
  requests: lat.length, rps: +(lat.length / secs).toFixed(0), status, networkErrors: errors,
  latencyMs: { p50: q(50), p90: q(90), p95: q(95), p99: q(99), max: q(100) }, targetP95Ms: TARGET_P95, maxP99Ms: MAX_P99,
};
const fivexx = Object.entries(status).filter(([k]) => k.startsWith('5')).reduce((n, [, v]) => n + v, 0);
res.pass = res.latencyMs.p95 !== null && res.latencyMs.p95 <= TARGET_P95 && res.latencyMs.p99 <= MAX_P99 && fivexx === 0 && errors === 0;
fs.mkdirSync('load-results', { recursive: true });
fs.writeFileSync(`load-results/qr-${res.at.replace(/[:.]/g, '-')}.json`, JSON.stringify(res, null, 2));
console.log(JSON.stringify(res, null, 2));
process.exit(res.pass ? 0 : 1);
