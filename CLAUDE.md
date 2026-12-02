# CLAUDE.md — ZATCA Invoicing SaaS

> مرجع العمل الأساسي لأي جلسة على المشروع. اقرأه كله قبل أي خطوة.
> المتطلبات الأصلية: [PROMPT.md](PROMPT.md). القرارات اللي هنا بتفصّلها وبتحكم التنفيذ.

---

## 0. القواعد الذهبية (ممنوع كسرها)

1. **ما تضيفش أي صفحة أو موديول أو حقل من عندك.** كل شاشة في النظام الجديد لازم يكون لها أصل في نظام
   الـ APEX المرجعي (مسجّل في `docs/PAGE_INVENTORY.md`)، أو تكون مطلوبة بالنص في `PROMPT.md`
   (زي شاشة الربط مع الهيئة). أي حاجة تانية = اقتراح يتكتب ويستنى موافقة المستخدم.
2. **ما نبدأش كود قبل اعتماد الخطة.** الترتيب: حصر صفحات النظام المرجعي ← خطة الشاشات والشكل
   (`docs/UI_PLAN.md`) ← **موافقة المستخدم صراحةً** ← تنفيذ. وأي تغيير بعد الاعتماد يتعرض الأول.
3. **نظام الـ APEX شغّال عليه موظفين حقيقيين = قراءة فقط.** ممنوع الضغط على حفظ، إرسال، حذف، اعتماد،
   أو إرسال للهيئة، أو تعديل أي بيانات أو إعدادات. ننسخ **منطق العمل والبيانات** بس، مش التصميم ولا
   هيكلة الصفحات. ما نكتبش بيانات عملاء حقيقية (أسماء، أرقام ضريبية، مبالغ) في ملفات المشروع —
   نستخدم أمثلة وهمية.
4. **صفحة واحدة لكل كيان في القائمة.** عنصر واحد في الـ Sidebar (مثلاً "فواتير المبيعات") يفتح جدول
   فيه كل السجلات + بحث وفلترة + طباعة + تنزيل PDF، وزر **"فاتورة مبيعات جديدة"** جوّه الشاشة.
   ممنوع رابط للفورم ورابط تاني للجدول في القائمة.
5. **مفيش إرسال يدوي للهيئة.** الاعتماد = الإرسال تلقائياً. الموظف بيشوف الحالة بس، ويتعامل مع
   المرفوض.
6. **الفاتورة بعد إصدارها لا تتعدل ولا تتمسح.** التصحيح يكون بإشعار دائن/مدين فقط.
7. **العزل بين الشركات مطلق.** أي استعلام بدون `tenant_id` = bug أمني.
8. **ما تقولش "خلصت" أو "شغّال" غير بعد ما تتأكد بنفسك** (تيست/تشغيل فعلي). ولو حاجة ما اتختبرتش قول كده.
9. **أي كلام بيوصل للمستخدم بالعربي** (عامية مصرية بسيطة): الردود، **وأسئلة الاختيارات، وقائمة المهام، والملخص
   وأزرار الخطوة الجاية**، وأي ملاحظة — مفيش أي حاجة بالإنجليزي. الكود والتعليقات والـ commits بالإنجليزي.

---

## 1. حالة المشروع الحالية

