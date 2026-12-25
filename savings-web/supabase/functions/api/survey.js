import { appendRows_, getRow_, getSettings_, insertRow_, isTrue_, newId_, normDate_, nowIso_, num_, readTable_, requireSession_, setSetting_, text_, todayIso_, updateRow_, withLock_ } from './base.js';
import { byOrder_, getAll, memberFor_, stamp_ } from './finance.js';
import { SAT_SECTIONS, surveySeed } from './seeds.js';

/**
 * ============================================================
 *  แบบสอบถามก่อน-หลัง (Pre-test / Post-test) + แดชบอร์ด
 * ------------------------------------------------------------
 *  SurveyQuestions : คลังข้อคำถาม (ผู้ดูแลเพิ่ม/แก้/ลบ/เรียงลำดับได้ในแอป)
 *     type    = likert (5 ระดับ) | choice (เลือก 1) | multi (เลือกหลายข้อ) | number | text | textarea
 *     options = ตัวเลือก บรรทัดละ 1 ตัวเลือก — likert เรียงจากระดับสูงสุด (5) ไปต่ำสุด (1)
 *     stages  = both (ถามทั้งก่อนและหลัง) | pre (เฉพาะก่อน) | post (เฉพาะหลัง) | sat (แบบประเมินความพึงพอใจต่อระบบ แยกจากก่อน-หลัง)
 *  SurveyResponses : คำตอบ 1 แถวต่อสมาชิก 1 ครั้ง (stage = pre | post | sat) — answers เก็บเป็น JSON { questionId: ค่า }
 *     likert เก็บเป็นคะแนน 1–5 · จับคู่ก่อน-หลังด้วย memberId (สมาชิกคนเดียวกัน)
 * ============================================================
 */

var SURVEY_TYPES = ['likert', 'choice', 'multi', 'number', 'text', 'textarea'];
var SURVEY_STAGES = ['both', 'pre', 'post', 'sat'];
var LIKERT_PRESETS = {
  freq: ['สม่ำเสมอ / ทุกครั้ง', 'บ่อยครั้ง', 'บางครั้ง', 'นาน ๆ ครั้ง', 'ไม่เคย'],
  know: ['มากที่สุด', 'มาก', 'ปานกลาง', 'น้อย', 'น้อยที่สุด'],
  sat: ['พึงพอใจมากที่สุด', 'พึงพอใจมาก', 'ปานกลาง', 'น้อย', 'น้อยที่สุด'],
  agree: ['เห็นด้วยอย่างยิ่ง', 'เห็นด้วย', 'ไม่แน่ใจ', 'ไม่เห็นด้วย', 'ไม่เห็นด้วยอย่างยิ่ง']
};

function surveyOptions_(q) {
  return String(q.options || '').split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean);
}

function surveyOpen_(settings) {
  settings = settings || getSettings_();
  return { pre: settings.survey_pre_open !== 'FALSE', post: settings.survey_post_open !== 'FALSE', sat: settings.survey_sat_open !== 'FALSE', title: settings.survey_title || 'แบบสอบถามก่อน-หลังเข้าร่วมโครงการ' };
}

/** ข้อมูลแบบสอบถามที่ส่งให้หน้าแอปตามสิทธิ์ (เรียกจาก getAll) */
function surveyData_(s, memberIds) {
  var qs = readTable_('SurveyQuestions').sort(byOrder_);
  if (s.role === 'member') qs = qs.filter(function (q) { return isTrue_(q.active) || q.active === ''; });
  var rs = readTable_('SurveyResponses').filter(function (r) { return !!memberIds[r.memberId]; });
  return { questions: qs, responses: rs, open: surveyOpen_(), presets: LIKERT_PRESETS };
}

