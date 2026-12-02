/**
 * موازنات الشبكة — الخادم (Google Apps Script)
 * يحفظ المحلات والموازنات والمصروفات والإعدادات في هذا الجدول.
 *
 * ١) الصق هذا الكود كما هو بدون أي تعديل
 * ٢) انشر: Deploy ← New deployment ← Web app
 *    Execute as: Me   |   Who has access: Anyone
 * ٣) افتح الموقع والصق رابط النشر، واكتب كلمة المرور اللي تبغاها:
 *    أول كلمة مرور تُكتب تنحفظ هنا (مشفّرة) وتصير هي كلمة الدخول.
 *
 * لتغيير كلمة المرور: ⚙️ Project Settings ← Script Properties ← احذف PASSWORD_HASH
 * ثم ادخل الموقع بالكلمة الجديدة.
 */

const SHEETS = {
  stores: { name: 'المحلات', cols: [
    ['id', 'المعرف'], ['name', 'اسم المحل'], ['active', 'شغّال'], ['createdAt', 'تاريخ الإضافة']] },
  entries: { name: 'الموازنات', cols: [
    ['id', 'المعرف'], ['storeId', 'رقم المحل'], ['storeName', 'المحل'], ['date', 'التاريخ'],
    ['mada', 'مدى'], ['visa', 'فيزا'], ['master', 'ماستركارد'], ['amex', 'أمريكان إكسبريس'],
    ['total', 'الإجمالي'], ['ded', 'خصم البنك'], ['net', 'الصافي'], ['received', 'المودع فعلياً'],
    ['diff', 'الفرق'], ['note', 'ملاحظة'], ['rates', 'النسب'], ['vat', 'ضريبة على العمولة'], ['updatedAt', 'آخر تعديل']] },
  expenses: { name: 'المصروفات', cols: [
    ['id', 'المعرف'], ['storeId', 'رقم المحل'], ['storeName', 'المحل'], ['date', 'التاريخ'],
    ['category', 'البند'], ['amount', 'المبلغ'], ['note', 'ملاحظة'], ['createdAt', 'تاريخ الإضافة']] },
  settings: { name: 'الإعدادات', cols: [['key', 'الإعداد'], ['value', 'القيمة']] }
};
const TEXT_KEYS = ['id', 'storeId', 'storeName', 'date', 'name', 'note', 'rates', 'category', 'key', 'value'];
const NUM_KEYS = ['mada', 'visa', 'master', 'amex', 'total', 'ded', 'net', 'diff', 'amount'];
const DEFAULT_SETTINGS = { rates: { mada: 0.8, visa: 2.3, master: 2.3, amex: 2.75 }, vat: true };
const WRITE_ACTIONS = ['saveEntry', 'deleteEntry', 'addExpense', 'deleteExpense', 'addStore',
  'updateStore', 'deleteStore', 'saveSettings'];

/* ---------- تشغيل مرة وحدة ---------- */
function setup() {
  Object.keys(SHEETS).forEach(getSheet_);
  if (!readAll_('settings').length) writeSettings_(DEFAULT_SETTINGS);
  const def = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('Sheet1') ||
              SpreadsheetApp.getActiveSpreadsheet().getSheetByName('ورقة1');
  if (def && def.getLastRow() === 0 && SpreadsheetApp.getActiveSpreadsheet().getSheets().length > 1) {
    SpreadsheetApp.getActiveSpreadsheet().deleteSheet(def);
  }
}

/* ---------- الطلبات ---------- */
function doGet() {
  return ContentService.createTextOutput('موازنات الشبكة: الخادم يعمل ✓');
}

