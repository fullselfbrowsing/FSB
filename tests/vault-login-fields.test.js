'use strict';

/**
 * What fill_credential reads on a sign-in page before the vault is read
 * (extension/content/login-fields.js, through actions.js scanLoginFields),
 * and how each value then reaches the box the scan named
 * (fillCredentialFields with a layout). The pages mirror the sign-ins in
 * docs/vault-login-types.md: a PIN with the user name shown, customer
 * number and PIN, identifier first, a security question, dates of birth,
 * split code boxes, and labels in FSB's languages; and the steps FSB
 * never fills (characters picked from a password, keypads, CAPTCHAs, login
 * frames). Hostile pages: a GET form, a search box, unmasked split boxes,
 * a form that changes between the scan and the fill.
 *
 * The real login-fields.js, actions.js (its vault slice) and dom-analysis.js
 * inferElementPurpose run against tests/helpers/mini-dom.js.
 *
 * Run: node tests/vault-login-fields.test.js
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createDocument, makeEvent } = require('./helpers/mini-dom');

const ROOT = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const LOGIN_FIELDS = read('extension/content/login-fields.js');
const ACTIONS = read('extension/content/actions.js');
const DOM_ANALYSIS = read('extension/content/dom-analysis.js');

let passed = 0;
let failed = 0;
function check(cond, msg) {
  if (cond) {
    passed += 1;
    console.log('  PASS:', msg);
  } else {
    failed += 1;
    console.error('  FAIL:', msg);
  }
}

function between(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  if (from < 0 || to < 0) throw new Error('marker not found: ' + start + ' / ' + end);
  return source.slice(from, to);
}

// dom-analysis.js's inferElementPurpose, as written, with the one helper it
// calls.
function inferElementPurposeSource() {
  const start = DOM_ANALYSIS.indexOf('  function inferElementPurpose(element)');
  let depth = 0;
  let end = DOM_ANALYSIS.indexOf('{', start);
  for (; end < DOM_ANALYSIS.length; end += 1) {
    if (DOM_ANALYSIS[end] === '{') depth += 1;
    else if (DOM_ANALYSIS[end] === '}') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  return 'function getClassName(e) { return (e && e.getAttribute && e.getAttribute("class")) || ""; }\n'
    + DOM_ANALYSIS.slice(start, end + 1) + '\nFSB.inferElementPurpose = inferElementPurpose;';
}
const INFER = inferElementPurposeSource();
const VAULT_SLICE = between(ACTIONS, '  const OTP_FIELD_PATTERN', '  tools.fillPaymentFields = ');

/** A page: html, origin and lang; returns { document, tools, FSB, scan(), fill() }. */
function page(html, options) {
  const opts = options || {};
  const document = createDocument(html, { lang: opts.lang || 'en' });
  // mini-dom reads simple selectors only; the fill without a scan asks for
  // inputs that are not hidden, submit or button ones, which it filters too.
  const select = document.querySelectorAll;
  document.querySelectorAll = (selector) => select(String(selector).replace(/:not\(\[[^\]]*\]\)/g, ''))
    .filter((node) => !/^(hidden|submit|button)$/i.test(node.getAttribute('type') || ''));
  const ElementClass = Object.getPrototypeOf(document.createElement('input')).constructor;
  const FSB = {};
  const tools = {};
  const context = {
    window: { FSB, __FSB_SKIP_INIT__: false, location: { origin: opts.origin || 'https://bank.example' } },
    document,
    FSB,
    tools,
    crypto: require('node:crypto').webcrypto,
    console,
    setTimeout,
    HTMLInputElement: ElementClass,
    HTMLTextAreaElement: class NotATextArea {},
    Event: function Event(type, init) { return makeEvent(type, init); },
  };
  vm.runInNewContext(LOGIN_FIELDS, context, { filename: 'extension/content/login-fields.js' });
  vm.runInNewContext(INFER, context, { filename: 'extension/content/dom-analysis.js' });
  vm.runInNewContext(VAULT_SLICE, context, { filename: 'extension/content/actions.js' });
  const origin = opts.origin || 'https://bank.example';
  return {
    document,
    tools,
    FSB,
    scan: (params) => tools.scanLoginFields(Object.assign({ expectedOrigin: origin }, params || {})),
    fill: (params) => tools.fillCredentialFields(Object.assign({ expectedOrigin: origin }, params || {})),
    byId: (id) => document.getElementById(id),
  };
}

const roles = (scan) => scan.fields.map((field) => field.role).join(',');

