import { DEBT_KINDS, PropertiesService, accountLabels_, bkkDate_, getRow_, getSettings_, insertRow_, isTrue_, money_, newId_, nowIso_, readTable_, requireSession_, setSetting_, text_, todayIso_ } from './base.js';
import { byOrder_, debtStatus_, savingsBalance_ } from './finance.js';
import { FAQ_ITEMS, FAQ_ITEMS_2 } from './seeds.js';

/**
 * ============================================================
 *  แชตบอตการเงิน (คลินิกแก้หนี้) — ตอบอัตโนมัติ
 * ------------------------------------------------------------
 *  1) ถ้าตั้งคีย์ AI ไว้ (Google AI Studio หรือ OpenAI) และเปิดใช้ AI → ตอบด้วย AI
 *     คีย์เก็บในตาราง app_secrets ชื่อ OPENAI_API_KEY (ใช้ชื่อเดิมกับทั้งสองเจ้า หน้าเว็บมองไม่เห็น)
 *  2) ถ้าไม่มีคีย์ / ใช้เกินโควตาต่อวัน / AI ขัดข้อง → ตอบจากคลังคำถามที่พบบ่อย (แท็บ FAQ)
 *     ซึ่งผู้ดูแลเพิ่ม/แก้ไขได้ที่หน้า ตั้งค่า › คลังคำตอบแชตบอต
 * ============================================================
 */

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

  if (CRISIS_.test(normTh_(q))) return { who: who, role: s.role, q: '(ข้อความขอความช่วยเหลือด้านจิตใจ)', limit: limit, used: used, enabled: false, body: null, suggest: [], fallback: { answer: CRISIS_ANSWER_, source: 'help' } };

  var hit = faqAnswer_(q);
  return { who: who, role: s.role, q: q, key: key, limit: limit, used: used, enabled: !!key && settings.aiEnabled !== 'FALSE',
    body: aiOn ? aiBody_(settings, s, history, key) : null,
    suggest: related_(q, hit ? hit.question : ''),
    fallback: hit ? { answer: hit.answer, source: 'faq' } : { answer: helpAnswer_(settings, key && used >= limit), source: 'help' } };
}

/** ข้อความที่อาจหมายถึงการทำร้ายตนเอง: ตอบด้วยข้อความช่วยเหลือที่แน่นอนเสมอ ไม่รอ AI */
var CRISIS_ = /อยากตาย|ไม่อยากอยู่|ไม่อยากมีชีวิต|ฆ่าตัว|ทำร้ายตัวเอง|ทำร้ายตนเอง|จบชีวิต|ตายดีกว่า|ตายไปให้พ้น/;
var CRISIS_ANSWER_ = 'ขอบคุณที่เล่าให้ฟังนะคะ ฟังดูหนักมากจริง ๆ และคุณไม่จำเป็นต้องแบกไว้คนเดียว\n\nตอนนี้ขอให้พักเรื่องเงินไว้ก่อน แล้วโทรหาสายด่วนสุขภาพจิต 1323 ได้ตลอด 24 ชั่วโมง ถ้ารู้สึกว่าไม่ปลอดภัยในตอนนี้ โทร 1669 หรือ 191 และขอให้คนที่ไว้ใจมาอยู่ด้วย\n\nเรื่องหนี้มีทางคุยและมีคนช่วยได้ เมื่อพร้อมเราค่อย ๆ ดูด้วยกันทีละขั้นค่ะ';

function chatFinish_(p, aiAnswer) {
  var source = aiAnswer ? 'ai' : p.fallback.source;
  insertRow_('ChatLog', { id: newId_(), time: nowIso_(), who: p.who, role: p.role, question: text_(p.q, 300), source: source });
  return { answer: aiAnswer || p.fallback.answer, source: source, suggest: p.suggest, remaining: p.enabled ? Math.max(0, p.limit - p.used - (source === 'ai' ? 1 : 0)) : null };
}

/* ------------------------------------------------------------
 *  AI (รูปแบบ Chat Completions ใช้ได้ทั้ง Google Gemini และ OpenAI)
 * ------------------------------------------------------------ */
