import { DEBT_KINDS, PropertiesService, accountLabels_, bkkDate_, getRow_, getSettings_, insertRow_, isTrue_, money_, newId_, nowIso_, readTable_, requireSession_, text_, todayIso_ } from './base.js';
import { byOrder_, debtStatus_, savingsBalance_ } from './finance.js';
import { FAQ_ITEMS } from './seeds.js';

/**
 * ============================================================
 *  แชตบอตการเงิน (คลินิกแก้หนี้) — ตอบอัตโนมัติ
 * ------------------------------------------------------------
 *  1) ถ้าตั้งคีย์ OpenAI ไว้ (ตั้งค่า › แชตบอต) และเปิดใช้ AI → ตอบด้วย AI
 *     คีย์เก็บใน Script Properties ชื่อ OPENAI_API_KEY (ไม่อยู่ในโค้ด/ชีต และหน้าเว็บมองไม่เห็น)
 *  2) ถ้าไม่มีคีย์ / ใช้เกินโควตาต่อวัน / AI ขัดข้อง → ตอบจากคลังคำถามที่พบบ่อย (แท็บ FAQ)
 *     ซึ่งผู้ดูแลเพิ่ม/แก้ไขได้ที่หน้า ตั้งค่า › คลังคำตอบแชตบอต
 * ============================================================
 */

var OPENAI_URL = 'https://api.openai.com/v1/chat/completions';

/**
 * ถามแชตบอต
 * history = [{ role: 'user'|'assistant', content: '...' }, ...] (ข้อความล่าสุดต้องเป็นของผู้ใช้)
 * คืน { answer, source: 'ai'|'faq'|'help', remaining }
 */
function chatPrepare_(token, history) {
  var s = requireSession_(token);
  history = (Array.isArray(history) ? history : []).slice(-12).map(function (h) {
    return { role: h && h.role === 'assistant' ? 'assistant' : 'user', content: text_(h && h.content, 1500) };
  }).filter(function (h) { return h.content; });
  var last = history[history.length - 1];
  if (!last || last.role !== 'user') throw new Error('กรุณาพิมพ์คำถาม');
  var q = last.content;

  var settings = getSettings_();
  var limit = Number(settings.chatDailyLimit || 30) || 30;
  var who = s.kind === 'member' ? 'member:' + s.memberNo : s.username;
  var today = todayIso_();
  var used = readTable_('ChatLog').filter(function (r) { return r.who === who && r.source === 'ai' && bkkDate_(new Date(r.time)) === today; }).length;
  var key = PropertiesService.getScriptProperties().getProperty('OPENAI_API_KEY');
  var aiOn = !!key && settings.aiEnabled !== 'FALSE' && used < limit;

  var hit = faqAnswer_(q);
  return { who: who, role: s.role, q: q, key: key, limit: limit, used: used, enabled: !!key && settings.aiEnabled !== 'FALSE',
    body: aiOn ? aiBody_(settings, s, history) : null,
    fallback: hit ? { answer: hit.answer, source: 'faq' } : { answer: helpAnswer_(settings, key && used >= limit), source: 'help' } };
}

function chatFinish_(p, aiAnswer) {
  var source = aiAnswer ? 'ai' : p.fallback.source;
  insertRow_('ChatLog', { id: newId_(), time: nowIso_(), who: p.who, role: p.role, question: text_(p.q, 300), source: source });
  return { answer: aiAnswer || p.fallback.answer, source: source, remaining: p.enabled ? Math.max(0, p.limit - p.used - (source === 'ai' ? 1 : 0)) : null };
}

/* ------------------------------------------------------------
 *  AI (OpenAI Chat Completions)
 * ------------------------------------------------------------ */