| المرحلة | الحالة |
|---|---|
| `PROMPT.md` (المتطلبات) | ✅ موجود |
| `CLAUDE.md` (الخطة والقواعد) | ✅ ده |
| M0 — حصر صفحات نظام APEX (`docs/PAGE_INVENTORY.md`) | ✅ 2026-12-01 (30 صفحة، قراءة فقط) |
| M0 — خطة الشاشات (`docs/UI_PLAN.md`) | ✅ اتعتمدت 2026-12-02 (لا Excel، رصيد العميل + طباعة سند القبض + ملخص الضريبة، الاعتماد بالصلاحية بس، الإشعارات على المقبولة بس، المرتجع = إشعار دائن بنوع "مرتجع" — الطريقة 2) |
| M0 — شكل الطباعة | ⏳ المستخدم هيبعت شكل الفاتورة المطلوب (صورة/PDF) |
| M1 — الأساس | 🔨 شغّال: monorepo + Docker + MariaDB/Prisma + عزل الشركات + auth/sessions + RBAC + API الشركات/الفروع/المستخدمين/الأدوار/الحساب البنكي (واحد للشركة)/نسب الضريبة (46 تيست API + 7 shared) + الواجهة (دخول، حسابي، القائمة، الإعدادات بـ 6 تبويبات + شعار الشركة، الشركات) + CI. **مفيش إيميلات**: كلمات المرور بيحطها المدير (2026-12-02). **المراجعة الأمنية لـ M1 اتعملت** (`SECURITY.md`، 2026-12-02، 90/100): H1/H2 (ما حدش يدّي أو ياخد أكتر من اللي عنده)، **2FA (TOTP) إجباري لمدير المنصة** (H3)، القفل على (الحساب + الجهاز) بدل الحساب كله (M1)، IP العميل لصفحات السيرفر (M2)، "لازم تغيّر كلمة المرور" بعد ما مدير المنصة يحددها (M3)، عمر أقصى للجلسة 7 أيام وحد لتغيير كلمة المرور (L2/L3) — 76 تيست API. **فاضل قبل الإطلاق:** بنود سيرفر الإنتاج بس (M8) |
| M2 — `packages/zatca` | ✅ 2026-12-02: `docs/ZATCA.md` (كل نقط "تحقق" اتأكدت من الوثائق الرسمية والـ Swagger والـ SDK)، الـ SDK 3.4.8 في Docker (`pnpm sdk:build`)، حسابات + UBL XML + hash (C14N) + توقيع XAdES + QR + CSR — 14 تيست + 11 تيست مقارنة بالـ SDK (الـ 6 أنواع بتعدّي كل فحوص الـ SDK والـ hash مطابق). الـ API client للهيئة في M3 |
| M3 — الربط مع الهيئة | 🔨 2026-12-02: `ZatcaClient` + `MockZatca` (نسخة وهمية من الهيئة للتيستات) في `packages/zatca`، جدول `EgsUnit` بتشفير envelope، `POST /company/branches/:id/zatca/onboard` (الخطوات بتكمل في الخلفية والصفحة بتتابع)، قسم "الربط مع هيئة الزكاة" في صفحة الفرع + حالة الربط وانتهاء الشهادة في جدول الفروع. **اتربط فعلياً على sandbox الهيئة** (`docs/ZATCA.md` §10). البيئة من `ZATCA_ENV`. **فاضل:** `simulation` بـ OTP حقيقي من شركة المستخدم |
| الهوية البصرية | ✅ `docs/DESIGN.md` — ألوان وخط بس، **مفيش اسم ولا لوجو للنظام** (قرار المستخدم 2026-12-02) |

> حدّث الجدول ده في آخر كل مرحلة.

ملاحظات البيئة (جهاز المستخدم، Windows 11): Node 24، pnpm 11، Python 3.12، Docker 29، Git موجودين.
**Java مش متسطب** — الـ ZATCA SDK شغّال جوه Docker image (`zatca-sdk:3.4.8`، Java 11)، والـ SDK نفسه
مش في git: طريقة تنزيله في `docker/zatca-sdk/README.md`.

---

## 2. الـ Tech Stack (المعتمد مبدئياً)

