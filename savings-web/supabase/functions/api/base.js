/**
 * SRA Savings — กติกาของระบบ (สิทธิ์ การคำนวณ การบันทึก แชตบอต แบบสอบถาม นำเข้าข้อมูล)
 * ย้ายมาจากชุด Google Apps Script เดิม ฐานข้อมูลอยู่ที่ Supabase
 * โค้ดในไฟล์นี้ทำงานกับตารางในหน่วยความจำ (T) ซึ่ง index.ts โหลดจากฐานข้อมูลก่อน แล้วเขียนกลับเฉพาะแถวที่เปลี่ยน (W)
 */
import { createHash, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';


/* ---------- ข้อมูลของคำขอปัจจุบัน (ตั้งค่าใหม่ทุกครั้งใน runCore) ---------- */
var T = {}, W = {}, CACHE = {}, CACHE_OPS = [], SECRETS = {}, SECRET_OPS = [], DB_URL_ = '';

/** รันฟังก์ชันแบบ sync กับข้อมูลที่โหลดมา แล้วคืนรายการที่ต้องเขียนกลับ */
export function runCore(state, api, fn) {
  T = state.tables; CACHE = state.cache; SECRETS = state.secrets; DB_URL_ = state.dbUrl || '';
  W = {}; CACHE_OPS = []; SECRET_OPS = [];
  var out = { ok: true, result: null, error: null };
  try { out.result = fn(api); } catch (e) { out.ok = false; out.error = e; }
  out.writes = out.ok ? W : {}; out.cacheOps = CACHE_OPS; out.secretOps = out.ok ? SECRET_OPS : [];
  return out;
}

export function cacheKey(k) { return String(k).indexOf('s_') === 0 ? 's_' + createHash('sha256').update(String(k)).digest('hex') : String(k); }

var CacheService = { getScriptCache: function () { return {
  get: function (k) { k = cacheKey(k); return CACHE[k] === undefined ? null : CACHE[k]; },
  put: function (k, v, ttl) { k = cacheKey(k); CACHE[k] = v; CACHE_OPS.push({ key: k, value: v, ttl: ttl }); },
  remove: function (k) { k = cacheKey(k); delete CACHE[k]; CACHE_OPS.push({ key: k, remove: true }); }
}; } };
var PropertiesService = { getScriptProperties: function () { return {
  getProperty: function (k) { return SECRETS[k] || null; },
  setProperty: function (k, v) { SECRETS[k] = v; SECRET_OPS.push({ key: k, value: v }); },
  deleteProperty: function (k) { delete SECRETS[k]; SECRET_OPS.push({ key: k, remove: true }); }
}; } };
var Utilities = { getUuid: function () { return randomUUID(); } };

function newId_() { return randomUUID().replace(/-/g, '').substr(0, 12); }
function bkkDate_(d) { return new Date(d.getTime() + 7 * 3600000).toISOString().substr(0, 10); }
function withLock_(fn) { return fn(); } // index.ts ล็อกฐานข้อมูลให้ทั้งคำขอแล้ว

function hashPassword_(password, salt) { return 's1$' + scryptSync(String(password), String(salt), 32, { N: 4096, r: 8, p: 1 }).toString('hex'); }
function checkHash_(password, salt, hash) {
  if (!hash) return false;
  var a = Buffer_(hashPassword_(password, salt)), b = Buffer_(String(hash));
  return a.length === b.length && timingSafeEqual(a, b);
}
function Buffer_(s) { return new TextEncoder().encode(s); }

/* ---------- ตาราง ---------- */
function copy_(r) { var o = {}; for (var k in r) o[k] = r[k]; return o; }
function rows_(name) { if (!SCHEMA[name]) throw new Error('ไม่รู้จักตาราง: ' + name); return T[name] || (T[name] = []); }
function mark_(name, id, op) { (W[name] || (W[name] = {}))[id] = op; }
function find_(name, id) { var k = SCHEMA[name][0], L = rows_(name); for (var i = 0; i < L.length; i++) if (L[i][k] === String(id)) return i; return -1; }
function readTable_(name) { return rows_(name).map(copy_); }
function getRow_(name, id) { var i = find_(name, id); return i === -1 ? null : copy_(rows_(name)[i]); }
function insertRow_(name, obj) { var r = fill_(name, obj); rows_(name).push(r); mark_(name, r[SCHEMA[name][0]], r); return copy_(r); }
function appendRows_(name, objs) { (objs || []).forEach(function (o) { insertRow_(name, o); }); }
function updateRow_(name, obj) {
  var k = SCHEMA[name][0], i = find_(name, obj[k]);
  if (i === -1) return insertRow_(name, obj);
  var r = rows_(name)[i];
  SCHEMA[name].forEach(function (f) { if (obj[f] !== undefined) r[f] = str_(obj[f]); });
  mark_(name, r[k], r);
  return copy_(r);
}
function deleteRow_(name, id) { var i = find_(name, id); if (i === -1) return false; rows_(name).splice(i, 1); mark_(name, String(id), null); return true; }
function str_(v) { return v === undefined || v === null ? '' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v); }
function fill_(name, obj) { var o = {}; SCHEMA[name].forEach(function (f) { o[f] = str_(obj[f]); }); return o; }