/* ---------- บันทึกข้อคำถาม (ผู้ดูแลเท่านั้น) ---------- */
function saveSurveyQuestion_(s, r) {
  if (s.role !== 'admin') throw new Error('เฉพาะผู้ดูแลระบบเท่านั้น');
  var text = text_(r.text, 500);
  if (!text) throw new Error('กรุณากรอกข้อคำถาม');
  var type = SURVEY_TYPES.indexOf(r.type) !== -1 ? r.type : 'likert';
  var stages = SURVEY_STAGES.indexOf(r.stages) !== -1 ? r.stages : 'both';
  var options = String(r.options || '').split(/\r?\n/).map(function (x) { return text_(x, 120); }).filter(Boolean);
  if (type === 'likert' && options.length < 2) options = LIKERT_PRESETS.know.slice();
  if ((type === 'choice' || type === 'multi') && options.length < 2) throw new Error('ข้อคำถามแบบเลือกตอบต้องมีตัวเลือกอย่างน้อย 2 ข้อ');
  if (type !== 'likert' && type !== 'choice' && type !== 'multi') options = [];
  var now = nowIso_(), old = r.id ? getRow_('SurveyQuestions', r.id) : null;
  var rec = {
    section: text_(r.section, 120) || 'ทั่วไป', code: text_(r.code, 20), text: text, type: type, options: options.join('\n'),
    required: isTrue_(r.required) ? 'TRUE' : 'FALSE', stages: stages, active: r.active === undefined || isTrue_(r.active) ? 'TRUE' : 'FALSE', updatedAt: now
  };
  if (old) { rec.id = old.id; updateRow_('SurveyQuestions', rec); }
  else {
    var all = readTable_('SurveyQuestions');
    var maxOrder = all.reduce(function (m, q) { return Math.max(m, Number(q.order) || 0); }, 0);
    rec.id = newId_(); rec.order = String(maxOrder + 1); rec.createdAt = now;
    insertRow_('SurveyQuestions', rec);
  }
}

/** เรียงลำดับข้อคำถามใหม่ — ids = รายการ id ตามลำดับที่ต้องการ */
function surveyReorder(token, ids) {
  requireSession_(token, ['admin']);
  ids = Array.isArray(ids) ? ids : [];
  withLock_(function () {
    ids.forEach(function (id, i) { if (getRow_('SurveyQuestions', id)) updateRow_('SurveyQuestions', { id: id, order: String(i + 1) }); });
  });
  return getAll(token);
}

/** เปิด/ปิดรับแบบสอบถาม และชื่อแบบสอบถาม */
function surveySettings(token, obj) {
  requireSession_(token, ['admin']);
  obj = obj || {};
  withLock_(function () {
    if (obj.pre !== undefined) setSetting_('survey_pre_open', isTrue_(obj.pre) ? 'TRUE' : 'FALSE');
    if (obj.post !== undefined) setSetting_('survey_post_open', isTrue_(obj.post) ? 'TRUE' : 'FALSE');
    if (obj.sat !== undefined) setSetting_('survey_sat_open', isTrue_(obj.sat) ? 'TRUE' : 'FALSE');
    if (obj.title !== undefined) setSetting_('survey_title', text_(obj.title, 200));
  });
  return getAll(token);
}