| الطبقة | الاختيار | ليه |
|---|---|---|
| اللغة | **TypeScript** (strict) في كل حتة | نوع واحد من الواجهة للخلفية، أقل أخطاء |
| Monorepo | **pnpm workspaces + Turborepo** | `apps/*` و `packages/*` |
| Frontend | **Next.js (App Router) + React** | SSR، Server Components، routing نظيف |
| UI | **Tailwind CSS + shadcn/ui (Radix)** + TanStack Table + React Hook Form + Zod | مكونات accessible قابلة للتخصيص، مش template جاهز |
| اللغات (i18n) | **next-intl** — عربي (RTL) أساسي + إنجليزي | الفاتورة نفسها ثنائية اللغة |
| Backend API | **NestJS (Fastify adapter)** في `apps/api` | Modules/Guards/DI مناسبة لـ multi-tenant و ZATCA |
| Database | **MariaDB** (متوافقة مع MySQL، InnoDB) — **نفس داتابيز مشاريع العقارات** (`real-estate-management` و `saudi-real-estate`) | قرار المستخدم: نفس اللغة اللي اشتغلنا بيها قبل كده |
| ORM | **Prisma 7** + `@prisma/adapter-mariadb` + `prisma.config.ts` (نفس إعداد `real-estate-management`) | migrations بـ `prisma migrate` |
| Queue | **Redis + BullMQ** (worker منفصل `apps/worker`) | Reporting للمبسطة، retries، تجديد الشهادات، PDF |
| Money | **decimal.js** + أعمدة Prisma `Decimal` (`@db.Decimal(18,2)` للمبالغ، `(18,6)` للكمية وسعر الوحدة) | ممنوع `number`/float في أي حساب فلوس |
| ZATCA core | باكدج داخلي `packages/zatca` (TS) | XML UBL 2.1، C14N، hash، توقيع ECDSA secp256k1، QR TLV، CSR |
| Crypto | `node:crypto` (المفاتيح والتوقيع) + DER encoder صغير خاص بينا للـ CSR + `xml-crypto` (الـ C14N بس) + `@xmldom/xmldom` | اتثبت في M2 بعد مطابقة الـ SDK |
| التحقق المحلي | **ZATCA E-Invoicing SDK (Java)** داخل Docker | الحَكَم النهائي على صحة XML/التوقيع/QR |
| PDF | **Playwright (Chromium) HTML → PDF** | أفضل دعم للعربي والـ RTL والخطوط |
| Auth | جلسات آمنة (cookie httpOnly) + **Argon2id** + 2FA اختياري للأدمن | يتحدد التنفيذ في M1 |
| Testing | **Vitest** (unit) + **Playwright** (e2e) + Testcontainers (Postgres حقيقي) | |
| Local infra | **Docker Compose**: mariadb, redis, zatca-sdk | MariaDB في التطوير كمان، **مش SQLite** — محتاجين row locks (`FOR UPDATE`) و `Decimal` حقيقيين لسلسلة ICV/PIH |

### الهيكل المقترح
```
zatca-invoicing-saas/
├─ apps/
│  ├─ web/        # Next.js — الواجهة
│  ├─ api/        # NestJS — REST API
│  └─ worker/     # BullMQ workers (reporting, renewal, pdf)
├─ packages/
│  ├─ zatca/      # منطق الهيئة pure (بدون DB) + golden tests
│  ├─ db/         # Prisma schema + migrations + tenant-scoped client
│  ├─ shared/     # Zod schemas, types, money utils
│  └─ ui/         # design system مشترك
├─ docker/        # compose + zatca-sdk image
├─ docs/          # PAGE_INVENTORY.md, UI_PLAN.md, ZATCA.md, ADRs
├─ PROMPT.md
└─ CLAUDE.md
```

---

## 3. الـ Multi-Tenancy

- تطبيق واحد + داتابيز واحدة. كل جدول بيانات فيه `tenantId` إجباري، وأي index بيبدأ بـ `tenantId`.
  الجداول اللي تبع فرع (فواتير، سداد...) فيها كمان `branchId`.
- MariaDB مفيهاش Row-Level Security، فالعزل **في الكود** بنفس نمط `real-estate-management`
  (`src/server/tenant`): الـ Prisma client الخام **ممنوع** يتستخدم من أي موديول؛ كل الاستعلامات بتعدي
  على client متغلّف (Prisma client extension) بيحقن `tenantId` من الـ session في كل
  `where`/`create`، ويرفض أي query مالهاش tenant.
- `$queryRaw` ممنوع إلا في أماكن محددة (زي قفل ICV) ولازم فيه `tenantId` صريح + تيست.
- Guard في NestJS بيرفض أي request مالوش tenant.
- يوزر الداتابيز بتاع التطبيق صلاحياته على الداتا بس (مش DDL)؛ الـ migrations بيوزر منفصل.
- **تيست إجباري لكل endpoint**: يوزر من شركة A يطلب ID تبع شركة B → `404` (مش 403، عشان ما نسرّبش
  وجوده).
