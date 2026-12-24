/** ตัวเชื่อมหน้าแอปกับ API — ใช้รูปแบบ google.script.run เดิม หน้าจอทุกหน้าจึงทำงานได้โดยไม่ต้องเขียนใหม่ */
(function () {
  'use strict';
  var API = window.SRA_API;
  function rpc(fn, args) {
    return fetch(API, { method: 'POST', body: JSON.stringify({ fn: fn, args: args }), keepalive: fn === 'logout' })
      .catch(function () { throw new Error(navigator.onLine === false ? 'ไม่มีอินเทอร์เน็ต ตรวจการเชื่อมต่อแล้วลองใหม่' : 'เชื่อมต่อระบบไม่ได้ กรุณาลองใหม่อีกครั้ง'); })
      .then(function (r) { return r.json().catch(function () { throw new Error('ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง'); }); })
      .then(function (j) { if (!j.ok) throw new Error(j.error || 'ระบบขัดข้องชั่วคราว'); return j.result; });
  }
  function runner(ok, fail) {
    return new Proxy({}, { get: function (_, name) {
      if (name === 'withSuccessHandler') return function (f) { return runner(f, fail); };
      if (name === 'withFailureHandler') return function (f) { return runner(ok, f); };
      return function () { rpc(name, Array.prototype.slice.call(arguments)).then(function (r) { if (ok) ok(r); }, function (e) { if (fail) fail(e); }); };
    } });
  }
  window.google = { script: { run: runner(null, null) } };

  var cfg = { appName: 'SRA Savings', org: 'โครงการส่งเสริมการออมกลุ่มอาชีพ', botName: 'น้องออม', phone: '', themeColor: '', accounts: { savings: 'เงินออมรายเดือน', hajj: 'บัญชีอัลฮัจย์-อุมเราะห์' } };
  try { Object.assign(cfg, JSON.parse(localStorage.getItem('ss_cfg') || '{}')); } catch (e) { }
  window.SRA_CFG = cfg;
  rpc('publicInfo', []).then(function (r) { Object.assign(cfg, r.config); try { localStorage.setItem('ss_cfg', JSON.stringify(r.config)); } catch (e) { } }).catch(function () { });
})();
