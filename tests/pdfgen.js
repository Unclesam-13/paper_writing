// 测试用：用代码画一份 PDF，里面有双栏正文、矢量画的曲线图、三线表、带编号的公式、通栏大图。坐标按“离页面顶端多少”写。
// Test helper: a hand-built PDF with two-column text, a vector plot, a three-rule table, numbered equations and a full-width figure.
const esc = (s) => s.replace(/[\\()]/g, (m) => '\\' + m);
function page(ops) {
  const H = 792; const out = [];
  for (const o of ops) {
    if (o.t !== undefined) out.push(`BT /F1 ${o.z || 10} Tf 1 0 0 1 ${o.x} ${H - o.y} Tm (${esc(o.t)}) Tj ET`);
    else if (o.line) { const [a, b, c, d] = o.line; out.push(`${o.w || 0.8} w ${a} ${H - b} m ${c} ${H - d} l S`); }
    else if (o.poly) out.push(`1.2 w ${o.poly.map(([x, y], i) => `${x} ${H - y} ${i ? 'l' : 'm'}`).join(' ')} S`);
    else if (o.rect) { const [x, y, w, h] = o.rect; out.push(`${o.g ?? 0.6} g ${x} ${H - y - h} ${w} ${h} re f 0 g`); }
  }
  return out.join('\n');
}
const BODY = ['Direction finding estimates where signals come from', 'using the phase differences across array elements', 'and it matters for radar, sonar and wireless links', 'because the angle tells the receiver where to point', 'its beam and how to separate several users at once', 'while keeping interference from other directions low', 'which is why many estimators have been proposed over', 'the last decades, from beamforming to subspace methods'];
const col = (x, y0, n, z = 10) => Array.from({ length: n }, (_, i) => ({ x, y: y0 + i * 12, t: BODY[i % BODY.length], z }));
export function makeTestPdf() {
  const L = 54; const R = 315;
  const p1 = [
    ...col(L, 80, 8),
    { x: L, y: 176, t: 'Fig. 1 shows the error falling as the SNR grows in' }, { x: L, y: 188, t: 'every case that we tested with the simulated array.' },
    // 图 1：坐标轴、曲线、图例框（矢量），刻度和轴标题（文字）
    { line: [72, 210, 72, 330] }, { line: [72, 330, 285, 330] }, { poly: [[80, 220], [120, 260], [160, 290], [200, 308], [240, 318], [280, 322]] }, { poly: [[80, 240], [120, 280], [160, 300], [200, 314], [240, 321], [280, 325]] },
    { rect: [220, 214, 58, 20], g: 0.92 }, { x: 226, y: 222, t: 'Ours', z: 7 }, { x: 226, y: 231, t: 'MUSIC', z: 7 },
    { x: 70, y: 340, t: '0', z: 7 }, { x: 175, y: 340, t: '10', z: 7 }, { x: 278, y: 340, t: '20', z: 7 }, { x: 150, y: 350, t: 'SNR (dB)', z: 7 }, { x: 58, y: 205, t: 'RMSE', z: 7 },
    { x: 80, y: 368, t: 'Fig. 1. RMSE versus SNR for the proposed estimator', z: 8 }, { x: 120, y: 378, t: 'and the MUSIC baseline.', z: 8 },
    ...col(L, 400, 6),
    { x: L, y: 472, t: 'The array output at time t is modelled as follows' },
    // 公式 (1)：带下标；公式 (2)：分式
    { x: 120, y: 496, t: 'y(t) = A x(t) + n(t)' }, { x: 282, y: 496, t: '(1)' },
    { x: L, y: 520, t: 'where A holds the steering vectors and n is noise.' },
    { x: 140, y: 546, t: 'P' }, { line: [132, 551, 172, 551], w: 0.5 }, { x: 134, y: 562, t: 'N + 1' }, { x: 96, y: 554, t: 'SNR =' }, { x: 282, y: 554, t: '(2)' },
    ...col(L, 590, 8),
    // 右栏：表 I（三线表），表题在上
    { x: 420, y: 80, t: 'TABLE I', z: 8 }, { x: 384, y: 90, t: 'SIMULATION PARAMETERS', z: 8 },
    { line: [R, 98, 558, 98] }, { x: 330, y: 108, t: 'Parameter', z: 8 }, { x: 450, y: 108, t: 'Value', z: 8 }, { x: 515, y: 108, t: 'Unit', z: 8 },
    { line: [R, 113, 558, 113], w: 0.5 },
    { x: 330, y: 125, t: 'Elements', z: 8 }, { x: 450, y: 125, t: '8', z: 8 }, { x: 515, y: 125, t: '-', z: 8 },
    { x: 330, y: 137, t: 'Snapshots', z: 8 }, { x: 450, y: 137, t: '200', z: 8 }, { x: 515, y: 137, t: '-', z: 8 },
    { x: 330, y: 149, t: 'Spacing', z: 8 }, { x: 450, y: 149, t: '0.5', z: 8 }, { x: 515, y: 149, t: 'lambda', z: 8 },
    { line: [R, 156, 558, 156] },
    ...col(R, 180, 40),
  ];
  const p2 = [
    // 通栏大图：一排柱子
    ...Array.from({ length: 12 }, (_, i) => ({ rect: [90 + i * 36, 250 - (i % 5 + 2) * 22, 22, (i % 5 + 2) * 22] })), { line: [80, 252, 540, 252] }, { x: 290, y: 264, t: 'Angle (deg)', z: 7 },
    { x: 60, y: 284, t: 'Fig. 2. Angle spectrum of the proposed estimator compared with MUSIC and Bartlett beamforming at 0 dB.', z: 8 },
    ...col(L, 310, 30), ...col(R, 310, 30),
  ];
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', null, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']; const kids = [];
  for (const ops of [p1, p2]) { const s = page(ops); objs.push(`<< /Length ${s.length} >>\nstream\n${s}\nendstream`); const cid = objs.length; objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${cid} 0 R >>`); kids.push(objs.length); }
  objs[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n'; const offs = []; objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length; out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`;
  return new TextEncoder().encode(out).buffer;
}
