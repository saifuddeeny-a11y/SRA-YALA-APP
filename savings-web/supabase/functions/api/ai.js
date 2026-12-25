/**
 * ถาม AI — คีย์มาจากตาราง app_secrets ซึ่งผู้ดูแลใส่เองในหน้า ตั้งค่า
 * คีย์ขึ้นต้น sk- = OpenAI นอกนั้น = Google AI Studio (Gemini ผ่านที่อยู่แบบเดียวกับ OpenAI)
 */
const OPENAI = 'https://api.openai.com/v1/chat/completions';
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const BACKUP = 'gemini-3.5-flash-lite'; // ใช้เมื่อรุ่นหลักเต็มโควตา ไม่ว่าง หรือถูกยกเลิก

/** หน้าแชตแสดงเป็นข้อความล้วน จึงตัดเครื่องหมาย Markdown ที่ AI อาจใส่มา */
function plain(t) { return String(t).replace(/\*\*|__|`/g, '').replace(/^#{1,6}\s+/gm, '').replace(/^\s*[*-]\s+/gm, '• ').trim(); }

async function once(url, key, body, ms) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(ms),
  });
  const text = await res.text();
  if (!res.ok) {
    const s = res.status;
    const why = /api.?key/i.test(text) || s === 401 || s === 403 ? 'คีย์ไม่ถูกต้องหรือไม่มีสิทธิ์ใช้งาน' : s === 429 ? 'ใช้เกินโควตาหรือยอดเงินหมด ลองใหม่ภายหลัง' : s === 404 ? 'ไม่พบรุ่น AI ชื่อ ' + body.model : 'ผู้ให้บริการขัดข้อง';
    console.error('AI HTTP ' + s + ' ' + body.model + ' ' + text.slice(0, 300));
    throw Object.assign(new Error('AI: ' + why + ' (HTTP ' + s + ')'), { status: s });
  }
  const j = JSON.parse(text);
  const a = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
  if (!a) throw Object.assign(new Error('AI: ไม่ได้ส่งคำตอบกลับมา'), { status: 500 });
  return plain(a);
}

export async function askAI(key, body) {
  if (/^sk-/.test(key)) return await once(OPENAI, key, body, 45000);
  try { return await once(GEMINI, key, body, 30000); }
  catch (e) {
    const again = e.status === 429 || e.status === 404 || e.status >= 500 || e.name === 'TimeoutError';
    if (!again || body.model === BACKUP) throw e;
    try { return await once(GEMINI, key, { ...body, model: BACKUP }, 20000); } catch (_) { throw e; }
  }
}