async function scans() {
  console.log('\n--- what the scan finds ---');
  {
    const p = page('<form><p>Signed in as ann@example.com</p><label for="p">PIN</label><input id="p" type="password" inputmode="numeric" maxlength="6"><button>Log in</button></form>');
    const scan = await p.scan();
    check(scan.success === true && scan.fields.map((field) => field.slot).join(',') === 'pin#0' && scan.step === 'secret'
        && scan.fields[0].secret === true && scan.fields[0].numeric === true && scan.fields[0].maxLength === 6 && scan.fields[0].masked === true,
    'a PIN with the user name shown is one secret step: a masked, numeric PIN of 6');
  }
  {
    const p = page('<form><label for="c">Customer number</label><input id="c"><label for="p">Online PIN</label><input id="p" type="password"><button>Log on</button></form>');
    const scan = await p.scan();
    check(roles(scan) === 'identifier,pin' && scan.step === 'combined', 'customer number and PIN');
  }
  {
    const p = page('<form><label for="e">Email</label><input id="e" type="email" autocomplete="username"><input type="password" name="hiddenPassword" hidden><button>Next</button></form>');
    const scan = await p.scan();
    check(scan.fields.map((field) => field.slot).join(',') === 'username#0' && scan.step === 'identifier', 'identifier first: the hidden password box is not a field, and the step is the identifier');
  }
  {
    const p = page('<form><input type="email" value="ann@example.com" readonly><label for="pw">Password</label><input id="pw" type="password"><button>Sign in</button></form>');
    const scan = await p.scan();
    check(scan.fields.map((field) => field.slot).join(',') === 'password#0' && scan.step === 'secret', 'the second step: a read-only user name is shown, not filled');
  }
  {
    const p = page('<form><p>Signed in</p><label for="q">What was the name of your first school?\u202e\u200b</label><input id="q" type="text"><button>Continue</button></form>');
    const scan = await p.scan();
    check(roles(scan) === 'answer' && scan.fields[0].question === 'What was the name of your first school?',
      'a security question, its text kept without bidi or zero-width marks');
  }
  {
    // A heading over the form that ends in "?" is not the question of the
    // user name or password boxes under it.
    const p = page('<form><h2>Have an account?</h2><div><input name="username" placeholder="Username"></div><div><input type="password" name="password"></div><button>Sign in</button></form>');
    check(roles(await p.scan()) === 'username,password', 'a "Have an account?" heading leaves the password box a password');
    const q = page('<form><h2>Already have an account?</h2><div><input type="email"></div><div><input type="password"></div><button>Sign in</button></form>');
    check(roles(await q.scan()) === 'username,password', 'and leaves unlabelled email and password boxes a user name and a password');
  }
  {
    const p = page('<form><p>What is your mother\'s maiden name?</p><div><input name="secret"></div><button>Continue</button></form>');
    const scan = await p.scan();
    check(roles(scan) === 'answer' && scan.fields[0].question === 'What is your mother\'s maiden name?', 'a question beside a plain box is still its question');
    const q = page('<form><label for="a">What was your first pet?</label><input id="a" type="password"><button>Continue</button></form>');
    check(roles(await q.scan()) === 'answer', 'and a masked box labelled with a question is still an answer');
  }
  {
    const p = page('<form><label for="c">Customer number</label><input id="c"><label for="d">Date of birth</label><input id="d" placeholder="DD/MM/YYYY"><button>Log in</button></form>');
    const scan = await p.scan();
    check(roles(scan) === 'identifier,birthdate' && scan.fields[1].format === 'DD/MM/YYYY', 'a date of birth typed as DD/MM/YYYY');
  }
  {
    const p = page('<form><label for="c">Customer number</label><input id="c"><label for="d">Date of birth</label><input id="d" type="date"><button>Log in</button></form>');
    check((await p.scan()).fields[1].format === 'YYYY-MM-DD', 'a date box takes YYYY-MM-DD');
  }
  {
    const p = page('<form><label for="c">Membership number</label><input id="c"><fieldset><legend>Date of birth</legend><select id="dd" name="day"><option>1</option></select><select id="mm" name="month"><option>Jan</option></select><select id="yy" name="year"><option>1980</option></select></fieldset><button>Log in</button></form>');
    const scan = await p.scan();
    check(roles(scan) === 'identifier,birthdate' && scan.fields[1].format === 'parts', 'a date of birth in day, month and year selects');
  }
  // "Ngày sinh" (date of birth) holds the Vietnamese word for day, and "Ngày
  // tháng năm sinh" all three; a label the three selects share must not make
  // each of them the day.
  for (const [label, html] of [
    ['Ngày sinh', '<span id="dob">Ngày sinh</span><select aria-labelledby="dob" name="day"><option>1</option></select><select aria-labelledby="dob" name="month"><option>1</option></select><select aria-labelledby="dob" name="year"><option>1980</option></select>'],
    ['Ngày tháng năm sinh', '<select aria-label="Ngày tháng năm sinh" name="dob_day"><option>1</option></select><select aria-label="Ngày tháng năm sinh" name="dob_month"><option>1</option></select><select aria-label="Ngày tháng năm sinh" name="dob_year"><option>1980</option></select>'],
  ]) {
    const p = page('<form><label for="c">Mã khách hàng</label><input id="c">' + html + '<button>Đăng nhập</button></form>');
    const scan = await p.scan();
    check(roles(scan) === 'identifier,birthdate' && scan.fields[1].format === 'parts', 'Vietnamese day, month and year selects under one "' + label + '" label');
  }
  {
    const p = page('<form><label for="k">Medlemsnummer</label><input id="k"><label for="b">Fødselsdato</label><input id="b" placeholder="DD.MM.ÅÅÅÅ"><button>Logg inn</button></form>', { lang: 'en' });
    check((await p.scan()).fields[1].format === 'DD.MM.YYYY', 'a Norwegian DD.MM.ÅÅÅÅ hint gives the date format');
    const q = page('<form><label for="k">Medlemsnummer</label><input id="k"><fieldset><legend>Fødselsdato</legend><select aria-label="Dag"><option>1</option></select><select aria-label="Måned"><option>1</option></select><select aria-label="År"><option>1980</option></select></fieldset><button>Logg inn</button></form>');
    const scan = await q.scan();
    check(roles(scan) === 'identifier,birthdate' && scan.fields[1].format === 'parts', 'Norwegian day, month and year selects are one date of birth');
  }
  {
    // "Kode på 6 siffer" gives the length of the code, not a place in it.
    const p = page('<form><p>Skriv inn koden på 6 siffer</p><div>' + '<input maxlength="1">'.repeat(6) + '</div></form>');
    const scan = await p.scan();
    check(roles(scan) === 'code' && scan.fields[0].split === 6, 'a Norwegian six-digit code in split boxes is one code');
  }
  {
    const p = page('<form><p>Enter characters from your memorable information</p><label for="a">Character 2</label><select id="a"><option>a</option></select><label for="b">Character 5</label><select id="b"></select><label for="c">Character 7</label><select id="c"></select></form>');
    const scan = await p.scan();
    check(scan.fields.length === 0 && scan.needsPerson.indexOf('partial_characters') >= 0, 'characters picked by position are the user\'s step, never filled');
  }
  {
    const p = page('<form><label for="a">2nd character</label><input id="a" maxlength="1" type="password"><label for="b">5th character</label><input id="b" maxlength="1" type="password"><label for="c">8th character</label><input id="c" maxlength="1" type="password"><label for="d">Last character</label><input id="d" maxlength="1" type="password"></form>');
    const scan = await p.scan();
    check(scan.fields.length === 0 && scan.needsPerson.indexOf('partial_characters') >= 0, 'nor are single boxes for picked characters taken for split boxes');
  }
  {
    const p = page('<form><p>Enter the code</p><div><input maxlength="1" autocomplete="one-time-code"><input maxlength="1"><input maxlength="1"><input maxlength="1"><input maxlength="1"><input maxlength="1"></div></form>');
    const scan = await p.scan();
    check(scan.fields.map((field) => field.slot).join(',') === 'code#0' && scan.fields[0].split === 6 && scan.step === 'code', 'six one-character boxes are one code');
  }
  {
    const p = page('<form><label for="z">Postcode</label><input id="z"><label for="n">Account number</label><input id="n"><button>Pay now</button></form>');
    const scan = await p.scan();
    check(scan.fields.length === 0, 'a checkout\'s postcode and account number are not a sign-in');
  }
  {
    const p = page('<div><input type="password" readonly><div><button>3</button><button>7</button><button>1</button><button>0</button><button>9</button><button>2</button><button>8</button><button>4</button><button>6</button><button>5</button></div></div>');
    const scan = await p.scan();
    check(scan.fields.length === 0 && scan.needsPerson.indexOf('keypad') >= 0, 'a scrambled on-screen keypad over a read-only box is the user\'s step');
  }
  {
    const p = page('<div><input type="password" readonly><div><button>1 ou 2</button><button>3 ou 4</button><button>5 ou 6</button><button>7 ou 8</button><button>9 ou 0</button></div></div>');
    check((await p.scan()).needsPerson.indexOf('keypad') >= 0, 'so is a keypad with two digits a key');
  }
  {
    const p = page('<div><p>Please verify you are human</p><iframe src="https://www.google.com/recaptcha/api2/anchor" title="reCAPTCHA"></iframe></div>');
    check((await p.scan()).needsPerson.indexOf('captcha') >= 0, 'a CAPTCHA widget is the user\'s step');
  }
  {
    const p = page('<div><iframe src="https://login.idp.example/sso/authorize" title="Sign in"></iframe></div>');
    check((await p.scan()).needsPerson.indexOf('iframe_login') >= 0, 'a sign-in form in a frame is named, not filled');
  }
  {
    const p = page('<div><h1>Log in with BankID</h1><p>Scan the QR code with the BankID app</p><img alt="QR code"></div>');
    check((await p.scan()).needsPerson.indexOf('qr_code') >= 0, 'a QR sign-in is the user\'s step');
  }
  {
    const p = page('<form><label for="s">Surname</label><input id="s"><label for="m">Membership number</label><input id="m"><button>Continue</button></form>');
    const scan = await p.scan();
    check(scan.fields.map((field) => field.slot).join(',') === 'other#0,identifier#0' && scan.fields[0].label === 'Surname' && scan.step === 'identifier',
      'a surname beside a membership number is another field, with its label for a saved field of that name');
  }
  {
    const p = page('<form><input type="tel" placeholder="手机号"><input placeholder="验证码" name="sms" autocomplete="one-time-code"><button>登录</button></form>', { lang: 'zh-CN' });
    const scan = await p.scan();
    check(roles(scan) === 'username,code', 'a phone number beside an SMS code is the user name (验证码 alone is no CAPTCHA)');
  }
  {
    const p = page('<form><label for="c">Customer number</label><input id="c" value="12345678"><label for="p">PIN</label><input id="p" type="password" value="4321"><button>Log on</button></form>');
    const scan = await p.scan();
    check(!/12345678|4321/.test(JSON.stringify(scan)), 'the scan reads no value');
  }
  {
    const p = page('<form><label for="p">PIN</label><input id="p" type="password"></form>');
    const scan = await p.tools.scanLoginFields({ expectedOrigin: 'https://evil.example' });
    check(scan.success === false && scan.errorCode === 'page_changed', 'a scan meant for another origin is refused');
  }

  {
    const p = page('<form><input type="email"><label for="dep">Departure</label><input id="dep" type="date"></form>');
    check(roles(await p.scan()) === 'username', 'a booking date beside an email address is not a birth date');
  }
  {
    const boxes = Array.from({ length: 6 }, (_, n) => '<input maxlength="1" aria-label="Digit ' + (n + 1)
      + ' of 6"' + (n === 0 ? ' autocomplete="one-time-code"' : '') + '>').join('');
    const p = page('<form>' + boxes + '</form>');
    const scan = await p.scan();
    check(roles(scan) === 'code' && scan.fields[0].split === 6 && !scan.needsPerson.length, 'a complete numbered code is fillable');
    const q = page('<form>' + boxes.replace('Digit 2 of 6', 'Digit 7 of 8') + '</form>');
    check((await q.scan()).needsPerson.includes('partial_characters'), 'mixed character positions still require a person');
  }
  {
    const boxes = Array.from({ length: 4 }, (_, n) => '<input type="password" inputmode="numeric" maxlength="1" aria-label="Digit ' + (n + 1) + '">').join('');
    const form = (fields) => '<form method="post"><fieldset aria-label="Site PIN">' + fields + '</fieldset></form>';
    const scan = await page(form(boxes)).scan();
    check(roles(scan) === 'pin' && scan.fields[0].masked && scan.fields[0].split === 4, 'numbered digits in a named, masked PIN group are one PIN');
    const challenge = await page(form(boxes.replace('Digit 3', 'Digit 7'))).scan();
    check(!challenge.fields.length && challenge.needsPerson.includes('partial_characters'), 'a skipped PIN position still requires a person');
    const unnamed = await page('<form>' + boxes + '</form>').scan();
    check(!unnamed.fields.length && unnamed.needsPerson.includes('partial_characters'), 'numbered digits without a PIN or code group still require a person');
  }
  {
    const p = page('<input type="password" aria-label="Passcode" inputmode="numeric" maxlength="6">');
    const q = page('<input type="password" aria-label="One-time passcode" inputmode="numeric">');
    const r = page('<input type="password" name="user_passcode" inputmode="numeric">');
    check(roles(await p.scan()) === 'pin' && roles(await q.scan()) === 'code' && roles(await r.scan()) === 'pin', 'static passcodes and explicitly one-time passcodes have distinct roles');
  }
  {
    const p = page('<form><label>Surname<input id="s"></label><input placeholder="Membership number"><button>Log in</button></form>');
    p.byId('s').labels = [p.byId('s').closest('label')];
    check((await p.scan()).fields[0].label === 'Surname', 'a wrapping label appears only once');
  }
  {
    const p = page('<form><input type="email"><label for="dob">Date of birth</label><input id="dob" placeholder="DD/MM/YY" maxlength="8"></form>');
    check((await p.scan()).fields[1].format === 'DD/MM/YY', 'an eight-character date keeps its two-digit year format');
  }

  console.log('\n--- labels in FSB\'s languages ---');
  const LOCALES = [
    ['de', '<form><label for="k">Zugangsnummer</label><input id="k"><label for="p">PIN</label><input id="p" type="password"><button>Anmelden</button></form>', 'identifier,pin'],
    ['es', '<form><label for="k">Número de cliente</label><input id="k"><label for="p">Clave</label><input id="p" type="password"><button>Entrar</button></form>', 'identifier,password'],
    ['pt-BR', '<form><label for="u">Usuário</label><input id="u"><label for="p">Senha</label><input id="p" type="password"><label for="c">CEP</label><input id="c"><button>Entrar</button></form>', 'username,password,postcode'],
    ['id', '<form><label for="u">Nama pengguna</label><input id="u"><label for="p">Kata sandi</label><input id="p" type="password"><label for="c">Kode pos</label><input id="c"><button>Masuk</button></form>', 'username,password,postcode'],
    ['ja', '<form><label for="k">お客さま番号</label><input id="k"><label for="p">ログイン暗証番号</label><input id="p" type="password"><button>ログイン</button></form>', 'identifier,pin'],
    ['ko', '<form><label for="k">고객번호</label><input id="k"><label for="p">비밀번호</label><input id="p" type="password"><button>로그인</button></form>', 'identifier,password'],
    ['he', '<form><label for="k">מספר זהות</label><input id="k"><label for="u">שם משתמש</label><input id="u"><label for="p">סיסמה</label><input id="p" type="password"><label for="c">מיקוד</label><input id="c"><button>כניסה</button></form>', 'identifier,username,password,postcode'],
    ['he', '<form><label for="t">ת"ז</label><input id="t"><label for="s">קוד סודי</label><input id="s" type="password"><button>התחברות</button></form>', 'identifier,pin'],
    ['fr', '<form><label for="k">Numéro client</label><input id="k"><label for="u">Nom d\'utilisateur</label><input id="u"><label for="p">Mot de passe</label><input id="p" type="password"><label for="c">Code postal</label><input id="c"><button>Se connecter</button></form>', 'identifier,username,password,postcode'],
    // A typographic apostrophe, as French sites usually write it.
    ['fr', '<form><label for="u">Nom d’utilisateur</label><input id="u"><label for="s">Code confidentiel</label><input id="s" type="password"><button>Connexion</button></form>', 'username,pin'],
    ['ar', '<form><label for="k">رقم العميل</label><input id="k"><label for="u">اسم المستخدم</label><input id="u"><label for="p">كلمة المرور</label><input id="p" type="password"><label for="c">الرمز البريدي</label><input id="c"><button>تسجيل الدخول</button></form>', 'identifier,username,password,postcode'],
    // Hamza, vowel marks and ى spelled as sites write them.
    ['ar', '<form><label for="u">البريد الإلكتروني</label><input id="u"><label for="s">الرَّقم السِّرّي</label><input id="s" type="password"><button>دخول</button></form>', 'username,pin'],
    ['ar', '<form><label for="t">رقم الهوية الوطنية</label><input id="t"><label for="b">تاريخ الميلاد</label><input id="b"><label for="p">كلمة السر</label><input id="p" type="password"><button>متابعة</button></form>', 'identifier,birthdate,password'],
    ['vi', '<form><label for="k">Mã khách hàng</label><input id="k"><label for="u">Tên đăng nhập</label><input id="u"><label for="p">Mật khẩu</label><input id="p" type="password"><label for="c">Mã bưu chính</label><input id="c"><button>Đăng nhập</button></form>', 'identifier,username,password,postcode'],
    // Capital Đ has no decomposition, so it folds to d by hand.
    ['vi', '<form><label for="u">TÊN ĐĂNG NHẬP</label><input id="u"><label for="s">Mã PIN</label><input id="s" type="password"><button>ĐĂNG NHẬP</button></form>', 'username,pin'],
    ['vi', '<form><label for="t">Số căn cước công dân</label><input id="t"><label for="b">Ngày sinh</label><input id="b"><label for="p">Mật khẩu</label><input id="p" type="password"><button>Tiếp tục</button></form>', 'identifier,birthdate,password'],
    ['nb', '<form><label for="k">Kundenummer</label><input id="k"><label for="u">Brukernavn</label><input id="u"><label for="p">Passord</label><input id="p" type="password"><label for="c">Postnummer</label><input id="c"><button>Logg inn</button></form>', 'identifier,username,password,postcode'],
    // ø does not decompose either, so it folds to o by hand.
    ['nb', '<form><label for="t">Fødselsnummer (11 siffer)</label><input id="t"><label for="p">PIN-kode</label><input id="p" type="password"><button>LOGG PÅ</button></form>', 'identifier,pin'],
    ['nb', '<form><label for="m">Medlemsnr.</label><input id="m"><label for="b">FØDSELSDATO</label><input id="b"><label for="p">Passord</label><input id="p" type="password"><button>Fortsett</button></form>', 'identifier,birthdate,password'],
    ['nb', '<form><label for="u">E-postadressen din</label><input id="u"><label for="p">Passord</label><input id="p" type="password"><button>Neste</button></form>', 'username,password'],
    ['nb', '<form><label for="u">Brukernavn</label><input id="u"><input id="c" type="password" aria-label="Engangspassord"><button>Bekreft</button></form>', 'username,code'],
    ['nb', '<form><label for="u">Brukernavn</label><input id="u"><label for="p">Passord Glemt passord?</label><input id="p" type="password"><button>Logg på</button></form>', 'username,password'],
    ['nb', '<form><label for="u">Brukernavn</label><input id="u"><label for="a">Sikkerhetsspørsmål: Hva het det første kjæledyret ditt</label><input id="a"><button>Logg på</button></form>', 'username,answer'],
    // "Postnummer" is a customer number at German DHL.
    ['de', '<form><label for="u">E-Mail oder Postnummer</label><input id="u"><label for="p">Passwort</label><input id="p" type="password"><button>Anmelden</button></form>', 'username,password'],
    ['ru', '<form><label for="k">Номер клиента</label><input id="k"><label for="p">ПИН-код</label><input id="p" type="password"><button>Войти</button></form>', 'identifier,pin'],
    ['zh-CN', '<form><label for="k">客户号</label><input id="k"><label for="p">密码</label><input id="p" type="password"><button>登录</button></form>', 'identifier,password'],
    ['zh-TW', '<form><label for="k">客戶編號</label><input id="k"><label for="p">密碼</label><input id="p" type="password"><button>登入</button></form>', 'identifier,password'],
    ['en', '<form><label for="k">Company ID</label><input id="k"><label for="u">Username</label><input id="u" name="username"><label for="p">Password</label><input id="p" type="password"><button>Sign in</button></form>', 'identifier,username,password'],
  ];
  for (const [lang, html, expected] of LOCALES) {
    const p = page(html, { lang });
    check(roles(await p.scan()) === expected, lang + ': ' + expected);
  }
}