- التسجيل ذاتي: شركة جديدة تسجّل ← تعمل الأدمن ← تضيف فروعها (EGS units) ← تربط كل فرع بالهيئة.
- **الأدوار (قرار المستخدم 2026-12-01):**
  - **مدير النظام (منصّتنا)**: هو اللي بينشئ الشركة وحساب **مدير الشركة**، ويدير الاشتراك. مايشوفش
    فواتير الشركات.
  - **مدير الشركة**: كل الصلاحيات جوه شركته. بيكمّل بيانات الشركة، ويعمل الفروع، ويربطها بالهيئة،
    وينشئ المستخدمين ويحدد صلاحية كل واحد.
  - **أدوار جاهزة** يقدر يعدّلها أو يعمل غيرها: موظف إدخال (ينشئ الفواتير)، مراجع/محاسب (**يعتمد**
    = يبعت للهيئة)، محصّل (سندات القبض)، مشاهد (تقارير بس). الصلاحيات checkboxes (القائمة في
    `docs/UI_PLAN.md`)، وكمان **الفروع المسموح بيها** لكل مستخدم.
- **الفروع المتعددة معتمدة**: كل الفروع بنفس الرقم الضريبي بتاع الشركة، وكل فرع = وحدة EGS بشهادة
  وسلسلة ICV/PIH لوحده. (المجموعات الضريبية: كل عضو برقم TIN من 10 أرقام في الشهادة.)
- **نسبة الضريبة في الإعدادات، مش في الكود**: جدول نسب بـ "سارية من تاريخ"، والفاتورة بتاخد النسبة
  حسب **تاريخ التوريد**، وبتتحفظ على السطر نفسه، فتغيير النسبة ما يأثرش على فواتير قديمة.

---

## 4. الربط مع ZATCA (المرحلة الثانية)

> **المرجع الفني المتأكد منه: `docs/ZATCA.md`** (اتراجع 2026-12-02 على الوثائق الرسمية والـ Swagger
> والـ SDK 3.4.8). لو فيه تعارض بين هنا وهناك، `docs/ZATCA.md` هو الصح. الهيئة بتحدّث المواصفات.

### البيئات (إعداد لكل شركة/وحدة، مش في الكود)
| `ZATCA_ENV` | الاستخدام | Base URL |
|---|---|---|
| `local_sdk` | تطوير على الجهاز، توليد وتحقق بالـ SDK بدون أي اتصال | — |
| `sandbox` | Developer Portal للاختبار بدون شركة حقيقية | `https://gw-fatoora.zatca.gov.sa/e-invoicing/developer-portal` |
| `simulation` | محاكاة بـ OTP من بوابة فاتورة (محاكاة) | `https://gw-fatoora.zatca.gov.sa/e-invoicing/simulation` |
| `production` | الشركات الحقيقية | `https://gw-fatoora.zatca.gov.sa/e-invoicing/core` |

قالب الشهادة في الـ CSR بيختلف حسب البيئة (`TSTZATCA-Code-Signing` / `PREZATCA-Code-Signing` /
`ZATCA-Code-Signing`) — ✅ اتأكد من الـ SDK.

### Onboarding لكل وحدة (EGS) — شاشة "ربط مع هيئة الزكاة"
1. توليد key pair **ECDSA secp256k1**، تشفير الـ private key وحفظه.
2. توليد CSR: `CN`، `serialNumber = 1-<Vendor>|2-<Version>|3-<UUID>`، `organizationIdentifier` (الرقم
   الضريبي 15 رقم يبدأ وينتهي بـ 3)، `OU` (اسم الفرع، أو TIN 10 أرقام في المجموعات الضريبية)،
   `O`، `C=SA`، `title` (invoiceType: `1100`/`1000`/`0100`)، `registeredAddress`، `businessCategory`.
3. `POST /compliance` (CSR + OTP header) ← Compliance CSID + secret + requestID.
4. توليد وتوقيع وإرسال مستندات التوافق تلقائياً لـ `POST /compliance/invoices`
   (6 لو `1100`، 3 لو نوع واحد: فاتورة + دائن + مدين).
5. `POST /production/csids` ← Production CSID + secret، تشفيرهم، الحالة = "تم الربط بنجاح".
6. أي خطوة تفشل: الحالة تفضل واضحة ورسالة الهيئة تتعرض مترجمة، والمستخدم يعيد من نفس الخطوة.
   OTP صالح ساعة واحدة ويُستخدم مرة — **ما يتحفظش أبداً**.