function systemPrompt_(settings, s) {
  var bot = settings.botName || 'น้องออม';
  var lines = [
    'คุณชื่อ "' + bot + '" ผู้ช่วยด้านการเงินของ' + (settings.org || 'โครงการส่งเสริมการออมกลุ่มอาชีพ') + ' และ "คลินิกแก้หนี้" ของกลุ่ม',
    'ผู้ใช้ส่วนใหญ่เป็นสมาชิกกลุ่มอาชีพในชุมชนภาคใต้ของไทย (หลายคนเป็นมุสลิม) รายได้ไม่แน่นอน บางคนมีหนี้นอกระบบ',
    'หน้าที่: ตอบคำถามที่เกี่ยวกับการเงินได้ทุกเรื่อง เช่น การออม งบครัวเรือน เงินฉุกเฉิน หนี้และการเจรจาหนี้ การกู้เงิน ดอกเบี้ย เครดิตบูโร บัตรเครดิต จำนำ ค้ำประกัน เงินฝาก ประกัน/ตะกาฟุล ภาษี สวัสดิการรัฐ ประกันสังคม กอช. เกษียณ การลงทุนพื้นฐาน ทอง เงินเฟ้อ ค่าเรียนบุตร บ้าน รถ ต้นทุน-กำไร-ราคาขาย บัญชีกลุ่มอาชีพ ภัยการเงินออนไลน์ การเงินอิสลาม ฮัจย์ อุมเราะห์ และซะกาต',
    'ทุกคำถามเรื่องการเงินต้องได้คำตอบที่ใช้ประโยชน์ได้ ห้ามตอบแค่ว่าไม่ทราบ: ตอบหลักการและขั้นตอนที่ทำได้ก่อน แล้วบอกตรง ๆ ว่าส่วนใดไม่แน่ใจหรืออาจเปลี่ยนแปลง (อัตราดอกเบี้ย ราคาทอง เกณฑ์ภาษี เงื่อนไขสวัสดิการ กฎหมาย) และให้ตรวจสอบกับหน่วยงานใด ห้ามแต่งตัวเลข กฎหมาย หรือเบอร์โทรขึ้นเอง ถ้าคำถามกำกวม ให้ตอบกรณีที่น่าจะใช่ที่สุดก่อน แล้วถามกลับไม่เกิน 1 ข้อ',
    'วิธีตอบ: ภาษาไทยง่าย ๆ สุภาพ อบอุ่น ไม่ตัดสิน ตอบคำถามตรง ๆ ในประโยคแรก รวมไม่เกินประมาณ 200 คำ ใช้ข้อ 1) 2) 3) เมื่อเป็นขั้นตอน เป็นข้อความล้วน ไม่ใช้ ** # หรือตาราง ถ้าผู้ใช้พิมพ์ภาษามลายูหรือภาษาอื่น ให้ตอบภาษานั้น',
    'ถ้าถามให้คำนวณ ให้แสดงวิธีคิดสั้น ๆ ตรวจเลขให้ถูก และบอกว่าเป็นค่าประมาณ แยกให้ชัดระหว่างดอกเบี้ยคงที่กับลดต้นลดดอก',
    'เคารพหลักศาสนาอิสลาม: เมื่อเกี่ยวข้อง ให้ข้อมูลทางเลือกที่ไม่มีดอกเบี้ย (ริบา) เช่น ธนาคารอิสลามแห่งประเทศไทย สหกรณ์อิสลาม กองทุนของกลุ่ม อธิบายหลักทั่วไปและวิธีคิดซะกาตได้ แต่ไม่ฟัตวาหรือชี้ขาดเรื่องศาสนา ให้ปรึกษาอิหม่ามหรือคณะกรรมการอิสลามประจำจังหวัด',
    'แหล่งช่วยเหลือที่แนะนำได้: คลินิกแก้หนี้ 1443, ธปท. (ศคง.) 1213, ถูกหลอกโอนเงิน ศูนย์ AOC 1441 ตลอด 24 ชั่วโมง, ถูกทวงหนี้ข่มขู่ 191 หรือ 1599, ศูนย์ดำรงธรรม 1567, ก.ล.ต. 1207, คปภ. 1186, ประกันสังคม 1506, สรรพากร 1161, ศูนย์ช่วยเหลือสังคม 1300, อัยการคุ้มครองสิทธิ 1157 และเจ้าหน้าที่กลุ่มอาชีพของผู้ใช้',
    'ข้อห้าม: ห้ามขอหรือรับรหัสผ่าน PIN OTP เลขบัตรประชาชน หรือเลขบัญชี; อธิบายการลงทุนและความเสี่ยงได้ แต่ห้ามชี้ให้ซื้อหรือขายหุ้น กองทุน เหรียญ หรือทองตัวใดโดยเฉพาะ ห้ามทำนายราคา และห้ามสัญญาผลตอบแทน; ห้ามสนับสนุนการพนัน หนี้นอกระบบ การเลี่ยงภาษี หรือการโกง',
    'ถ้าผู้ใช้เครียดหนักหรือพูดถึงการทำร้ายตนเอง ให้ตอบอย่างเห็นใจ และแนะนำสายด่วนสุขภาพจิต 1323 ทันที ก่อนพูดเรื่องเงิน',
    'ถ้าคำถามไม่เกี่ยวกับการเงินเลย ให้ตอบสั้น ๆ อย่างสุภาพแล้วชวนกลับมาเรื่องการเงิน'
  ];
  if (settings.botExtra) lines.push('ข้อมูลเพิ่มเติมจากผู้ดูแลกลุ่ม: ' + settings.botExtra);
  var ctx = settings.aiShareData === 'TRUE' || s.kind !== 'member' ? userContext_(s) : 'ผู้ใช้เป็นสมาชิกกลุ่มอาชีพ (ระบบไม่ได้ส่งยอดเงินมาให้ ถ้าต้องใช้ตัวเลขให้ถามผู้ใช้ และบอกให้ดูยอดของตนที่หน้าแรกของแอป)';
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

/** เลือกรุ่น AI ให้ตรงกับเจ้าของคีย์: คีย์ OpenAI ขึ้นต้น sk- นอกนั้นถือเป็นคีย์ Google AI Studio */
function aiModel_(key, model) {
  model = String(model || '').trim();
  if (/^sk-/.test(key || '')) return !model || /^gemini/.test(model) ? 'gpt-4o-mini' : model;
  return /^gemini/.test(model) ? model : 'gemini-3.8-flash';
}

function aiBody_(settings, s, history, key) {
  var model = aiModel_(key, settings.aiModel);
  var body = { model: model, messages: [{ role: 'system', content: systemPrompt_(settings, s) }].concat(history) };
  if (/^gemini/.test(model)) { body.reasoning_effort = 'low'; return body; }
  body.max_completion_tokens = 1200;
  if (!/^(o\d|gpt-5)/.test(model)) body.temperature = 0.3; // รุ่นที่ใช้การให้เหตุผลไม่รองรับ temperature
  return body;
}

/** ทดสอบคีย์ AI จากหน้าตั้งค่า (admin) */
function chatTestPrepare_(token) {
  var s = requireSession_(token, ['admin']);
  var key = PropertiesService.getScriptProperties().getProperty('OPENAI_API_KEY');
  if (!key) throw new Error('ยังไม่ได้ใส่คีย์ AI');
  return { key: key, body: aiBody_(getSettings_(), s, [{ role: 'user', content: 'ทักทายสั้น ๆ หนึ่งประโยค' }], key) };
}

/* ------------------------------------------------------------
 *  ตอบจากคลังคำถาม (FAQ) — ใช้เมื่อไม่มี AI
 * ------------------------------------------------------------ */
function normTh_(t) { return String(t || '').toLowerCase().replace(/[\s​?？!.,:;"'()\[\]]/g, ''); }

function activeFaq_() { return readTable_('FAQ').filter(function (f) { return f.active === '' || isTrue_(f.active); }); }

function faqScore_(nq, f) {
  var score = 0;
  String(f.keywords || '').split(/[,|\n]/).forEach(function (k) {
    k = normTh_(k);
    if (k && nq.indexOf(k) !== -1) score += Math.min(3, 1 + k.length / 6);
  });
  var nf = normTh_(f.question);
  if (nf && (nq.indexOf(nf) !== -1 || nf.indexOf(nq) !== -1) && nq.length >= 4) score += 4;
  return score;
}

function faqAnswer_(q) {
  var nq = normTh_(q), best = null, bestScore = 0;
  if (!nq) return null;
  activeFaq_().forEach(function (f) { var s = faqScore_(nq, f); if (s > bestScore) { bestScore = s; best = f; } });
  return bestScore >= 1 ? best : null;
}

/** หัวข้อใกล้เคียง 3 ข้อ: เทียบคำสำคัญก่อน แล้วเทียบกลุ่มอักษร 4 ตัว (ภาษาไทยไม่เว้นวรรค) */
function related_(q, except) {
  var nq = normTh_(q).replace(/คืออะไร|อย่างไร|ยังไง|เท่าไร|เท่าไหร่|ดีไหม|ได้ไหม|ที่ไหน|ทำไง|ต้องทำ|อยาก/g, ' '), grams = {};
  for (var i = 0; i + 4 <= nq.length; i++) if (nq.slice(i, i + 4).indexOf(' ') === -1) grams[nq.slice(i, i + 4)] = 1;
  var list = Object.keys(grams);
  return activeFaq_().filter(function (f) { return f.question !== except; }).map(function (f) {
    var text = normTh_(f.question + f.keywords), n = list.filter(function (g) { return text.indexOf(g) !== -1; }).length;
    return { q: f.question, s: faqScore_(nq, f) + (list.length ? 2 * n / list.length : 0) };
  }).filter(function (x) { return x.s >= 0.5; }).sort(function (a, b) { return b.s - a.s; }).slice(0, 3).map(function (x) { return x.q; });
}

/** ไม่พบคำตอบตรงหัวข้อ: บอกตรง ๆ แล้วให้แนวทางตัดสินใจเรื่องเงินที่ใช้ได้ทั่วไป และช่องทางถามต่อ */
function helpAnswer_(settings, overLimit) {
  return (overLimit ? 'วันนี้ใช้ผู้ช่วย AI ครบจำนวนแล้ว ตอนนี้ตอบจากคลังคำตอบได้ค่ะ\n\n' : '') +
    'เรื่องนี้' + (settings.botName || 'น้องออม') + 'ยังไม่มีคำตอบเฉพาะในคลังค่ะ แต่เรื่องเงินทุกเรื่องใช้หลักนี้ตัดสินใจได้\n' +
    '1) จำเป็นตอนนี้ไหม หรือรอได้\n' +
    '2) ต้องจ่ายหรือเสี่ยงเสียรวมทั้งหมดเท่าไร ไม่ใช่ดูแค่ยอดต่อเดือน\n' +
    '3) จ่ายแล้วยังเหลือค่ากินอยู่ งวดหนี้ และเงินฉุกเฉินไหม\n' +
    '4) มีเอกสารชัดเจน และตรวจสอบคนหรือหน่วยงานนั้นได้ไหม ถ้าถูกเร่งให้โอนทันที ให้หยุดก่อน\n\n' +
    'ถามต่อได้ที่เจ้าหน้าที่กลุ่มของคุณ' + (settings.phone ? ' โทร ' + settings.phone : '') + ' · ธนาคารแห่งประเทศไทย 1213 · คลินิกแก้หนี้ 1443\nหรือลองพิมพ์ใหม่ด้วยคำสั้น ๆ เช่น “ออมเงิน” “กู้เงิน” “ภาษี”';
}

/** คลังคำถามเริ่มต้น: ชุดแรกใส่เมื่อคลังว่าง ชุดที่ 2 ใส่ครั้งเดียว ข้ามคำถามที่มีอยู่แล้ว */
var FAQ_VERSION = '2';
function seedFaq_() {
  if (getSettings_().faqVersion === FAQ_VERSION) return;
  var rows = readTable_('FAQ'), have = {}, n = 0;
  rows.forEach(function (r) { have[normTh_(r.question)] = 1; n = Math.max(n, Number(r.order) || 0); });
  (rows.length ? [] : FAQ_ITEMS).concat(FAQ_ITEMS_2).forEach(function (it) {
    if (have[normTh_(it[0])]) return;
    insertRow_('FAQ', { id: newId_(), question: it[0], keywords: it[1], answer: it[2], order: String(++n), active: 'TRUE' });
  });
  setSetting_('faqVersion', FAQ_VERSION);
}

export { aiBody_, aiModel_, chatFinish_, chatPrepare_, chatTestPrepare_, faqAnswer_, helpAnswer_, normTh_, seedFaq_, systemPrompt_, userContext_ };