/** ชื่อแอป (แก้ได้ภายหลังในหน้า ตั้งค่า) */
var APP_NAME = 'SRA Savings';

/** อายุการเข้าสู่ระบบ (วินาที) สูงสุด 21600 = 6 ชั่วโมง */
var SESSION_TTL = 21600;

/**
 * โครงสร้างตาราง (ชีต) — คอลัมน์แรกคือคีย์หลักเสมอ
 * ทุกค่าเก็บเป็นข้อความ เพื่อกัน Google Sheets แปลงเบอร์โทร/วันที่เอง
 */
var SCHEMA = {
  Settings:     ['key', 'value'],
  Users:        ['id', 'username', 'name', 'role', 'groupId', 'passwordHash', 'salt', 'active', 'lastLogin', 'createdAt'],
  Groups:       ['id', 'name', 'icon', 'location', 'description', 'monthlyShare', 'savingsGoal', 'active', 'order', 'createdAt', 'updatedAt'],
  Members:      ['id', 'memberNo', 'name', 'phone', 'groupId', 'joinDate', 'occupation', 'income', 'expense', 'savingsGoal', 'note', 'pinHash', 'salt', 'active', 'lastLogin', 'createdAt', 'updatedAt'],
  Savings:      ['id', 'memberId', 'groupId', 'date', 'type', 'amount', 'note', 'recordedBy', 'createdAt', 'updatedAt', 'account', 'ref'],
  Ledger:       ['id', 'groupId', 'date', 'type', 'category', 'amount', 'note', 'recordedBy', 'createdAt', 'updatedAt'],
  Debts:        ['id', 'memberId', 'groupId', 'creditor', 'kind', 'principal', 'rate', 'monthlyPayment', 'startDate', 'status', 'note', 'createdBy', 'createdAt', 'updatedAt'],
  DebtPayments: ['id', 'debtId', 'memberId', 'groupId', 'date', 'amount', 'note', 'recordedBy', 'createdAt'],
  Counsel:      ['id', 'memberId', 'groupId', 'date', 'topic', 'advice', 'nextDate', 'counselor', 'createdAt'],
  FAQ:          ['id', 'keywords', 'question', 'answer', 'order', 'active'],
  ChatLog:      ['id', 'time', 'who', 'role', 'question', 'source'],
  /* แบบสอบถามก่อน-หลัง (Survey.gs) */
  SurveyQuestions: ['id', 'section', 'code', 'text', 'type', 'options', 'required', 'stages', 'order', 'active', 'createdAt', 'updatedAt'],
  SurveyResponses: ['id', 'memberId', 'groupId', 'stage', 'date', 'answers', 'recordedBy', 'createdAt', 'updatedAt']
};

/** บัญชีเงินออมของสมาชิก (ชื่อแสดงผลเปลี่ยนได้ที่ ตั้งค่า) */
var ACCOUNTS = { savings: 'เงินออมรายเดือน', hajj: 'บัญชีอัลฮัจย์-อุมเราะห์' };