### حالة كل وحدة `zatca_egs_units`
`tenant_id, branch_id, env, status, private_key_enc, key_version, compliance_csid_enc,
production_csid_enc, secret_enc, cert_expires_at, icv (bigint يبدأ 1), pih, invoice_type_flags`.
- أول `PIH` = base64 لنص الـ hex بتاع SHA-256("0") — ✅ من `pih.txt` في الـ SDK (`INITIAL_PIH`).
- **تسلسل ICV/PIH بقفل**: إصدار أي مستند = transaction فيها `SELECT ... FOR UPDATE` على صف الوحدة،
  زيادة ICV، بناء XML، hash، توقيع، حفظ الـ hash كـ PIH جديد — كله ذرّي. ممنوع تفرّع السلسلة.
- المستند المرفوض **بيفضل في السلسلة** (الـ ICV اتستهلك وبصمته PIH اللي بعده)، والتصحيح = مستند جديد
  بـ UUID و ICV جداد. (الرأي الغالب؛ يتأكد عملياً على `simulation` في M3 — `docs/ZATCA.md` §8.)

### الإصدار والإرسال التلقائي
- **ضريبية B2B (Standard, `0100000`)**: عند الاعتماد ← توقيع ← `POST /invoices/clearance/single`
  **متزامن**. الفاتورة ما تبقاش "معتمدة" ولا تتطبع غير بعد قبول الهيئة، ونحفظ الـ XML اللي رجع مختوم
  من الهيئة هو اللي يتسلّم للعميل. لو الـ clearance متوقف من الهيئة (header) نتعامل حسب المواصفات.
- **مبسطة B2C (Simplified, `0200000`)**: توقيع محلي فوري + QR (TLV بـ 9 tags) ← تتطبع فوراً ←
  Job في الـ queue لـ `POST /invoices/reporting/single` خلال 24 ساعة، retries بـ exponential backoff.
- **Outbox pattern**: حفظ المستند + job الإرسال في نفس transaction، عشان ما يضيعش مستند لو السيرفر وقع.
- أنواع المستندات: `388` فاتورة، `381` إشعار دائن، `383` إشعار مدين. الإشعارات لازم تشير للفاتورة
  الأصلية + سبب، و**بتتعمل بس على فاتورة مقبولة من الهيئة**. الفاتورة اللي لسه قيد المراجعة بتتعدل
  أو تتحذف مباشرة (عكس APEX اللي كان بيسمح بـ "مرتجع" على فاتورة ما اتعتمدتش).
- الحالات: `draft → issued → (cleared | reported | reported_with_warnings | rejected)`.
  المرفوض يظهر في فلتر "مرفوضة" بنفس جدول الفواتير مع رسالة الهيئة — مفيش شاشة منفصلة.
- الـ Headers: `Accept-Version: V2`، Basic auth = `base64(binarySecurityToken:secret)` — ✅ من الـ Swagger.
  لو الـ clearance متوقف الهيئة بترد `303` ← نبعت لـ reporting. التفاصيل والردود في `docs/ZATCA.md` §2.

### تجديد الشهادات
- Job يومي يراقب `cert_expires_at`، تنبيه للشركة قبلها بـ 30 يوم.
- `PATCH /production/csids` للتجديد **محتاج OTP جديد** + CSR جديد (✅ من الـ Swagger)، عكس افتراض
  `PROMPT.md`. يعني مفيش تجديد صامت: شاشة تجديد بخطوة واحدة (إدخال OTP).

### نقل بيانات الشركات من أنظمة APEX القديمة (مقترح — مستني اعتماد المستخدم)
السبب: كل شركة حالياً عندها نسخة APEX لوحدها مربوطة بالهيئة؛ الهدف نجمعهم كلهم على النظام ده.
- **الفواتير القديمة اللي اتبعتت للهيئة خلاص = أرشيف بس، ما تتبعتش تاني أبداً.** تتنقل بحالة
  `imported` (للقراءة والطباعة وكشوف الحساب والتقارير)، وبالـ XML/QR/الـ hash الأصليين لو موجودين في
  داتابيز APEX، ومن غير ما تلمس ICV/PIH بتوع النظام الجديد.
- النظام الجديد = **وحدة EGS جديدة** لكل فرع (شهادة ومفتاح جداد بـ OTP جديد)، فسلسلة ICV تبدأ من 1
  و PIH من القيمة الابتدائية. **رقم الفاتورة اللي بيشوفه العميل** ممكن يكمل من آخر رقم في APEX
  (ده منفصل عن ICV).
