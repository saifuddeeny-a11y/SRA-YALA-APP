// SRA Savings API — Supabase Edge Function
// หน้าเว็บส่ง POST { fn, args } → ตรวจสิทธิ์และทำงานใน core.js → เขียนกลับฐานข้อมูลในธุรกรรมเดียว
import postgres from 'npm:postgres@3.4.7';
// @ts-ignore ไฟล์กติกาเป็น JavaScript ล้วน
import { cacheKey, runCore } from './base.js';
// @ts-ignore
import { API } from './core.js';
// @ts-ignore
import { askAI } from './ai.js';

const env = (k: string) => Deno.env.get(k) || '';
const sql = postgres(env('SUPABASE_DB_URL'), { prepare: false, max: 3, idle_timeout: 20, connect_timeout: 15, onnotice: () => {} });
const REF = (/https:\/\/([a-z0-9]+)\.supabase\.co/.exec(env('SUPABASE_URL')) || [])[1] || '';
const DB_URL = REF ? `https://supabase.com/dashboard/project/${REF}/editor` : '';

/* ---------- ตาราง: ชื่อในโค้ด → ชื่อในฐานข้อมูล ----------
 * ชนิด: t ข้อความ · n จำนวนเงิน · i ลำดับ · b จริง/เท็จ · d วันที่ · z เวลา · j JSON */
type Def = { t: string; c: [string, string, string][] };
const snake = (s: string) => s.replace(/[A-Z]/g, (m) => '_' + m.toLowerCase());
const def = (t: string, spec: string): Def => ({
  t,
  c: spec.split(' ').map((x) => { const [f, k = 't'] = x.split(':'); return [f, f === 'order' ? 'sort_order' : snake(f), k]; }),
});
const TABLES: Record<string, Def> = {
  Settings: def('app_settings', 'key value'),
  Groups: def('career_groups', 'id name icon location description monthlyShare:n savingsGoal:n active:b order:i createdAt:z updatedAt:z'),
  Users: def('staff_users', 'id username name role groupId passwordHash salt active:b lastLogin:z createdAt:z'),
  Members: def('members', 'id memberNo name phone groupId joinDate:d occupation income:n expense:n savingsGoal:n note pinHash salt active:b lastLogin:z createdAt:z updatedAt:z'),
  Savings: def('savings', 'id memberId groupId date:d type amount:n note recordedBy createdAt:z updatedAt:z account ref'),
  Ledger: def('ledger', 'id groupId date:d type category amount:n note recordedBy createdAt:z updatedAt:z'),
  Debts: def('debts', 'id memberId groupId creditor kind principal:n rate:n monthlyPayment:n startDate:d status note createdBy createdAt:z updatedAt:z'),
  DebtPayments: def('debt_payments', 'id debtId memberId groupId date:d amount:n note recordedBy createdAt:z'),
  Counsel: def('counsel', 'id memberId groupId date:d topic advice nextDate:d counselor createdAt:z'),
  FAQ: def('faq', 'id keywords question answer order:i active:b'),
  ChatLog: def('chat_log', 'id time:z who role question source'),
  SurveyQuestions: def('survey_questions', 'id section code text type options required:b stages order:i active:b createdAt:z updatedAt:z'),
  SurveyResponses: def('survey_responses', 'id memberId groupId stage date:d answers:j recordedBy createdAt:z updatedAt:z'),
};
const PG: Record<string, string> = { t: 'text', n: 'numeric', i: 'int', b: 'boolean', d: 'date', z: 'timestamptz', j: 'jsonb' };
const read = (col: string, k: string) =>
  k === 'b' ? `case when "${col}" then 'TRUE' else 'FALSE' end`
  : k === 'z' ? `coalesce(to_char("${col}" at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'')`
  : `coalesce("${col}"::text,'')`;

function selectSql(name: string) {
  const d = TABLES[name];
  const cols = d.c.map(([f, col, k]) => `${read(col, k)} as "${f}"`).join(', ');
  const tail = name === 'ChatLog' ? ' order by "time" desc limit 1000' : ['Groups', 'FAQ', 'SurveyQuestions'].includes(name) ? ' order by sort_order nulls last' : d.c.some((x) => x[0] === 'createdAt') ? ' order by created_at, id' : '';
  return `(select coalesce(json_agg(x),'[]'::json) from (select ${cols} from public.${d.t}${tail}) x)`;
}

