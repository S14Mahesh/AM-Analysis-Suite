const $ = (s, root = document) => root.querySelector(s);
const input = $('#file-input'), folder = $('#folder-input'), zone = $('#drop-zone');
const workspace = $('#workspace'), list = $('#image-list'), saveDataBtn = $('#save-data-btn');
const items = [];
const controls = { polarity: $('#polarity'), solder: $('#solder-cut'), dark: $('#dark-cut'), area: $('#min-area') };
const FEATURE_BINS = 32, HISTOGRAM_SIZE = FEATURE_BINS * FEATURE_BINS;
const activeModel = window.SOLDERSCOPE_INITIAL_MODEL || null;
let renderVersion = 0;

function addFiles(files) {
  [...files].filter(file => file.type.startsWith('image/')).forEach(file => items.push({ file, url: URL.createObjectURL(file), guide: null }));
  if (!items.length) return;
  workspace.hidden = false; zone.hidden = true; saveDataBtn.disabled = true; render();
}
input.addEventListener('change', e => addFiles(e.target.files));
folder.addEventListener('change', e => addFiles(e.target.files));
for (const event of ['dragenter', 'dragover']) zone.addEventListener(event, e => { e.preventDefault(); zone.classList.add('dragging'); });
for (const event of ['dragleave', 'drop']) zone.addEventListener(event, e => { e.preventDefault(); zone.classList.remove('dragging'); });
zone.addEventListener('drop', e => addFiles(e.dataTransfer.files));

function components(mask, w, h, minArea) {
  const seen = new Uint8Array(mask.length), found = [];
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || seen[start]) continue;
    const stack = [start], points = []; seen[start] = 1;
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p / w) | 0;
      points.push(p); x0 = Math.min(x, x0); x1 = Math.max(x, x1); y0 = Math.min(y, y0); y1 = Math.max(y, y1);
      const neighbors = [x ? p - 1 : -1, x + 1 < w ? p + 1 : -1, y ? p - w : -1, y + 1 < h ? p + w : -1];
      for (const q of neighbors) if (q >= 0 && mask[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
    }
    if (points.length >= minArea) found.push({ points, x0, y0, x1, y1, area: points.length });
  }
  return found;
}

function paintPolygons(mask, polygons, w, h) {
  for (const polygon of polygons || []) {
    if (polygon.length < 3) continue;
    const xs = polygon.map(point => point[0]), ys = polygon.map(point => point[1]);
    const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(w - 1, Math.ceil(Math.max(...xs)));
    const y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(h - 1, Math.ceil(Math.max(...ys)));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      let inside = false;
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [xi, yi] = polygon[i], [xj, yj] = polygon[j];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-9) + xi) inside = !inside;
      }
      if (inside) mask[y * w + x] = 1;
    }
  }
  return mask;
}

function fillEnclosedVoids(mask, w, h) {
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let p = 0; p < mask.length; p++) if (mask[p]) { const x = p % w, y = (p / w) | 0; minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  if (maxX < 0) return mask;
  const x0 = Math.max(0, minX - 2), x1 = Math.min(w - 1, maxX + 2), y0 = Math.max(0, minY - 2), y1 = Math.min(h - 1, maxY + 2), bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const seen = new Uint8Array(bw * bh), queue = new Int32Array(bw * bh); let head = 0, tail = 0;
  const add = (x, y) => { const q = y * bw + x; if (!seen[q] && !mask[(y + y0) * w + x + x0]) { seen[q] = 1; queue[tail++] = q; } };
  for (let x = 0; x < bw; x++) { add(x, 0); add(x, bh - 1); }
  for (let y = 0; y < bh; y++) { add(0, y); add(bw - 1, y); }
  while (head < tail) { const q = queue[head++], x = q % bw, y = (q / bw) | 0; if (x) add(x - 1, y); if (x + 1 < bw) add(x + 1, y); if (y) add(x, y - 1); if (y + 1 < bh) add(x, y + 1); }
  const filled = mask.slice();
  for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) if (!seen[y * bw + x]) filled[(y + y0) * w + x + x0] = 1;
  return filled;
}

