# ZATCA — المرحلة الثانية (الربط والتوقيع)

> المرجع الفني للتعامل مع هيئة الزكاة والضريبة والجمارك. كل بند هنا اتأكد منه من مصدر رسمي أو من
> الـ SDK نفسه (2026-12-02). المصدر مكتوب جنب كل بند. لو الهيئة حدّثت حاجة، نحدّث الملف ده الأول.

## المصادر

| المصدر | النسخة | فين |
|---|---|---|
| ZATCA E-Invoicing SDK (Java) | `238-R3.4.8` | <https://sandbox.zatca.gov.sa/downloadSDK> — شغّال في Docker (`docker/zatca-sdk/README.md`) |
| Security Features Implementation Standards | 1.2 (20230519) | zatca.gov.sa → E-Invoicing → Systems Developers |
| XML Implementation Standard | 1.2 (20230519) | نفس المكان |
| ملفات Swagger للـ API | developer-portal | `gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal/users/api/v1/swagger/render?fileId=…` |
| قواعد التحقق (Schematron) | `20210819_ZATCA_E-invoice_Validation_Rules.xsl` | جوه الـ SDK |

الـ SDK هو الحَكَم: أي مستند بنطلعه لازم يعدّي `fatoora -validate` (XSD + EN16931 + KSA + QR + التوقيع + PIH)
في التيستات قبل ما يتبعت للهيئة.

---

## 1. البيئات و الـ Base URLs

| `ZATCA_ENV` | Base URL | قالب الشهادة في الـ CSR | علامة الـ SDK |
|---|---|---|---|
| `sandbox` | `https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal` | `TSTZATCA-Code-Signing` | `-nonprod` |
| `simulation` | `https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation` | `PREZATCA-Code-Signing` | `-sim` |
| `production` | `https://gw-fatoora.zatca.gov.sa/e-invoicing/core` | `ZATCA-Code-Signing` | (من غير) |

- الـ sandbox متأكد منه من الـ Swagger. `simulation` و `core` من دليل بوابة فاتورة ومصادر مطوّرين —
  **يتأكدوا عملياً في M3** قبل أول طلب حقيقي.
- قالب الشهادة: الـ extension بـ OID `1.3.6.1.4.1.311.20.2` (certificateTemplateName) — متأكد منه من
  CSRs اتعملت بالـ SDK بالأوضاع التلاتة.

## 2. الـ API (من الـ Swagger الرسمي)

كل الطلبات `Content-Type: application/json` وفيها **`Accept-Version: V2`** (أي قيمة تانية ← `406`).
`Accept-Language: ar|en` اختياري (الافتراضي إنجليزي) — هنبعت `ar` عشان الرسائل تتعرض للموظف بالعربي.

**الـ Authorization** = HTTP Basic: اسم المستخدم = `binarySecurityToken` زي ما رجع (هو نفسه base64
للشهادة)، وكلمة المرور = `secret`. يعني `Basic base64(binarySecurityToken + ":" + secret)`.

| الخطوة | Method + Path | Headers زيادة | Body | الرد |
|---|---|---|---|---|
| شهادة التوافق (CCSID) | `POST /compliance` | `OTP` (أرقام) | `{ "csr": base64(PEM) }` | `200 {requestID, dispositionMessage:"ISSUED", binarySecurityToken, secret}` |
| فحوص التوافق | `POST /compliance/invoices` | Basic بالـ CCSID | `{ invoiceHash, uuid, invoice: base64(xml) }` | `200` نجح / `400` فيه errors |
| شهادة الإنتاج (PCSID) | `POST /production/csids` | Basic بالـ CCSID | `{ "compliance_request_id": "<requestID>" }` | `200` زي الأول / `400 Missing-ComplianceSteps` |
| تجديد الشهادة | `PATCH /production/csids` | `OTP` + Basic بالـ PCSID الحالي | `{ "csr": … }` | `200` شهادة جديدة / `428 NOT_COMPLIANT` |
| اعتماد ضريبية (B2B) | `POST /invoices/clearance/single` | Basic بالـ PCSID + `Clearance-Status: 1` | `{ invoiceHash, uuid, invoice }` | انظر تحت |
| إبلاغ مبسطة (B2C) | `POST /invoices/reporting/single` | Basic بالـ PCSID + `Clearance-Status: 0` | `{ invoiceHash, uuid, invoice }` | انظر تحت |