function doPost(e) {
  let out;
  try {
    const body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const props = PropertiesService.getScriptProperties();
    const pw = String(body.password || '');
    if (!props.getProperty('PASSWORD_HASH')) {
      if (body.action !== 'ping' || pw.length < 6) {
        return json_({ ok: false, error: 'nopass', message: 'أول دخول: اختر كلمة مرور من ٦ أحرف أو أكثر' });
      }
      const lock = LockService.getScriptLock();
      lock.waitLock(20000);
      try {
        if (!props.getProperty('PASSWORD_HASH')) {
          props.setProperty('PASSWORD_HASH', hash_(pw));
          setup();
          return json_({ ok: true, data: { created: true } });
        }
      } finally { lock.releaseLock(); }
    }
    if (hash_(pw) !== props.getProperty('PASSWORD_HASH')) {
      Utilities.sleep(800);
      return json_({ ok: false, error: 'auth' });
    }
    out = { ok: true, data: handle_(body) };
  } catch (err) {
    out = { ok: false, error: 'server', message: String((err && err.message) || err) };
  }
  return json_(out);
}

function handle_(b) {
  let lock = null;
  if (WRITE_ACTIONS.indexOf(b.action) >= 0) {
    lock = LockService.getScriptLock();
    lock.waitLock(20000);
  }
  try {
    switch (b.action) {
      case 'ping': return true;
      case 'getAll': {
        const from = String(b.from || '0000-00-00');
        return {
          stores: readAll_('stores'),
          settings: readSettings_(),
          entries: readAll_('entries').filter(r => r.date >= from),
          expenses: readAll_('expenses').filter(r => r.date >= from)
        };
      }
      case 'getEntry': {
        const id = String(b.storeId) + '_' + String(b.date);
        return readAll_('entries').find(r => r.id === id) || null;
      }
      case 'saveEntry': {
        const e = b.entry || {};
        if (!e.storeId || !/^\d{4}-\d{2}-\d{2}$/.test(e.date || '')) throw new Error('بيانات الموازنة ناقصة');
        e.id = e.storeId + '_' + e.date;
        e.updatedAt = new Date();
        upsert_('entries', e);
        return { id: e.id };
      }
      case 'deleteEntry': remove_('entries', b.id); return true;
      case 'addExpense': {
        const x = b.expense || {};
        if (!x.storeId || !(Number(x.amount) > 0)) throw new Error('بيانات المصروف ناقصة');
        x.id = newId_();
        x.createdAt = new Date();
        upsert_('expenses', x);
        return { id: x.id };
      }
      case 'deleteExpense': remove_('expenses', b.id); return true;
      case 'addStore': {
        const name = String(b.name || '').trim();
        if (!name) throw new Error('اكتب اسم المحل');
        const s = { id: newId_(), name: name, active: true, createdAt: new Date() };
        upsert_('stores', s);
        return s;
      }
      case 'updateStore': {
        const s = readAll_('stores').find(r => r.id === b.id);
        if (!s) throw new Error('المحل غير موجود');
        if (typeof b.name === 'string' && b.name.trim()) s.name = b.name.trim();
        if (typeof b.active === 'boolean') s.active = b.active;
        upsert_('stores', s);
        return s;
      }
      case 'storeCounts':
        return {
          entries: readAll_('entries').filter(r => r.storeId === b.id).length,
          expenses: readAll_('expenses').filter(r => r.storeId === b.id).length
        };
      case 'deleteStore':
        removeWhere_('entries', 'storeId', b.id);
        removeWhere_('expenses', 'storeId', b.id);
        remove_('stores', b.id);
        return true;
      case 'saveSettings': writeSettings_(b.settings || DEFAULT_SETTINGS); return true;
      default: throw new Error('طلب غير معروف: ' + b.action);
    }
  } finally {
    if (lock) lock.releaseLock();
  }
}

/* ---------- أدوات الجدول ---------- */
function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function hash_(s) {
  return Utilities.base64Encode(Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, 'mowazanat:' + s, Utilities.Charset.UTF_8));
}
function newId_() { return Utilities.getUuid().replace(/-/g, '').slice(0, 12); }