function learnPixelClasses(gray, contrast, guide) {
  if (!guide) return null;
  const models = new Map();
  for (let klass = 1; klass <= 6; klass++) {
    let n = 0, a = 0, b = 0;
    for (let p = 0; p < guide.length; p++) if (guide[p] === klass) { n++; a += gray[p]; b += contrast[p]; }
    if (n < 20) continue;
    const ma = a / n, mb = b / n; let va = 0, vb = 0;
    for (let p = 0; p < guide.length; p++) if (guide[p] === klass) { va += (gray[p] - ma) ** 2; vb += (contrast[p] - mb) ** 2; }
    models.set(klass, { ma, mb, va: Math.max(36, va / n), vb: Math.max(36, vb / n), n });
  }
  // Require a solder sample plus examples of at least one neighboring
  // material. The other material classes are optional and can be added when
  // the section contains visibly different component, pad, and PCB layers.
  if (!models.has(1) || ![2, 3, 4].some(klass => models.has(klass))) return null;
  const labels = new Uint8Array(gray.length), keys = [...models.keys()];
  for (let p = 0; p < gray.length; p++) {
    let best = Infinity, label = 0;
    for (const k of keys) { const m = models.get(k), da = gray[p] - m.ma, db = contrast[p] - m.mb; const score = da * da / m.va + db * db / m.vb + Math.log(m.va * m.vb); if (score < best) { best = score; label = k; } }
    labels[p] = label;
  }
  return { labels, models };
}