function systemPrompt_(settings, s) {
  var bot = settings.botName || 'น้องออม';
  var lines = [
    'คุณชื่อ "' + bot + '" ผู้ช่วยด้านการเงินของ' + (settings.org || 'โครงการส่งเสริมการออมกลุ่มอาชีพ') + ' และ "คลินิกแก้หนี้" ของกลุ่ม',
    'ผู้ใช้ส่วนใหญ่เป็นสมาชิกกลุ่มอาชีพในชุมชนภาคใต้ของไทย (หลายคนเป็นมุสลิม) รายได้ไม่แน่นอน บางคนมีหนี้นอกระบบ',
    'หน้าที่: ให้ความรู้และคำแนะนำเรื่อง การออม การทำบัญชีรายรับ-รายจ่ายครัวเรือน การวางแผนปลดหนี้ การเจรจา/ปรับโครงสร้างหนี้ การหลีกเลี่ยงหนี้นอกระบบ เงินฉุกเฉิน และการออมเพื่อเป้าหมาย เช่น ฮัจย์ อุมเราะห์ การศึกษาบุตร',
    'วิธีตอบ: ภาษาไทยง่าย ๆ สุภาพ อบอุ่น ไม่ตัดสิน กระชับ (ไม่เกินประมาณ 180 คำ) ใช้ข้อ 1 2 3 เมื่อเป็นขั้นตอน ยกตัวอย่างตัวเลขเมื่อช่วยให้เข้าใจ และชวนลงมือทำได้จริงในสัปดาห์นี้',
    'ถ้าผู้ใช้ถามคำนวณ (เช่น ผ่อนกี่เดือนหมด ดอกเบี้ยเท่าไร) ให้แสดงวิธีคิดสั้น ๆ และบอกว่าเป็นค่าประมาณ',
    'เคารพหลักศาสนาอิสลาม: เมื่อเกี่ยวข้อง ให้ข้อมูลทางเลือกที่ไม่มีดอกเบี้ย (ริบา) เช่น ธนาคารอิสลามแห่งประเทศไทย สหกรณ์อิสลาม กองทุนของกลุ่ม แต่ไม่ฟัตวาหรือชี้ขาดเรื่องศาสนา (เช่น ซะกาต) ให้แนะนำปรึกษาอิหม่ามหรือคณะกรรมการอิสลามประจำจังหวัด',
    'แหล่งช่วยเหลือในไทยที่แนะนำได้: คลินิกแก้หนี้ (บสส.) โทร 1443, ศูนย์คุ้มครองผู้ใช้บริการทางการเงิน ธปท. (ศคง.) โทร 1213, ถูกทวงหนี้ข่มขู่/หนี้นอกระบบ แจ้งตำรวจ 191 หรือสายด่วน 1599 และศูนย์ดำรงธรรม 1567 และเจ้าหน้าที่กลุ่มอาชีพของผู้ใช้',
    'ข้อห้าม: ห้ามขอหรือรับรหัสผ่าน PIN เลขบัตรประชาชน หรือเลขบัญชี; ห้ามแนะนำการลงทุนเสี่ยง คริปโต การพนัน หรือกู้หนี้นอกระบบ; ห้ามสัญญาผลตอบแทน; ถ้าไม่แน่ใจข้อมูลกฎหมายหรือตัวเลขทางการ ให้บอกตรง ๆ และแนะนำให้ตรวจสอบกับหน่วยงาน',
    'ถ้าผู้ใช้เครียดหนักหรือพูดถึงการทำร้ายตนเอง ให้ตอบอย่างเห็นใจ และแนะนำสายด่วนสุขภาพจิต 1323 ทันที',
    'ถ้าคำถามไม่เกี่ยวกับการเงิน ให้ตอบสั้น ๆ อย่างสุภาพแล้วชวนกลับมาเรื่องการออมและการจัดการหนี้'
  ];
  if (settings.botExtra) lines.push('ข้อมูลเพิ่มเติมจากผู้ดูแลกลุ่ม: ' + settings.botExtra);
  var ctx = userContext_(s);
  if (ctx) lines.push('ข้อมูลของผู้ใช้ที่กำลังคุย (ใช้ประกอบคำแนะนำเท่านั้น ไม่ต้องทวนทั้งหมด): ' + ctx);
  return lines.join('\n');
}

/** สรุปข้อมูลการเงินของสมาชิกที่เข้าสู่ระบบ (ไม่มีข้อมูลระบุตัวตน) */
function userContext_(s) {
  if (s.kind !== 'member') return 'ผู้ใช้เป็นเจ้าหน้าที่' + (s.role === 'admin' ? 'ผู้ดูแลระบบ' : 'ประจำกลุ่ม') + ' อาจถามเพื่อนำไปให้คำปรึกษาสมาชิก';
  var m = getRow_('Members', s.id);
  if (!m) return '';
  var sv = readTable_('Savings'), labels = accountLabels_();
  var bal = savingsBalance_(sv, m.id, '', 'savings'), hajj = savingsBalance_(sv, m.id, '', 'hajj');
  var debts = readTable_('Debts').filter(function (d) { return d.memberId === m.id && d.status !== 'closed'; });
  var st = debtStatus_(debts, readTable_('DebtPayments').filter(function (p) { return p.memberId === m.id; }));
  var g = getRow_('Groups', m.groupId);
  var parts = ['กลุ่มอาชีพ: ' + (g ? g.name : '-'), 'อาชีพ: ' + (m.occupation || '-'), labels.savings + ' ' + money_(bal) + ' บาท', labels.hajj + ' ' + money_(hajj) + ' บาท'];
  if (m.income) parts.push('รายได้ครัวเรือนต่อเดือนประมาณ ' + money_(m.income) + ' บาท');
  if (m.expense) parts.push('รายจ่ายต่อเดือนประมาณ ' + money_(m.expense) + ' บาท');
  if (debts.length) {
    parts.push('หนี้ที่ยังค้าง ' + debts.length + ' รายการ: ' + debts.map(function (d) {
      return (DEBT_KINDS[d.kind] || d.kind) + ' คงเหลือ ' + money_(st[d.id].outstanding) + ' บาท' + (d.rate !== '' ? ' ดอกเบี้ย ' + d.rate + '%/ปี' : '') + (d.monthlyPayment ? ' ผ่อน ' + money_(d.monthlyPayment) + '/เดือน' : '');
    }).join('; '));
  } else parts.push('ยังไม่ได้บันทึกหนี้ในคลินิกแก้หนี้');
  return parts.join(' · ');
}