function getSheet_(k) {
  const def = SHEETS[k];
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(def.name);
  if (!sh) {
    sh = ss.insertSheet(def.name);
    sh.setRightToLeft(true);
    sh.getRange(1, 1, 1, def.cols.length).setValues([def.cols.map(c => c[1])])
      .setFontWeight('bold').setBackground('#0D6655').setFontColor('#FFFFFF');
    sh.setFrozenRows(1);
    def.cols.forEach((c, i) => {
      if (TEXT_KEYS.indexOf(c[0]) >= 0) sh.getRange(1, i + 1, sh.getMaxRows(), 1).setNumberFormat('@');
      if (NUM_KEYS.indexOf(c[0]) >= 0 || c[0] === 'received') sh.getRange(2, i + 1, sh.getMaxRows() - 1, 1).setNumberFormat('#,##0.00');
    });
  }
  return sh;
}

function norm_(key, v) {
  if (v instanceof Date) {
    return key === 'date'
      ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd')
      : v.toISOString();
  }
  if (key === 'rates') { try { return JSON.parse(v || '{}'); } catch (e) { return {}; } }
  if (key === 'active' || key === 'vat') return !(v === false || String(v).toUpperCase() === 'FALSE');
  if (key === 'received') return v === '' || v === null ? null : Number(v);
  if (NUM_KEYS.indexOf(key) >= 0) return Number(v) || 0;
  return v === null || v === undefined ? '' : String(v);
}

function readAll_(k) {
  const sh = getSheet_(k), def = SHEETS[k], n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, def.cols.length).getValues()
    .filter(r => r[0] !== '')
    .map(r => { const o = {}; def.cols.forEach((c, i) => { o[c[0]] = norm_(c[0], r[i]); }); return o; });
}

function rowOf_(k, obj) {
  return SHEETS[k].cols.map(c => {
    let v = obj[c[0]];
    if (c[0] === 'rates') v = JSON.stringify(v || {});
    if (v === null || v === undefined) v = '';
    if (TEXT_KEYS.indexOf(c[0]) >= 0) v = String(v);
    return v;
  });
}

function findRow_(sh, id) {
  const n = sh.getLastRow();
  if (n < 2 || !id) return -1;
  const ids = sh.getRange(2, 1, n - 1, 1).getDisplayValues();
  for (let i = 0; i < ids.length; i++) if (ids[i][0] === String(id)) return i + 2;
  return -1;
}

function upsert_(k, obj) {
  const sh = getSheet_(k), row = rowOf_(k, obj);
  let r = findRow_(sh, obj.id);
  if (r < 0) {
    r = sh.getLastRow() + 1;
    if (r > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 500);
  }
  sh.getRange(r, 1, 1, row.length).setValues([row]);
}

function remove_(k, id) {
  const sh = getSheet_(k), r = findRow_(sh, id);
  if (r > 0) sh.deleteRow(r);
}

function removeWhere_(k, field, value) {
  const sh = getSheet_(k), n = sh.getLastRow();
  if (n < 2) return;
  const col = SHEETS[k].cols.findIndex(c => c[0] === field) + 1;
  const vals = sh.getRange(2, col, n - 1, 1).getDisplayValues();
  for (let i = vals.length - 1; i >= 0; i--) if (vals[i][0] === String(value)) sh.deleteRow(i + 2);
}

function readSettings_() {
  const s = JSON.parse(JSON.stringify(DEFAULT_SETTINGS));
  readAll_('settings').forEach(r => {
    if (r.key === 'rates') { try { Object.assign(s.rates, JSON.parse(r.value)); } catch (e) {} }
    if (r.key === 'vat') s.vat = String(r.value).toUpperCase() !== 'FALSE';
  });
  return s;
}

function writeSettings_(s) {
  const sh = getSheet_('settings');
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 2).clearContent();
  sh.getRange(2, 1, 2, 2).setValues([
    ['rates', JSON.stringify(s.rates || DEFAULT_SETTINGS.rates)],
    ['vat', s.vat ? 'TRUE' : 'FALSE']
  ]);
}