/** หมวดรายรับ-รายจ่ายของกลุ่ม */
var LEDGER_CATS = {
  income: { sales: 'รายได้จากการขายผลผลิต', share: 'ค่าหุ้น / เงินสัจจะ', support: 'เงินสนับสนุน / บริจาค', fee: 'ค่าธรรมเนียม / ค่าสมัคร', other: 'รายรับอื่น ๆ' },
  expense: { material: 'ค่าวัตถุดิบ / ต้นทุนการผลิต', wage: 'ค่าแรง', transport: 'ค่าขนส่ง / เดินทาง', welfare: 'สวัสดิการสมาชิก', dividend: 'ปันผลคืนสมาชิก', other: 'รายจ่ายอื่น ๆ' }
};

/** ประเภทหนี้ในคลินิกแก้หนี้ */
var DEBT_KINDS = {
  bank: 'ธนาคาร / ธ.ก.ส.', coop: 'สหกรณ์ / กองทุนหมู่บ้าน', card: 'บัตรเครดิต / สินเชื่อบุคคล', leasing: 'เช่าซื้อ / ไฟแนนซ์',
  student: 'กยศ.', informal: 'หนี้นอกระบบ', family: 'ญาติ / เพื่อน', other: 'อื่น ๆ'
};

/** ค่าตั้งต้นที่หน้าแอปใช้ก่อนเข้าสู่ระบบ (ไม่มีข้อมูลลับ) */
function publicConfig_() {
  var s = getSettings_();
  return {
    appName: s.appName || APP_NAME,
    org: s.org || 'โครงการส่งเสริมการออมกลุ่มอาชีพ',
    botName: s.botName || 'น้องออม',
    phone: s.phone || '',
    themeColor: s.themeColor || '',
    accounts: accountLabels_(s)
  };
}

function accountLabels_(s) {
  s = s || getSettings_();
  return { savings: s.acc_savings || ACCOUNTS.savings, hajj: s.acc_hajj || ACCOUNTS.hajj };
}

/** บัญชีของรายการเงินออม (รายการเก่าที่ไม่มีค่า = เงินออมรายเดือน) */
function accountOf_(t) { return ACCOUNTS[t.account] ? t.account : 'savings'; }

function getSettings_() {
  var out = {};
  readTable_('Settings').forEach(function (r) { out[r.key] = r.value; });
  return out;
}

function setSetting_(key, value) { updateRow_('Settings', { key: key, value: value == null ? '' : String(value) }); }

/* ============================================================
 *  AUTH — เจ้าหน้าที่ (ชื่อผู้ใช้/รหัสผ่าน) และสมาชิก (ชื่อหรือรหัสสมาชิก/รหัสผ่าน)
 *  role: admin = ผู้ดูแลทุกกลุ่ม, officer = เจ้าหน้าที่/เหรัญญิกประจำกลุ่ม, member = สมาชิก
 * ============================================================ */

function checkLockout_(key) {
  var cache = CacheService.getScriptCache();
  if (Number(cache.get('fail_' + key) || 0) >= 5) throw new Error('กรอกรหัสผิดหลายครั้ง กรุณารอ 15 นาทีแล้วลองใหม่');
  if (Number(cache.get('fail_all') || 0) >= 80) throw new Error('มีการเข้าสู่ระบบผิดจำนวนมาก กรุณาลองใหม่ภายหลัง');
}

function recordFail_(key) {
  var cache = CacheService.getScriptCache();
  cache.put('fail_' + key, String(Number(cache.get('fail_' + key) || 0) + 1), 900);
  cache.put('fail_all', String(Number(cache.get('fail_all') || 0) + 1), 600);
}

function newSession_(sess) {
  var token = Utilities.getUuid() + Utilities.getUuid().replace(/-/g, '');
  CacheService.getScriptCache().put('s_' + token, JSON.stringify(sess), SESSION_TTL);
  return token;
}