function featureBin(gray, contrast, p) {
  const g = Math.min(FEATURE_BINS - 1, Math.floor(gray[p] * FEATURE_BINS / 256));
  const c = Math.max(0, Math.min(FEATURE_BINS - 1, Math.floor((contrast[p] + 128) * FEATURE_BINS / 256)));
  return g * FEATURE_BINS + c;
}
function computeContrast(gray, w, h) {
  const stride = w + 1, integral = new Uint32Array((h + 1) * stride), contrast = new Int8Array(w * h);
  for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += gray[y * w + x]; integral[(y + 1) * stride + x + 1] = integral[y * stride + x + 1] + row; } }
  const radius = Math.max(2, Math.round(Math.min(w, h) * .03));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const xa = Math.max(0, x - radius), xb = Math.min(w - 1, x + radius), ya = Math.max(0, y - radius), yb = Math.min(h - 1, y + radius);
    const sum = integral[(yb + 1) * stride + xb + 1] - integral[ya * stride + xb + 1] - integral[(yb + 1) * stride + xa] + integral[ya * stride + xa];
    contrast[y * w + x] = Math.max(-128, Math.min(127, Math.round(sum / ((xb - xa + 1) * (yb - ya + 1)) - gray[y * w + x])));
  }
  return contrast;
}
function classifyWithModel(gray, contrast, model) {
  const classes = ['background', 'solder', 'void', 'crack'].filter(name => model.totals[name] > 0), tables = {};
  for (const name of classes) {
    const hist = model.histograms[name], total = model.totals[name], table = new Float32Array(HISTOGRAM_SIZE);
    for (let i = 0; i < HISTOGRAM_SIZE; i++) table[i] = Math.log((hist[i] + .5) / (total + .5 * HISTOGRAM_SIZE));
    tables[name] = table;
  }
  const labels = new Uint8Array(gray.length), classIds = { background: 0, solder: 1, void: 2, crack: 3 };
  for (let p = 0; p < gray.length; p++) {
    const bin = featureBin(gray, contrast, p); let best = -Infinity, winner = 0;
    for (const name of classes) { const score = tables[name][bin] + Math.log(model.totals[name] / model.totalPixels); if (score > best) { best = score; winner = classIds[name]; } }
    labels[p] = winner;
  }
  return labels;
}
async function analyze(item) {
  const image = new Image(); image.src = item.url; await image.decode();
  item.originalWidth = image.naturalWidth; item.originalHeight = image.naturalHeight;
  const scale = Math.min(1, 1400 / image.width, 1100 / image.height), w = Math.max(1, Math.round(image.width * scale)), h = Math.max(1, Math.round(image.height * scale));
  const source = document.createElement('canvas'); source.width = w; source.height = h;
  const src = source.getContext('2d', { willReadFrequently: true }); src.drawImage(image, 0, 0, w, h);
  const original = src.getImageData(0, 0, w, h), pixels = original.data, n = w * h, gray = new Uint8Array(n);
  for (let p = 0; p < n; p++) gray[p] = Math.round(.299 * pixels[p * 4] + .587 * pixels[p * 4 + 1] + .114 * pixels[p * 4 + 2]);
  const localContrast = computeContrast(gray, w, h);
  const learned = learnPixelClasses(gray, localContrast, item.guide), bright = controls.polarity.value === 'bright', cut = +controls.solder.value;
  const trainedLabels = activeModel ? classifyWithModel(gray, localContrast, activeModel) : null;
  const raw = new Uint8Array(n), hasSolderOutline = !!item.regions?.solder?.length;
  if (hasSolderOutline) paintPolygons(raw, item.regions.solder, w, h);
  else if (trainedLabels) { for (let p = 0; p < n; p++) raw[p] = trainedLabels[p] === 1 ? 1 : 0; }
  else if (learned) { for (let p = 0; p < n; p++) raw[p] = learned.labels[p] === 1 ? 1 : 0; }
  else { for (let p = 0; p < n; p++) raw[p] = bright ? gray[p] >= cut : gray[p] <= cut; }
  // A small closing joins the solder mask across tiny edge gaps.
  const dil = new Uint8Array(n), closed = new Uint8Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { let v = 0; for (let yy = -1; yy <= 1; yy++) for (let xx = -1; xx <= 1; xx++) v |= raw[(y + yy) * w + x + xx]; dil[y * w + x] = v; }
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { let v = 1; for (let yy = -1; yy <= 1; yy++) for (let xx = -1; xx <= 1; xx++) v &= dil[(y + yy) * w + x + xx]; closed[y * w + x] = v; }
  let bodies = components(closed, w, h, Math.max(80, Math.floor(n * .0005)));
  if (!bodies.length) bodies = components(closed, w, h, 1).sort((a, b) => b.area - a.area).slice(0, 1);
  if (trainedLabels && !hasSolderOutline && bodies.length) bodies = bodies.sort((a, b) => b.area - a.area).slice(0, 1);
  const rawSolder = new Uint8Array(n); for (const body of bodies) for (const p of body.points) rawSolder[p] = 1;
  // Only keep learned solder components that touch a user-painted solder sample.
  if (learned) {
    const seededBodies = bodies.filter(body => body.points.some(p => item.guide[p] === 1));
    if (seededBodies.length) { rawSolder.fill(0); for (const body of seededBodies) for (const p of body.points) rawSolder[p] = 1; }
  }
  const grossSolder = fillEnclosedVoids(rawSolder, w, h); let solderPx = 0; for (const value of grossSolder) solderPx += value;
  const candidate = new Uint8Array(n);
  for (let p = 0; p < n; p++) {
    const localDefect = bright ? (gray[p] <= 190 && localContrast[p] >= 20) : (gray[p] >= 65 && localContrast[p] <= -20);
    candidate[p] = grossSolder[p] && (bright ? gray[p] <= +controls.dark.value || localDefect : gray[p] >= +controls.dark.value || localDefect) ? 1 : 0;
  }
  const hasManualDefects = !!item.regions?.void?.length || !!item.regions?.crack?.length;
  const features = hasManualDefects ? [] : components(candidate, w, h, +controls.area.value), voidMask = new Uint8Array(n), crackMask = new Uint8Array(n); let voidPx = 0, crackPx = 0;
  const modelHasVoid = !!activeModel?.totals?.void, modelHasCrack = !!activeModel?.totals?.crack;
  for (const feature of features) {
    const bw = feature.x1 - feature.x0 + 1, bh = feature.y1 - feature.y0 + 1, elongated = Math.max(bw, bh) / Math.max(1, Math.min(bw, bh)) >= 3.2 && Math.max(bw, bh) >= 10;
    if (elongated && !modelHasCrack) { for (const p of feature.points) crackMask[p] = 1; crackPx += feature.area; }
    else if (!elongated && !modelHasVoid) { for (const p of feature.points) voidMask[p] = 1; voidPx += feature.area; }
  }
  if (trainedLabels && grossSolder) for (let p = 0; p < n; p++) if (grossSolder[p]) {
    if (trainedLabels[p] === 2 && modelHasVoid) { voidMask[p] = 1; crackMask[p] = 0; }
    if (trainedLabels[p] === 3 && modelHasCrack) { crackMask[p] = 1; voidMask[p] = 0; }
  }
  // When a reviewer paints defect examples, the browser learns their local pixel signature.
  if (learned) for (let p = 0; p < n; p++) if (grossSolder[p]) {
    if (learned.models.has(5) && learned.labels[p] === 5) { voidMask[p] = 1; crackMask[p] = 0; }
    if (learned.models.has(6) && learned.labels[p] === 6) { crackMask[p] = 1; voidMask[p] = 0; }
  }
  if (item.regions) {
    const markedVoids = paintPolygons(new Uint8Array(n), item.regions.void, w, h);
    const markedCracks = paintPolygons(new Uint8Array(n), item.regions.crack, w, h);
    for (let p = 0; p < n; p++) if (grossSolder[p]) {
      if (markedVoids[p]) { voidMask[p] = 1; crackMask[p] = 0; }
      if (markedCracks[p]) { crackMask[p] = 1; voidMask[p] = 0; }
    }
  }
  voidPx = 0; crackPx = 0; for (let p = 0; p < n; p++) { voidPx += voidMask[p]; crackPx += crackMask[p]; }
  const result = document.createElement('canvas'); result.width = w; result.height = h; const out = result.getContext('2d');
  const overlay = new ImageData(new Uint8ClampedArray(pixels), w, h);
  for (let p = 0; p < n; p++) {
    let color = rawSolder[p] ? [45, 178, 245] : null;
    if (voidMask[p]) color = [242, 65, 75]; if (crackMask[p]) color = [255, 177, 50];
    if (color) for (let k = 0; k < 3; k++) overlay.data[p * 4 + k] = Math.round(overlay.data[p * 4 + k] * .4 + color[k] * .6);
  }
  out.putImageData(overlay, 0, 0);
  const voidPct = solderPx ? 100 * (voidPx + crackPx) / solderPx : 0;
  Object.assign(item, { source, sourceData: original, canvas: result, width: w, height: h, solderPx, voidPx, crackPx, voidPct, solderPct: solderPx ? Math.max(0, 100 - voidPct) : 0, crack: crackPx > 0, class3Conforms: solderPx ? voidPct <= 25 : null, noSolder: !solderPx, learned: !!learned, trained: !!trainedLabels, manualRegions: hasSolderOutline || !!item.regions?.void?.length || !!item.regions?.crack?.length });
}