**ردود الـ clearance:**
- `200` `clearanceStatus: "CLEARED"` + `clearedInvoice` (base64 للـ XML اللي الهيئة ختمته — **ده اللي
  نحفظه ونسلّمه للعميل**).
- `202` CLEARED مع warnings — مقبولة، نحفظ التحذيرات.
- `208` اتبعتت قبل كده (نفس الـ hash) — نعتبرها مقبولة ونحفظ `clearedInvoice`.
- `303` الـ clearance متوقف من الهيئة — نبعت نفس المستند لـ `/invoices/reporting/single`.
- `400` `NOT_CLEARED` + `errorMessages` — مرفوضة.
- `401` بيانات الدخول غلط، `500` خطأ عند الهيئة — نعيد المحاولة (مش رفض).

**ردود الـ reporting:**
- `200` `reportingStatus: "REPORTED"`، `202` REPORTED مع warnings (زي BR-KSA-98: اتأخرت عن 24 ساعة).
- `409` اتبلّغت قبل كده — نعتبرها REPORTED.
- `400` `NOT_REPORTED` + `errorMessages` — مرفوضة.

شكل الرسائل: `validationResults.{infoMessages, warningMessages, errorMessages}[] = {type, code, category,
message, status}` — نحفظ `code` و `message` كما هم ونعرضهم في تفاصيل الفاتورة.

## 3. الـ Onboarding (وحدة EGS واحدة للشركة — مفيش فروع، قرار المستخدم 2026-12-03)