- **يوم التحويل (cutover) لكل شركة**: نوقف الإصدار في APEX ← نتأكد إن مفيش فواتير مبسطة لسه ما
  اتبلّغتش أو فواتير معلّقة/مرفوضة في APEX (تخلص هناك الأول) ← ننقل الداتا ← نربط الوحدة الجديدة ←
  نبدأ الإصدار من النظام الجديد.
- الإشعار الدائن/المدين على فاتورة قديمة يتعمل عادي من النظام الجديد ويشير لرقمها الأصلي.
- مصدر الداتا: export من داتابيز Oracle بتاعة كل نسخة APEX (أو صلاحية قراءة) — يتحدد في M0.
- أداة النقل سكريبت/Job في الـ backend مش صفحة في القائمة، وتتجرب الأول على نسخة تجريبية.

### الحسابات
- كل المبالغ `Decimal` + decimal.js، التقريب half-up. ضريبة السطر بتتقرّب على السطر، لكن **ضريبة كل
  فئة على مستوى المستند = تقريب (المبلغ الخاضع × النسبة)، مش مجموع ضرايب السطور** (✅ XML Standard
  §10 + BR-CO-17). الحسبة كلها في `computeTotals` في `packages/zatca`، والواجهة ما تحسبش لوحدها.
- golden tests: نفس المدخلات = نفس XML و hash بالظبط، ومقارنة مع نتيجة الـ SDK.

---

## 5. الواجهة والشاشات (UI/UX)

### خريطة الشاشات — **لسه ما اتعملتش عن قصد**
القائمة النهائية تتبني من `docs/PAGE_INVENTORY.md` بعد مراجعة نظام APEX، وتتعرض في
`docs/UI_PLAN.md` للاعتماد. الموديولات المذكورة في `PROMPT.md` (مرشّحة — تتأكد من النظام المرجعي):
العملاء، المشاريع، أوامر الشراء، فواتير المبيعات، إشعارات الدائن/المدين، عمليات السداد، التقارير،
+ إعدادات الشركة/الفروع/المستخدمين + شاشة الربط مع الهيئة (مطلوبة بالنص).

### شكل `PAGE_INVENTORY.md` (لكل صفحة في APEX)
| رقم/اسم الصفحة في APEX | بتعمل إيه | الكيان | الحقول | الأزرار/العمليات | مكررة مع؟ | القرار (تتدمج في / تتشال / تفضل) |

### نمط ثابت لكل كيان (List-first)
- **صفحة القائمة**: عنوان + زر "جديد" + بحث + فلاتر (حالة، تاريخ، عميل) + جدول بـ pagination
  server-side + أكشنز لكل سطر (عرض، طباعة، PDF، إشعار دائن/مدين حسب الحالة). **مفيش تصدير Excel.**
- **صفحة الإنشاء/التعديل**: `/<entity>/new` و `/<entity>/[id]/edit` — مش في القائمة الجانبية.
- **صفحة التفاصيل**: `/<entity>/[id]` — البيانات + الحالة مع الهيئة + سجل الأحداث + المستندات المرتبطة.
- الحالات الفاضية والتحميل والأخطاء متصممة، مش متسابة.

### مبادئ التصميم
- عربي RTL أولاً (logical CSS properties: `ms-`/`me-` مش `ml-`/`mr-`)، تبديل لغة فوري، أرقام وتواريخ
  وعملة بـ `Intl` (ريال سعودي، ميلادي مع هجري اختياري لو موجود في المرجعي).
- خط عربي واضح للأرقام والجداول (مثلاً IBM Plex Sans Arabic) — يتحدد في `UI_PLAN.md`.
- كثافة بيانات مريحة لموظفين بيشتغلوا طول اليوم: keyboard-friendly، اختصارات لإضافة سطر فاتورة.
- Accessibility: تباين، focus ظاهر، labels، لوحة مفاتيح كاملة.
- الحركة قليلة ومقصودة (feedback فقط)، مع احترام `prefers-reduced-motion`.
- تصميم أصلي — **ممنوع نسخ UI/UX نظام APEX**.

---

## 6. الحماية (Security baseline)

- **الأسرار**: private keys و CSIDs و secrets متشفرة **AES-256-GCM** (envelope: DEK لكل وحدة متشفر بـ
  KEK من env/KMS، مع `key_version` للتدوير). ممنوع تظهر في logs أو errors أو API responses أو
  الـ frontend نهائياً. الـ OTP ما يتحفظش.