/** เข้าสู่ระบบเจ้าหน้าที่ */
function staffLogin(username, password) {
  username = String(username || '').trim().toLowerCase();
  password = String(password || '');
  if (!username || !password) throw new Error('กรุณากรอกชื่อผู้ใช้และรหัสผ่าน');
  var key = 'u_' + username.replace(/[^a-z0-9._-]/g, '');
  checkLockout_(key);
  var u = readTable_('Users').filter(function (x) { return String(x.username).toLowerCase() === username; })[0];
  if (!u || !checkHash_(password, u.salt, u.passwordHash)) { recordFail_(key); throw new Error('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง'); }
  if (!isTrue_(u.active)) throw new Error('บัญชีนี้ถูกระงับการใช้งาน');
  CacheService.getScriptCache().remove('fail_' + key);
  updateRow_('Users', { id: u.id, lastLogin: nowIso_() });
  var sess = { kind: 'staff', id: u.id, role: u.role === 'admin' ? 'admin' : 'officer', groupId: u.role === 'admin' ? '' : u.groupId, name: u.name, username: u.username };
  return { token: newSession_(sess), user: sess };
}

/** ทำชื่อให้เทียบกันได้: ตัดคำนำหน้า ช่องว่าง จุด วรรณยุกต์ ไม้ไต่คู้ และการันต์ (สะกดชื่อมลายูในไทยพิมพ์ต่างกันบ่อย) */
function looseName_(s) { return String(s || '').toLowerCase().replace(/[\u0e47-\u0e4e\u200b-\u200d\s.]/g, ''); }
function noTitle_(s) { return String(s || '').trim().replace(/^(นางสาว|น\s*\.\s*ส\s*\.?|นส\s*\.|นส\s|นาย|นาง)\s*/, ''); }

/** ทำรหัสสมาชิกให้เทียบกันได้: A001 = a001 = A 1 = A-001 */
function codeKey_(s) {
  var x = /^([a-zก-ฮ]*)0*(\d+)$/.exec(String(s || '').toLowerCase().replace(/[\s.-]/g, ''));
  return x ? x[1] + ':' + x[2] : '';
}

/** รหัสสมาชิกถัดไปของกลุ่ม: ใช้อักษรเดียวกับกลุ่ม กลุ่มใหม่ได้อักษรถัดไป (A, B, C …) */
function nextMemberNo_(members, groupId) {
  var max = 0, pre = '', top = 64;
  members.forEach(function (m) {
    var x = /^([A-Za-zก-ฮ]*)(\d+)$/.exec(String(m.memberNo)); if (!x) return;
    if (/^[A-Z]$/.test(x[1])) top = Math.max(top, x[1].charCodeAt(0));
    if (m.groupId === groupId && Number(x[2]) >= max) { max = Number(x[2]); pre = x[1]; }
  });
  if (!max) pre = top < 90 ? String.fromCharCode(top + 1) : 'Z' + groupId.substr(0, 3).toUpperCase() + '-';
  return pre + ('00' + (max + 1)).slice(-Math.max(3, String(max + 1).length));
}

/** หาสมาชิกจากรหัสสมาชิก ชื่อ-นามสกุล หรือชื่อต้นอย่างเดียว (อาจได้หลายคนถ้าชื่อต้นซ้ำ) */
function findMembers_(input) {
  var all = readTable_('Members'), q = String(input).trim().toLowerCase(), code = codeKey_(input);
  var byNo = all.filter(function (x) { return String(x.memberNo).trim().toLowerCase() === q || (code && codeKey_(x.memberNo) === code); });
  if (byNo.length) return byNo;
  var keys = [looseName_(input), looseName_(noTitle_(input))];
  if (keys[1].length < 2) return [];
  var full = all.filter(function (x) { return keys.indexOf(looseName_(noTitle_(x.name))) !== -1; });
  if (full.length) return full;
  return all.filter(function (x) { return keys.indexOf(looseName_(noTitle_(x.name).split(/\s+/)[0])) !== -1; });
}