1. توليد مفتاح **ECDSA secp256k1** (التوقيع `ecdsa-with-SHA256`)، وتشفيره AES-256-GCM وحفظه.
2. CSR (PKCS#10) — نفس اللي بيطلعه `fatoora -csr`:
   - Subject: `C=SA, OU=<موقع الوحدة: مدينة الشركة، أو TIN 10 أرقام في المجموعة الضريبية>, O=<اسم المنشأة>, CN=<اسم مميز للوحدة>`.
   - SAN (DirName): `SN=1-<الحل>|2-<النسخة>|3-<UUID الوحدة>`، `UID=<الرقم الضريبي 15 رقم>`،
     `title=<نوع الفواتير>`، `registeredAddress=<العنوان>`، `businessCategory=<النشاط>`.
   - `title`: `1100` (ضريبية + مبسطة)، `1000` ضريبية بس، `0100` مبسطة بس.
   - extension قالب الشهادة حسب البيئة (الجدول فوق).
3. `POST /compliance` بالـ OTP ← CCSID. **الـ OTP صالح مرة واحدة وما يتحفظش.**
4. فحوص التوافق تلقائياً: مستند لكل نوع مسموح للوحدة — `1100` = 6 (ضريبية: فاتورة/دائن/مدين +
   مبسطة: فاتورة/دائن/مدين)، نوع واحد = 3. كلها موقّعة بالـ CCSID وماشية في سلسلة ICV/PIH الخاصة بالتوافق.
5. `POST /production/csids` ← PCSID + secret، يتشفروا، والحالة "تم الربط".
6. أي خطوة تفشل: الحالة تفضل عند الخطوة دي، ورسالة الهيئة تتعرض، والموظف يكمل منها.

**التجديد (تأكد):** `PATCH /production/csids` محتاج **OTP جديد** + CSR جديد + الـ PCSID الحالي.
يعني مفيش تجديد صامت — Job يومي ينبّه قبل الانتهاء بـ 30 يوم، والتجديد شاشة فيها خانة OTP.
(الـ PROMPT كان مفترض العكس، والمواصفات الرسمية بتقول كده.)

## 4. المستند (UBL 2.1)

| الحقل | القيمة |
|---|---|
| `cbc:ProfileID` | `reporting:1.0` |
| `cbc:InvoiceTypeCode` | `388` فاتورة، `381` إشعار دائن، `383` إشعار مدين |
| `@name` | `0100000` ضريبية (B2B)، `0200000` مبسطة (B2C) |
| `cbc:UUID` | UUID جديد لكل مستند |
| `ICV` | `AdditionalDocumentReference[ID=ICV]/cbc:UUID` = العدّاد (رقم صحيح) |
| `PIH` | `AdditionalDocumentReference[ID=PIH]/…/EmbeddedDocumentBinaryObject` = hash المستند اللي قبله |
| الإشعارات | `cac:BillingReference/cac:InvoiceDocumentReference/cbc:ID` = رقم الفاتورة الأصلية، و `cac:PaymentMeans/cbc:InstructionNote` = السبب |

**أول PIH (متأكد من `Data/PIH/pih.txt` في الـ SDK):**
`NWZlY2ViNjZmZmM4NmYzOGQ5NTI3ODZjNmQ2OTZjNzljMmRiYzIzOWRkNGU5MWI0NjcyOWQ3M2EyN2ZiNTdlOQ==`
(= base64 لنص الـ hex بتاع SHA-256("0")).

## 5. الحسابات والتقريب (XML Standard §7–10 + BR-KSA-DEC)

- التقريب **half-up** (`123.4949 → 123.49`، `123.4951 → 123.50`) — `Decimal.ROUND_HALF_UP`.
- صافي السطر (BT-131) = `round2(سعر الوحدة ÷ الكمية الأساسية × الكمية) − خصم السطر + إضافة السطر` — كل جزء
  بيتقرّب لوحده لرقمين.
- ضريبة السطر (KSA-11) = `round2(صافي السطر × النسبة ÷ 100)`، وإجمالي السطر (KSA-12) = صافي + ضريبة السطر
  (BR-KSA-51).
- **ضريبة الفئة على مستوى المستند (BT-117) = `round2(المبلغ الخاضع للفئة × النسبة ÷ 100)` — مش مجموع ضرايب
  السطور بعد تقريبها** (§10 + BR-CO-17). ده تصحيح لكلام `CLAUDE.md` القديم ("تقريب على مستوى السطر").
  الفرق بين الاتنين بيبان كـ warning مش رفض، لكن إحنا هنطابق القاعدة.
- كل إجماليات المستند لرقمين. النسبة لحد رقمين عشريين (BR-KSA-DEC-02). الكمية والسعر بأرقام أكتر.
- الأرقام في الـ XML بأرقام لاتينية دايماً؛ الأرقام الهندية ممكن في الـ PDF بس.

## 6. البصمة والتوقيع (متأكد بالتجربة على الـ SDK نفسه)

1. **Invoice hash**: نشيل من المستند `ext:UBLExtensions` و `cac:Signature` و
   `cac:AdditionalDocumentReference[cbc:ID='QR']` (المسافات اللي حواليهم بتفضل)، canonicalization
   **C14N 1.1**، وبعدين SHA-256 ← **base64 للبايتات** (44 حرف). ده اللي بيتحط في `DigestValue` الأول
   وفي الـ QR وفي `invoiceHash` في الطلب، وهو الـ PIH للمستند اللي بعده.
2. **التوقيع**: ECDSA secp256k1 مع SHA-256 على **بايتات الـ hash** (مش على `SignedInfo`) — DER ثم base64.
3. **بصمة الشهادة** (`CertDigest`): `base64(hex(SHA-256(نص الشهادة base64 زي ما هو)))`.
4. **بصمة `SignedProperties`**: نص العنصر زي ما هو في المستند بنفس المسافات، بس `xmlns:xades` مكتوب
   على `xades:SignedProperties` و `xmlns:ds` مكتوب على كل عنصر `ds:` جوّاه (طريقة dom4j `asXML`)،
   ثم `base64(hex(SHA-256(…)))`.
5. `X509IssuerName` = اسم الجهة المُصدِرة بالترتيب العكسي مفصول بـ `", "` (مثال
   `CN=…-CA, DC=extgazt, DC=gov, DC=local`)، و `X509SerialNumber` = الرقم التسلسلي بالنظام العشري.
6. `SigningTime` = `yyyy-MM-ddTHH:mm:ss` من غير منطقة زمنية.

## 7. الـ QR (Security Standard §4 + عيّنة الـ SDK)

TLV: بايت للـ tag، بايت للطول، والقيمة؛ وبعدين base64 للكل.

| Tag | القيمة | الترميز |
|---|---|---|
| 1 | اسم البائع | UTF-8 |
| 2 | الرقم الضريبي | UTF-8 |
| 3 | `IssueDate` + `T` + `IssueTime` (مثال `2022-08-17T17:41:08`) | UTF-8 |
| 4 | الإجمالي شامل الضريبة | UTF-8 |
| 5 | إجمالي الضريبة | UTF-8 |
| 6 | الـ invoice hash (نص base64) | UTF-8 |
| 7 | التوقيع (نص base64) | UTF-8 |
| 8 | المفتاح العام (SPKI DER) | بايتات |
| 9 | توقيع الهيئة على الشهادة (DER) — **للمبسطة وإشعاراتها بس** | بايتات |

الضريبية بتاخد الـ QR بتاعها من الهيئة جوه `clearedInvoice`.

## 8. سلسلة ICV/PIH والمستندات المرفوضة

- إصدار أي مستند = transaction بقفل `SELECT … FOR UPDATE` على صف الوحدة: ICV+1، بناء، hash، توقيع،
  حفظ الـ hash كـ PIH جديد. السلسلة ما تتفرّعش أبداً.
- **المرفوض بيفضل في السلسلة**: الـ ICV بتاعه اتستهلك وبصمته هي PIH المستند اللي بعده. التصحيح =
  مستند **جديد** (UUID و ICV جداد)، مش إعادة إرسال نفس المستند بعد تعديله. (ده الرأي الغالب في
  مصادر المطوّرين ومتوافق مع الـ SDK اللي بيتحقق من الـ PIH بس؛ مش مكتوب صريح في المواصفات —
  يتأكد عملياً على `simulation` في M3.)
- أخطاء الشبكة/`500`/`401` مش رفض: المستند يفضل `issued` والـ job يعيد المحاولة بنفس الـ XML.
- المبسطة لازم تتبلّغ خلال 24 ساعة (BR-KSA-98 بيدّي warning لو اتأخرت).

## 9. الحفظ والأرشفة

- لائحة ضريبة القيمة المضافة (المادة 66): الحد الأدنى 6 سنين من نهاية الفترة الضريبية، وأكتر لسجلات
  الأصول والعقارات (مصادر بتقول 11 أو 15 سنة).
- **قرارنا:** المستندات المصدرة ما بتتمسحش تلقائياً أبداً (الـ XML الموقّع/المختوم + بيانات الـ PDF).
  أي سياسة حذف مستقبلاً تتعمل بعد مراجعة محاسب قانوني.

## 10. اللي اتأكد عملياً واللي لسه

**اتجرّب على `sandbox` (developer portal) — 2026-12-02:** فرع وهمي (رقم الهيئة التجريبي
399999999900003) اتربط بالكامل من الشاشة: CCSID ← الـ 6 مستندات توافق (ضريبية/مبسطة × فاتورة/دائن/مدين)
اتقبلت كلها ← PCSID. والاستكمال من خطوة الفحص من غير OTP جديد اشتغل. ملاحظات:
- بيئة المطورين **بتقبل أي OTP** (مش 123345 بس)، فرفض الـ OTP الغلط متجرّب بالنسخة الوهمية
  (`MockZatca`) بس، ويتجرّب على `simulation`.
- بتدّي **نفس الشهادة التجريبية** لكل الوحدات (تنتهي 2029-01-09)، فالرقم التسلسلي مش فريد هناك.

**لسه:**
- الربط على `simulation` بـ OTP حقيقي من بوابة فاتورة (محتاج شركة حقيقية من المستخدم).
- مسار `core` بالحرف (الإنتاج).
- سلوك المستند المرفوض في السلسلة على `simulation`.
- محتوى `clearedInvoice` (الـ QR والختم اللي الهيئة بتضيفه) — نحفظه زي ما هو (M5).