- `.env` عمره ما يدخل git. `.env.example` بقيم وهمية فقط.
- Validation بـ **Zod** على كل input في الـ API (مش في الواجهة بس).
- **مفيش إيميلات خالص** (قرار المستخدم 2026-12-02): مدير المنصة يحط كلمة مرور مدير الشركة، ومدير الشركة
  يحط كلمات مرور المستخدمين، وكل واحد يغيّر بتاعته من "حسابي" (بالتحقق من كلمة المرور الحالية).
  تعيين كلمة مرور لحد تاني = خروجه من كل الأجهزة + audit log. الإيميل مجرد بيانات تواصل اختيارية.
- Auth: Argon2id، session cookies `httpOnly; Secure; SameSite=Lax`، تدوير الـ session بعد login،
  rate limiting على login/OTP/إرسال الهيئة، قفل بعد محاولات فاشلة.
- CSRF protection، Security headers + CSP صارمة، CORS مقفول على الدومين.
- RBAC: تحقق من الصلاحية في الـ API لكل action، مش إخفاء أزرار بس.
- **Audit log** append-only: مين عمل إيه وإمتى (إصدار، إلغاء، ربط هيئة، تغيير صلاحيات).
- الفواتير المصدرة immutable على مستوى الداتابيز (trigger يمنع UPDATE/DELETE على الحقول المالية).
- الأرشفة: حفظ XML الموقع/المختوم + PDF، **ومفيش حذف تلقائي أبداً** (الحد الأدنى النظامي 6 سنين، وأكتر
  للأصول والعقارات — `docs/ZATCA.md` §9)، وbackups
  مشفرة مع تجربة restore.
- Dependencies: lockfile، `pnpm audit` في CI، تحديثات مراجعة.
- Logs منظمة (pino) مع request id و tenant id، من غير PII حساسة.

---

## 7. المهارات (Skills) والأدوات — إمتى نستخدم إيه

| المهارة | إمتى |
|---|---|
| `anthropic-skills:chrome-browser` (Claude in Chrome) | **M0**: تصفح نظام APEX في Chrome المستخدم — قراءة فقط (القاعدة 3) |
| `frontend-design:frontend-design` | قبل تصميم الـ design system وأي شاشة جديدة (اتجاه بصري أصلي) |
| `web-design-guidelines` | مراجعة كل شاشة بعد بنائها (accessibility/UX) |
| `vercel-react-best-practices` | أثناء كتابة/مراجعة كود React/Next.js |
| `vercel-composition-patterns` | تصميم مكونات مشتركة (DataTable، Form، EntityPage) |
| `apple-design` / `animate` | الحركة والتفاعلات الدقيقة — باعتدال |
| `dataviz` | لوحة التحكم والتقارير والرسوم البيانية |
| `webapp-testing` | Playwright e2e والتأكد من الشاشات فعلياً |
| `security-review` | على الـ diff قبل كل commit مهم |
| `security-audit` | آخر كل milestone وقبل أي نشر ← `SECURITY.md` |
| `claude-security:claude-security` | scan شامل للكود قبل simulation/production |
| `code-review` / `simplify` | مراجعة الجودة والأخطاء بعد كل جزء |
| `pdf` | لو احتجنا معالجة PDF (PDF/A-3 مع XML مضمّن — اختياري) |
| `claude-md-management:revise-claude-md` | تحديث الملف ده بالدروس المستفادة |

---

## 8. خطة التنفيذ (Milestones)

كل milestone بيخلص بـ: تيستات خضرا + مراجعة أمنية للجزء ده + تحديث جدول الحالة (القسم 1) + عرض على
المستخدم.

- **M0 — الاكتشاف والاعتماد (بدون كود)**
  1. تصفح نظام APEX صفحة صفحة (قراءة فقط) ← `docs/PAGE_INVENTORY.md`.
  2. استخلاص الكيانات والعلاقات والحقول والقواعد ← `docs/DOMAIN_MODEL.md`.
  3. خريطة الشاشات الجديدة + القائمة الجانبية + wireframe لكل شاشة ← `docs/UI_PLAN.md`.
  4. **اعتماد المستخدم.** ⛔ بوابة إلزامية.
