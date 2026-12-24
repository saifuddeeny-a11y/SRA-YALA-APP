/** ถาม OpenAI — คีย์มาจากตาราง app_secrets ซึ่งผู้ดูแลใส่เองในหน้า ตั้งค่า */
export async function askAI(key, body) {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error('OpenAI HTTP ' + res.status + ': ' + text.slice(0, 300));
  const j = JSON.parse(text);
  const a = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
  if (!a) throw new Error('OpenAI: ไม่มีคำตอบ');
  return String(a).trim();
}