function aiBody_(settings, s, history) {
  var model = settings.aiModel || 'gpt-4o-mini';
  var body = { model: model, messages: [{ role: 'system', content: systemPrompt_(settings, s) }].concat(history), max_completion_tokens: 900 };
  if (!/^(o\d|gpt-5)/.test(model)) body.temperature = 0.4; // รุ่นที่ใช้การให้เหตุผลไม่รองรับ temperature
  return body;
}

/** ทดสอบคีย์ AI จากหน้าตั้งค่า (admin) */
function chatTestPrepare_(token) {
  var s = requireSession_(token, ['admin']);
  var key = PropertiesService.getScriptProperties().getProperty('OPENAI_API_KEY');
  if (!key) throw new Error('ยังไม่ได้ใส่คีย์ OpenAI');
  return { key: key, body: aiBody_(getSettings_(), s, [{ role: 'user', content: 'ทักทายสั้น ๆ หนึ่งประโยค' }]) };
}

/* ------------------------------------------------------------
 *  ตอบจากคลังคำถาม (FAQ) — ใช้เมื่อไม่มี AI
 * ------------------------------------------------------------ */
function normTh_(t) { return String(t || '').toLowerCase().replace(/[\s​?？!.,:;"'()\[\]]/g, ''); }

function faqAnswer_(q) {
  var nq = normTh_(q);
  if (!nq) return null;
  var best = null, bestScore = 0;
  readTable_('FAQ').filter(function (f) { return f.active === '' || isTrue_(f.active); }).forEach(function (f) {
    var score = 0;
    String(f.keywords || '').split(/[,|\n]/).forEach(function (k) {
      k = normTh_(k);
      if (k && nq.indexOf(k) !== -1) score += Math.min(3, 1 + k.length / 6);
    });
    var nf = normTh_(f.question);
    if (nf && (nq.indexOf(nf) !== -1 || nf.indexOf(nq) !== -1) && nq.length >= 4) score += 4;
    if (score > bestScore) { bestScore = score; best = f; }
  });
  return bestScore >= 1 ? best : null;
}

function helpAnswer_(settings, overLimit) {
  var topics = readTable_('FAQ').filter(function (f) { return f.active === '' || isTrue_(f.active); }).sort(byOrder_).slice(0, 8).map(function (f) { return '• ' + f.question; });
  return (overLimit ? 'วันนี้ใช้ผู้ช่วย AI ครบโควตาแล้ว ตอนนี้ตอบจากคลังคำถามได้ค่ะ\n\n' : '') +
    'ขออภัยค่ะ ' + (settings.botName || 'น้องออม') + ' ยังไม่มีคำตอบสำหรับคำถามนี้ ลองถามด้วยคำสั้น ๆ เช่น “ออมเงินยังไง” “หนี้นอกระบบ” “ผ่อนหนี้อันไหนก่อน”' +
    (topics.length ? '\n\nหัวข้อที่ถามได้:\n' + topics.join('\n') : '') +
    '\n\nหรือปรึกษาเจ้าหน้าที่กลุ่มอาชีพของคุณ' + (settings.phone ? ' โทร ' + settings.phone : '') + ' และคลินิกแก้หนี้ (บสส.) โทร 1443';
}

/** คลังคำถามเริ่มต้น (ใส่เมื่อแท็บ FAQ ยังว่าง) — แก้ไขได้ที่หน้าตั้งค่า */
function seedFaq_() {
  if (readTable_('FAQ').length) return;
  var items = FAQ_ITEMS;
  items.forEach(function (it, i) {
    insertRow_('FAQ', { id: newId_(), question: it[0], keywords: it[1], answer: it[2], order: String(i + 1), active: 'TRUE' });
  });
}

export { OPENAI_URL, aiBody_, chatFinish_, chatPrepare_, chatTestPrepare_, faqAnswer_, helpAnswer_, normTh_, seedFaq_, systemPrompt_, userContext_ };