function escapeHtml(text) { return text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function makeCard(item, index) {
  return `<article class="image-card" data-index="${index}"><div class="image-head"><div class="image-name">${escapeHtml(item.file.webkitRelativePath || item.file.name)}</div><span class="pill ${item.noSolder ? 'review' : item.class3Conforms ? 'pass' : 'fail'}">${item.noSolder ? 'REVIEW MASK' : `CLASS 3: ${item.class3Conforms ? 'YES' : 'NO'}`}</span></div>
  <div class="image-content"><div><div class="canvas-wrap"><canvas class="result-canvas" id="result-${index}"></canvas></div><div class="guide-area" id="guide-area-${index}" hidden><div class="guide-toolbar"><select class="region-class" aria-label="Region to outline"><option value="solder">Outline solder</option><option value="void">Mark void</option><option value="crack">Mark crack</option></select><button class="button secondary finish-region">Close region</button><button class="button secondary undo-point">Undo point</button><button class="text-button clear-regions">Clear outlines</button><button class="button secondary apply-guide">Apply outlines</button></div><div class="guide-legend"><i style="background:#2db2f5"></i>Solder <i style="background:#f2414b"></i>Void <i style="background:#ffb132"></i>Crack</div><canvas class="guide-canvas" id="guide-${index}"></canvas><small class="guide-hint">Click around the solder boundary to place points, then click Close region. Repeat for each void or crack. You can undo the last point before closing. Copper pads, component, and PCB stay outside the solder outline. Apply outlines to update measurements.</small></div></div>
  <div class="stats"><button class="button secondary full guide-toggle">Guide this image</button><div class="stat"><span>Solder area</span><b>${item.solderPct.toFixed(2)}%</b></div><div class="stat"><span>Void area</span><b>${item.voidPct.toFixed(2)}%</b></div><div class="stat"><span>Crack-like feature</span><b>${item.crack ? 'Yes' : 'No'}</b></div><div class="stat"><span>Class 3 check (25% void limit)</span><b>${item.class3Conforms === null ? 'Review mask' : item.class3Conforms ? 'Yes' : 'No'}</b></div><div class="legend"><i class="swatch" style="background:#2db2f5"></i>Solder &nbsp;<i class="swatch" style="background:#f2414b"></i>Void &nbsp;<i class="swatch" style="background:#ffb132"></i>Crack-like</div></div></div></article>`;
}

function bindGuides() {
  list.querySelectorAll('.image-card').forEach(card => {
    const index = +card.dataset.index, item = items[index], area = $('.guide-area', card), canvas = $(`#guide-${index}`);
    $('.guide-toggle', card).addEventListener('click', () => { area.hidden = !area.hidden; if (!area.hidden) drawGuidePreview(item, canvas); });
    const mode = $('.region-class', card);
    item.regions ||= { solder: [], void: [], crack: [] };
    item.pendingRegion = [];
    const refreshPreview = () => drawGuidePreview(item, canvas, item.pendingRegion, mode.value);
    mode.addEventListener('change', () => { item.pendingRegion = []; refreshPreview(); });
    canvas.addEventListener('click', event => {
      const point = guidePoint(event, item, canvas);
      if (!point) return;
      item.pendingRegion.push(point); refreshPreview();
    });
    $('.undo-point', card).addEventListener('click', () => { item.pendingRegion.pop(); refreshPreview(); });
    $('.finish-region', card).addEventListener('click', () => {
      if (item.pendingRegion.length < 3) { $('.guide-hint', card).textContent = 'Add at least three points, then close the region.'; return; }
      item.regions[mode.value].push(item.pendingRegion); item.pendingRegion = [];
      $('.guide-hint', card).textContent = 'Region closed. Add another region or apply the outlines.'; refreshPreview();
    });
    $('.clear-regions', card).addEventListener('click', () => { item.regions = { solder: [], void: [], crack: [] }; item.pendingRegion = []; $('.guide-hint', card).textContent = 'Outlines cleared. Click around the solder boundary to start.'; refreshPreview(); });
    $('.apply-guide', card).addEventListener('click', async () => { await render(); const updated = $(`#guide-area-${index}`); updated.hidden = false; drawGuidePreview(item, $(`#guide-${index}`)); });
  });
}
function guidePoint(event, item, canvas) {
  const rect = canvas.getBoundingClientRect(), scale = Math.min(rect.width / item.width, rect.height / item.height);
  if (!scale) return null;
  const x = event.clientX - rect.left - (rect.width - item.width * scale) / 2;
  const y = event.clientY - rect.top - (rect.height - item.height * scale) / 2;
  if (x < 0 || y < 0 || x >= item.width * scale || y >= item.height * scale) return null;
  return [x / scale, y / scale];
}
function drawGuidePreview(item, canvas, pending = [], pendingClass = 'solder') {
  if (!item.sourceData) return;
  if (canvas.width !== item.width) canvas.width = item.width;
  if (canvas.height !== item.height) canvas.height = item.height;
  const ctx = canvas.getContext('2d'); ctx.putImageData(item.sourceData, 0, 0);
  const colors = { solder: '#2db2f5', void: '#f2414b', crack: '#ffb132' };
  for (const key of Object.keys(colors)) for (const polygon of item.regions?.[key] || []) drawPolygon(ctx, polygon, colors[key], true);
  if (pending.length) drawPolygon(ctx, pending, colors[pendingClass], false);
}
function drawPolygon(ctx, points, color, closed) {
  ctx.save(); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = Math.max(3, ctx.canvas.width / 400); ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]); for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
  if (closed) { ctx.closePath(); ctx.globalAlpha = .3; ctx.fill(); ctx.globalAlpha = 1; }
  ctx.stroke(); for (const [x, y] of points) { ctx.beginPath(); ctx.arc(x, y, Math.max(4, ctx.canvas.width / 250), 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}

async function render() {
  const version = ++renderVersion; saveDataBtn.disabled = true; list.innerHTML = '<p class="control-note">Analyzing locally…</p>';
  for (const item of items) { try { await analyze(item); } catch (error) { Object.assign(item, { solderPx: 0, voidPx: 0, crackPx: 0, voidPct: 0, solderPct: 0, crack: false, class3Conforms: null, noSolder: true }); } }
  if (version !== renderVersion) return;
  list.innerHTML = items.map(makeCard).join('');
  items.forEach((item, i) => { const canvas = $(`#result-${i}`); if (item.canvas) { canvas.width = item.width; canvas.height = item.height; canvas.getContext('2d').drawImage(item.canvas, 0, 0); } });
  const cracks = items.filter(item => item.crack).length, valid = items.filter(item => !item.noSolder), meanVoid = valid.length ? valid.reduce((sum, item) => sum + item.voidPct, 0) / valid.length : 0;
  $('#image-count').textContent = `${items.length} image${items.length === 1 ? '' : 's'}`;
  const class3Yes = valid.filter(item => item.class3Conforms).length;
  $('#summary').innerHTML = `<div><b>${class3Yes}/${valid.length}</b>Class 3 yes</div><div><b>${meanVoid.toFixed(2)}%</b>mean void area</div><div><b>${cracks}</b>crack flags</div>`;
  saveDataBtn.disabled = items.some(item => !item.canvas);
  bindGuides();
}

async function fileAsDataUrl(file) {
  const bytes = new Uint8Array(await file.arrayBuffer()); let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  return `data:${file.type || 'application/octet-stream'};base64,${btoa(binary)}`;
}
const encoder = new TextEncoder();
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => { let c = value; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); return c >>> 0; });
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function pngWithDpi(png, dpi = 300) {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength); let offset = 8, inserted = false, outputLength = 8;
  const chunk = new Uint8Array(21), chunkView = new DataView(chunk.buffer), ppm = Math.round(dpi / .0254);
  chunkView.setUint32(0, 9, false); chunk.set(encoder.encode('pHYs'), 4); chunkView.setUint32(8, ppm, false); chunkView.setUint32(12, ppm, false); chunk[16] = 1;
  chunkView.setUint32(17, crc32(chunk.subarray(4, 17)), false);
  const chunks = [png.subarray(0, 8)];
  while (offset + 12 <= png.length) {
    const length = view.getUint32(offset, false), end = offset + length + 12;
    if (end > png.length) throw new Error('The result image PNG is malformed.');
    const type = String.fromCharCode(...png.subarray(offset + 4, offset + 8));
    if (type !== 'pHYs') { const current = png.subarray(offset, end); chunks.push(current); outputLength += current.length; }
    if (type === 'IHDR') { chunks.push(chunk); outputLength += chunk.length; inserted = true; }
    offset = end;
  }
  if (!inserted) throw new Error('Could not add 300 DPI metadata to the result image.');
  const out = new Uint8Array(outputLength); let cursor = 0; for (const part of chunks) { out.set(part, cursor); cursor += part.length; } return out;
}
function canvasBlob(canvas, type = 'image/png') {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not render a result PNG.')), type));
}
async function comparisonPng(item) {
  const scale = Math.min(1, 3000 / item.originalWidth, 3000 / item.originalHeight, Math.sqrt(5500000 / (item.originalWidth * item.originalHeight)));
  const imageWidth = Math.max(1, Math.round(item.originalWidth * scale)), imageHeight = Math.max(1, Math.round(item.originalHeight * scale));
  const pad = Math.max(18, Math.round(imageWidth * .045)), gap = pad;
  const headerHeight = Math.max(64, Math.round(imageWidth * .13)), captionHeight = Math.max(34, Math.round(imageWidth * .08));
  const statsWidth = Math.max(320, Math.round(imageWidth * .64)), width = pad * 4 + imageWidth * 2 + statsWidth;
  const rowHeight = Math.max(42, Math.round(imageWidth * .095));
  const statsHeight = Math.ceil(pad * 1.5 + rowHeight * 4 + pad * .8 + 63);
  const panelHeight = Math.max(imageHeight, statsHeight), height = headerHeight + pad * 2 + panelHeight + captionHeight;
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d'); ctx.fillStyle = '#f1f3f0'; ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(pad, pad / 2, width - pad * 2, headerHeight - pad / 2);
  const fileName = item.file.webkitRelativePath || item.file.name, badge = item.noSolder ? 'REVIEW MASK' : `CLASS 3: ${item.class3Conforms ? 'YES' : 'NO'}`;
  const badgeWidth = Math.max(122, imageWidth * .25);
  ctx.fillStyle = '#182522'; ctx.font = `bold ${Math.max(16, Math.round(imageWidth * .035))}px Arial`;
  ctx.fillText(fileName, pad * 1.5, pad / 2 + headerHeight * .62, width - pad * 3 - badgeWidth);
  ctx.fillStyle = item.noSolder ? '#fbf1d9' : item.class3Conforms ? '#e5f5ec' : '#fde9e8';
  ctx.fillRect(width - pad - badgeWidth, pad, badgeWidth, headerHeight - pad);
  ctx.fillStyle = item.noSolder ? '#76591f' : item.class3Conforms ? '#17663b' : '#a72f2c';
  ctx.font = `bold ${Math.max(12, Math.round(imageWidth * .025))}px Arial`; ctx.textAlign = 'center'; ctx.fillText(badge, width - pad - badgeWidth / 2, pad + (headerHeight - pad) / 2 + Math.max(4, imageWidth * .008)); ctx.textAlign = 'left';

  const imageY = headerHeight + pad, originalX = pad, segmentedX = pad * 2 + imageWidth, statsX = segmentedX + imageWidth + pad;
  ctx.fillStyle = '#151c1a'; ctx.fillRect(originalX, imageY, imageWidth, panelHeight); ctx.fillRect(segmentedX, imageY, imageWidth, panelHeight);
  const inset = Math.max(8, Math.round(imageWidth * .02)), original = new Image(); original.src = item.url; await original.decode();
  ctx.imageSmoothingEnabled = true;
  const fitScale = Math.min((imageWidth - inset * 2) / item.originalWidth, (panelHeight - inset * 2) / item.originalHeight);
  const drawWidth = item.originalWidth * fitScale, drawHeight = item.originalHeight * fitScale;
  const drawX = (imageWidth - drawWidth) / 2, drawY = (panelHeight - drawHeight) / 2;
  ctx.drawImage(original, originalX + drawX, imageY + drawY, drawWidth, drawHeight);
  ctx.drawImage(item.canvas, segmentedX + drawX, imageY + drawY, drawWidth, drawHeight);
  ctx.fillStyle = '#53635c'; ctx.font = `600 ${Math.max(12, Math.round(imageWidth * .026))}px Arial`;
  ctx.fillText('ORIGINAL', originalX, imageY + panelHeight + captionHeight * .7);
  ctx.fillText('SEGMENTED RESULT', segmentedX, imageY + panelHeight + captionHeight * .7);

  ctx.fillStyle = '#ffffff'; ctx.fillRect(statsX, imageY, statsWidth, panelHeight);
  const left = statsX + gap, right = statsX + statsWidth - gap;
  let y = imageY + gap * 1.5;
  ctx.fillStyle = '#182522'; ctx.font = `bold ${Math.max(14, Math.round(imageWidth * .03))}px Arial`;
  const rows = [['Solder area', `${item.solderPct.toFixed(2)}%`], ['Void area', `${item.voidPct.toFixed(2)}%`], ['Crack-like feature', item.crack ? 'Yes' : 'No'], ['Class 3 check (25% limit)', item.class3Conforms === null ? 'Review' : item.class3Conforms ? 'Yes' : 'No']];
  for (const [label, value] of rows) {
    ctx.fillStyle = '#66746e'; ctx.font = `${Math.max(12, Math.round(imageWidth * .023))}px Arial`; ctx.fillText(label, left, y + rowHeight * .55, statsWidth * .62);
    ctx.fillStyle = '#182522'; ctx.font = `bold ${Math.max(13, Math.round(imageWidth * .026))}px Arial`; ctx.textAlign = 'right'; ctx.fillText(value, right, y + rowHeight * .55); ctx.textAlign = 'left';
    ctx.strokeStyle = '#e7ebe7'; ctx.beginPath(); ctx.moveTo(left, y + rowHeight); ctx.lineTo(right, y + rowHeight); ctx.stroke(); y += rowHeight;
  }
  y += gap * .8;
  const legend = [['#2db2f5', 'Solder'], ['#f2414b', 'Void'], ['#ffb132', 'Crack-like']];
  ctx.font = `${Math.max(11, Math.round(imageWidth * .021))}px Arial`;
  for (const [color, label] of legend) { ctx.fillStyle = color; ctx.fillRect(left, y, 12, 12); ctx.fillStyle = '#53635c'; ctx.fillText(label, left + 18, y + 11); y += 21; }
  return { bytes: pngWithDpi(new Uint8Array(await (await canvasBlob(canvas)).arrayBuffer())), width, height };
}
function dosDateTime(date = new Date()) {
  return { time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2), date: ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate() };
}
async function deflateRaw(bytes) {
  if (typeof CompressionStream === 'undefined') return { method: 0, bytes };
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return { method: 8, bytes: new Uint8Array(await new Response(stream).arrayBuffer()) };
  } catch (_) { return { method: 0, bytes }; }
}
async function makeZip(files) {
  const locals = [], centrals = []; let offset = 0; const stamp = dosDateTime();
  for (const file of files) {
    const name = encoder.encode(file.name), data = file.bytes, compressed = await deflateRaw(data), crc = crc32(data);
    const local = new Uint8Array(30 + name.length), lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(8, compressed.method, true);
    lv.setUint16(10, stamp.time, true); lv.setUint16(12, stamp.date, true); lv.setUint32(14, crc, true); lv.setUint32(18, compressed.bytes.length, true); lv.setUint32(22, data.length, true); lv.setUint16(26, name.length, true); local.set(name, 30);
    locals.push(local, compressed.bytes);
    const central = new Uint8Array(46 + name.length), cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(10, compressed.method, true);
    cv.setUint16(12, stamp.time, true); cv.setUint16(14, stamp.date, true); cv.setUint32(16, crc, true); cv.setUint32(20, compressed.bytes.length, true); cv.setUint32(24, data.length, true); cv.setUint16(28, name.length, true); cv.setUint32(42, offset, true); central.set(name, 46);
    centrals.push(central); offset += local.length + compressed.bytes.length;
  }
  const centralOffset = offset, centralSize = centrals.reduce((sum, block) => sum + block.length, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true); ev.setUint32(12, centralSize, true); ev.setUint32(16, centralOffset, true);
  return new Blob([...locals, ...centrals, end], { type: 'application/zip' });
}
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob), link = document.createElement('a'); link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
saveDataBtn.addEventListener('click', async () => {
  if (!items.length) return;
  saveDataBtn.disabled = true; saveDataBtn.textContent = 'Preparing data…';
  try {
    const files = [], results = [], trainingExampleIndexes = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i], base = item.file.name.replace(/[^a-z0-9._-]+/gi, '_'), prefix = String(i + 1).padStart(3, '0');
      const stem = base.replace(/\.[^.]+$/, ''), resultName = items.length === 1 ? `${stem}-comparison-300dpi.png` : `results/${prefix}-${stem}-comparison-300dpi.png`, image = await comparisonPng(item);
      files.push({ name: resultName, bytes: image.bytes });
      const resultEntry = {
        filename: item.file.webkitRelativePath || item.file.name, mimeType: item.file.type || 'application/octet-stream',
        sourceImageDataUrl: await fileAsDataUrl(item.file), sourceImageSize: { width: item.originalWidth, height: item.originalHeight },
        annotationGridSize: { width: item.width, height: item.height }, resultImageFile: resultName, resultLayout: 'original | segmented result | measurements', resultDpi: 300,
        resultImageSize: { width: image.width, height: image.height },
        measured: { solderPercent: item.solderPct, voidPercent: item.voidPct, crackDetected: item.crack, class3Conforms: item.class3Conforms },
        annotations: item.regions?.solder?.length ? { solder: item.regions.solder, void: item.regions.void || [], crack: item.regions.crack || [] } : null
      };
      results.push(resultEntry);
      if (resultEntry.annotations) trainingExampleIndexes.push(i);
    }
    const packageData = { format: 'SolderScope results and training data', version: 1, exportedAt: new Date().toISOString(), resultDpi: 300,
      annotationGuide: 'Polygon points are [x,y] in annotationGridSize coordinates. Solder, void, and crack polygons are reviewer-provided labels. Only results listed in trainingExampleIndexes have reviewer outlines.', results, trainingExampleIndexes };
    const jsonName = `solderscope-data-${new Date().toISOString().slice(0, 10)}.json`;
    const jsonBlob = new Blob([JSON.stringify(packageData, null, 2)], { type: 'application/json' });
    if (items.length === 1) {
      downloadBlob(new Blob([files[0].bytes], { type: 'image/png' }), files[0].name.split('/').pop());
      downloadBlob(jsonBlob, jsonName);
    } else {
      files.push({ name: 'solderscope-training.json', bytes: encoder.encode(JSON.stringify(packageData, null, 2)) });
      downloadBlob(await makeZip(files), `solderscope-data-${new Date().toISOString().slice(0, 10)}.zip`);
    }
  } catch (error) { alert(`Could not save data: ${error.message}`); }
  finally { saveDataBtn.disabled = false; saveDataBtn.textContent = 'Save data'; }
});

controls.solder.addEventListener('input', () => { $('#solder-out').textContent = controls.solder.value; render(); });
controls.dark.addEventListener('input', () => { $('#dark-out').textContent = controls.dark.value; render(); });
controls.area.addEventListener('input', () => { $('#area-out').textContent = `${controls.area.value} px`; render(); });
controls.polarity.addEventListener('change', render);
$('#reset-btn').addEventListener('click', () => { controls.polarity.value = 'bright'; controls.solder.value = 105; controls.dark.value = 145; controls.area.value = 12; $('#solder-out').textContent = '105'; $('#dark-out').textContent = '145'; $('#area-out').textContent = '12 px'; render(); });