type Sql = postgres.Sql | postgres.TransactionSql;
async function load(q: Sql, names: string[], token: string) {
  const parts = names.map((n) => `'${n}', ${selectSql(n)}`);
  const rows = await q.unsafe(
    `select json_build_object(${parts.join(', ')}) as tables,
      (select coalesce(json_object_agg(key, value),'{}'::json) from public.app_cache where expires_at > now() and (key like 'fail\\_%' or key = $1)) as cache,
      (select coalesce(json_object_agg(key, value),'{}'::json) from public.app_secrets) as secrets`,
    [cacheKey('s_' + token)],
  );
  const tables = rows[0].tables;
  if (tables.ChatLog) tables.ChatLog.reverse();
  return { tables, cache: rows[0].cache, secrets: rows[0].secrets, dbUrl: DB_URL };
}

// deno-lint-ignore no-explicit-any
type Out = any;
async function flush(q: Sql, out: Out) {
  for (const name of Object.keys(TABLES)) {
    const w = out.writes[name];
    if (!w) continue;
    const d = TABLES[name], key = d.c[0][1];
    const ups = Object.values(w).filter(Boolean) as Record<string, string>[];
    const dels = Object.keys(w).filter((id) => w[id] === null);
    if (ups.length) {
      const data = ups.map((r) => {
        const o: Record<string, unknown> = {};
        for (const [f, col, k] of d.c) {
          const v = r[f];
          o[col] = k === 'b' ? (v === '' ? true : v === 'TRUE') : k === 'j' ? JSON.parse(v || '{}') : v === '' ? null : v;
        }
        return o;
      });
      const cols = d.c.map((x) => `"${x[1]}"`).join(', ');
      const types = d.c.map((x) => `"${x[1]}" ${PG[x[2]]}`).join(', ');
      const set = d.c.slice(1).map((x) => `"${x[1]}" = excluded."${x[1]}"`).join(', ');
      await q.unsafe(`insert into public.${d.t} (${cols}) select ${cols} from json_to_recordset(($1::text)::json) as x(${types}) on conflict ("${key}") do update set ${set}`, [JSON.stringify(data)]);
    }
    if (dels.length) await q.unsafe(`delete from public.${d.t} where "${key}" in (select json_array_elements_text(($1::text)::json))`, [JSON.stringify(dels)]);
  }
  for (const o of out.secretOps) {
    if (o.remove) await q.unsafe('delete from public.app_secrets where key = $1', [o.key]);
    else await q.unsafe('insert into public.app_secrets (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value', [o.key, o.value]);
  }
}
async function flushCache(q: Sql, out: Out) {
  for (const o of out.cacheOps) {
    if (o.remove) await q.unsafe('delete from public.app_cache where key = $1', [o.key]);
    else await q.unsafe(`insert into public.app_cache (key, value, expires_at) values ($1, $2, now() + make_interval(secs => ($3::text)::int)) on conflict (key) do update set value = excluded.value, expires_at = excluded.expires_at`, [o.key, o.value, String(o.ttl)]);
  }
}

const ALL = Object.keys(TABLES);
const NEED: Record<string, string[]> = {
  publicInfo: ['Settings', 'Groups', 'Members'], staffLogin: ['Users'], memberLogin: ['Members'], logout: [], changeSecret: ['Users', 'Members'], adminSetup: ['Users'],
};
const READ_ONLY = new Set(['getAll', 'publicInfo']);

/** โหลด → ทำงาน → เขียนกลับ (คำสั่งที่แก้ข้อมูลทำทีละคำสั่ง กันยอดชนกัน) */
// deno-lint-ignore no-explicit-any
async function run(token: string, names: string[], write: boolean, fn: (api: any) => unknown) {
  let out: Out;
  if (write) {
    await sql.begin(async (tx) => {
      await tx.unsafe('select pg_advisory_xact_lock(731169)');
      out = runCore(await load(tx, names, token), API, fn);
      await flush(tx, out);
      await flushCache(tx, out);
    });
  } else {
    out = runCore(await load(sql, names, token), API, fn);
    await flushCache(sql, out);
  }
  if (!out.ok) throw out.error;
  return out.result;
}