/** เข้าสู่ระบบสมาชิก (รหัสสมาชิกหรือชื่อ + รหัสผ่าน) */
function memberLogin(who, pin) {
  who = String(who || '').trim().substr(0, 150);
  pin = String(pin || '');
  if (!who || !pin) throw new Error('กรุณากรอกรหัสสมาชิกและรหัสผ่าน');
  var found = findMembers_(who);
  // นับครั้งที่กรอกผิดต่อคน ไม่ว่าจะพิมพ์ชื่อแบบใด
  var key = found.length === 1 ? 'm_' + found[0].id : 'n_' + looseName_(noTitle_(who)).replace(/[^a-z0-9ก-๙_-]/g, '').substr(0, 60);
  checkLockout_(key);
  var ok = found.filter(function (x) { return x.pinHash && checkHash_(pin, x.salt, x.pinHash); });
  if (!ok.length) { recordFail_(key); throw new Error('รหัสสมาชิกหรือรหัสผ่านไม่ถูกต้อง' + (/[ก-๙0-9]/.test(who) ? '' : ' (เจ้าหน้าที่ให้เลือกแท็บ “เจ้าหน้าที่” ก่อน)')); }
  if (found.length > 1) throw new Error('มีสมาชิกชื่อนี้หลายคน กรุณาพิมพ์นามสกุลด้วย');
  var m = ok[0];
  if (!isTrue_(m.active)) throw new Error('บัญชีนี้ถูกระงับ กรุณาติดต่อเจ้าหน้าที่กลุ่ม');
  CacheService.getScriptCache().remove('fail_' + key);
  updateRow_('Members', { id: m.id, lastLogin: nowIso_() });
  var sess = { kind: 'member', id: m.id, role: 'member', groupId: m.groupId, name: m.name, memberNo: m.memberNo, defaultPw: !!SECRETS.DEFAULT_MEMBER_PASSWORD && pin === SECRETS.DEFAULT_MEMBER_PASSWORD };
  return { token: newSession_(sess), user: sess };
}

function logout(token) {
  try { CacheService.getScriptCache().remove('s_' + token); } catch (err) { }
  return true;
}

/** ตรวจ token → ข้อมูลผู้ใช้ (โยน error ถ้าไม่ผ่าน) */
function requireSession_(token, roles) {
  if (!token || !/^[a-zA-Z0-9-]{20,100}$/.test(String(token))) throw new Error('AUTH: กรุณาเข้าสู่ระบบ');
  var cache = CacheService.getScriptCache();
  var raw = cache.get('s_' + token);
  if (!raw) throw new Error('AUTH: หมดเวลาการใช้งาน กรุณาเข้าสู่ระบบใหม่');
  var s = JSON.parse(raw);
  var rec = s.kind === 'member' ? getRow_('Members', s.id) : getRow_('Users', s.id);
  if (!rec || !isTrue_(rec.active)) { cache.remove('s_' + token); throw new Error('AUTH: บัญชีนี้ถูกระงับการใช้งาน'); }
  if (s.kind === 'member') s.groupId = rec.groupId;
  else if (s.role === 'officer') s.groupId = rec.groupId;
  cache.put('s_' + token, JSON.stringify(s), SESSION_TTL);
  if (roles && roles.indexOf(s.role) === -1) throw new Error('ไม่มีสิทธิ์ทำรายการนี้');
  return s;
}

/* ============================================================
 *  UTILITIES
 * ============================================================ */

function nowIso_() { return new Date().toISOString(); }
function todayIso_() { return bkkDate_(new Date()); }
function isTrue_(v) { return v === true || String(v).toUpperCase() === 'TRUE' || v === '1' || v === 1; }

function num_(v) {
  var n = Number(String(v == null ? '' : v).replace(/[, ]/g, ''));
  return isNaN(n) ? NaN : Math.round(n * 100) / 100;
}

function money_(v) { return (Math.round((Number(v) || 0) * 100) / 100).toLocaleString('en-US'); }

function normDate_(v) {
  var s = String(v || '').substr(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : '';
}

function text_(v, max) { return String(v == null ? '' : v).trim().substr(0, max || 300); }

export { nextMemberNo_, ACCOUNTS, APP_NAME, Buffer_, CACHE, CACHE_OPS, CacheService, DB_URL_, DEBT_KINDS, LEDGER_CATS, PropertiesService, SCHEMA, SECRETS, SECRET_OPS, SESSION_TTL, T, Utilities, W, accountLabels_, accountOf_, appendRows_, bkkDate_, checkHash_, checkLockout_, copy_, deleteRow_, fill_, find_, getRow_, getSettings_, hashPassword_, insertRow_, isTrue_, logout, mark_, memberLogin, money_, newId_, newSession_, normDate_, nowIso_, num_, publicConfig_, readTable_, recordFail_, requireSession_, rows_, setSetting_, staffLogin, str_, text_, todayIso_, updateRow_, withLock_ };
