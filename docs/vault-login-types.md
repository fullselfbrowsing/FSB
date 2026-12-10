# Sign-in types around the world, and what the FSB vault does with each

Researched 2026-12-04. Banks and governments change their sign-in steps often, and several changes were under way when this was written (noted below). Check a site's own help page before relying on a row.

A login in the FSB vault used to hold a user name or email, a password and an optional one-time-code key. Many sign-ins ask for something else: a PIN with the user name already shown, a customer number, a memorable word, the answer to a security question, a date of birth. This page lists the sign-in patterns in use worldwide, what each asks for, and what FSB does with it. [Decision 0031](../design-system/decisions/0031-login-fields-beyond-the-password.md) records the design, and the [vault surface page](../design-system/surfaces/vault.md) the rules it follows.

## How FSB signs in

`fill_credential` reads the page before it reads the vault.

1. **Read the page.** The content script sorts the visible inputs into roles (`extension/content/login-fields.js`). It reads no value. A page with no sign-in field answers at once (`no_login_fields`), without asking for the vault PIN. A page that shows only a step a person must take answers `needs_person`, with a list such as `["captcha"]`.
2. **Plan the fill.** The service worker matches the page's fields with the saved login (`planFill` in `extension/vault/vault-fill.js`).
3. **Ask for what is missing.** When the login lacks a field the page asks for, FSB's sheet on the page asks for exactly that field, fills it, and can add it to the login ("Add to this login"). With nothing saved, the sheet asks for what the page shows.
4. **Fill.** Each value goes into the box the scan named, and only if the page still shows the same fields.

Two-step sign-ins (identifier first, then the secret) take one call per page. The result says `step: "identifier"` on the first page.

## Status key

| Status | Meaning |
| --- | --- |
| Fills | FSB fills it from the saved login. |
| Asks | FSB asks the user in its sheet, fills what they type, and can save it. |
| Needs the user | FSB names the step (`needsPerson`) and fills nothing. A person must do it. |
| Not yet | FSB could do it later; today it names the step and fills nothing. |

## The fields a login can hold

Each more field is a KeePass string field. Its role is recorded in the entry's custom data `FSB_Fields`, so KeePassXC keeps it and shows it under Additional attributes.

| Role | Holds | Saved as | Protected | How FSB finds it on a page |
| --- | --- | --- | --- | --- |
| User name | User name, email or phone number | `UserName` | No | `autocomplete="username"`, `type="email"`, a label such as "Username", "Usuário", "Nama pengguna" or "שם משתמש", a phone box beside a code |
| Password | The password | `Password` | Yes | `type="password"` |
| One-time code | The TOTP key (6 to 10 digits, or a Steam Guard code) | `otp` | Yes | `autocomplete="one-time-code"`, a code label, split one-character boxes |
| PIN | A site's PIN or passcode | `PIN` | Always | A PIN label in fourteen languages; a masked numeric box of 4 to 8 digits |
| Identifier | A customer, client, account, contract or company number | `Customer number`, or the page's own label | No (can be) | Labels such as "Customer number", "Zugangsnummer", "お客さま番号", "מספר זהות", "Numéro client", "رقم العميل", "Mã khách hàng" |
| Memorable word | A memorable word asked whole | `Memorable word` | Always | "Memorable word", "Merkwort", "合言葉" |
| Answer | A security question's answer | Named by the question | Always | A security-question label, or a label ending in "?" (text above a user name, email or password box, such as "Have an account?", is not its question) |
| Date of birth | `YYYY-MM-DD` | `Date of birth` | By default | A DOB label or `autocomplete="bday"` on a date or text field, or a birth date split into day, month and year controls |
| Postcode | A postal code | `Postcode` | By default | `autocomplete="postal-code"`, a postcode label such as "CEP", "Kode pos" or "מיקוד", on a sign-in form only |
| Other | Anything else, named by the person | Its own name | If they choose | A box on a sign-in form whose label is exactly that name |

