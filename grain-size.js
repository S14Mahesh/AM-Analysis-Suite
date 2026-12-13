'use strict';
const $ = (s, r = document) => r.querySelector(s);
const zone = $('#drop-zone'), input = $('#file-input'), folder = $('#folder-input'), workspace = $('#workspace'), list = $('#image-list');
const lineInput = $('#line-count'), saveBtn = $('#save-pdf-btn');
let items = [], urls = [];
function addFiles(files) {
  for (const file of files) if (file.type.startsWith('image/')) { const url = URL.createObjectURL(file); urls.push(url); items.push({ file, url, hits: null }); }
  if (!items.length) return;
  workspace.hidden = false; zone.hidden = true; render();
}
input.addEventListener('change', e => addFiles(e.target.files)); folder.addEventListener('change', e => addFiles(e.target.files));
for (const event of ['dragenter', 'dragover']) zone.addEventListener(event, e => { e.preventDefault(); zone.classList.add('dragging'); });
for (const event of ['dragleave', 'drop']) zone.addEventListener(event, e => { e.preventDefault(); zone.classList.remove('dragging'); });
zone.addEventListener('drop', e => addFiles(e.dataTransfer.files));
$('#reset-btn').addEventListener('click', () => { urls.forEach(URL.revokeObjectURL); urls = []; items = []; input.value = ''; folder.value = ''; workspace.hidden = true; zone.hidden = false; });
lineInput.addEventListener('change', () => { $('#line-out').value = `${lineInput.value} per direction`; render(); });
function esc(s) { return s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function values(item) {
  const factor = item.scaleUmPerPx, lines = Number(lineInput.value);
  if (!(factor > 0) || !(item.width > 0)) return null;
  const lengthMm = lines * (item.width + item.height) * factor / 1000;
  const count = (item.hits || []).reduce((sum, hit) => sum + hit.weight, 0);
  if (!(count > 0) || !(lengthMm > 0)) return { lengthMm, count, valid: false };
  const pL = count / lengthMm, interceptUm = 1000 / pL, G = 6.643856 * Math.log10(pL) - 3.288;
  return { lengthMm, count, pL, interceptUm, G, valid: true };
}
function detectHits(item) {
  const maxSide = 1800, scale = Math.min(1, maxSide / item.width, maxSide / item.height);
  const w = Math.max(1, Math.round(item.width * scale)), h = Math.max(1, Math.round(item.height * scale));
  const source = document.createElement('canvas'); source.width = w; source.height = h;
  const ctx = source.getContext('2d', { willReadFrequently: true }); ctx.drawImage(item.image, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h).data, gray = new Uint8Array(w*h);
  for (let p=0; p<gray.length; p++) gray[p]=Math.round(.299*data[p*4]+.587*data[p*4+1]+.114*data[p*4+2]);
  const n = Number(lineInput.value), hits=[];
  const scan = (orientation, fixed) => {
    const length = orientation==='h' ? w : h, fixedAt = Math.round(fixed*(orientation==='h'?h:w));
    const gradient = new Float32Array(length);
    for (let t=3; t<length-3; t++) {
      const a=orientation==='h'?(fixedAt-2)*w+t:fixedAt*w+t-2;
      const b=orientation==='h'?(fixedAt+2)*w+t:fixedAt*w+t+2;
      gradient[t]=Math.abs(gray[b]-gray[a]);
    }
    const vals=Array.from(gradient).filter(v=>v>0).sort((a,b)=>a-b), median=vals[Math.floor(vals.length/2)]||0;
    const deviations=vals.map(v=>Math.abs(v-median)).sort((a,b)=>a-b), mad=deviations[Math.floor(deviations.length/2)]||0;
    const threshold=Math.max(14,median+3*mad), minGap=Math.max(4,Math.round(length*.002)); let last=-minGap;
    for(let t=4;t<length-4;t++) if(gradient[t]>=threshold&&gradient[t]>=gradient[t-1]&&gradient[t]>gradient[t+1]&&t-last>=minGap){
      hits.push({x:orientation==='h'?t/scale:fixed*item.width,y:orientation==='h'?fixed*item.height:t/scale,weight:1,manual:false}); last=t;
    }
  };
  for(let i=1;i<=n;i++){scan('h',i/(n+1));scan('v',i/(n+1));}
  item.hits=hits; item.autoHitCount=hits.length; item.hitLineCount=n; item.selectedHit=-1;
}
function drawGrid(canvas, item) {
  const ctx = canvas.getContext('2d'); canvas.width = item.width; canvas.height = item.height; ctx.drawImage(item.image, 0, 0);
  const viewport=canvas.closest('.image-viewport'),fit=Math.min(viewport.clientWidth/item.width,viewport.clientHeight/item.height,1),zoom=item.zoom||1;
  canvas.style.width=`${item.width*fit*zoom}px`;canvas.style.height=`${item.height*fit*zoom}px`;viewport.classList.toggle('zoomed',zoom>1);
  const n = Number(lineInput.value); ctx.save(); ctx.strokeStyle = '#ffb132'; ctx.lineWidth = Math.max(1, item.width / 900); ctx.setLineDash([Math.max(3,item.width/120),Math.max(2,item.width/180)]);
  for (let i = 1; i <= n; i++) { const x = i * item.width / (n + 1), y = i * item.height / (n + 1); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, item.height); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(item.width, y); ctx.stroke(); }
  const pts = item.calibrationPoints || [];
  if (pts.length) { ctx.setLineDash([]); ctx.strokeStyle = '#fff'; ctx.fillStyle = '#11a981'; ctx.lineWidth = Math.max(2,item.width/500); if (pts.length === 2) { ctx.beginPath(); ctx.moveTo(...pts[0]); ctx.lineTo(...pts[1]); ctx.stroke(); } for (const [x,y] of pts) { ctx.beginPath(); ctx.arc(x,y,Math.max(5,item.width/180),0,Math.PI*2); ctx.fill(); ctx.stroke(); } }
  const displayRatio=canvas.width/(canvas.getBoundingClientRect().width||canvas.width), markerRadius=Math.max(6,6*displayRatio), markerFont=Math.max(10,10*displayRatio);
  for(let i=0;i<(item.hits||[]).length;i++){const hit=item.hits[i];ctx.beginPath();ctx.fillStyle=hit.manual?'#2586d1':'#16a879';ctx.strokeStyle=i===item.selectedHit?'#fff':'#10231d';ctx.lineWidth=Math.max(1,2*displayRatio);ctx.arc(hit.x,hit.y,markerRadius,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.fillStyle='#fff';ctx.font=`bold ${markerFont}px Arial`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(hit.weight===1.5?'1½':String(hit.weight),hit.x,hit.y);}
  ctx.restore();
}
async function load(item) { if (item.image) return; item.image = new Image(); item.image.src = item.url; await item.image.decode(); item.width = item.image.naturalWidth; item.height = item.image.naturalHeight; }
async function render() {
  await Promise.all(items.map(load));
  for (const item of items) if (item.scaleUmPerPx>0 && (!item.hits || item.hitLineCount!==Number(lineInput.value))) detectHits(item);
  list.innerHTML = items.map((item,i) => {
    const v = values(item), status = v?.valid ? `G ${v.G.toFixed(2)}` : item.scaleUmPerPx ? 'CHECK POINTS' : 'CALIBRATE';
    const calibrated = item.scaleUmPerPx > 0;
    const pointNote = item.calibrating ? `Click ${2-(item.calibrationPoints||[]).length} endpoint${(item.calibrationPoints||[]).length ? '' : 's'} on the scale bar` : calibrated ? `Calibrated: ${item.scaleUmPerPx.toFixed(5)} µm/px` : 'Not calibrated';
    const selected=item.hits?.[item.selectedHit];
    const zoom=item.zoom||1;
    return `<article class="image-card" data-i="${i}"><div class="image-head"><div class="image-name">${esc(item.file.webkitRelativePath || item.file.name)}</div><span class="pill ${v?.valid?'pass':'review'}">${status}</span></div><div class="image-content"><div><div class="zoom-toolbar"><span>Image zoom</span><button type="button" class="button secondary zoom-out" aria-label="Zoom out" ${zoom<=.5?'disabled':''}>−</button><output>${Math.round(zoom*100)}%</output><button type="button" class="button secondary zoom-in" aria-label="Zoom in" ${zoom>=4?'disabled':''}>+</button><button type="button" class="text-button zoom-reset">Fit image</button></div><div class="canvas-wrap ${item.calibrating?'calibrating':''}"><div class="image-viewport"><canvas class="line-overlay" id="grid-${i}" aria-label="Micrograph with test lines and detected boundary intersection points${item.calibrating?'; click two scale bar endpoints to calibrate':'; click a marker to select it or click on a test line to add a point'}"></canvas></div></div><p class="calibration-hint">${pointNote}</p></div><div class="grain-stats"><label class="field calibration-field">Known scale bar length <span class="unit-input"><input class="known-length" type="number" min="0.000001" step="any" value="${esc(item.knownLength || '')}" aria-label="Known scale bar length for ${esc(item.file.name)}"><span>µm</span></span></label><button class="button secondary full calibrate-btn">${item.calibrating?'Cancel calibration':calibrated?'Recalibrate from image':'Calibrate from image'}</button><div class="stat"><span>Image scale</span><b>${calibrated?`${item.scaleUmPerPx.toFixed(5)} µm/px`:'—'}</b></div><div class="stat"><span>Detected intersections, P</span><b>${calibrated?v?.count.toFixed(1):'—'}</b></div><div class="stat"><span>Total test-line length</span><b>${v ? `${v.lengthMm.toFixed(3)} mm` : '—'}</b></div><div class="stat"><span>Intersections per mm, P<sub>L</sub></span><b>${v?.valid ? v.pL.toFixed(3) : '—'}</b></div><div class="stat"><span>Mean lineal intercept, <span class="mean-symbol" aria-label="ell bar">ℓ</span></span><b>${v?.valid ? `${v.interceptUm.toFixed(2)} µm` : '—'}</b></div><div class="stat"><span>ASTM grain size number, G</span><b>${v?.valid ? v.G.toFixed(2) : '—'}</b></div><div class="hit-tools"><label>Selected hit score <select class="hit-weight" ${selected?'':'disabled'}><option value="0.5" ${selected?.weight===.5?'selected':''}>0.5</option><option value="1" ${selected?.weight===1?'selected':''}>1</option><option value="1.5" ${selected?.weight===1.5?'selected':''}>1.5</option></select></label><button class="button secondary remove-hit" ${selected?'':'disabled'}>Remove selected point</button><button class="button secondary redetect">Redetect points</button></div><p class="measurement-help">Green markers are detected; blue markers are added manually. Click a marker to select it, or click a test line to add a missed hit. Adjust its score or remove it as needed.</p></div></div></article>`;
  }).join('');
  items.forEach((item,i) => {
    const card = $(`[data-i="${i}"]`), canvas = $(`#grid-${i}`); drawGrid(canvas, item);
    $('.zoom-out',card).addEventListener('click',()=>{item.zoom=Math.max(.5,(item.zoom||1)/1.25);render();});
    $('.zoom-in',card).addEventListener('click',()=>{item.zoom=Math.min(4,(item.zoom||1)*1.25);render();});
    $('.zoom-reset',card).addEventListener('click',()=>{item.zoom=1;render();});
    $('.known-length',card).addEventListener('change', e => { item.knownLength = e.target.value; });
    $('.calibrate-btn',card).addEventListener('click', () => {
      if (!item.calibrating && !(Number(item.knownLength)>0)) { $('.calibration-hint',card).textContent='Enter the printed scale-bar length in µm first.'; return; }
      item.calibrating = !item.calibrating; if (item.calibrating) item.calibrationPoints = []; render();
    });
    canvas.addEventListener('click', e => {
      const rect=canvas.getBoundingClientRect(), pts=item.calibrationPoints||(item.calibrationPoints=[]);
      const x=(e.clientX-rect.left)*canvas.width/rect.width,y=(e.clientY-rect.top)*canvas.height/rect.height;
      if (item.calibrating) {
        pts.push([x,y]);
        if (pts.length === 2) { const known=Number(item.knownLength), distance=Math.hypot(pts[1][0]-pts[0][0],pts[1][1]-pts[0][1]); if (known>0&&distance>0) { item.scaleUmPerPx=known/distance; item.calibrating=false; } else { item.calibrationPoints=[]; item.calibrating=false; } }
      } else if (item.scaleUmPerPx>0) {
        const tolerance=14*canvas.width/rect.width; let nearest=-1,best=tolerance;
        (item.hits||[]).forEach((hit,j)=>{const d=Math.hypot(hit.x-x,hit.y-y);if(d<best){best=d;nearest=j;}});
        if(nearest>=0) item.selectedHit=nearest;
        else { const n=Number(lineInput.value), vLines=Array.from({length:n},(_,j)=>(j+1)*canvas.width/(n+1)), hLines=Array.from({length:n},(_,j)=>(j+1)*canvas.height/(n+1)); const dx=Math.min(...vLines.map(a=>Math.abs(a-x))),dy=Math.min(...hLines.map(a=>Math.abs(a-y))); if(Math.min(dx,dy)>tolerance)return; item.hits.push({x:dx<dy?vLines.sort((a,b)=>Math.abs(a-x)-Math.abs(b-x))[0]:x,y:dy<=dx?hLines.sort((a,b)=>Math.abs(a-y)-Math.abs(b-y))[0]:y,weight:1,manual:true}); item.selectedHit=item.hits.length-1; }
      }
      render();
    });
    $('.hit-weight',card).addEventListener('change',e=>{const hit=item.hits?.[item.selectedHit];if(hit){hit.weight=Number(e.target.value);render();}});
    $('.remove-hit',card).addEventListener('click',()=>{if(item.selectedHit>=0){item.hits.splice(item.selectedHit,1);item.selectedHit=-1;render();}});
    $('.redetect',card).addEventListener('click',()=>{detectHits(item);render();});
  });
  const valid = items.map(values).filter(v => v?.valid);
  $('#image-count').textContent = `${items.length} image${items.length===1?'':'s'}`;
  $('#summary').innerHTML = `<div><b>${valid.length}/${items.length}</b>images counted</div>`;
  saveBtn.disabled = !valid.length;
}
function reportPage(item, pageNo, pageTotal) {
  const c=document.createElement('canvas'); c.width=1684;c.height=1190;const x=c.getContext('2d');
  x.fillStyle='#fff';x.fillRect(0,0,c.width,c.height);x.fillStyle='#0b3b78';x.font='bold 34px Arial';x.fillText('ASTM E112 Grain Size Analysis',72,70);
  x.fillStyle='#53635c';x.font='18px Arial';x.fillText('Lineal intercept method | Field '+pageNo+' of '+pageTotal,72,104);
  x.fillStyle='#17263b';x.font='bold 19px Arial';x.fillText(item.file.webkitRelativePath||item.file.name,72,143);
  const drawImage=(img,box,label)=>{x.fillStyle='#f2f4f5';x.fillRect(box.x,box.y,box.w,box.h);x.strokeStyle='#d9e1eb';x.strokeRect(box.x,box.y,box.w,box.h);x.fillStyle='#17263b';x.font='bold 17px Arial';x.fillText(label,box.x,box.y-12);const s=Math.min(box.w/img.width,box.h/img.height),w=img.width*s,h=img.height*s;x.drawImage(img,box.x+(box.w-w)/2,box.y+(box.h-h)/2,w,h);};
  const original=document.createElement('canvas');original.width=item.width;original.height=item.height;original.getContext('2d').drawImage(item.image,0,0);
  const annotated=$(`#grid-${items.indexOf(item)}`);
  drawImage(original,{x:72,y:180,w:740,h:420},'Original micrograph');drawImage(annotated,{x:872,y:180,w:740,h:420},'Test lines and current point annotations');
  const v=values(item),n=Number(lineInput.value),barPx=item.calibrationPoints?.length===2?Math.hypot(item.calibrationPoints[1][0]-item.calibrationPoints[0][0],item.calibrationPoints[1][1]-item.calibrationPoints[0][1]):0;
  const automatic=item.hits.filter(h=>!h.manual).length,manual=item.hits.filter(h=>h.manual).length,removed=Math.max(0,(item.autoHitCount||0)-automatic);
  const section=(title,lines,left)=>{x.fillStyle='#0b3b78';x.font='bold 20px Arial';x.fillText(title,left,650);x.fillStyle='#263746';x.font='16px Arial';let y=685;for(const line of lines){let current='';for(const word of line.split(' ')){const next=current?`${current} ${word}`:word;if(x.measureText(next).width>740&&current){x.fillText(current,left,y);y+=27;current=word;}else current=next;}if(current){x.fillText(current,left,y);y+=27;}}};
  section('Calibration and review',[
    `Image size: ${item.width} × ${item.height} pixels`,
    `Scale bar: ${Number(item.knownLength).toFixed(3)} µm over ${barPx.toFixed(1)} pixels`,
    `Calibrated image scale: ${item.scaleUmPerPx.toFixed(6)} µm/pixel`,
    `Test lines: ${n} horizontal + ${n} vertical`,
    `Points: ${automatic} detected kept, ${manual} added, ${removed} removed`
  ],72);
  section('Calculation',[
    `Reviewed weighted intersections, P = ${v.count.toFixed(2)}`,
    `L_T = ${n} × (${item.width} + ${item.height}) px × ${item.scaleUmPerPx.toFixed(6)} µm/px / 1000 = ${v.lengthMm.toFixed(4)} mm`,
    `P_L = P / L_T = ${v.count.toFixed(2)} / ${v.lengthMm.toFixed(4)} = ${v.pL.toFixed(4)} mm⁻¹`,
    `Mean lineal intercept, l-bar = 1 / P_L = ${v.interceptUm.toFixed(3)} µm`,
    `ASTM grain size number, G = 6.643856 log10(P_L) - 3.288 = ${v.G.toFixed(3)}`
  ],872);
  x.fillStyle='#52615c';x.font='15px Arial';x.fillText('Method: ASTM E112 lineal-intercept procedure. Automated point detections are estimates; inspect and correct them in the app.',72,1010);
  x.fillText('Test-line length assumes lines span the full image. Review field sampling, precision, and reporting requirements in ASTM E112.',72,1038);
  x.fillText('This report records image measurements and does not establish material conformance.',72,1066);
  x.fillStyle='#7b8790';x.font='13px Arial';x.fillText('Generated locally in AM Analysis Suite',72,1135);
  return c;
}
function pdfFromCanvases(pages) {
  const enc=s=>new TextEncoder().encode(s), join=parts=>{const len=parts.reduce((a,b)=>a+b.length,0),out=new Uint8Array(len);let p=0;for(const b of parts){out.set(b,p);p+=b.length;}return out;};
  const objects=[], pageRefs=pages.map((_,i)=>`${3+i*3} 0 R`);objects[1]=enc('<< /Type /Catalog /Pages 2 0 R >>');objects[2]=enc(`<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${pages.length} >>`);
  pages.forEach((canvas,i)=>{const pageObj=3+i*3,contentObj=pageObj+1,imageObj=pageObj+2,jpeg=Uint8Array.from(atob(canvas.toDataURL('image/jpeg',.9).split(',')[1]),ch=>ch.charCodeAt(0));objects[pageObj]=enc(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /XObject << /Im0 ${imageObj} 0 R >> >> /Contents ${contentObj} 0 R >>`);const stream=enc('q 842 0 0 595 0 0 cm /Im0 Do Q');objects[contentObj]=join([enc(`<< /Length ${stream.length} >>\nstream\n`),stream,enc('\nendstream')]);objects[imageObj]=join([enc(`<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`),jpeg,enc('\nendstream')]);});
  const pieces=[enc('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n')],offsets=[0];let offset=pieces[0].length;
  for(let i=1;i<objects.length;i++){offsets[i]=offset;const wrapped=join([enc(`${i} 0 obj\n`),objects[i],enc('\nendobj\n')]);pieces.push(wrapped);offset+=wrapped.length;}
  const xref=offset;let table=`xref\n0 ${objects.length}\n0000000000 65535 f \n`;for(let i=1;i<objects.length;i++)table+=`${String(offsets[i]).padStart(10,'0')} 00000 n \n`;table+=`trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;pieces.push(enc(table));return new Blob([join(pieces)],{type:'application/pdf'});
}
saveBtn.addEventListener('click',()=>{
  const ready=items.filter(item=>values(item)?.valid);if(!ready.length)return;
  const pages=ready.map((item,i)=>reportPage(item,i+1,ready.length)),blob=pdfFromCanvases(pages),a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='astm-e112-grain-size-report.pdf';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
});
