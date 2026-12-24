import { createHash, randomInt } from 'node:crypto';
import { APP_NAME, PropertiesService, SECRETS, Utilities, checkLockout_, hashPassword_, insertRow_, isTrue_, logout, memberLogin, newId_, nowIso_, publicConfig_, readTable_, recordFail_, requireSession_, setSetting_, staffLogin, text_, updateRow_ } from './base.js';
import { byOrder_, canGroup_, changeSecret, deleteRecord, getAll, saveMyProfile, saveRecord, saveSettings, validatePassword_ } from './finance.js';
import { chatFinish_, chatPrepare_, chatTestPrepare_, seedFaq_ } from './chat.js';
import { seedSurvey_, surveyReorder, surveySettings } from './survey.js';
import { importData, importSheetId_ } from './import.js';

/* ============================================================
 *  ส่วนที่เพิ่มสำหรับเว็บ (Vercel + Supabase)
 * ============================================================ */

/** ข้อมูลหน้าเว็บสาธารณะ — ไม่มีชื่อสมาชิกหรือยอดเงิน */
function publicInfo() {
  var n = {};
  readTable_('Members').forEach(function (m) { if (isTrue_(m.active)) n[m.groupId] = (n[m.groupId] || 0) + 1; });
  return { config: publicConfig_(), setupOpen: !!SECRETS.SETUP_CODE_HASH,
    groups: readTable_('Groups').filter(function (g) { return isTrue_(g.active); }).sort(byOrder_).map(function (g) { return { name: g.name, icon: g.icon, members: n[g.id] || 0 }; }) };
}

/** ค่าเริ่มต้น คลังคำตอบ และข้อคำถาม (ใส่เฉพาะเมื่อยังว่าง) */
function seedDefaults() {
  if (!readTable_('Settings').length) {
    [['appName', APP_NAME], ['org', 'โครงการส่งเสริมการออมกลุ่มอาชีพ'], ['botName', 'น้องออม'], ['aiEnabled', 'TRUE'], ['aiModel', 'gpt-4o-mini'], ['chatDailyLimit', '30']].forEach(function (kv) { setSetting_(kv[0], kv[1]); });
  }
  seedFaq_(); seedSurvey_();
  return true;
}

/** ตั้งผู้ดูแลระบบคนแรก หรือกู้รหัสผู้ดูแล ด้วยรหัสตั้งค่าที่ใช้ได้ครั้งเดียว */
function adminSetup(code, username, name, password) {
  checkLockout_('setup');
  if (!SECRETS.SETUP_CODE_HASH) throw new Error('รหัสตั้งค่าถูกใช้ไปแล้ว');
  var h = createHash('sha256').update(String(code || '').trim()).digest('hex');
  if (h !== SECRETS.SETUP_CODE_HASH) { recordFail_('setup'); throw new Error('รหัสตั้งค่าไม่ถูกต้อง'); }
  username = text_(username, 40).toLowerCase(); name = text_(name, 120);
  if (!/^[a-z0-9._-]{3,40}$/.test(username)) throw new Error('ชื่อผู้ใช้ใช้ a-z 0-9 . _ - อย่างน้อย 3 ตัว');
  if (!name) throw new Error('กรุณากรอกชื่อ');
  validatePassword_(password);
  var salt = Utilities.getUuid(), old = readTable_('Users').filter(function (u) { return u.username === username; })[0];
  var rec = { username: username, name: name, role: 'admin', groupId: '', active: 'TRUE', salt: salt, passwordHash: hashPassword_(String(password), salt) };
  if (old) { rec.id = old.id; updateRow_('Users', rec); } else { rec.id = newId_(); rec.createdAt = nowIso_(); insertRow_('Users', rec); }
  PropertiesService.getScriptProperties().deleteProperty('SETUP_CODE_HASH');
  return staffLogin(username, password);
}

/** ออก PIN 6 หลักแบบสุ่ม — p = { groupId | memberId, all } คืน PIN ให้เห็นครั้งเดียว (ในฐานข้อมูลเก็บเฉพาะค่าแฮช) */
function issuePins(token, p) {
  var s = requireSession_(token, ['admin', 'officer']);
  p = p || {};
  var groupId = s.role === 'officer' ? s.groupId : String(p.groupId || '');
  var list = readTable_('Members').filter(function (m) {
    if (p.memberId) return m.id === String(p.memberId) && canGroup_(s, m.groupId);
    return m.groupId === groupId && isTrue_(m.active) && (p.all === true || !m.pinHash);
  });
  if (!list.length) throw new Error(p.memberId ? 'ไม่พบสมาชิก' : 'สมาชิกในกลุ่มนี้มี PIN ครบแล้ว');
  if (list.length > 100) throw new Error('ออก PIN ได้ครั้งละไม่เกิน 100 คน');
  var now = nowIso_();
  var cards = list.map(function (m) {
    var pin = ('00000' + randomInt(0, 1000000)).slice(-6), salt = Utilities.getUuid();
    updateRow_('Members', { id: m.id, salt: salt, pinHash: hashPassword_(pin, salt), updatedAt: now });
    return { memberNo: m.memberNo, name: m.name, pin: pin };
  }).sort(function (a, b) { return a.memberNo < b.memberNo ? -1 : 1; });
  return { cards: cards, data: getAll(token) };
}

/** ฟังก์ชันที่หน้าเว็บเรียกได้ — อื่น ๆ เรียกไม่ได้ */
var PUBLIC = { publicInfo: publicInfo, adminSetup: adminSetup, staffLogin: staffLogin, memberLogin: memberLogin, logout: logout, getAll: getAll, saveRecord: saveRecord, deleteRecord: deleteRecord,
  changeSecret: changeSecret, saveSettings: saveSettings, saveMyProfile: saveMyProfile, surveyReorder: surveyReorder, surveySettings: surveySettings, importData: importData, issuePins: issuePins };
var API = { PUBLIC: PUBLIC, seedDefaults: seedDefaults, chatPrepare: chatPrepare_, chatFinish: chatFinish_, chatTestPrepare: chatTestPrepare_, importSheetId: importSheetId_ };
export { API };