- **M1 — الأساس**: git init، monorepo، Docker Compose، MariaDB + Prisma + tenant-scoped client، auth، tenants/branches/users،
  RBAC، i18n RTL، design system، App Shell + Sidebar المعتمدة، CI (lint, typecheck, test).
- **M2 — `packages/zatca`**: UBL XML، C14N، hash، توقيع، QR، CSR + Docker image للـ SDK + golden tests
  + `docs/ZATCA.md` بعد التحقق من كل نقاط "(تحقق)".
- **M3 — شاشة الربط مع الهيئة**: onboarding كامل على `sandbox` ثم `simulation`.
- **M4 — البيانات الأساسية**: الكيانات المعتمدة من M0 (عملاء، مشاريع، أوامر شراء... حسب الحصر).
- **M5 — الفواتير والإشعارات**: إنشاء، اعتماد، clearance/reporting تلقائي، outbox + worker، PDF
  ثنائي اللغة + QR، المرفوضات.
- **M6 — السداد والتقارير ولوحة التحكم**: حسب المعتمد من M0 فقط.
- **M7 — التشغيل**: تجديد الشهادات، المراقبة والتنبيهات، audit log viewer، backups،
  `security-audit` كامل + `claude-security`.
- **M7.5 — نقل الشركات من APEX** (لو اتعتمد): سكريبت النقل + تجربة على نسخة + cutover شركة شركة.
- **M8 — النشر**: سيرفر staging على `simulation` ← تجربة شركة حقيقية ← `production`.

---

## 9. أوامر التطوير
```
pnpm infra:up                      # MariaDB (3307) + Redis (6380)
pnpm db:deploy                     # migrations (غير مدمّرة). db:migrate لإنشاء migration جديدة
pnpm db:seed                       # مدير المنصة (admin) بكلمة المرور اللي في PLATFORM_ADMIN_PASSWORD في .env
pnpm --filter @zatca/api dev       # API على 127.0.0.1:4000 (tsc-watch)
pnpm --filter @zatca/web dev       # الواجهة على localhost:3000 (/api بيتحوّل للـ API)
pnpm lint | pnpm typecheck | pnpm test   # التيستات على zatca_test حقيقية
pnpm sdk:build                     # ZATCA SDK image (بعد تنزيل الـ SDK — docker/zatca-sdk/README.md)
```
- تيستات `packages/zatca` اللي بتقارن بالـ SDK بتتعمل skip لو الـ image مش موجودة (زي الـ CI). أي تغيير في
  الـ XML أو التوقيع لازم يعدّي `sdk.test.ts` على الجهاز قبل الـ commit. الـ SDK بيقارن اسم الجهة والرقم
  التسلسلي بشهادته التجريبية، فالتيستات بتوقّع بيها (`sdkTestCredentials`).
- `.claude/launch.json` فيه `api` و `web` لتشغيلهم من الـ preview.
- المشروع جوه OneDrive: ما تستخدمش `node --watch` على `dist` (OneDrive بيلمس الملفات فيعيد التشغيل كل
  شوية) — عشان كده الـ API بيستخدم `tsc-watch --onSuccess`.
- استخدم `127.0.0.1` مش `localhost` في الـ URLs الداخلية (Node بيجرب `::1` الأول و Docker على IPv4).
- بعد إضافة ملف جديد بيتقري من layout (زي `settings-tabs.ts`) سيرفر الواجهة ممكن يفضل شايف النسخة القديمة —
  أعد تشغيل `web` من الـ preview.
- `next-intl`: مفاتيح الرسائل ما ينفعش يكون فيها `.` — الأخطاء والصلاحيات متخزنة nested
  (`errors.auth.invalid`, `permissions.documents.view`).

## 10. Definition of Done لأي مهمة
- [ ] مطابقة لـ `UI_PLAN.md` المعتمد — مفيش صفحة/حقل زيادة.
- [ ] Typecheck + lint + tests نضاف.
- [ ] تيست عزل tenants للـ endpoints الجديدة.
- [ ] أي مستند ZATCA اتعمل بيعدي على الـ SDK validation.
- [ ] مفيش أسرار في logs/responses/git.
- [ ] عربي RTL + إنجليزي شغالين.
- [ ] اتجرّبت فعلياً في المتصفح (`webapp-testing`) لو فيها واجهة.
