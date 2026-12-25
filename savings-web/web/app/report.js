/**
 * รายงานผลการประเมินความพึงพอใจต่อระบบ — สร้างไฟล์ในเครื่องผู้ใช้ ไม่ส่งข้อมูลออกไปที่อื่น
 * build(model, info) → รายการเนื้อหา แล้วแปลงเป็น Word (docx) / หน้าพิมพ์ PDF (html) / Excel (xlsx)
 * รายงานไม่มีชื่อหรือรหัสสมาชิก
 */
(function () {
  const f2 = v => v == null || isNaN(v) ? '-' : Number(v).toFixed(2);
  const pc = (a, b) => b ? (a / b * 100).toFixed(1) : '-';
  const MIN = 3; // กลุ่มที่ตอบน้อยกว่านี้ ไม่แสดงค่าเฉลี่ยในรายงาน เพราะเดาตัวคนได้
  const H = t => ({ k: 'h', t }), H2 = t => ({ k: 'h2', t }), P = t => ({ k: 'p', t }), N = t => ({ k: 'note', t }), LI = t => ({ k: 'li', t });
  const T = (cap, head, rows, w, left) => ({ k: 'table', cap, head, rows, w, left: left || 1 });

  /** รวมความเห็นที่พิมพ์เหมือนกัน เรียงจากซ้ำมากไปน้อย */
  const tally = list => { const c = new Map(); list.forEach(x => { const k = x.trim().replace(/\s+/g, ' '); c.set(k, (c.get(k) || 0) + 1); }); return [...c].sort((a, b) => b[1] - a[1]); };

  function build(m, info) {
    const o = m.overall, D = m.dims.filter(d => d.n), B = [];
    const byMean = D.slice().sort((a, b) => b.m - a.m), hi = byMean[0], lo = byMean[byMean.length - 1];
    const rank = {}; byMean.forEach(d => rank[d.name] = 1 + byMean.filter(x => f2(x.m) > f2(d.m)).length);
    const items = D.flatMap(d => d.items.filter(i => i.n).map(i => Object.assign({ dim: d.name }, i))).sort((a, b) => b.m - a.m);
    const top = items.slice(0, 5), low = items.slice().reverse().slice(0, 5);
    let t = 0; const cap = s => 'ตารางที่ ' + (++t) + ' ' + s;
    const scope = m.group ? 'กลุ่ม' + m.group.replace(/^กลุ่ม/, '') : 'ทุกกลุ่มอาชีพ';

    B.push(H('บทสรุป'));
    B.push(P('การประเมินครั้งนี้มีผู้ตอบ ' + m.n + ' คน จากสมาชิก ' + m.N + ' คน (ร้อยละ ' + pc(m.n, m.N) + ') ผลรวมทุกข้ออยู่ในระดับ' + o.level + ' ค่าเฉลี่ย ' + f2(o.m) + ' จาก 5 คะแนน (S.D. ' + f2(o.sd) + ') คิดเป็นร้อยละ ' + (o.m / 5 * 100).toFixed(1)));
    if (D.length > 1) B.push(P('ด้านที่ได้คะแนนสูงสุดคือ ' + hi.name + ' (ค่าเฉลี่ย ' + f2(hi.m) + ') ด้านที่ได้คะแนนต่ำสุดคือ ' + lo.name + ' (ค่าเฉลี่ย ' + f2(lo.m) + ' ระดับ' + lo.level + ')'));
    B.push(P('ผู้ตอบที่ให้คะแนนเฉลี่ยตั้งแต่ระดับมากขึ้นไป (3.41 คะแนนขึ้นไป) มี ' + o.high + ' คน จาก ' + o.n + ' คน (ร้อยละ ' + pc(o.high, o.n) + ')'));
    if (m.n < 30 || m.n / m.N < .5) B.push(P('ข้อควรระวัง: ' + (m.n < 30 ? 'ผู้ตอบน้อยกว่า 30 คน' : 'ผู้ตอบยังไม่ถึงครึ่งหนึ่งของสมาชิก') + ' ผลนี้จึงบอกความเห็นของผู้ที่ตอบ ยังไม่ควรสรุปแทนสมาชิกทั้งหมด'));

    B.push(H('วิธีการประเมิน'));
    B.push(P('วัตถุประสงค์: เพื่อประเมินความพึงพอใจของสมาชิกต่อระบบ ' + m.app + ' และหาจุดที่ควรปรับปรุง'));
    B.push(P('ขอบเขต: ' + scope + ' เก็บข้อมูล' + (m.from === m.to ? 'วันที่ ' + m.from : 'ระหว่าง ' + m.from + ' ถึง ' + m.to) + ' โดยสมาชิกตอบในแอป หรือเจ้าหน้าที่บันทึกแทนจากแบบกระดาษ'));
    B.push(P('เครื่องมือ: แบบประเมินมาตรประมาณค่า 5 ระดับ ' + m.dims.length + ' ด้าน รวม ' + m.dims.reduce((s, d) => s + d.items.length, 0) + ' ข้อ และคำถามปลายเปิด ข้อที่ผู้ตอบไม่เคยใช้งานข้ามได้ จำนวนผู้ตอบแต่ละข้อจึงอาจไม่เท่ากัน'));
    B.push(P('สถิติ: ความถี่ ร้อยละ ค่าเฉลี่ย และส่วนเบี่ยงเบนมาตรฐาน (S.D.) ค่าเฉลี่ยรายด้านและผลรวมคำนวณจากค่าเฉลี่ยของผู้ตอบแต่ละคน'));
    if (m.alpha) B.push(P('ความเชื่อมั่นของแบบประเมินจากข้อมูลชุดนี้ (สัมประสิทธิ์แอลฟาของครอนบาค) เท่ากับ ' + f2(m.alpha.a) + ' คำนวณจากข้อบังคับ ' + m.alpha.k + ' ข้อ และผู้ที่ตอบครบ ' + m.alpha.n + ' คน'));
    B.push(P('เกณฑ์แปลผล: 4.21–5.00 มากที่สุด, 3.41–4.20 มาก, 2.61–3.40 ปานกลาง, 1.81–2.60 น้อย, 1.00–1.80 น้อยที่สุด'));

    B.push(H('ผลการประเมิน'));
    if (m.profile.length) {
      B.push(H2('ข้อมูลผู้ตอบ'));
      const rows = []; m.profile.forEach(p => { rows.push({ sub: p.text + ' (ผู้ตอบ ' + p.n + ' คน)' }); p.opts.forEach(x => rows.push([x.l, String(x.c), pc(x.c, p.n)])); });
      B.push(T(cap('ข้อมูลทั่วไปและการใช้งานของผู้ตอบ'), ['รายการ', 'จำนวน (คน)', 'ร้อยละ'], rows, [60, 20, 20]));
      if (m.profile.some(p => p.multi)) B.push(N('ข้อที่เลือกได้หลายคำตอบ ร้อยละรวมอาจเกิน 100'));
    }
    B.push(H2('ความพึงพอใจรายด้าน'));
    B.push({ k: 'chart', cap: 'ภาพที่ 1 ค่าเฉลี่ยความพึงพอใจรายด้าน (เต็ม 5 คะแนน)', rows: D.map(d => [d.name, d.m]) });
    B.push(T(cap('ความพึงพอใจต่อระบบ รายด้าน'), ['ด้าน', 'ผู้ตอบ', 'ค่าเฉลี่ย', 'S.D.', 'ระดับ', 'อันดับ'],
      D.map((d) => [d.name, String(d.n), f2(d.m), f2(d.sd), d.level, String(rank[d.name])]).concat([{ total: ['รวมทุกข้อ', String(o.n), f2(o.m), f2(o.sd), o.level, ''] }]), [44, 10, 12, 10, 14, 10]));
    B.push(H2('ความพึงพอใจรายข้อ'));
    const ir = []; D.forEach(d => { ir.push({ sub: d.name }); d.items.forEach(i => ir.push([i.code + ' ' + i.text, String(i.n), f2(i.m), f2(i.sd), i.level])); });
    B.push(T(cap('ความพึงพอใจต่อระบบ รายข้อ'), ['ข้อคำถาม', 'ผู้ตอบ', 'ค่าเฉลี่ย', 'S.D.', 'ระดับ'], ir, [54, 10, 12, 10, 14]));
    if (!m.group && m.groups.length > 1) {
      B.push(H2('เปรียบเทียบรายกลุ่มอาชีพ'));
      B.push(T(cap('ความพึงพอใจรวม แยกตามกลุ่มอาชีพ'), ['กลุ่มอาชีพ', 'ผู้ตอบ / สมาชิก', 'ค่าเฉลี่ย', 'S.D.', 'ระดับ'],
        m.groups.map(g => [g.name, g.n + ' / ' + g.N].concat(g.n < MIN ? ['-', '-', '-'] : [f2(g.m), f2(g.sd), g.level])), [42, 20, 13, 11, 14]));
      B.push(N('กลุ่มที่มีผู้ตอบน้อยกว่า ' + MIN + ' คน ไม่แสดงค่าเฉลี่ย เพื่อไม่ให้ระบุตัวผู้ตอบได้ ตารางนี้แสดงความแตกต่างที่พบ โดยยังไม่ได้ทดสอบนัยสำคัญทางสถิติ'));
    }

    B.push(H('จุดเด่นและสิ่งที่ควรปรับปรุง'));
    B.push(H2('ข้อที่ได้คะแนนสูงสุด')); top.forEach(i => B.push(LI(i.text + ' (ด้าน' + i.dim + ') ค่าเฉลี่ย ' + f2(i.m) + ' ระดับ' + i.level)));
    B.push(H2('ข้อที่ได้คะแนนต่ำสุด'));
    B.push(P(low[0].m >= 3.41 ? 'แม้ข้อต่ำสุดยังอยู่ในระดับ' + low[0].level + ' ข้อเหล่านี้คือจุดที่ปรับปรุงแล้วน่าจะเห็นผลก่อน' : 'ข้อที่ค่าเฉลี่ยต่ำกว่า 3.41 ควรได้รับการปรับปรุงก่อน'));
    B.push(T(cap('ข้อที่ควรปรับปรุงและแนวทาง'), ['ข้อคำถาม', 'ค่าเฉลี่ย', 'ระดับ', 'แนวทางปรับปรุง (ผู้จัดทำกรอก)'], low.map(i => [i.text, f2(i.m), i.level, '']), [38, 12, 14, 36]));

    B.push(H('ข้อเสนอแนะจากผู้ตอบ'));
    const cm = m.comments.filter(c => c.list.length);
    if (!cm.length) B.push(P('ไม่มีผู้ตอบคำถามปลายเปิด'));
    cm.forEach(c => { B.push(H2(c.text + ' (' + c.list.length + ' ความเห็น)')); tally(c.list).forEach(x => B.push(LI(x[0] + (x[1] > 1 ? ' (' + x[1] + ' คน)' : '')))); });
    if (cm.length) B.push(N('คัดลอกตามที่ผู้ตอบพิมพ์ ตรวจและตัดข้อความที่ระบุตัวบุคคลออกก่อนเผยแพร่'));
    return { title: 'รายงานผลการประเมินความพึงพอใจต่อระบบ ' + m.app, scope, info, blocks: B, sample: m.sample };
  }

  /* ---------- กราฟแท่งแนวนอน (ภาพ PNG สำหรับ Word และ PDF) ---------- */
  function chart(rows) {
    const S = 2, W = 900, L = 330, R = 60, rh = 40, top = 8, Hh = top + rows.length * rh + 34, c = document.createElement('canvas');
    c.width = W * S; c.height = Hh * S; const g = c.getContext('2d'); g.scale(S, S); g.fillStyle = '#fff'; g.fillRect(0, 0, W, Hh);
    const x = v => L + (W - L - R) * v / 5; g.font = '16px Sarabun, sans-serif'; g.textBaseline = 'middle';
    for (let i = 0; i <= 5; i++) { g.strokeStyle = i ? '#e6e8e4' : '#9aa39e'; g.lineWidth = 1; g.beginPath(); g.moveTo(x(i), top); g.lineTo(x(i), Hh - 30); g.stroke(); g.fillStyle = '#5d6963'; g.textAlign = 'center'; g.fillText(i, x(i), Hh - 14); }
    rows.forEach((r, i) => {
      const y = top + i * rh + rh / 2, w = x(r[1]) - L, h = 20; g.fillStyle = '#0f5e4b';
      g.beginPath(); g.moveTo(L, y - h / 2); g.lineTo(L + w - 4, y - h / 2); g.arcTo(L + w, y - h / 2, L + w, y, 4); g.arcTo(L + w, y + h / 2, L + w - 4, y + h / 2, 4); g.lineTo(L, y + h / 2); g.fill();
      g.fillStyle = '#1d2a25'; g.textAlign = 'right'; let s = r[0]; while (g.measureText(s).width > L - 16) s = s.slice(0, -2) + '…'; g.fillText(s, L - 10, y); g.textAlign = 'left'; g.font = '600 16px Sarabun, sans-serif'; g.fillText(f2(r[1]), L + w + 8, y); g.font = '16px Sarabun, sans-serif';
    });
    return { url: c.toDataURL('image/png'), w: W, h: Hh };
  }

  /* ---------- Word ---------- */
  const FONT = { ascii: 'TH SarabunPSK', hAnsi: 'TH SarabunPSK', cs: 'TH SarabunPSK', eastAsia: 'TH SarabunPSK' }, TW = 9070;
  function kit() {
    const X = window.docx, A = X.AlignmentType, line = { style: X.BorderStyle.SINGLE, size: 4, color: 'B9C4BE' };
    const run = (t, o) => new X.TextRun(Object.assign({ text: String(t), font: FONT, size: 32 }, o));
    const para = (t, o, r) => new X.Paragraph(Object.assign({ spacing: { after: 100 }, children: [run(t, r)] }, o));
    const table = (b, size) => {
      const n = b.head.length, W = b.w.map(p => Math.round(TW * p / 100)); W[n - 1] += TW - W.reduce((s, x) => s + x, 0);
      const cell = (t, i, o) => new X.TableCell(Object.assign({ width: { size: W[i], type: X.WidthType.DXA }, margins: { top: 40, bottom: 40, left: 90, right: 90 }, verticalAlign: X.VerticalAlign.CENTER,
        children: [new X.Paragraph({ keepNext: !!(o && o.k), alignment: i < b.left ? A.LEFT : A.CENTER, children: [run(t, { size: size || 28, bold: !!(o && o.b), color: o && o.c })] })] }, o && o.x));
      return new X.Table({ width: { size: TW, type: X.WidthType.DXA }, columnWidths: W, borders: { top: line, bottom: line, left: line, right: line, insideHorizontal: line, insideVertical: line }, rows:
        [new X.TableRow({ tableHeader: true, cantSplit: true, children: b.head.map((h, i) => cell(h, i, { b: 1, c: 'FFFFFF', x: { shading: { type: X.ShadingType.CLEAR, fill: '0F5E4B', color: 'auto' } } })) })]
          .concat(b.rows.map(r => new X.TableRow({ cantSplit: true, children: r.sub ? [cell(r.sub, 0, { b: 1, k: 1, x: { columnSpan: n, width: { size: TW, type: X.WidthType.DXA }, shading: { type: X.ShadingType.CLEAR, fill: 'E8F1ED', color: 'auto' } } })] : (r.total || r).map((t, i) => cell(t, i, { b: !!r.total })) }))) });
    };
    const doc = (title, head, children) => new X.Document({ title, creator: 'SRA Savings', styles: { default: { document: { run: { font: FONT, size: 32, language: { value: 'th-TH', bidirectional: 'th-TH' } } },
        title: { run: { font: FONT, size: 44, bold: true, color: '0A3D31' }, paragraph: { spacing: { before: 0, after: 60 }, keepNext: true } },
        heading1: { run: { font: FONT, size: 38, bold: true, color: '0F5E4B' }, paragraph: { spacing: { before: 320, after: 100 }, keepNext: true } }, heading2: { run: { font: FONT, size: 34, bold: true, color: '1D2A25' }, paragraph: { spacing: { before: 200, after: 80 }, keepNext: true } } } },
      numbering: { config: [{ reference: 'b', levels: [{ level: 0, format: X.LevelFormat.BULLET, text: '•', alignment: A.LEFT, style: { paragraph: { indent: { left: 500, hanging: 280 } } } }] }] },
      sections: [{ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1134, left: 1701, right: 1134 } } },
        headers: { default: new X.Header({ children: [new X.Paragraph({ alignment: A.RIGHT, children: [run(head, { size: 24, color: head.indexOf('สมมติ') !== -1 ? 'B3261E' : '5D6963', bold: head.indexOf('สมมติ') !== -1 })] })] }) },
        footers: { default: new X.Footer({ children: [new X.Paragraph({ alignment: A.CENTER, children: [new X.TextRun({ font: FONT, size: 24, children: ['หน้า ', X.PageNumber.CURRENT, ' / ', X.PageNumber.TOTAL_PAGES] })] })] }) }, children }] });
    return { X, A, run, para, table, doc };
  }
  /** ตัดรายการโฟลเดอร์ออกจากไฟล์ zip: Word บางตัวไม่ยอมเปิดไฟล์ที่มีรายการแบบนี้ */
  async function tidy(blob) {
    const u = new Uint8Array(await blob.arrayBuffer()), v = new DataView(u.buffer), parts = [], cd = []; let e = u.length - 22; while (v.getUint32(e, true) !== 0x06054b50) e--;
    let p = v.getUint32(e + 16, true), off = 0, n = 0, len = 0;
    for (let i = v.getUint16(e + 10, true); i > 0; i--) {
      const nl = v.getUint16(p + 28, true), size = 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true), h = u.slice(p, p + size); p += size;
      if (h[45 + nl] === 47) continue;
      const hv = new DataView(h.buffer), o = hv.getUint32(42, true), L = 30 + v.getUint16(o + 26, true) + v.getUint16(o + 28, true) + hv.getUint32(20, true);
      parts.push(u.slice(o, o + L)); hv.setUint32(42, off, true); off += L; cd.push(h); len += size; n++;
    }
    const end = u.slice(e, e + 22), ev = new DataView(end.buffer); ev.setUint16(8, n, true); ev.setUint16(10, n, true); ev.setUint32(12, len, true); ev.setUint32(16, off, true); ev.setUint16(20, 0, true);
    return new Blob([...parts, ...cd, end], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }
  const bytes = url => Uint8Array.from(atob(url.split(',')[1]), c => c.charCodeAt(0));
  const headTxt = R => R.sample ? 'ตัวอย่างรูปแบบรายงาน ตัวเลขสมมติ ห้ามใช้อ้างอิง' : R.title;
  const metaRows = R => [['หน่วยงาน / โครงการ', R.info.org], ['ขอบเขต', R.scope], ['ผู้จัดทำรายงาน', R.info.by], ['วันที่จัดทำ', R.info.date]].filter(x => x[1]);

  async function word(R) {
    await document.fonts.load('16px Sarabun', 'กข'); await document.fonts.load('600 16px Sarabun', '12');
    const { X, para, run, table, doc } = kit(), C = [new X.Paragraph({ heading: X.HeadingLevel.TITLE, children: [run(R.title, { size: 44, bold: true, color: '0A3D31' })] })];
    metaRows(R).forEach(x => C.push(new X.Paragraph({ spacing: { after: 20 }, children: [run(x[0] + ': ', { bold: true }), run(x[1])] })));
    R.blocks.forEach(b => {
      if (b.k === 'h' || b.k === 'h2') C.push(new X.Paragraph({ heading: b.k === 'h' ? X.HeadingLevel.HEADING_1 : X.HeadingLevel.HEADING_2, children: [new X.TextRun({ text: b.t, font: FONT })] }));
      else if (b.k === 'p') C.push(para(b.t));
      else if (b.k === 'note') C.push(para('หมายเหตุ: ' + b.t, { spacing: { before: 80, after: 120 } }, { size: 26, color: '5D6963' }));
      else if (b.k === 'li') C.push(para(b.t, { numbering: { reference: 'b', level: 0 }, spacing: { after: 40 } }));
      else if (b.k === 'chart') { const g = chart(b.rows); C.push(new X.Paragraph({ keepNext: true, spacing: { before: 60 }, children: [new X.ImageRun({ type: 'png', data: bytes(g.url), transformation: { width: 600, height: Math.round(600 * g.h / g.w) }, altText: { name: 'chart', title: b.cap, description: b.rows.map(r => r[0] + ' ' + f2(r[1])).join(', ') } })] })); C.push(para(b.cap, { spacing: { after: 160 } }, { size: 28, bold: true })); }
      else { C.push(para(b.cap, { keepNext: true, spacing: { before: 120, after: 60 } }, { bold: true, size: 30 })); C.push(table(b)); C.push(para('', { spacing: { after: 60 } }, { size: 12 })); }
    });
    return await tidy(await X.Packer.toBlob(doc(R.title, headTxt(R), C)));
  }

  /* ---------- แบบประเมินฉบับกระดาษ (สร้างจากข้อคำถามที่เปิดใช้อยู่) ---------- */
  async function form(app, org, secs) {
    const { X, para, run, table, doc } = kit(), title = 'แบบประเมินความพึงพอใจต่อระบบ ' + app, C = [new X.Paragraph({ heading: X.HeadingLevel.TITLE, children: [run(title, { size: 44, bold: true, color: '0A3D31' })] })];
    C.push(para(org)); C.push(para('คำชี้แจง: ตอบตามความเป็นจริง ไม่มีคำตอบถูกหรือผิด ข้อที่ไม่เคยใช้งานให้เว้นว่างไว้ ผลจะสรุปเป็นภาพรวมเพื่อปรับปรุงระบบ'));
    C.push(para('รหัสสมาชิก ....................   กลุ่มอาชีพ ........................................   วันที่ ....................'));
    let part = 0, lk = false;
    secs.forEach(s => {
      const L = s.qs.filter(q => q.type === 'likert'), O = s.qs.filter(q => q.type !== 'likert');
      if (O.length) { C.push(new X.Paragraph({ heading: X.HeadingLevel.HEADING_1, children: [new X.TextRun({ text: 'ตอนที่ ' + (++part) + ' ' + s.name, font: FONT })] }));
        O.forEach((q, i) => { C.push(para((i + 1) + '. ' + q.text, { keepNext: true, spacing: { before: 60, after: 20 } }));
          if (q.opts.length) C.push(para(q.opts.map(x => '☐ ' + x.replace(/ /g, '\u00a0')).join('     '), { indent: { left: 360 } }));
          else for (let j = 0; j < 2; j++) C.push(new X.Paragraph({ spacing: { after: 40 }, tabStops: [{ type: X.TabStopType.RIGHT, position: TW, leader: X.LeaderType.DOT }], children: [run('\t')] })); }); }
      if (L.length) {
        if (!lk) { lk = true; C.push(new X.Paragraph({ heading: X.HeadingLevel.HEADING_1, children: [new X.TextRun({ text: 'ตอนที่ ' + (++part) + ' ความพึงพอใจต่อระบบ', font: FONT })] })); C.push(para('ทำเครื่องหมาย ✓ ในช่องที่ตรงกับความพึงพอใจ: 5 มากที่สุด, 4 มาก, 3 ปานกลาง, 2 น้อย, 1 น้อยที่สุด')); 
          const all = secs.filter(x => x.qs.some(q => q.type === 'likert')), rows = [];
          all.forEach(x => { rows.push({ sub: x.name }); x.qs.filter(q => q.type === 'likert').forEach(q => rows.push([(q.code ? q.code + ' ' : '') + q.text, '', '', '', '', ''])); });
          C.push(table({ head: ['ข้อคำถาม', '5', '4', '3', '2', '1'], rows, w: [65, 7, 7, 7, 7, 7], left: 1 }, 30)); }
      }
    });
    C.push(para('ขอบคุณที่ช่วยประเมิน', { alignment: X.AlignmentType.CENTER, spacing: { before: 200 } }));
    return await tidy(await X.Packer.toBlob(doc(title, title, C)));
  }

  /* ---------- หน้าพิมพ์ / บันทึกเป็น PDF ---------- */
  const e = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  function html(R) {
    let ul = false, h = (R.sample ? '<p class="rp-s">' + e(headTxt(R)) + '</p>' : '') + '<h1>' + e(R.title) + '</h1><p>' + metaRows(R).map(x => '<b>' + e(x[0]) + ':</b> ' + e(x[1])).join('<br>') + '</p>';
    R.blocks.forEach(b => {
      if (ul && b.k !== 'li') { h += '</ul>'; ul = false; }
      if (b.k === 'h') h += '<h2>' + e(b.t) + '</h2>'; else if (b.k === 'h2') h += '<h3>' + e(b.t) + '</h3>'; else if (b.k === 'p') h += '<p>' + e(b.t) + '</p>'; else if (b.k === 'note') h += '<p class="rp-n">หมายเหตุ: ' + e(b.t) + '</p>';
      else if (b.k === 'li') { if (!ul) { h += '<ul>'; ul = true; } h += '<li>' + e(b.t) + '</li>'; }
      else if (b.k === 'chart') h += '<figure><img src="' + chart(b.rows).url + '" alt="' + e(b.cap) + '"><figcaption>' + e(b.cap) + '</figcaption></figure>';
      else h += '<table><caption>' + e(b.cap) + '</caption><colgroup>' + b.w.map(w => '<col style="width:' + w + '%">').join('') + '</colgroup><thead><tr>' + b.head.map(x => '<th>' + e(x) + '</th>').join('') + '</tr></thead><tbody>' +
        b.rows.map(r => r.sub ? '<tr class="sub"><td colspan="' + b.head.length + '">' + e(r.sub) + '</td></tr>' : '<tr' + (r.total ? ' class="tot"' : '') + '>' + (r.total || r).map(x => '<td>' + e(x) + '</td>').join('') + '</tr>').join('') + '</tbody></table>';
    });
    return h + (ul ? '</ul>' : '');
  }

  /* ---------- Excel ---------- */
  function excel(X, m, R) {
    const wb = X.utils.book_new(), r2 = v => v == null || isNaN(v) ? '' : Math.round(v * 100) / 100;
    const add = (name, aoa, w) => { if (R.sample) aoa.unshift([headTxt(R)]); const ws = X.utils.aoa_to_sheet(aoa); ws['!cols'] = w.map(x => ({ wch: x })); X.utils.book_append_sheet(wb, ws, name); };
    const D = m.dims.filter(d => d.n);
    add('สรุป', [[R.title], ...metaRows(R), [], ['สมาชิกทั้งหมด (คน)', m.N], ['ผู้ประเมิน (คน)', m.n], ['ค่าเฉลี่ยรวม', r2(m.overall.m)], ['S.D.', r2(m.overall.sd)], ['ระดับ', m.overall.level], ['ผู้ตอบที่เฉลี่ย 3.41 ขึ้นไป (คน)', m.overall.high], ...(m.alpha ? [['แอลฟาของครอนบาค', r2(m.alpha.a)]] : [])], [36, 40]);
    add('รายด้าน', [['ด้าน', 'ผู้ตอบ', 'ค่าเฉลี่ย', 'S.D.', 'ระดับ'], ...D.map(d => [d.name, d.n, r2(d.m), r2(d.sd), d.level])], [40, 10, 10, 10, 14]);
    add('รายข้อ', [['ด้าน', 'ข้อ', 'ข้อคำถาม', 'ผู้ตอบ', 'ค่าเฉลี่ย', 'S.D.', 'ระดับ', 'ให้ 5', 'ให้ 4', 'ให้ 3', 'ให้ 2', 'ให้ 1'], ...m.dims.flatMap(d => d.items.map(i => [d.name, i.code, i.text, i.n, r2(i.m), r2(i.sd), i.n ? i.level : '', ...i.dist]))], [34, 6, 44, 8, 10, 8, 12, 7, 7, 7, 7, 7]);
    add('แยกกลุ่ม', [['กลุ่มอาชีพ', 'สมาชิก', 'ผู้ตอบ', 'ค่าเฉลี่ย', 'S.D.', 'ระดับ'], ...m.groups.map(g => [g.name, g.N, g.n].concat(g.n < MIN ? ['', '', 'ผู้ตอบน้อยกว่า ' + MIN + ' คน'] : [r2(g.m), r2(g.sd), g.level]))], [36, 10, 10, 10, 10, 24]);
    add('ข้อมูลผู้ตอบ', [['คำถาม', 'ตัวเลือก', 'จำนวน', 'ร้อยละ'], ...m.profile.flatMap(p => p.opts.map(x => [p.text, x.l, x.c, p.n ? Math.round(x.c / p.n * 1000) / 10 : '']))], [40, 34, 10, 10]);
    add('ข้อเสนอแนะ', [['คำถาม', 'ความเห็น'], ...m.comments.flatMap(c => c.list.map(x => [c.text, x]))], [34, 90]);
    add('คะแนนรายคน', [['ลำดับ', ...m.raw.head], ...m.raw.rows.map((r, i) => [i + 1, ...r])], [8, ...m.raw.head.map(() => 7)]);
    return new Blob([X.write(wb, { type: 'array', bookType: 'xlsx' })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  window.SatReport = { build, word, form, html, excel, chart };
})();