FSB formats a birth date to match the field’s hint, including a two-digit year in `DD/MM/YY`. Without a hint, it uses the page’s language. Answers fill only the same question, or one worded around the same words and clearly closest to it: "What was your first pet?" answers "What was your first pet's name?", never "What was your first school?". A field named only "Security question" never fills a question. Of several saved identifiers, one fills a box only when its name is like the box's label; otherwise the sheet asks.

Fields that other apps wrote get the role their name suggests: `PIN`, `Passcode`, `KPH: Customer number` (KeePassXC-Browser's prefix), `DOB`, `Postleitzahl`, `お客さま番号` and so on. Names KeePass and FSB use for other things are refused: `Title`, `UserName`, `Password`, `URL`, `Notes`, `otp`, `KP2A_URL*`, `TOTP *`, `TimeOtp-*`, `HmacOtp-*`, `KPEX_*`, `KPXC_*`, and card field names. A field can therefore never add a website to a login or turn it into a card.

## The catalogue

### A. Identifier first, then the secret

Page 1 asks for the user name or email; page 2 asks for a password, a code, a passkey or an app approval, or sends the browser to the organisation's own sign-in (home realm discovery).

| Example | Fields | FSB |
| --- | --- | --- |
| Google, Microsoft, Apple, Amazon, eBay | Email or phone, then password | Fills each page (`step: "identifier"`, then `"secret"`) |
| Microsoft Entra, Okta | Email, then the organisation's own sign-in | Fills the email; the organisation's page is another call |
| AWS IAM | Account ID or alias, then IAM user name and password, then MFA | Fills, with the account ID as an identifier |

Pages often keep a hidden password box on page 1 for password managers. FSB fills visible boxes only, so a password never goes into a hidden box.

### B. Remembered identifier: PIN or password only

The site shows who is signing in and asks only for the secret.

| Example | Fields | FSB |
| --- | --- | --- |
| Japan Post Bank (ゆうちょダイレクト) with the customer number saved | Password | Fills |
| Netflix profile PIN, Plex Home | 4-digit PIN, often in split boxes | Fills masked boxes; boxes that show the digits need the user (see risks) |
| Banking apps on the web (MPIN, mobilePIN, passcode) | A 4 to 6 digit PIN | Fills |

A login saved before PIN fields existed keeps its PIN in Password. A PIN box takes that password when the page asks for no password.

### C. Composite identifiers

| Example | Fields | FSB |
| --- | --- | --- |
| Paylocity | Company ID, user name, password | Fills |
| Paycom | User name, password, last 4 of SSN or a PIN | Fills (the last 4 as a PIN or another field) |
| PowerSchool | District code, user name, password | Fills |
| Salesforce, Slack, Zoom | A company domain or workspace URL | The domain is part of the website; the sign-in fills |
| UK HMRC Government Gateway | User ID, password, then an access code | Fills the first page; the access code comes by SMS or app |
| India income-tax e-filing | User ID, a "Secure Access Message" to confirm, password, then an OTP | Fills the user ID and password; the message and OTP need the user |
| Barclays (step 1) | Surname, membership number | Fills, with the surname as another field named "Surname" |

### D. Banking by region

| Region | Example | Fields | FSB |
| --- | --- | --- | --- |
| UK | Lloyds, Halifax | User ID, password, then 3 characters of memorable information from dropdowns | Fills the first page; picked characters need the user (not yet) |
| UK | NatWest, RBS | Customer number, selected PIN digits, selected password characters | Fills the customer number; picked digits and characters need the user |
| UK | Barclays | Surname and membership number, then passcode and 2 letters of a memorable word | Fills the first page and the passcode; picked letters need the user |
| UK | HSBC | Username, then a Secure Key code, or a memorable answer and 3 password characters | Fills the username and the memorable answer; picked characters and Secure Key need the user |
| UK | Nationwide | Customer number and date of birth, then a passnumber and SMS code | Fills the number, date of birth and passnumber |
| UK | Santander UK | Personal ID, security number | Fills |
| Germany | Sparkasse | Anmeldename or Legitimations-ID, online PIN, then pushTAN | Fills; pushTAN needs the user |
| Germany | comdirect, ING | Zugangsnummer, PIN | Fills |
| Germany | Deutsche Bank | Branch, account and sub-account numbers (now one Deutsche Bank ID), PIN | Fills |
| France | Société Générale, BNP Paribas | Client ID, 6-digit secret code | Fills the code when it is a box; on-screen keypads need the user |
| France | La Banque Postale | Identifier, then a password on an on-screen keypad | Fills the identifier; the keypad needs the user (not yet) |
| Netherlands | ABN AMRO, DigiD | Account and card number with an e.dentifier, or an app with a PIN and QR | Needs the user |
| Poland | Alior, others | Masked password: different characters each time | Needs the user (not yet) |
| Iberia, Chile | CGD, Unicaja | Contract number, access code, then coordinate-card cells | Fills the first page; coordinate cards are not yet supported (Chile retires them on 1 Aug 2026) |
| Switzerland | UBS, PostFinance, Raiffeisen | Contract or e-finance number, password, then an app, card reader or photoTAN | Fills the first page; the second factor needs the user |
| Nordics | BankID (SE, NO), MitID (DK) | QR in an app, or national ID then app approval | Needs the user |
| India | SBI | Username, password, CAPTCHA, optional on-screen keyboard | Fills the user name and password; the CAPTCHA needs the user |
| India | HDFC, Axis, ICICI | Customer ID, then password; OTP | Fills; the OTP comes by SMS |
| India | Aadhaar, DigiLocker | Aadhaar or mobile number, 6-digit PIN, OTP | Fills the number and PIN; the OTP comes by SMS |
| Brazil | Itaú, Bradesco | Branch and account number, then a password on a mouse-only keypad, some with two digits a key | Fills the numbers; the keypad needs the user |
| Japan | SMBC, MUFG, Mizuho | Branch and account number or a contract number, then a login PIN or password | Fills |
| South Korea | Most banks | ID and password, or a certificate with a PIN, behind keystroke-encryption software | Fills plain forms; certificates and protected keyboards need the user |
| China | ICBC, most sites | Card number or user name, password, CAPTCHA; or phone number and SMS code; or a QR code | Fills the phone number; SMS codes, CAPTCHAs and QR codes need the user |
| Australia | CommBank, ANZ, Westpac | Client number, CRN or customer ID, password, then app approval | Fills; the approval needs the user |
| Singapore, Indonesia | Singpass, DBS, OCBC, KlikBCA | ID and PIN or password, then a token or app | Fills the ID and PIN |

Japanese random-number tables (確認番号表) and Korean security cards (보안카드) are asked for transfers, not sign-in.

### E. PIN pads and passcodes

| Pattern | FSB |
| --- | --- |
| A normal PIN box | Fills |
| Split one-digit boxes, masked | Fills |
| Split one-digit boxes that show each digit | Needs the user: a single digit cannot be hidden from what tools read back |
| On-screen keypad, fixed or scrambled, or two digits a key | Needs the user (not yet); FSB names it `keypad` |

### F. Knowledge factors and account lookups

| Example | Fields | FSB |
| --- | --- | --- |
| Security questions | The answer to a question | Fills the same question; asks otherwise |
| Memorable word asked whole | The word | Fills |
| Utilities, councils | Account number and postcode | Fills |
| Healthcare portal sign-up | Activation code, last 4 of SSN, date of birth | Fills the last 4 (another field) and date of birth |
| Telecom | Phone number and an account PIN | Fills |
| Exam portals (JEE Main) | Application number, password, date of birth, a CAPTCHA | Fills all but the CAPTCHA |

### G. Card and membership numbers

| Example | Fields | FSB |
| --- | --- | --- |
| Miles & More | Service card number, PIN | Fills |
| Library cards (Libby and local libraries) | Card number, PIN | Fills |
| NatWest | Card number in place of the customer number | Fills (saved as the identifier) |

A card number used to sign in is an identifier here, never a payment card. A login field may not be named like a card field.

### H. One-time codes

| Kind | FSB |
| --- | --- |
| TOTP from a saved key (SHA-1, SHA-256, SHA-512, 6 to 10 digits) | Fills, in one box or split boxes |
| Steam Guard (5 characters) | Fills text boxes, never number boxes |
| SMS or email codes | Not saved; `unfilled: ["one-time-code"]`. The user or their inbox supplies it |
| Backup codes | Not yet; FSB names `backup_code` |
| Hardware tokens (RSA SecurID, Secure Key, PINsentry, chipTAN, e.dentifier) | Needs the user |

### I. Without a password

| Kind | FSB |
| --- | --- |
| Magic links and email codes | The user opens the email |
| Passkeys (WebAuthn) | Needs the user; the browser and the device sign |
| QR sign-in (WeChat, WhatsApp Web, Singpass, BankID) | Needs the user |
| App approval with number matching | Needs the user |
| Sign in with Google, Apple or Microsoft; SAML | The provider's page is another sign-in; FSB fills it if a login is saved for it |

### J. CAPTCHAs and anti-phishing images

| Kind | FSB |
| --- | --- |
| Text CAPTCHAs, reCAPTCHA, hCaptcha, Turnstile, GeeTest sliders | Needs the user; a CAPTCHA box is never taken for a code box |
| A picture or phrase the user chose (SiteKey, Secure Access Message) | The user checks it |

## How other password managers keep these

| Manager | How |
| --- | --- |
| Bitwarden | Login items with custom fields (text, hidden, boolean, linked); custom fields fill boxes whose id, name, aria-label or placeholder equals the field name |
| KeePass 2, KeePassXC | String fields with a protect flag; Auto-Type sequences with `{S:Name}`, `{PICKCHARS}` and `{TOTP}`; KeePassXC-Browser fills string fields named `KPH: *` |
| Dashlane | Email, user name, an alternate user name for a PIN or ID, password, 2FA token |
| Apple Passwords | User name, password, websites, passkeys, verification codes, notes; no general custom fields |
| Managers with typed sections | Text, password, date, one-time password, security question and "Sign in with" fields grouped in sections |

FSB follows KeePass: every field is a string field, roles sit beside them in custom data, and `KPH:` names from KeePassXC-Browser are read.

## Not yet supported

- **Characters picked by position** ("the 2nd, 5th and last character") into boxes or dropdowns, from a saved password, PIN or memorable word. The pattern KeePass 2 calls `{PICKCHARS}`. The bank keeps the whole secret; the vault would too.
- **On-screen keypads**, including scrambled ones and keys with two digits, by clicking keys by their label.
- **Backup codes** used once each, and **coordinate cards** stored as a grid.
- **Sign-in forms inside iframes and shadow DOM.** FSB fills the top frame only, and names the others `iframe_login` and `shadow_login`.
- **Autopilot's own sign-in** and the side panel's typed-login prompt still take a user name and password only. Chrome runs MCP-only until the autopilot returns ([decision 0029](../design-system/decisions/0029-chrome-mcp-only-until-autopilot-returns.md)).
- **The Safari port** carries the same vault and needs this change ported.

## Risks

- Some banks' terms forbid storing or automating sign-in details: CommBank says not to share the client number or password with third parties, and MUFG says not to keep passwords, contract numbers or random-number tables on a computer or in the cloud.
- Short secrets are hard to hide. A value under 3 characters is never hidden from what tools read back, and 3 to 5 characters (most PINs) only where it stands alone. FSB therefore never types a secret digit by digit into boxes that show it.
- A date of birth typed in day, month and year parts is hidden only as the whole date.

## Sources

- HTML and autofill: [WHATWG autocomplete](https://html.spec.whatwg.org/multipage/form-control-infrastructure.html), [web.dev sign-in forms](https://web.dev/articles/sign-in-form-best-practices), [web.dev SMS OTP](https://web.dev/articles/sms-otp-form), [Chromium form styles](https://www.chromium.org/developers/design-documents/form-styles-that-chromium-understands/), [web.dev passkey autofill](https://web.dev/articles/passkey-form-autofill)
- Identifier first: [Microsoft home realm discovery](https://learn.microsoft.com/en-us/entra/identity/enterprise-apps/home-realm-discovery-policy), [Okta routing rules](https://help.okta.com/en-us/content/topics/security/identity_provider_discovery.htm), [AWS IAM sign-in](https://docs.aws.amazon.com/signin/latest/userguide/introduction-to-iam-user-sign-in-tutorial.html), [Japan Post Bank](https://www.jp-bank.japanpost.jp/direct/pc/guide/dr_pc_gd_normalloginguide.html)
- Composite: [Salesforce My Domain](https://trailhead.salesforce.com/content/learn/modules/identity_login/identity_login_my_domain), [Slack](https://slack.com/help/articles/212681477), [PowerSchool](https://help.powerschool.com/t5/District-Code-and-Login/How-can-I-find-my-District-Code/ta-p/6092), [Paylocity](https://www.paylocity.com/contact/client-support/employee-support/), [Paycom](https://www.paycom.com/about/login-help/), [HMRC](https://www.gov.uk/log-in-register-hmrc-online-services), [India e-filing](https://www.incometax.gov.in/iec/foportal/help/how-to-log-in-e-filing-portal)
- UK: [Lloyds memorable information](https://www.lloydsbank.com/business/banking-online/how-to-log-on/memorable-information.html), [NatWest](https://www.natwest.com/business/frequently-asked-questions/banking-from-home/login-help/how-do-i-log-in-to-online-banking.html), [Barclays](https://barclays.co.uk/help/online-banking/login/how-to), [HSBC HK](https://hsbc.com.hk/ways-to-bank/internet/log-on), [Santander](https://www.santander.co.uk/personal/support/digital-banking/digital-banking-basics), [Nationwide](https://www.nationwide.co.uk/help/online-banking-help/log-in-to-the-internet-bank)
- Germany: [Berliner Sparkasse](https://www.berliner-sparkasse.de/de/home/service/anleitungen-und-hilfe/online-banking-zugangsdaten-vergessen.html), [Deutsche Bank ID](https://www.deutsche-bank.de/pk/service-und-kontakt/services/fragen-antworten/online-banking/was-gebe-ich-in-das-login-feld-deutsche-bank-id-ein-.html), [comdirect](https://www.comdirect.de/faq/Erstvergabe-Zugangsdaten), [ING](https://www.ing.de/hilfe/zugang/pins--login/)
- Rest of Europe: [ABN AMRO](https://www.abnamro.nl/nl/prive/service-en-contact/index-b/path-detail/Internet-Bankieren-en-app/Internet-Bankieren/Inloggen/Zo-log-je-in-met-de-e.dentifier.html), [DigiD](https://www.nederlandwereldwijd.nl/digid-buiten-nederland/inloggen-sms-controle), [Société Générale](https://particuliers.sg.fr/services-en-ligne/banque-a-distance), [La Banque Postale](https://www.labanquepostale.fr/professionnels-entrepreneurs/footer/aide-connexion.html), [Pekao](https://bezprawnik.pl/pekao-zmienia-logowanie-do-bankowosci-internetowej/), [CGD](https://www.cgd.pt/Particulares/Contas/Caixadirecta/Pages/Dispensa-do-cartao-matriz.aspx), [Unicaja](https://unicajabanco.es/es/legales/tarjeta-de-coordenadas), [Chile coordinate cards](https://www.redimin.cl/tarjetas-de-coordenadas-bancarias-revisa-hasta-cuando-siguen-vigentes-y-que-cambia-el-1-de-agosto-de-2026), [UBS](https://www.ubs.com/ch/en/help/e-banking/login.html), [PostFinance](https://www.postfinance.ch/en/private/paying-saving/e-banking-apps/e-finance.html), [BankID SE](https://criipto.com/blog/swedish-bankid-to-eliminate-phishing), [BankID NO](https://WWW.BANKID.NO/en/help-bankid-app), [MitID](https://www.criipto.com/blog/mitid-app-qr-code-app-switch)
- Asia and Latin America: [SBI virtual keyboard](https://retail.onlinesbi.sbi/npersonal/virtualkeyboard.html), [HDFC](https://v.hdfcbank.com/new-age-banking/nb-details-page.html), [Axis](https://www.axis.bank.in/bank-smart/internet-banking?disp=none), [UIDAI](https://uidai.gov.in/en/1297-english-uk/faqs/your-aadhaar/myaadhaar-portal/15960-how-to-login-myaadhaar-portal.html), [DigiLocker](https://accounts.digilocker.gov.in/signin/help), [Itaú](https://www.itau.com.br/atendimento-itau/para-voce/acessos/o-que-e-a-senha-de-acesso-itau), [Bradesco](https://banco.bradesco/como-usar/), [two digits a key (patent)](https://patents.google.com/patent/US20040257238A1/en), [SMBC](https://www.smbc.co.jp/kojin/direct/ib/help/help_login.html), [MUFG](https://www.bk.mufg.jp/faq/ivr/search/unable_to_login/index.html), [Mizuho](https://www.mizuhobank.co.jp/retail/help/direct/), [Korean banking security](https://palant.info/2023/02/20/south-koreas-banking-security-intermediate-conclusions/), [Citi Korea](https://www.citibank.co.kr/ComLognLogn0100.act), [ICBC](https://news.mydrivers.com/1/236/236792.htm), [CommBank](https://www.commbank.com.au/digital-banking/netbank/multi-factor-authentication.html), [ANZ](https://www.anz.com.au/support/customer-registration-number-password/), [Westpac](https://www.westpac.com.au/personal-banking/online-banking/support-faqs/getting-started/), [Singpass](https://ask.gov.sg/singpass/questions/clul368gc004l9ink1pm24e6b), [DBS](https://www.dbs.com.sg/personal/support/bank-ibanking-first-time-login.html), [OCBC](https://www.ocbc.com/personal-banking/Help-and-Support/OneToken.html), [KlikBCA](https://www.bca.co.id/en/individu/layanan/e-banking/klikbca)
- Other sign-ins: [Netflix profile PIN](https://help.netflix.com/en/node/114277), [Verizon account PIN](https://www.verizon.com/support/account-pin-faqs/), [Miles & More](https://www.miles-and-more.com/de/en/general-information/help-and-contact/help/access-data-service-card-account-numbers.html), [Libby](https://help.libbyapp.com/6130.htm), [Microsoft number matching](https://learn.microsoft.com/en-gb/entra/identity/authentication/how-to-mfa-number-match), [SiteKey](https://en.wikipedia.org/wiki/SiteKey)
- Password managers: [Bitwarden custom fields](https://bitwarden.com/help/custom-fields/), [Bitwarden autofill of custom fields](https://bitwarden.com/help/auto-fill-custom-fields/), [Bitwarden authenticator](https://bitwarden.com/help/integrated-authenticator/), [KeePass placeholders](https://keepass.info/help/base/placeholders.html), [KeePass Auto-Type](https://keepass.info/help/base/autotype.html), [KeePassXC reference](https://raw.githubusercontent.com/keepassxreboot/keepassxc/develop/docs/topics/Reference.adoc), [Dashlane](https://www.dashlane.com/blog/optimizing-dashlane-autofill), [Apple Passwords](https://support.apple.com/en-gb/120758)
