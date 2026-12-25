# SRA Savings — เว็บไซต์และแอป (Vercel + Supabase)

เว็บจริง: https://sra-savings.vercel.app

| ส่วน | อยู่ที่ | ขึ้นระบบอย่างไร |
|---|---|---|
| เว็บไซต์ `/` · แอป `/app/` · หน้าติดตั้ง `/install/` · คู่มือ `/manual/` | `web/` | push ขึ้น branch หลัก แล้ว Vercel เผยแพร่ให้เอง (Root Directory = `savings-web`) |
| API (สิทธิ์ การคำนวณ การบันทึก) | `supabase/functions/api/` | Edge Function `api` ในโปรเจกต์ Supabase `sra-savings` (`lqwdyxnobyrzaqcgqtrz`) |
| ฐานข้อมูล | `supabase/migrations/` | ใช้กับ Supabase แล้ว |

## กติกาสำคัญ
- **ห้ามใส่รายชื่อสมาชิก ยอดเงิน PIN รหัสผ่าน หรือคีย์ลงใน repo นี้** เพราะเป็นสาธารณะ ข้อมูลจริงอยู่ใน Supabase เท่านั้น
- ทุกตารางเปิด RLS โดยไม่มี policy หน้าเว็บจึงอ่านตารางตรงไม่ได้ ต้องผ่าน API ซึ่งตรวจสิทธิ์ทุกคำสั่ง
- Edge Function ที่ติดตั้งบน Supabase มีบรรทัดเดียว คือ import `index.ts` จาก repo นี้โดยระบุ commit SHA แก้ API แล้วต้อง push ก่อน จากนั้น deploy ใหม่ด้วย SHA ล่าสุด:

```ts
import 'https://raw.githubusercontent.com/saifuddeeny-a11y/SRA-YALA-APP/<SHA>/savings-web/supabase/functions/api/index.ts';
```

(`verify_jwt = false` เพราะ API มีระบบเข้าสู่ระบบของตัวเอง)

## แอป Android (APK)
ซอร์สอยู่ที่ `android/` เป็นตัวเปิดเว็บแอปแบบเต็มจอ แก้เว็บแล้วแอปได้ของใหม่เอง สร้างไฟล์ด้วย `android/build.sh` กุญแจลงนามอยู่นอก repo

## การเข้าระบบของสมาชิก
ใช้รหัสสมาชิก (อักษรประจำกลุ่ม + ลำดับ เช่น A001, B001) หรือชื่อ-นามสกุล กับรหัสผ่าน รหัสเริ่มต้นของโครงการอยู่ในตาราง `app_secrets` คีย์ `DEFAULT_MEMBER_PASSWORD` **ห้ามเขียนลง repo**

## กู้รหัสผู้ดูแลระบบ
ใส่ค่า SHA-256 ของรหัสสุ่มลงตาราง `app_secrets` คีย์ `SETUP_CODE_HASH` แล้วเปิด `/app/#setup` เพื่อตั้งรหัสผ่านใหม่ รหัสใช้ได้ครั้งเดียว
