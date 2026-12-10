// Loads the CT-derived assets: meta.json, anatomy.glb (meshopt) and the DRR volume.
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

async function fetchBuffer(url, onProgress) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (!res.body || !total) {
    const buf = await res.arrayBuffer();
    onProgress(1);
    return buf;
  }
  const reader = res.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    onProgress(Math.min(1, got / total));
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out.buffer;
}

async function gunzip(buf) {
  if (typeof DecompressionStream !== 'undefined') {
    const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  const { gunzipSync } = await import('three/addons/libs/fflate.module.js');
  return gunzipSync(new Uint8Array(buf));
}

function undelta(a, nx) {
  // reverse the byte-delta filter applied along x in tools/build_assets.py
  for (let r = 0; r < a.length; r += nx) {
    let acc = 0;
    for (let i = r; i < r + nx; i++) { acc = (acc + a[i]) & 255; a[i] = acc; }
  }
}

const V = '?v=petct1'; // change when assets/ct changes, so browsers drop cached copies

export async function loadAssets(base, onProgress = () => {}) {
  const meta = await (await fetch(base + 'meta.json' + V)).json();
  const parts = { glb: 0, vol: 0, frac: 0 };
  const report = () => onProgress(0.25 * parts.glb + 0.7 * parts.vol + 0.05 * parts.frac);
  const [glbBuf, volGz, fracGz] = await Promise.all([
    fetchBuffer(base + meta.meshes.file + V, p => { parts.glb = p; report(); }),
    fetchBuffer(base + meta.volume.file + V, p => { parts.vol = p; report(); }),
    fetchBuffer(base + meta.fracture.file + V, p => { parts.frac = p; report(); }),
  ]);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(glbBuf, base);

  const raw = await gunzip(volGz);
  const [nx, ny, nz] = meta.volume.dims;
  const n = nx * ny * nz;
  if (raw.length !== 3 * n) throw new Error('Volume size mismatch');
  const baseCh = raw.subarray(0, n);
  const excess = raw.subarray(n, 2 * n);
  const label = raw.subarray(2 * n, 3 * n);
  undelta(baseCh, nx);
  undelta(excess, nx);
  return { meta, gltf, volume: { base: baseCh, excess, label }, fracture: parseFracture(await gunzip(fracGz), meta.fracture) };
}

function parseFracture(raw, F) {
  const np = F.sdfProx.dims.reduce((a, b) => a * b);
  const nd = F.sdfDist.dims.reduce((a, b) => a * b);
  const i8 = new Int8Array(raw.buffer, raw.byteOffset, raw.length);
  const f32 = (start, count) => new Float32Array(raw.slice(start, start + count * 12).buffer);
  const off = np + nd;
  return {
    sdfProx: i8.slice(0, np),
    sdfDist: i8.slice(np, off),
    contactsProx: f32(off, F.contactsProx),
    contactsDist: f32(off + F.contactsProx * 12, F.contactsDist),
  };
}