async function fills() {
  console.log('\n--- each value into the box the scan named ---');
  {
    const p = page('<form method="post"><label for="c">Customer number</label><input id="c"><label for="p">PIN</label><input id="p" type="password" inputmode="numeric" maxlength="4"><button>Log on</button></form>');
    const scan = await p.scan();
    const result = await p.fill({ layout: scan.layout, fields: [
      { slot: 'identifier#0', value: '987654', report: 'identifier' },
      { slot: 'pin#0', value: '4321', secret: true, report: 'pin' },
    ] });
    check(result.success === true && JSON.stringify(result.filled) === '["identifier","pin"]'
        && p.byId('c').value === '987654' && p.byId('p').value === '4321', 'the customer number and the PIN go into their own boxes');
  }
  {
    const p = page('<form method="post"><label for="c">Customer number</label><input id="c"><label for="p">PIN</label><input id="p" type="password"><button>Log on</button></form>');
    const scan = await p.scan();
    const extra = p.document.createElement('input');
    extra.setAttribute('type', 'password');
    p.byId('c').parentNode.appendChild(extra);
    const result = await p.fill({ layout: scan.layout, fields: [{ slot: 'pin#0', value: '4321', secret: true }] });
    check(result.success === false && result.errorCode === 'page_changed' && result.reason === 'fields_changed' && p.byId('p').value === '',
      'a form that changed since the scan gets nothing');
  }
  {
    const p = page('<form method="get"><label for="p">PIN</label><input id="p" type="password"><button>Log in</button></form>');
    const scan = await p.scan();
    const result = await p.fill({ layout: scan.layout, fields: [{ slot: 'pin#0', value: '4321', secret: true, report: 'pin' }] });
    check(result.success === false && JSON.stringify(result.unfilled) === '["pin"]' && p.byId('p').value === '',
      'a secret never goes into a form that sends by GET');
  }
  {
    const p = page('<form method="post"><input type="search" placeholder="PIN"><button>Search</button></form>');
    check((await p.scan()).fields.length === 0, 'a search box labelled PIN is not a PIN');
  }
  {
    const p = page('<form method="post"><p>Enter your PIN</p><div><input maxlength="1"><input maxlength="1"><input maxlength="1"><input maxlength="1"></div><button>Go</button></form>');
    const scan = await p.scan();
    const pin = scan.fields.find((field) => field.role === 'pin');
    const result = await p.fill({ layout: scan.layout, fields: [{ slot: pin.slot, value: '4321', secret: true, report: 'pin' }] });
    check(pin && pin.split === 4 && pin.masked !== true && result.success === false && JSON.stringify(result.unfilled) === '["pin"]',
      'a PIN never goes digit by digit into boxes that show it');
  }
  {
    const p = page('<form method="post"><p>Enter your PIN</p><div><input maxlength="1" type="password"><input maxlength="1" type="password"><input maxlength="1" type="password"><input maxlength="1" type="password"></div><button>Go</button></form>');
    const scan = await p.scan();
    const result = await p.fill({ layout: scan.layout, fields: [{ slot: 'pin#0', value: '4321', secret: true, report: 'pin' }] });
    const boxes = p.document.querySelectorAll('input').map((box) => box.value).join('');
    check(result.success === true && boxes === '4321', 'into masked boxes it does');
  }
  {
    const p = page('<form method="post"><p>Steam Guard code</p><input autocomplete="one-time-code" type="text"></form>');
    const scan = await p.scan();
    const result = await p.fill({ layout: scan.layout, fields: [{ slot: 'code#0', value: 'K7BXQ', secret: true, report: 'one-time-code' }] });
    check(result.success === true && p.document.querySelector('input').value === 'K7BXQ', 'a Steam Guard code fills a text box');
  }
  {
    const p = page('<form method="post"><p>Code</p><input autocomplete="one-time-code" type="number"></form>');
    const scan = await p.scan();
    const result = await p.fill({ layout: scan.layout, fields: [{ slot: 'code#0', value: 'K7BXQ', secret: true, report: 'one-time-code' }] });
    check(result.success === false && p.document.querySelector('input').value === '', 'but never a number box');
  }
  {
    const p = page('<form method="post"><p>Steam</p><input autocomplete="one-time-code" type="text"></form>');
    const legacy = await p.tools.fillCredentialFields({ oneTimeCode: 'K7BXQ', expectedOrigin: 'https://bank.example' });
    check(legacy.success === true && p.document.querySelector('input').value === 'K7BXQ', 'and the fill without a scan takes a Steam code too');
  }
  {
    const p = page('<form method="post"><label for="c">Membership number</label><input id="c"><fieldset><legend>Date of birth</legend>'
      + '<select id="dd" name="day"><option value="">Day</option><option value="6">6</option><option value="7">7</option></select>'
      + '<select id="mm" name="month"><option value="">Month</option><option value="a">April</option><option value="m">May</option></select>'
      + '<select id="yy" name="year"><option value="">Year</option><option value="1979">1979</option><option value="1980">1980</option></select>'
      + '</fieldset><button>Log in</button></form>');
    const scan = await p.scan();
    const result = await p.fill({ layout: scan.layout, fields: [
      { slot: 'birthdate#0', value: '1980-05-07', secret: true, report: 'birthdate', parts: { day: '07', month: '05', year: '1980' } },
    ] });
    check(result.success === true && p.byId('dd').value === '7' && p.byId('mm').value === 'm' && p.byId('yy').value === '1980',
      'a date of birth fills day, month (by its name) and year selects');
  }
  {
    const p = page('<form method="post"><label for="c">Customer number</label><input id="c"><label for="d">Date of birth</label><input id="d" type="date"><button>Log in</button></form>');
    const scan = await p.scan();
    const result = await p.fill({ layout: scan.layout, fields: [
      { slot: 'identifier#0', value: '987654', report: 'identifier' },
      { slot: 'birthdate#0', value: '1980-05-07', secret: true, report: 'birthdate' },
    ] });
    check(result.success === true && JSON.stringify(result.unfilled) === '[]' && p.byId('d').value === '1980-05-07',
      'a date of birth, secret by default, fills a date box');
  }
  {
    const p = page('<form method="post"><label for="p">PIN</label><input id="p" type="password"><label for="p2">Confirm PIN</label><input id="p2" type="password"></form>');
    const scan = await p.scan();
    check(scan.fields.every((field) => field.role !== 'pin' || field.ambiguous === true), 'two PIN boxes are a guess, so neither is filled');
  }
  {
    const p = page('<form method="post"><label id="question" for="q">What was your first pet?</label><input id="q"></form>');
    const scan = await p.scan();
    p.byId('question').textContent = 'What was your first school?';
    const result = await p.fill({ layout: scan.layout, fields: [{ slot: 'answer#0', value: 'Rex' }] });
    check(result.reason === 'fields_changed' && !p.byId('q').value, 'a rotated security question cannot receive the previous answer');
  }
  {
    const p = page('<form method="post"><label>What was your first pet?<input id="first"></label></form>'
      + '<form method="get"><label>What was your first school?<input id="second"></label></form>');
    const scan = await p.scan();
    const result = await p.fill({ layout: scan.layout, fields: scan.fields.map((field) => ({ slot: field.slot, value: 'test' })) });
    check(result.filled.includes('answer') && result.unfilled.includes('answer') && p.byId('first').value && !p.byId('second').value,
      'the content reply reports both outcomes when only one answer can be written');
  }
  // Re-pinned when a form with no method stopped counting as GET: browsers
  // submit it by GET, but script-driven sign-in forms leave the method out and
  // send by script, so refusing them stopped saved logins on many sites.
  for (const external of [false, true]) {
    const p = page(external ? '<form id="target" method="get"></form><input id="p" type="password" form="target">'
      : '<form method="get"><input id="p" type="password"></form>');
    if (external) p.byId('p').form = p.byId('target');
    const scan = await p.scan();
    const result = await p.fill({ layout: scan.layout, fields: [{ slot: 'password#0', value: 'secret' }] });
    await p.fill({ password: 'secret' });
    check(!result.success && !p.byId('p').value, 'an explicit GET blocks scanned and legacy password fills, external owner ' + external);
  }
  for (const method of ['GET ', 'put', '', ' post ', 'dialog ', '\tpost']) {
    const p = page('<form method="' + method + '"><input id="p" type="password"></form>');
    const scan = await p.scan();
    const result = await p.fill({ layout: scan.layout, fields: [{ slot: 'password#0', value: 'secret' }] });
    await p.fill({ password: 'secret' });
    check(!result.success && !p.byId('p').value, 'a method browsers read as GET blocks the fill too: "' + method + '"');
  }
  for (const external of [false, true]) {
    const p = page(external ? '<form id="target"></form><input id="p" type="password" form="target">'
      : '<form><input id="p" type="password"></form>');
    if (external) p.byId('p').form = p.byId('target');
    const scan = await p.scan();
    const result = await p.fill({ layout: scan.layout, fields: [{ slot: 'password#0', value: 'secret' }] });
    check(result.success === true && p.byId('p').value === 'secret', 'a form that names no method takes a scanned fill, external owner ' + external);
    p.byId('p').value = '';
    const legacy = await p.fill({ password: 'secret' });
    check(legacy.success === true && p.byId('p').value === 'secret', 'and a legacy password fill, external owner ' + external);
  }
  {
    const p = page('<form method="post"><input type="email"><fieldset><legend>Date of birth</legend>'
      + '<select id="day" autocomplete="bday-day"><option value="2">2</option></select>'
      + '<select id="month" autocomplete="bday-month"><option value="0">January</option><option value="1">February</option></select>'
      + '<select id="year" autocomplete="bday-year"><option value="1980">1980</option></select></fieldset></form>');
    const fillDate = async (year, month = '01') => p.fill({ layout: (await p.scan()).layout, fields: [{ slot: 'birthdate#0',
      value: year + '-' + month + '-02', secret: true, parts: { day: '02', month, year } }] });
    const before = [p.byId('day').value, p.byId('month').value];
    let changes = 0;
    p.byId('day').addEventListener('change', () => { changes++; });
    check(!(await fillDate('1979')).success && changes === 0 && p.byId('day').value === before[0]
      && p.byId('month').value === before[1], 'an unavailable year leaves all date controls untouched');
    p.byId('year').closest('form').setAttribute('method', 'get');
    check(!(await fillDate('1980')).success && changes === 0, 'split birth dates also respect the form method');
    p.byId('year').closest('form').setAttribute('method', 'post');
    check((await fillDate('1980')).success && p.byId('month').value === '0', 'January matches its visible name in a zero-based month selector');
    p.byId('month').innerHTML = '<option value="1">February</option>';
    check(!(await fillDate('1980')).success, 'an unavailable January does not fall back to the numeric value for February');
    p.byId('month').innerHTML = Array.from({ length: 12 }, (_, i) => '<option value="' + i + '">Month ' + (i + 1) + '</option>').join('');
    check((await fillDate('1980', '12')).success && p.byId('month').value === '11',
      'a complete zero-based range also works with unfamiliar month labels');
  }
}

(async () => {
  await scans();
  await fills();
  console.log(`\nvault-login-fields: ${passed} passed, ${failed} failed`);
  if (failed) process.exit(1);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