/* ---------- บันทึกคำตอบ (สมาชิกตอบเอง / เจ้าหน้าที่บันทึกแทนจากแบบสอบถามกระดาษ) ---------- */
function saveSurveyResponse_(s, r) {
  var stage = ['pre', 'post', 'sat'].indexOf(r.stage) !== -1 ? r.stage : '';
  if (!stage) throw new Error('ไม่ทราบว่าเป็นแบบสอบถามชุดใด');
  var m = memberFor_(s, s.role === 'member' ? s.id : r.memberId);
  if (s.role === 'member' && !surveyOpen_()[stage]) throw new Error('ขณะนี้ปิดรับ' + { pre: 'แบบสอบถามก่อนเข้าร่วมโครงการ', post: 'แบบสอบถามหลังเข้าร่วมโครงการ', sat: 'แบบประเมินความพึงพอใจ' }[stage]);
  var input = r.answers;
  if (typeof input === 'string') { try { input = JSON.parse(input); } catch (err) { input = {}; } }
  input = input || {};
  var qs = readTable_('SurveyQuestions').filter(function (q) {
    return (isTrue_(q.active) || q.active === '') && (q.stages === stage || (stage !== 'sat' && (q.stages === 'both' || !q.stages)));
  });
  var clean = {}, missing = [];
  qs.forEach(function (q) {
    var v = input[q.id], opts = surveyOptions_(q);
    if (q.type === 'multi') {
      var arr = (Array.isArray(v) ? v : (v ? String(v).split(' | ') : [])).map(String).filter(function (x) { return opts.indexOf(x) !== -1; });
      if (arr.length) clean[q.id] = arr.join(' | '); else if (isTrue_(q.required)) missing.push(q.code || q.text);
      return;
    }
    v = String(v == null ? '' : v).trim();
    if (!v) { if (isTrue_(q.required)) missing.push(q.code || q.text); return; }
    if (q.type === 'likert') {
      var sc = Number(v);
      if (!(sc >= 1 && sc <= opts.length && Math.round(sc) === sc)) throw new Error('คำตอบข้อ “' + (q.code || q.text) + '” ไม่ถูกต้อง');
      clean[q.id] = String(sc);
    } else if (q.type === 'choice') {
      if (opts.indexOf(v) === -1) throw new Error('ตัวเลือกข้อ “' + (q.code || q.text) + '” ไม่ถูกต้อง');
      clean[q.id] = v;
    } else if (q.type === 'number') {
      var n = num_(v);
      if (isNaN(n)) throw new Error('ข้อ “' + (q.code || q.text) + '” ต้องเป็นตัวเลข');
      clean[q.id] = String(n);
    } else {
      clean[q.id] = text_(v, q.type === 'textarea' ? 2000 : 300);
    }
  });
  if (missing.length) throw new Error('กรุณาตอบให้ครบ: ' + missing.slice(0, 6).join(', ') + (missing.length > 6 ? ' และอีก ' + (missing.length - 6) + ' ข้อ' : ''));

  var now = nowIso_();
  var old = readTable_('SurveyResponses').filter(function (x) { return x.memberId === m.id && x.stage === stage; })[0];
  var rec = { memberId: m.id, groupId: m.groupId, stage: stage, date: normDate_(r.date) || todayIso_(), answers: JSON.stringify(clean), updatedAt: now };
  if (old) { rec.id = old.id; updateRow_('SurveyResponses', rec); }
  else { rec.id = newId_(); rec.recordedBy = stamp_(s); rec.createdAt = now; insertRow_('SurveyResponses', rec); }
}

function deleteSurveyResponseCheck_(s, row) {
  if (s.role === 'member') throw new Error('ไม่มีสิทธิ์');
  memberFor_(s, row.memberId);
}

/* ---------- ข้อคำถามเริ่มต้น (ใส่เมื่อคลังข้อคำถามยังว่าง) ---------- */
function seedSurvey_() {
  if (readTable_('SurveyQuestions').length) return;
  var Q = surveySeed(LIKERT_PRESETS);
  var now = nowIso_();
  appendRows_('SurveyQuestions', Q.map(function (q, i) {
    return { id: newId_(), section: q[0], code: q[1], text: q[2], type: q[3], options: q[4], required: q[5] ? 'TRUE' : 'FALSE', stages: q[6],
      order: String(i + 1), active: 'TRUE', createdAt: now, updatedAt: now };
  }));
}

/** แบบประเมินความพึงพอใจต่อระบบ: เพิ่มครั้งเดียวต่อท้ายข้อคำถามเดิม (ลบหรือแก้แล้วจะไม่ถูกใส่กลับ) */
function seedSat_() {
  if (getSettings_().satVersion === '1') return;
  var all = readTable_('SurveyQuestions'), now = nowIso_();
  if (!all.some(function (q) { return q.stages === 'sat'; })) {
    var n = all.reduce(function (m, q) { return Math.max(m, Number(q.order) || 0); }, 0), rows = [];
    SAT_SECTIONS.forEach(function (s) {
      s.items.forEach(function (it) {
        var type = it.type || s.type || 'likert';
        rows.push({ id: newId_(), section: s.name, code: it.code, text: it.text, type: type, options: type === 'likert' ? LIKERT_PRESETS.sat.join('\n') : (it.options || []).join('\n'),
          required: it.optional || s.optional ? 'FALSE' : 'TRUE', stages: 'sat', order: String(++n), active: 'TRUE', createdAt: now, updatedAt: now });
      });
    });
    appendRows_('SurveyQuestions', rows);
  }
  setSetting_('satVersion', '1');
}

export { seedSat_, LIKERT_PRESETS, SURVEY_STAGES, SURVEY_TYPES, deleteSurveyResponseCheck_, saveSurveyQuestion_, saveSurveyResponse_, seedSurvey_, surveyData_, surveyOpen_, surveyOptions_, surveyReorder, surveySettings };