/** ดึง Google Sheet ที่แชร์สาธารณะเป็นไฟล์ .xlsx (หน้าเว็บเป็นผู้แปลงตาราง) */
async function fetchSheet(id: string) {
  const res = await fetch(`https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`, { signal: AbortSignal.timeout(30000) });
  const type = res.headers.get('content-type') || '';
  if (!res.ok || !type.includes('spreadsheetml')) { await res.body?.cancel(); throw new Error('เปิดชีตไม่ได้ — ให้แชร์ชีตเป็น “ทุกคนที่มีลิงก์ดูได้” แล้วลองใหม่ หรือดาวน์โหลดเป็น .xlsx แล้วใช้ “อัปโหลดไฟล์”'); }
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length > 4_000_000) throw new Error('ชีตใหญ่เกินไป — ดาวน์โหลดเป็น .xlsx แล้วใช้ “อัปโหลดไฟล์” แทน');
  let bin = '';
  for (let i = 0; i < buf.length; i += 32768) bin += String.fromCharCode(...buf.subarray(i, i + 32768));
  const name = /filename\*=UTF-8''([^;]+)/i.exec(res.headers.get('content-disposition') || '');
  return { title: name ? decodeURIComponent(name[1]).replace(/\.xlsx$/i, '') : 'Google Sheet', xlsx: btoa(bin) };
}

let seeded = false;
// deno-lint-ignore no-explicit-any
async function handle(fn: string, args: any[]): Promise<unknown> {
  const token = typeof args[0] === 'string' ? args[0] : '';
  if (fn === 'chatAsk') {
    const p = await run(token, ALL, false, (a) => a.chatPrepare(token, args[1])) as Out;
    let ai = '';
    if (p.body) { try { ai = await askAI(p.key, p.body); } catch (e) { console.error(String(e)); } }
    return await run('', ['ChatLog'], true, (a) => a.chatFinish(p, ai));
  }
  if (fn === 'chatTestAI') {
    const p = await run(token, ALL, false, (a) => a.chatTestPrepare(token)) as Out;
    return 'เชื่อมต่อ AI สำเร็จ: ' + (await askAI(p.key, p.body)).slice(0, 160);
  }
  if (fn === 'importReadSheet') return await fetchSheet(await run(token, ['Users'], false, (a) => a.importSheetId(token, args[1])) as string);
  if (fn === 'publicInfo' && !seeded) {
    const [{ n }] = await sql`select count(*)::int as n from public.app_settings where (key = 'faqVersion' and value = '2') or (key = 'satVersion' and value = '1')`;
    if (n < 2) await run('', ['Settings', 'FAQ', 'SurveyQuestions'], true, (a) => a.seedDefaults());
    seeded = true;
    sql`delete from public.app_cache where expires_at < now()`.catch(() => {});
  }
  return await run(token, NEED[fn] || ALL, !READ_ONLY.has(fn), (a) => {
    if (!Object.prototype.hasOwnProperty.call(a.PUBLIC, fn)) throw new Error('ไม่รู้จักคำสั่งนี้');
    return a.PUBLIC[fn](...args);
  });
}

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, OPTIONS' };
const reply = (o: unknown) => new Response(JSON.stringify(o), { headers: { ...CORS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return reply({ ok: true, name: 'SRA Savings API' });
  try {
    const raw = await req.text();
    if (raw.length > 6_000_000) throw new Error('ข้อมูลใหญ่เกินไป');
    const b = JSON.parse(raw);
    return reply({ ok: true, result: await handle(String(b.fn || ''), Array.isArray(b.args) ? b.args.slice(0, 5) : []) });
  } catch (e) {
    // ข้อความจากกติกาของระบบเป็น Error ธรรมดา — ข้อผิดพลาดอื่นไม่ส่งรายละเอียดออกไป
    const known = e instanceof Error && e.constructor === Error && /[ก-๙]|^AUTH:|^AI:/.test(e.message);
    if (!known) console.error(e);
    return reply({ ok: false, error: known ? (e as Error).message : 'ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง' });
  }
});
