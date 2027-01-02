// ============================================================================
// LOGIN FIELDS - what a sign-in page asks for, before FSB fills anything.
// ============================================================================
// fill_credential reads the page first (tools.scanLoginFields in
// actions.js): this file sorts its visible inputs into roles, and the same
// sorting places each value at fill time (tools.fillCredentialFields), so
// the scan and the fill always agree. It never reads a value.
//
// Roles: username, password, pin, identifier (a customer, account or
// company number), memorable (a memorable word asked whole), answer (a
// security question, with the question), birthdate (one field, or day,
// month and year parts), postcode, code (a one-time code, one field or
// split one-character boxes), and other: any further box of a sign-in
// form, with its label, which only a saved field of exactly that name
// fills ("Surname" beside a membership number).
// Steps a person must take, never filled (needsPerson): partial_characters
// ("the 2nd, 5th and last character"), keypad (an on-screen keypad),
// backup_code, grid_card, captcha, qr_code, push_approval, card_reader,
// passkey, iframe_login and shadow_login (sign-in fields FSB cannot reach).
// docs/vault-login-types.md lists the sign-ins these come from; add a
// language's words to the patterns below first.
//
// FSB.loginFields.classify(document, deps) -> { slots, layout, step,
//   needsPerson }. deps: { inferPurpose (FSB.inferElementPurpose),
//   isOneTimeCode (actions.js isOneTimeCodeInput) }. Each slot: { slot
//   ('pin#0'), role, element (or elements for split boxes, parts for a
//   date in parts), secret, maxLength, numeric, split, question, format,
//   ambiguous }. publicSlot() strips the elements.
// Depends on: init.js (FSB namespace). Runs in plain test DOMs too: every
// browser API it uses is optional.

(function () {
  if (typeof window !== 'undefined' && window.__FSB_SKIP_INIT__) return;
  const FSB = typeof window !== 'undefined' ? window.FSB : null;
  if (!FSB || FSB.loginFields) return;

  // Inputs that can never take a sign-in value.
  const SKIP_TYPES = ['hidden', 'submit', 'button', 'image', 'reset', 'checkbox', 'radio', 'file', 'range', 'color'];
  // Where a secret may be typed.
  const SECRET_TYPES = ['text', 'tel', 'number', 'password', ''];
  const MAX_QUESTION = 120;
  const MAX_WALK = 2000;
  const MAX_PAGE_TEXT = 20000;

  // Labels, by role. Text is lower case with accents removed. Arabic also loses
  // its vowel and hamza marks and tatweel, and ة ى read as ه ي, so write
  // Arabic words in that folded form (كلمه المرور, الالكتروني). Vietnamese
  // loses its tone marks and đ reads as d (mật khẩu, tên đăng nhập become
  // mat khau, ten dang nhap). Norwegian å reads as a, ø as o and æ as ae
  // (fødselsår becomes fodselsar).
  const WORDS = {
    // Not a bare 验证码 / 驗證碼: that is any verification code, an SMS
    // one included.
    captcha: /captcha|verification image|characters (shown|in the (image|picture))|code (shown|in the (image|picture))|security check|codigo da imagem|caracteres da imagem|kode pada gambar|karakter pada gambar|caracteres (de l.?image|affiches)|code (de l.?image|affiche)|图形验证码|图片验证码|圖形驗證碼|圖片驗證碼|画像認証|画像の文字|보안 ?문자|자동입력 ?방지|код с (картинки|изображения)|символы с картинки|проверочный код с|התווים (ש|ב)תמונה|הקוד (ש|ב)תמונה|קוד (ה)?אימות (ש|ב)תמונה|(الرمز|الاحرف|الحروف|الارقام|النص) (الظاهر(ه)?|الموجود(ه)?|المعروض(ه)?) (في|ب) ?الصوره|(رمز|كود|نص) الصوره|(ma|ky tu) (xac nhan |xac thuc |kiem tra )?(trong|tren) (hinh|anh)|ma captcha|(tegnene|bokstavene|koden) (du ser )?(i|pa) bildet/,
    backup: /backup code|recovery code|wiederherstellungscode|backup-code|codigo de (respaldo|recuperacion|recuperacao)|codes? de (secours|recuperation)|kode (cadangan|pemulihan)|バックアップコード|リカバリーコード|복구 ?코드|백업 ?코드|резервн\S* код|код восстановления|备用码|恢复码|備用碼|復原碼|קוד(י)? (גיבוי|שחזור)|رموز? (احتياطي(ه)?|الاسترداد|استرداد)|ma (du phong|khoi phuc)|(reserve|gjenopprettings)kode/,
    grid: /coordinate|coordenada|cartao (matriz|de coordenadas)|kartu (koordinat|matriks)|tarjeta de coordenadas|carte (de coordonnees|matricielle)|grid card|matrix card|security card number|보안 ?카드|乱数表|確認番号表|ランダム表|карта кодов|כרטיס (קואורדינטות|קודים)|بطاقه (الاحداثيات|المصفوفه)|the (toa do|ma tran)|kodekort/,
    answer: /security question|secret question|challenge question|security answer|memorable answer|geheimfrage|sicherheitsfrage|pregunta (de seguridad|secreta)|respuesta secreta|pergunta (de seguranca|secreta)|question (secrete|de securite)|reponse secrete|resposta de seguranca|pertanyaan (keamanan|rahasia)|jawaban keamanan|秘密の質問|질문 ?답변|보안 ?질문|секретн\S* вопрос|контрольн\S* вопрос|密保|安全问题|安全問題|שאל(ת|ה) (אבטחה|סודית|אימות)|תשובה (סודית|לשאלת)|سؤال (الامان|الامن|سري)|السؤال (السري|الامني)|(اجابه|جواب) (سري(ه)?|سؤال الامان|السؤال السري)|cau hoi (bao mat|bi mat)|cau tra loi (bao mat|bi mat)|(sikkerhets|kontroll)sporsmal|hemmelig sporsmal/,
    memorable: /memorable (word|information|info|data|name|place|date)|secret word|secret phrase|merkwort|palabra (secreta|clave memorable)|palavra (secreta|memoravel)|frase secreta|mot secret|phrase secrete|kata rahasia|frasa rahasia|合言葉|秘密の言葉|кодов\S* слово|секретн\S* слово|密语|暗语|מיל(ה|ת) (סוד(ית)?|קוד)|ביטוי סודי|(ال)?كلمه (ال)?تذكاريه|عباره سريه|معلومات تذكاريه|tu (ghi nho|bi mat)|cum tu bi mat|hemmelig (ord|frase)|sikkerhetsord|huskeord/,
    pin: /(^| )(pin|pins|pin code|pincode|mpin|tpin|ipin|passcode|pass code|passnumber|pass number|security number|secret code|code secret|code confidentiel|code personnel|codigo secreto|codigo pin|kode pin|geheimzahl|pin nummer|pin-nummer|online pin|banking pin)( |$)|暗証番号|暗証|ログイン暗証|핀 ?번호|пин|пин-код|pin码|pin碼|個人識別號碼|קוד סודי|קוד אישי|מספר סודי|(ال)?رقم (ال)?سري|رقم التعريف الشخصي|(ال)?رمز (ال)?سري|ma (pin|bi mat)( |$)|(^| )(pinkoden?|(personlig|hemmelig) kode)( |$)/,
    identifier: /(^| )(customer|client|member|membership|account|contract|access|company|employer|organi[sz]ation|tenant|workspace|school|district|branch|library card|crn|policy|subscriber|registration|personal|cif) ?(number|no|nr|num|id|code|identifier)( |$)|(^| )(customer|client) ?(id|number)|kundennummer|zugangsnummer|legitimations ?id|vertragsnummer|kontonummer|filiale|numero de (cliente|cuenta|contrato|socio|identificacion)|numero cliente|(numero|codigo|id) (do|da|de) (cliente|conta|contrato|empresa|assinante|associado)|(nomor|id) (pelanggan|rekening|kontrak|anggota|perusahaan)|identifiant client|numero (de |d.?)?(client|compte|contrat|adherent|abonne|membre)|お客さま番号|お客様番号|契約者番号|契約番号|店番号|支店番号|口座番号|고객 ?번호|이용자 ?번호|계좌 ?번호|номер (клиента|договора|счета|сч[её]та|карты клиента)|客户号|客户编号|客戶編號|客戶號碼|卡号|帐号|帳號|账号|מספר (ה)?(לקוח|חשבון|זהות|חבר|מנוי|עוסק|תיק|פוליסה)|תעודת זהות|(^| )ת(״| )?ז( |$)|קוד מזהה|رقم (ال)?(عميل|حساب|عضويه|عقد|هويه|مشترك|اشتراك|سجل المدني|اقامه|ملف)|(ال)?رقم (ال)?(وطني|مدني)|(ال)?هويه (ال)?وطنيه|so (tai khoan|hop dong|the thanh vien|hoi vien|dinh danh)|ma (khach hang|thanh vien|nhan vien|hop dong)|can cuoc( cong dan)?|(^| )(cccd|cmnd)( |$)|(kunde|medlems|avtale|kontrakts|konto|bruker|ansatt|bedrifts|firma|organisasjons|abonnements?|polise|lanekort) ?(nummer|nr)(et)?( |$)|(kunde|medlems|bedrifts|firma) ?id( |$)|fodselsnummer|personnummer|(^| )org ?(nummer|nr)( |$)/,
    birthdate: /date of birth|birth ?date|birthday|(^| )dob( |$)|geburtsdatum|fecha de nacimiento|data de nascimento|tanggal lahir|date de naissance|生年月日|생년월일|дата рождения|出生日期|生日|תאריך (ה)?לידה|تاريخ (ال)?ميلاد|ngay (thang nam )?sinh|fodselsda(to|g)|(^| )fodt( |$)/,
    postcode: /post ?code|postal code|(^| )zip( code)?( |$)|(^| )plz( |$)|postleitzahl|codigo postal|(^| )cep( |$)|kode pos|code postal|郵便番号|우편 ?번호|почтов\S* индекс|邮编|邮政编码|郵遞區號|郵政編碼|מיקוד|(ال)?(رمز|رقم) (ال)?بريدي|ma buu (chinh|dien)|^(?!.*((^| )oder( |$)|(^| )e ?mail)).*(^| )post ?(nummer|nr)(et)?( |$)/,
    phone: /phone|mobile|cell|telefon|celular|nomor (ponsel|telepon|hp)|携帯|電話|전화|휴대폰|телефон|手机|手機|电话|טלפון|נייד|סלולרי|פלאפון|هاتف|جوال|محمول|موبايل|dien thoai|so di dong|(^| )mobil(nummer|nr)?(et)?( |$)|(^| )tlf( |$)/,
    password: /password|passwort|kennwort|contrasena|(^| )senha( |$)|kata sandi|mot de passe|パスワード|비밀번호|пароль|密码|密碼|סיסמ[האת]|كلمه (ال)?(مرور|سر)|mat khau|passord/,
    // A box labelled for the user name that its attributes do not name.
    username: /user ?name|user ?id|login id|log ?in name|(^| )e ?mail( |$)|email address|benutzername|anmeldename|nombre de usuario|(^| )usuario( |$)|nome de utilizador|nama pengguna|correo|identifiant|nom d.?utilisateur|courriel|adresse electronique|ユーザー ?id|ユーザー名|ログインid|아이디|사용자 ?이름|логин|имя пользователя|электронн\S* почт|用户名|使用者名稱|帳號名稱|邮箱|電子郵件|שם (ה)?משתמש|קוד משתמש|דוא(״| )?ל|דואר אלקטרוני|אימייל|(^| )מייל( |$)|כתובת (ה)?מייל|اسم (ال)?مستخدم|(ال)?بريد (ال)?الكتروني|ايميل|اسم (ال)?دخول|معرف (ال)?مستخدم|ten (dang nhap|nguoi dung|tai khoan)|(^| )tai khoan( |$)|bruk[ae]r ?(navn|namn|id)|(paloggings|innloggings)(navn|id)|(^| )e ?post(adressen?)?( |$)/,
    day: /(^| )(day|dd|tag|dia|hari|jour|日|일|день|日期)( |$)|bday day|dob day|birth day$|(^| )יום( |$)|(^| )(ال)?يوم( |$)|(^| )ngay( |$)|(^| )dag( |$)/,
    month: /(^| )(month|mm|monat|mes|bulan|mois|月|월|месяц)( |$)|bday month|dob month|(^| )חודש( |$)|(^| )(ال)?شهر( |$)|(^| )thang( |$)|(^| )(fodsels)?maned( |$)/,
    year: /(^| )(year|yyyy|yy|jahr|ano|tahun|annee|年|년|год)( |$)|bday year|dob year|(^| )שנה( |$)|(^| )((ال)?سنه|(ال)?عام)( |$)|(^| )nam( |$)|(^| )(fodsels)?ar( |$)/,
  };
  // "The 2nd, 5th and last character", in the languages FSB speaks.
  const POSITION = /(^| )\d{1,2}(st|nd|rd|th)( |$)|(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last|penultimate) (character|letter|digit|char)|(character|letter|digit|char)s? (no |number )?\d{1,2}( |$)|\d{1,2} (zeichen|stelle|ziffer|buchstabe)|(zeichen|stelle|ziffer|buchstabe) \d{1,2}( |$)|\d{1,2} ?文字目|\d{1,2} ?桁目|\d{1,2} ?번째|第 ?\d{1,2} ?位|\d{1,2} ?(й|я|ий) (символ|знак|цифр)|(символ|знак|цифра) \d{1,2}( |$)|(caractere?|digito|posicao|posicion|letra|karakter|digit|huruf|chiffre|lettre) (ke )?\d{1,2}( |$)|\d{1,2}[ao] (caractere|digito|letra)|\d{1,2} ?(e|er|eme) (caractere|chiffre|lettre)|(התו|הספרה|האות|תו|ספרה|אות) (ה |מספר )?\d{1,2}( |$)|(ال)?(حرف|خانه|رقم) (رقم )?\d{1,2}( |$)|(الحرف|الخانه|الرقم) (الاول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر|الاخير)|(ky tu|chu so|so) thu \d{1,2}( |$)|(forste|andre|tredje|fjerde|femte|sjette|sjuende|syvende|attende|niende|tiende|siste) (tegn(et)?|siffer(et)?|bokstav(en)?)( |$)|(tegn|bokstav) (nummer |nr )?\d{1,2}( |$)/;
  const LOGIN_WORDS = /log ?in|log ?on|sign ?in|signin|anmelden|einloggen|iniciar sesion|entrar|(^| )masuk( |$)|acceder|connexion|se connecter|s.?identifier|accedi|ログイン|로그인|войти|вход|登录|登入|登錄|continue|continuar|(^| )lanjut(kan)?( |$)|next|weiter|siguiente|suivant|次へ|다음|далее|继续|下一步|verify|verificar|confirm|כניסה|התחברות|(^| )התחבר(ו)?( |$)|היכנס(ו)?|(^| )המשך( |$)|(^| )הבא( |$)|(^| )אימות( |$)|(^| )אישור( |$)|تسجيل (ال)?دخول|(^| )(ال)?دخول( |$)|(^| )التالي( |$)|(^| )متابعه( |$)|(^| )(ال)?تحقق( |$)|(^| )تاكيد( |$)|dang nhap|(^| )tiep (tuc|theo)( |$)|(^| )xac (nhan|minh)( |$)|logg (deg |meg )?(pa|inn)( |$)|palogging|innlogging|(^| )(neste|fortsett|bekreft)( |$)/;
  const PERSON_TEXT = {
    push_approval: /approve (the |this )?(sign ?in|login|request)|check your (phone|device|app)|tap (yes|approve)|confirm (it |the sign ?in )?(in|on|with) (your|the) .{0,20}app|number matching|aprove (o login|a solicitacao)|autorize (o acesso|o login)|setujui (login|permintaan)|periksa (ponsel|perangkat) anda|in der app (bestatigen|freigeben)|(approuvez|validez|confirmez) (la connexion|la demande)|(validez|confirmez) (dans|sur|avec) (l.?application|votre (application|telephone))|アプリで(承認|認証)|앱에서 (승인|인증)|подтвердите в приложении|在(手机|App).{0,6}(确认|批准)|אשר(ו)? (את )?(הכניסה|ההתחברות|הבקשה) ב(אפליקציה|טלפון)|אישור באפליקציה|(وافق|اكد|الموافقه على|تاكيد) (طلب )?(تسجيل الدخول|الدخول|الطلب) (في|على|عبر|من) (التطبيق|هاتفك|جهازك)|تحقق من (هاتفك|جهازك)|(phe duyet|xac nhan) (dang nhap|yeu cau) (tren|trong|bang) (ung dung|dien thoai)|kiem tra dien thoai cua ban|(godkjenn|bekreft) (innloggingen|paloggingen|foresporselen)|(godkjenn|bekreft) (i|pa|med) (appen|mobilen|telefonen)|sjekk (mobilen|telefonen) din/,
    card_reader: /pinsentry|card ?reader|chiptan|e ?dentifier|kartenleser|phototan|qr ?tan|digipass|secure ?key code|leitor de cartoes|lecteur de cartes?|pembaca kartu|カードリーダー|카드 ?리더기|קורא כרטיסים|قاري (ال)?بطاق(ات|ه)|dau doc the|kortleser|kodebrikke/,
    passkey: /passkey|security key|use your (face|fingerprint|screen lock)|webauthn|windows hello|touch id|face id|chave de acesso|cle d.?acces|cle de securite|kunci sandi|パスキー|패스키|ключ доступа|通行密钥|通行金鑰|מפתח (גישה|אבטחה)|مفتاح (ال)?(مرور|امان)|khoa (truy cap|bao mat)|(pass|tilgangs|sikkerhets)nokkel/,
    qr_code: /scan (the|this) (qr|code)|qr ?code|qr-code|codigo qr|code qr|scannez (le|ce) (qr|code)|kode qr|スキャン|二维码|二維碼|扫码|掃碼|qr 코드|스캔|отсканируйте|qr-код|סרק(ו)? את (הקוד|ה qr)|קוד qr|رمز (ال)?استجابه (ال)?سريعه|رمز qr|امسح (ال)?رمز|ma qr|quet ma|qr ?kode|skann (koden|denne koden)/,
  };

  // ---- Small helpers -------------------------------------------------------

  function norm(text) {
    let value = String(text == null ? '' : text);
    try {
      value = value.normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, '').normalize('NFKC')
        .replace(/\u0649/g, '\u064a').replace(/\u0629/g, '\u0647').replace(/[\u0110\u0111]/g, 'd')
        .replace(/[\u00d8\u00f8]/g, 'o').replace(/[\u00c6\u00e6]/g, 'ae');
    } catch (error) { /* keep it as it is */ }
    return value.toLowerCase().replace(/[_\-.:/*()[\]{}|,;!"'`~<>@#$%^&=+\\]+/g, ' ').replace(/\s+/g, ' ').trim();
  }

  function attr(el, name) {
    if (!el || typeof el.getAttribute !== 'function') return '';
    const value = el.getAttribute(name);
    return value == null ? '' : String(value);
  }

  function tagOf(el) {
    return String((el && el.tagName) || '').toLowerCase();
  }

  function typeOf(el) {
    if (tagOf(el) === 'select') return 'select';
    if (tagOf(el) === 'textarea') return 'textarea';
    return attr(el, 'type').toLowerCase().trim();
  }

  function parentOf(el) {
    const parent = el && (el.parentElement || el.parentNode);
    return parent && parent.nodeType !== 9 ? parent : null;
  }

  function textOf(el, max) {
    if (!el) return '';
    let text = '';
    try { text = String(el.textContent || ''); } catch (error) { return ''; }
    text = text.replace(/\s+/g, ' ').trim();
    return max && text.length > max ? '' : text;
  }

  function closestTag(el, tag) {
    for (let node = el; node; node = parentOf(node)) {
      if (tagOf(node) === tag) return node;
    }
    return null;
  }

  function hasHiddenAncestor(el) {
    for (let node = el, depth = 0; node && depth < 30; node = parentOf(node), depth += 1) {
      if (attr(node, 'aria-hidden') === 'true') return true;
      if (typeof node.hasAttribute === 'function' && node.hasAttribute('hidden')) return true;
      if (tagOf(node) === 'body') break;
    }
    return false;
  }

  /** Whether a person can see the element: laid out, on screen, not hidden. */
  function isVisible(el) {
    if (!el) return false;
    if (hasHiddenAncestor(el)) return false;
    let shown = !!el.offsetParent;
    let rect = null;
    try {
      if (typeof el.getBoundingClientRect === 'function') rect = el.getBoundingClientRect();
      if (!shown && typeof el.getClientRects === 'function') shown = el.getClientRects().length > 0;
    } catch (error) { rect = null; }
    if (!shown) return false;
    if (rect && (rect.width <= 1 || rect.height <= 1 || rect.right <= 0 || rect.bottom <= 0)) return false;
    try {
      const view = el.ownerDocument && el.ownerDocument.defaultView;
      if (view && typeof view.getComputedStyle === 'function') {
        const style = view.getComputedStyle(el);
        if (style && (style.visibility === 'hidden' || style.display === 'none')) return false;
      }
    } catch (error) { /* a test DOM has no styles */ }
    return true;
  }

  function cssEscape(text) {
    if (typeof CSS !== 'undefined' && CSS && typeof CSS.escape === 'function') return CSS.escape(text);
    return /^[\w-]+$/.test(text) ? text : null;
  }

  // The text a person reads as the input's label.
  function ownLabel(el, doc) {
    const parts = [];
    const labels = new Set();
    try {
      if (el.labels && el.labels.length) {
        for (const label of Array.from(el.labels)) labels.add(label);
      }
    } catch (error) { /* labels is optional */ }
    const id = attr(el, 'id');
    if (!labels.size && id && doc && typeof doc.querySelector === 'function') {
      const escaped = cssEscape(id);
      if (escaped) {
        try {
          const label = doc.querySelector('label[for="' + escaped + '"]');
          if (label) labels.add(label);
        } catch (error) { /* an id the selector engine refuses */ }
      }
    }
    const wrapping = closestTag(el, 'label');
    if (wrapping) labels.add(wrapping);
    for (const label of labels) parts.push(textOf(label, 300));
    parts.push(attr(el, 'aria-label'));
    const labelledBy = attr(el, 'aria-labelledby');
    if (labelledBy && doc && typeof doc.getElementById === 'function') {
      for (const ref of labelledBy.split(/\s+/).slice(0, 4)) {
        const node = ref ? doc.getElementById(ref) : null;
        if (node) parts.push(textOf(node, 300));
      }
    }
    parts.push(attr(el, 'placeholder'), attr(el, 'title'));
    return stripMarks(Array.from(new Set(parts.filter(Boolean))).join(' ')).replace(/\s+/g, ' ').trim();
  }

  // Text just before the input (a heading, a paragraph, a table cell),
  // when the page gives it no label.
  function nearbyText(el) {
    let node = el;
    for (let depth = 0; node && depth < 3; depth += 1) {
      const parent = parentOf(node);
      if (!parent) break;
      const siblings = Array.from(parent.childNodes || parent.children || []);
      const index = siblings.indexOf(node);
      for (let i = index - 1, seen = 0; i >= 0 && seen < 3; i -= 1) {
        const sibling = siblings[i];
        if (!sibling) continue;
        if (sibling.nodeType === 1 && ['input', 'select', 'textarea', 'button', 'script', 'style'].indexOf(tagOf(sibling)) >= 0) break;
        const text = textOf(sibling, 200);
        if (text) return text;
        if (sibling.nodeType === 1) seen += 1;
      }
      node = parent;
    }
    return '';
  }

  function attrText(el) {
    return [attr(el, 'name'), attr(el, 'id'), attr(el, 'autocomplete'), attr(el, 'data-testid'), attr(el, 'class')].join(' ');
  }

  function maxLengthOf(el) {
    const value = Number(attr(el, 'maxlength'));
    return Number.isInteger(value) && value > 0 && value <= 4096 ? value : 0;
  }

  function isNumeric(el) {
    const type = typeOf(el);
    const mode = attr(el, 'inputmode').toLowerCase();
    const pattern = attr(el, 'pattern');
    return type === 'number' || type === 'tel' || mode === 'numeric' || mode === 'decimal'
      || /^\^?(\\d|\[0-9\])/.test(pattern);
  }

  // No control or format characters (bidi overrides, zero-width marks):
  // a page cannot hide or reorder words with them.
  function stripMarks(text) {
    try { return String(text).replace(/[\p{Cc}\p{Cf}]/gu, ' '); } catch (error) { return String(text); }
  }

  function cleanQuestion(text) {
    let value = String(text || '');
    try { value = value.replace(/[\p{Cc}\p{Cf}]/gu, ' '); } catch (error) { value = value.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, ' '); }
    value = value.replace(/\s+/g, ' ').trim();
    return value.length > MAX_QUESTION ? value.slice(0, MAX_QUESTION - 1).trim() + '…' : value;
  }

  // Inputs and selects, in page order, that could take a value.
  function controlsOf(doc) {
    let list = [];
    try {
      list = Array.from(doc.querySelectorAll('input, select, textarea'));
    } catch (error) {
      return [];
    }
    return list.filter((el) => {
      const tag = tagOf(el);
      if (tag === 'input' && SKIP_TYPES.indexOf(typeOf(el)) >= 0) return false;
      return true;
    });
  }

  function formOf(el) {
    return 'form' in el ? el.form : closestTag(el, 'form');
  }

  function formText(form, doc) {
    const node = form || (doc && doc.body);
    if (!node) return '';
    const own = [attr(node, 'action'), attr(node, 'id'), attr(node, 'name'), attr(node, 'class'), attr(node, 'aria-label')].join(' ');
    let buttons = '';
    try {
      buttons = Array.from(node.querySelectorAll('button, input')).filter((b) => tagOf(b) === 'button' || ['submit', 'button'].indexOf(typeOf(b)) >= 0)
        .slice(0, 10).map((b) => textOf(b, 80) || attr(b, 'value') || attr(b, 'aria-label')).join(' ');
    } catch (error) { buttons = ''; }
    return norm(own + ' ' + buttons);
  }

  // ---- Split one-character boxes -------------------------------------------

  function commonContainer(group) {
    let node = parentOf(group[0]);
    for (let depth = 0; node && depth < 4; depth += 1) {
      if (tagOf(node) === 'body' || tagOf(node) === 'html') return null;
      if (group.every((el) => typeof node.contains === 'function' && node.contains(el))) return node;
      node = parentOf(node);
    }
    return null;
  }

  // Runs of visible one-character inputs that share a container.
  function splitGroups(singles) {
    const groups = [];
    let current = [];
    const close = () => {
      if (current.length >= 4) {
        const container = commonContainer(current);
        if (container) groups.push({ elements: current, container });
      }
      current = [];
    };
    for (const el of singles) {
      if (current.length && !commonContainer(current.concat(el))) close();
      current.push(el);
    }
    close();
    return groups;
  }

  // ---- Dates ----------------------------------------------------------------

  const DATE_FORMATS = ['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY', 'DD.MM.YYYY', 'YYYY/MM/DD', 'DD-MM-YYYY', 'YYYY.MM.DD', 'YYYYMMDD', 'DDMMYYYY', 'MMDDYYYY',
    'DD/MM/YY', 'MM/DD/YY', 'DD.MM.YY', 'DD-MM-YY', 'DDMMYY', 'MMDDYY'];

  function dateFormatOf(el, doc) {
    if (typeOf(el) === 'date') return 'YYYY-MM-DD';
    const hint = (attr(el, 'placeholder') + ' ' + attr(el, 'aria-label') + ' ' + attr(el, 'title') + ' ' + attr(el, 'data-format') + ' ' + attr(el, 'pattern'))
      .toUpperCase().replace(/JJJJ|AAAA/g, 'YYYY').replace(/\u00c5\u00c5/g, 'YY').replace(/TT|JJ/g, 'DD');
    const compact = hint.replace(/\s+/g, '');
    for (const format of DATE_FORMATS) {
      if (compact.indexOf(format) >= 0) return format;
    }
    const lang = String((doc && doc.documentElement && attr(doc.documentElement, 'lang')) || '').toLowerCase();
    if (/^en-us/.test(lang) || lang === 'en') return 'MM/DD/YYYY';
    if (/^(ja|zh|ko|hu|lt)/.test(lang)) return 'YYYY/MM/DD';
    if (/^(de|ru|pl|cs|fi|nb|nn|no|da|tr|uk)/.test(lang)) return 'DD.MM.YYYY';
    if (/^(nl|sv)/.test(lang)) return 'DD-MM-YYYY';
    return 'DD/MM/YYYY';
  }

  function datePartOf(el, text) {
    const auto = attr(el, 'autocomplete').toLowerCase();
    if (auto.indexOf('bday-day') >= 0) return 'day';
    if (auto.indexOf('bday-month') >= 0) return 'month';
    if (auto.indexOf('bday-year') >= 0) return 'year';
    // Vietnamese "ngay sinh" (date of birth) holds the word for day, and
    // "ngay thang nam sinh" all three. A label the day, month and year boxes
    // share must not name the part; their own name or id then does.
    const words = text.replace(/(^| )ngay (thang nam )?sinh(?= |$)/g, ' ');
    if (WORDS.day.test(words)) return 'day';
    if (WORDS.month.test(words)) return 'month';
    if (WORDS.year.test(words)) return 'year';
    if (tagOf(el) === 'select') {
      let count = 0;
      try { count = el.querySelectorAll('option').length; } catch (error) { count = 0; }
      if (count >= 12 && count <= 13) return 'month';
      if (count >= 28 && count <= 32) return 'day';
      if (count >= 40) return 'year';
    }
    return '';
  }

  // ---- What a person must do -------------------------------------------------

  function keypadOnPage(doc) {
    let keys = [];
    try { keys = Array.from(doc.querySelectorAll('button, input, a, td, span, div')); } catch (error) { return false; }
    const groups = new Map();
    let walked = 0;
    for (const key of keys) {
      if ((walked += 1) > MAX_WALK) break;
      if (tagOf(key) === 'input' && ['button', 'submit'].indexOf(typeOf(key)) < 0) continue;
      const own = tagOf(key) === 'input' ? attr(key, 'value') : textOf(key, 12);
      const label = (own || attr(key, 'aria-label') || attr(key, 'data-value')).trim();
      const digits = /^\d$/.test(label) ? [label] : (/^(\d)\s*(ou|or|o|\/|\||,|\s)\s*(\d)$/i.exec(label) || []).slice(1).filter((d) => /^\d$/.test(d));
      if (!digits.length) continue;
      let container = parentOf(key);
      if (container && tagOf(container) === 'tr') container = parentOf(container);
      if (!container) continue;
      if (!groups.has(container)) groups.set(container, new Set());
      digits.forEach((digit) => groups.get(container).add(digit));
      const grand = parentOf(container);
      if (grand) {
        if (!groups.has(grand)) groups.set(grand, new Set());
        digits.forEach((digit) => groups.get(grand).add(digit));
      }
    }
    for (const digits of groups.values()) {
      if (digits.size >= 10) return true;
    }
    return false;
  }

  function captchaWidget(doc) {
    try {
      const frames = Array.from(doc.querySelectorAll('iframe'));
      if (frames.some((frame) => /recaptcha|hcaptcha|challenges\.cloudflare\.com|turnstile|geetest|arkoselabs|funcaptcha/i.test(attr(frame, 'src') + ' ' + attr(frame, 'title')))) return true;
      const marked = Array.from(doc.querySelectorAll('div, span'));
      return marked.slice(0, MAX_WALK).some((node) => /(^|\s)(g-recaptcha|h-captcha|cf-turnstile|geetest_)/.test(attr(node, 'class')) || !!attr(node, 'data-sitekey'));
    } catch (error) {
      return false;
    }
  }

  function pageText(doc) {
    const body = doc && doc.body;
    if (!body) return '';
    let text = '';
    try { text = String(body.innerText || body.textContent || ''); } catch (error) { text = ''; }
    return norm(text.slice(0, MAX_PAGE_TEXT));
  }

  function loginFrame(doc) {
    let frames = [];
    try { frames = Array.from(doc.querySelectorAll('iframe')); } catch (error) { return false; }
    return frames.some((frame) => {
      const words = norm([attr(frame, 'src'), attr(frame, 'title'), attr(frame, 'name'), attr(frame, 'id')].join(' '));
      if (!/login|log ?in|signin|sign ?in|logon|auth|sso|account|anmelden|ログイン|로그인|вход|登录|logg (inn|pa)|innlogging|palogging/.test(words)) return false;
      if (/recaptcha|hcaptcha|turnstile/.test(words)) return false;
      return isVisible(frame);
    });
  }

  // A sign-in field inside an open shadow root, which FSB does not fill.
  function shadowLogin(doc) {
    const root = doc && doc.body;
    if (!root) return false;
    const stack = [root];
    let walked = 0;
    while (stack.length && walked < MAX_WALK) {
      const node = stack.pop();
      walked += 1;
      const shadow = node && node.shadowRoot;
      if (shadow && typeof shadow.querySelectorAll === 'function') {
        try {
          if (shadow.querySelectorAll('input[type="password"], input[autocomplete~="username"], input[autocomplete~="one-time-code"]').length) return true;
        } catch (error) { /* keep walking */ }
      }
      const children = node && (node.children || []);
      for (let i = 0; i < children.length; i += 1) stack.push(children[i]);
    }
    return false;
  }

  // A short token binds the worker's scan to this document and its field
  // meanings without sending page text in the token.
  const layouts = new WeakMap();
  function layoutToken(doc, slots, info) {
    const signature = JSON.stringify(slots.map((slot) => [
      publicSlot(slot),
      (Array.isArray(slot.element) ? slot.element : [slot.element]).map((el) => info.get(el).label),
    ]));
    const previous = layouts.get(doc);
    if (previous && previous.signature === signature) return previous.token;
    const token = crypto.getRandomValues(new Uint32Array(4)).join('.');
    layouts.set(doc, { signature, token });
    return token;
  }

  // ---- The sorting ----------------------------------------------------------

  /**
   * Sorts the page's visible controls into sign-in slots.
   * deps.inferPurpose(el) -> { role, intent } (FSB.inferElementPurpose);
   * deps.isOneTimeCode(el) -> boolean (actions.js isOneTimeCodeInput).
   */
  function classify(doc, deps) {
    const options = deps || {};
    const infer = typeof options.inferPurpose === 'function' ? options.inferPurpose : () => null;
    const isCode = typeof options.isOneTimeCode === 'function' ? options.isOneTimeCode : () => false;
    const controls = controlsOf(doc).filter(isVisible);
    const info = new Map();
    for (const el of controls) {
      const label = ownLabel(el, doc);
      const near = label ? '' : nearbyText(el);
      info.set(el, {
        label: label || near,
        ownLabel: !!label,
        text: norm((label || near) + ' ' + attrText(el)),
        visibleText: norm(label || near),
      });
    }
    // A box that reads as a user name, email or password (its type, its
    // autocomplete, or what inferElementPurpose makes of it). Text near it
    // that ends in "?" is a heading over the form ("Have an account?"),
    // not its security question.
    const credentialShaped = (el) => {
      const type = typeOf(el);
      if (type === 'password' || type === 'email') return true;
      if (/(^|\s)(username|email|current-password)(\s|$)/.test(attr(el, 'autocomplete').toLowerCase())) return true;
      let purpose = null;
      try { purpose = infer(el); } catch (error) { purpose = null; }
      return !!purpose && ((purpose.role === 'credential-input' && (purpose.intent === 'password' || purpose.intent === 'username'))
        || (purpose.role === 'contact-input' && purpose.intent === 'email'));
    };
    const claimed = new Set();
    const found = [];
    const needs = new Set();
    // A box the page will not let anyone type in (read-only, disabled): an
    // on-screen keypad fills a read-only PIN or password box.
    let lockedSecret = false;
    const add = (role, el, extra) => {
      found.push(Object.assign({ role, element: el, order: controls.indexOf(Array.isArray(el) ? el[0] : el) }, extra || {}));
      (Array.isArray(el) ? el : [el]).forEach((one) => claimed.add(one));
    };

    const positional = new Set();
    // 1. Steps FSB never fills: CAPTCHAs, backup codes, grid cards, and
    //    characters picked by position.
    for (const el of controls) {
      const { text } = info.get(el);
      if (attr(el, 'readonly') !== '' || el.readOnly === true || el.disabled === true
          || (typeof el.hasAttribute === 'function' && (el.hasAttribute('readonly') || el.hasAttribute('disabled')))) {
        claimed.add(el);
        if (typeOf(el) === 'password' || WORDS.pin.test(text) || WORDS.password.test(text)) lockedSecret = true;
        continue;
      }
      if (WORDS.captcha.test(text)) { claimed.add(el); needs.add('captcha'); continue; }
      if (WORDS.backup.test(text)) { claimed.add(el); needs.add('backup_code'); continue; }
      if (WORDS.grid.test(text)) { claimed.add(el); needs.add('grid_card'); continue; }
      const short = maxLengthOf(el) > 0 && maxLengthOf(el) <= 2;
      if ((short || tagOf(el) === 'select') && POSITION.test(info.get(el).visibleText || text)) {
        positional.add(el);
        continue;
      }
      if (tagOf(el) === 'select') {
        let options = [];
        try { options = Array.from(el.querySelectorAll('option')); } catch (error) { options = []; }
        const singles = options.filter((option) => /^[\p{L}\p{N}]$/u.test(textOf(option, 4))).length;
        if (singles >= 20) { claimed.add(el); needs.add('partial_characters'); }
      }
    }

    // 2. Split one-character boxes: a code, or a PIN when labelled one.
    const singles = controls.filter((el) => !claimed.has(el) && tagOf(el) === 'input' && maxLengthOf(el) === 1
      && SECRET_TYPES.indexOf(typeOf(el)) >= 0);
    for (const group of splitGroups(singles)) {
      const { container, elements } = group;
      const groupLabels = [attr(container, 'aria-label'), textOf(container.querySelector?.('legend'), 80)];
      const around = norm([...groupLabels, nearbyText(container), info.get(elements[0]).text].join(' '));
      const pin = WORDS.pin.test(around) && !elements.some(isCode);
      const namedGroup = /^(?:(?:site |account )?(?:pin|passcode)|(?:one time|verification|authentication|security) code|otp|totp)$/;
      const labelledGroup = groupLabels.some((label) => namedGroup.test(norm(label)))
        || elements.some((el) => attr(el, 'autocomplete').toLowerCase().split(/\s+/).includes('one-time-code'));
      const first = controls.indexOf(elements[0]);
      const wholeCode = elements.every((el, index) => {
        const position = /^(?:(?:code|pin) )?(digit|character) (\d+)(?: of (\d+))?$/.exec(info.get(el).visibleText);
        if (!position || Number(position[2]) !== index + 1 || controls[first + index] !== el
            || formOf(el) !== formOf(elements[0])) return false;
        return position[3] ? Number(position[3]) === elements.length : labelledGroup && position[1] === 'digit';
      });
      if (!wholeCode && (POSITION.test(around) || elements.some((el) => positional.has(el)))) {
        elements.forEach((el) => claimed.add(el));
        needs.add('partial_characters');
        continue;
      }
      const masked = elements.every((el) => typeOf(el) === 'password');
      add(pin ? 'pin' : 'code', elements, { split: elements.length, masked, numeric: elements.every(isNumeric) });
    }

    for (const el of positional) {
      if (!claimed.has(el)) { claimed.add(el); needs.add('partial_characters'); }
    }

    // 3. Fields with their own words.
    const dateParts = [];
    for (const el of controls) {
      if (claimed.has(el)) continue;
      const { text, label, ownLabel } = info.get(el);
      const auto = attr(el, 'autocomplete').toLowerCase();
      const type = typeOf(el);
      if (/(^|\s)cc-/.test(auto) || type === 'search' || type === 'textarea') continue;
      if (auto.indexOf('new-password') >= 0) continue;
      // A day, month or year box: a select, a short box, or one marked
      // bday-day / bday-month / bday-year.
      const part = type === 'date' ? '' : datePartOf(el, text);
      const partShaped = !!part && (tagOf(el) === 'select' || /(^|\s)bday-/.test(auto)
        || (maxLengthOf(el) > 0 && maxLengthOf(el) <= 4) || type === 'number');
      if (/(^|\s)bday/.test(auto) || WORDS.birthdate.test(text)) {
        if (partShaped) {
          dateParts.push({ el, part });
          claimed.add(el);
          continue;
        }
        if (tagOf(el) === 'select') continue;
        add('birthdate', el, { format: dateFormatOf(el, doc) });
        continue;
      }
      // Day, month and year boxes under a date-of-birth heading.
      if (partShaped) {
        const around = norm(nearbyText(parentOf(el)) + ' ' + nearbyText(el) + ' ' + textOf(parentOf(parentOf(el)), 300)
          + ' ' + attr(parentOf(el), 'aria-label') + ' ' + textOf(closestTag(el, 'fieldset'), 300));
        if (WORDS.birthdate.test(around)) {
          dateParts.push({ el, part });
          claimed.add(el);
          continue;
        }
      }
      if (tagOf(el) === 'select') continue;
      if (/(^|\s)postal-code/.test(auto) || WORDS.postcode.test(text)) { add('postcode', el); continue; }
      if (isCode(el)) { add('code', el, { numeric: isNumeric(el), maxLength: maxLengthOf(el) }); continue; }
      const asksQuestion = /[?？]\s*$/.test(label) && label.length >= 8 && !WORDS.password.test(norm(label));
      if (WORDS.answer.test(text) || (asksQuestion && (ownLabel || !credentialShaped(el)))) {
        add('answer', el, { question: cleanQuestion(label) });
        continue;
      }
      if (WORDS.memorable.test(text)) { add('memorable', el); continue; }
      if (WORDS.pin.test(text) && !WORDS.password.test(info.get(el).visibleText)) {
        add('pin', el, { numeric: isNumeric(el), maxLength: maxLengthOf(el) });
        continue;
      }
      // A masked box that takes only a few digits is a PIN, whatever it
      // is called.
      if (type === 'password' && isNumeric(el) && maxLengthOf(el) >= 4 && maxLengthOf(el) <= 8) {
        add('pin', el, { numeric: true, maxLength: maxLengthOf(el) });
        continue;
      }
      if (WORDS.identifier.test(text) && auto.indexOf('username') < 0 && type !== 'email' && type !== 'password') {
        add('identifier', el, { numeric: isNumeric(el), maxLength: maxLengthOf(el) });
        continue;
      }
    }
    if (dateParts.length) {
      const parts = {};
      for (const item of dateParts) if (!parts[item.part]) parts[item.part] = item.el;
      if (parts.day && parts.month && parts.year) {
        add('birthdate', [parts.day, parts.month, parts.year], { format: 'parts', parts });
      }
    }

    // 4. User names and passwords, as FSB always found them.
    let usernameFound = false;
    for (const el of controls) {
      if (claimed.has(el) || tagOf(el) !== 'input') continue;
      let purpose = null;
      try { purpose = infer(el); } catch (error) { purpose = null; }
      const named = !!purpose && ((purpose.role === 'credential-input' && (purpose.intent === 'password' || purpose.intent === 'username'))
        || (purpose.role === 'contact-input' && purpose.intent === 'email'));
      if (!named && !usernameFound && WORDS.username.test(info.get(el).visibleText) && typeOf(el) !== 'password') {
        add('username', el);
        usernameFound = true;
        continue;
      }
      if (!purpose) continue;
      if (purpose.role === 'credential-input' && purpose.intent === 'password') {
        if (attr(el, 'autocomplete').toLowerCase().indexOf('new-password') >= 0) continue;
        add('password', el);
      } else if ((purpose.role === 'credential-input' && purpose.intent === 'username')
          || (purpose.role === 'contact-input' && purpose.intent === 'email')) {
        if (!usernameFound) {
          add('username', el);
          usernameFound = true;
        }
      }
    }

    // 5. A phone number as the user name, when nothing else is one and the
    //    page asks for a secret or a code beside it.
    const hasSecret = found.some((slot) => ['password', 'pin', 'memorable', 'answer', 'code'].indexOf(slot.role) >= 0);
    if (!usernameFound && !found.some((slot) => slot.role === 'identifier') && hasSecret) {
      const phone = controls.find((el) => !claimed.has(el) && tagOf(el) === 'input'
        && (typeOf(el) === 'tel' || /(^|\s)tel/.test(attr(el, 'autocomplete').toLowerCase()) || WORDS.phone.test(info.get(el).text)));
      if (phone) add('username', phone);
    }

    // 6. Identifiers, dates of birth and postcodes count only on a sign-in
    //    form: beside a user name or secret, or in a form whose words say
    //    sign in. A checkout's postcode or a transfer's account number is
    //    not a sign-in.
    const MAIN = ['username', 'password', 'pin', 'memorable', 'answer', 'code'];
    const formsWithMain = new Set(found.filter((slot) => MAIN.indexOf(slot.role) >= 0)
      .map((slot) => formOf(Array.isArray(slot.element) ? slot.element[0] : slot.element)));
    const loginForms = new Map();
    const isLoginForm = (form) => {
      if (!loginForms.has(form)) loginForms.set(form, LOGIN_WORDS.test(formText(form, doc)));
      return loginForms.get(form);
    };
    const kept = found.filter((slot) => {
      if (['identifier', 'birthdate', 'postcode'].indexOf(slot.role) < 0) return true;
      const form = formOf(Array.isArray(slot.element) ? slot.element[0] : slot.element);
      return formsWithMain.has(form) || isLoginForm(form);
    });
    // Without a sign-in field, a birth date or postcode alone is not one.
    const anchored = kept.some((slot) => ['birthdate', 'postcode'].indexOf(slot.role) < 0);
    const slots = (anchored ? kept : []).sort((a, b) => a.order - b.order);
    for (const slot of slots) {
      if (slot.role === 'identifier') slot.label = info.get(slot.element).label;
    }
    const roles = new Set(slots.map((slot) => slot.role));
    let step = 'none';
    const secretRoles = ['password', 'pin', 'memorable', 'answer'];
    const hasId = roles.has('username') || roles.has('identifier');
    if (secretRoles.some((role) => roles.has(role))) step = hasId ? 'combined' : 'secret';
    else if (roles.has('code')) step = 'code';
    else if (slots.length) step = 'identifier';
    const fillable = slots.length > 0;
    // Any further labelled box of a form that holds a sign-in field.
    if (fillable) {
      const signInForms = new Set(slots.map((slot) => formOf(Array.isArray(slot.element) ? slot.element[0] : slot.element)));
      for (const el of controls) {
        if (claimed.has(el) || tagOf(el) !== 'input' || SECRET_TYPES.concat(['email']).indexOf(typeOf(el)) < 0) continue;
        if (!signInForms.has(formOf(el)) || !info.get(el).label) continue;
        claimed.add(el);
        slots.push({ role: 'other', element: el, order: controls.indexOf(el), label: info.get(el).label });
      }
      slots.sort((a, b) => a.order - b.order);
    }

    // Slot names, in page order within each role.
    const counts = Object.create(null);
    for (const slot of slots) {
      counts[slot.role] = (counts[slot.role] || 0) + 1;
      slot.slot = slot.role + '#' + (counts[slot.role] - 1);
      const one = Array.isArray(slot.element) ? slot.element[0] : slot.element;
      slot.secret = ['password', 'pin', 'memorable', 'answer', 'code'].indexOf(slot.role) >= 0;
      if (slot.maxLength === undefined) slot.maxLength = slot.format === 'parts' ? 0 : Array.isArray(slot.element) ? slot.element.length : maxLengthOf(one);
      if (slot.numeric === undefined) slot.numeric = Array.isArray(slot.element) ? slot.element.every(isNumeric) : isNumeric(one);
      if (slot.masked === undefined) slot.masked = Array.isArray(slot.element) ? slot.element.every((el) => typeOf(el) === 'password') : typeOf(one) === 'password';
    }
    // Two separate boxes asking for the same PIN or word: which is which is
    // a guess (a change-PIN form), so neither is filled.
    for (const role of ['pin', 'memorable']) {
      if ((counts[role] || 0) > 1) slots.filter((slot) => slot.role === role).forEach((slot) => { slot.ambiguous = true; });
    }

    // 7. Steps that need a person, when the page offers nothing to fill.
    if ((!fillable || lockedSecret) && keypadOnPage(doc)) needs.add('keypad');
    if (!fillable) {
      if (captchaWidget(doc)) needs.add('captcha');
      if (shadowLogin(doc)) needs.add('shadow_login');
      if (loginFrame(doc)) needs.add('iframe_login');
      const text = pageText(doc);
      for (const name of Object.keys(PERSON_TEXT)) {
        if (PERSON_TEXT[name].test(text)) needs.add(name);
      }
    } else if (captchaWidget(doc)) {
      needs.add('captcha');
    }

    return {
      slots,
      layout: layoutToken(doc, slots, info),
      step,
      needsPerson: Array.from(needs),
    };
  }

  /** A slot as it leaves the page: no elements, no values. */
  function publicSlot(slot) {
    const out = { slot: slot.slot, role: slot.role, secret: slot.secret === true };
    if (slot.maxLength) out.maxLength = slot.maxLength;
    if (slot.numeric) out.numeric = true;
    if (slot.masked) out.masked = true;
    if (slot.split) out.split = slot.split;
    if (slot.question) out.question = slot.question;
    if (slot.format) out.format = slot.format;
    if (slot.ambiguous) out.ambiguous = true;
    // The bounded page label distinguishes named fields in the vault and sheet.
    if ((slot.role === 'identifier' || slot.role === 'other') && slot.label) out.label = cleanQuestion(slot.label).slice(0, 80);
    return out;
  }

  FSB.loginFields = Object.freeze({ classify, publicSlot, isVisible, SECRET_TYPES });
  if (FSB._modules) FSB._modules['login-fields'] = { loaded: true, timestamp: Date.now() };
})();
