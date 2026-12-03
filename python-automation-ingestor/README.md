# Python Automation Ingestor (LiveMCQ)

## Later sync — start from here

Progress is kept in `data/state.db`. Closing the terminal does **not** wipe it. The next run skips already-pushed exams.

**Do not start a second copy** if `python main.py sync-all --db` is already running.

**Command (Windows cmd):**

```bat
cd /d D:\products\farhan-mcq\backend\python-automation-ingestor
.venv\Scripts\activate
python main.py auth-check
python main.py sync-all --db
```

**Command (PowerShell):**

```powershell
cd D:\products\farhan-mcq\backend\python-automation-ingestor
.\.venv\Scripts\activate
python main.py auth-check
python main.py sync-all --db
```

`--db` writes to Postgres. Without `--db` it is a dry-run.

**Stopped 8 Nov 2026 (resume from here):** ~1 hour run, then closed. Subjects **32** (ফ্রি সাপ্তাহিক মডেল টেস্ট) and **44** (ডেইলি কুইজ) finished. **14** (১৪০ দিনে ৫২তম বিসিএস) was in progress. Next `sync-all --db` will skip 32/44 quickly, continue 14, then 16, 47, 34, …

| Store                                | Counts                                                                                     |
| ------------------------------------ | ------------------------------------------------------------------------------------------ |
| Postgres (`farhan-mcq-fresh_sync`) | 13 categories, 82 sub-categories, **1647** question sets, **114062** questions |
| Local state (`data/state.db`)      | 1648 exams, 1626 pushed, 27 subjects listed of 83 in catalog                               |

**While it runs:** `python _sync_status.py` (safe during sync). A subject is done when you see `seen=... skipped=... fetched=... pushed=...`. Full catalog ends with `TOTAL seen=...`.

**Cookies expired:** run `python main.py auth-check` first. If it fails, export Netscape cookies into `secrets/cookies.txt` and check again.

---

যে কন্টেন্ট আপনার নিজের, বা যেটা বের করার জন্য আপনার স্পষ্ট অনুমতি আছে—সেটা এক্সট্রাক্ট করার জন্য একটা Python স্ক্র্যাপ/সিঙ্ক সিস্টেম। এটা [grabs-mcq/grab.py](../../grabs-mcq/grab.py) এর UI-automation (এক এক করে প্রশ্ন ক্লিক করা) পদ্ধতির বদলে সরাসরি LiveMCQ-র নিজস্ব HTTP/JSON রিকোয়েস্ট ব্যবহার করে — ফলে একটা গোটা প্রশ্নসেট (সব প্রশ্ন + সঠিক উত্তর + ব্যাখ্যা সহ) **এক রিকোয়েস্টেই** চলে আসে।

## কীভাবে কাজ করে

LiveMCQ-র `app.livemcq.com` একটা Next.js (App Router) অ্যাপ। রিভার্স-ইঞ্জিনিয়ারিং করে এই রিকোয়েস্ট ফ্লো পাওয়া গেছে:

1. **লিস্ট**: `GET /api/proxy/archive-list-subject/{subjectId}?page=N`
   → `{"p": "<base64>"}` (প্রতিটা `/api/proxy/*` রেসপন্স base64-wrapped) → ডিকোড করলে পাওয়া যায় `{"subject_list": [...], "question_list": [...], "pagination": {...}}` — এখানে প্রতিটা এন্ট্রি একটা পরীক্ষা/প্রশ্নসেট (exam_id, slug, তারিখ, মার্ক, টপিক, ইত্যাদি)।
2. **পারমিশন + টোকেন**:
   `GET /api/proxy/has_permission/{examId}?param=central_archive` →
   `POST /api/archive-token {"examId": examId, "gated": true}` → `{"token": "..."}`
3. **প্রশ্ন + উত্তর + ব্যাখ্যা**: `GET /app/central-archive/{token}/question` (হেডার `RSC: 1`)
   → Next.js "flight" (RSC) পেলোড, যার ভেতরে একটা base64-এনকোডেড JSON ব্লব (`dataPayload`) থাকে — এতে সেই পরীক্ষার **সব** প্রশ্ন, অপশন, সঠিক উত্তর ও ব্যাখ্যা একসাথে থাকে।

এই পুরো ফ্লো [`livemcq/client.py`](livemcq/client.py) এবং [`livemcq/flight.py`](livemcq/flight.py)-এ ইমপ্লিমেন্ট করা আছে। সাইট তার ফ্রন্টএন্ড বিল্ড বদলালে এই এন্ডপয়েন্টগুলো বদলাতে পারে — তখন এই দুইটা ফাইল আপডেট করলেই হবে।

> **main-subject (চলমান/লাইভ রুটিন) এর লিস্টিং এন্ডপয়েন্ট এখনো কনফার্মড না** — `archive-subject` কনফার্মড ও টেস্টেড। `main-subject` এর জন্য ব্রাউজারের Network ট্যাব থেকে আসল এন্ডপয়েন্ট চেক করে `PROXY_LIST_TEMPLATES`-এ বসিয়ে দিন (`client.py`)। এটা না পেলেও পেজ-১ এর ডেটা RSC থেকে বের হয়ে আসবে।

## ১. ইনস্টল

Windows:

```bat
cd backend\python-automation-ingestor
py -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

`.env.example` কপি করে `.env` বানান (ঐচ্ছিক — ডিফল্ট ভ্যালুতেই চলবে)।

## ২. অথেন্টিকেশন (cookies.txt)

আপনার নিজের LiveMCQ সেশনের Netscape-ফরম্যাট কুকি এক্সপোর্ট এখানে রাখুন:

```text
secrets/cookies.txt
```

(একটা স্টার্টার ফাইল ইতিমধ্যে এখানে বসানো আছে — শুধু `livemcq.com` / `app.livemcq.com` ডোমেইনের কুকি, আপনার পুরো ব্রাউজার এক্সপোর্ট না। `sessionid` ~২ সপ্তাহ পর এবং `vm_jwt_srv` ~১ মাস পর এক্সপায়ার হবে — মেয়াদ শেষ হলে ব্রাউজার থেকে নতুন এক্সপোর্ট করে এই ফাইল বদলে দিন।)

যাচাই করুন:

```bat
python main.py auth-check
```

কুকির আসল ভ্যালু টার্মিনালে কখনো প্রিন্ট হয় না।

## ৩. ব্যবহার

কমান্ড, স্টেট, ও ৮ নভেম্বরের চেকপয়েন্ট ফাইলের **সবচেয়ে উপরে** আছে: [Later sync — start from here](#later-sync--start-from-here)।

একটা subject-এ কতগুলো পরীক্ষা আছে দেখুন (কিছু সেভ হবে না):

```bat
python main.py list --route archive-subject --subject-id 56
```

একটা পরীক্ষার সব প্রশ্ন টেনে `output/exam-<id>.json`-এ সেভ করুন:

```bat
python main.py fetch-one --exam-id 14868 --route archive-subject
```

একটা পুরো subject ক্রল করে ডাটাবেসে (Postgres, Prisma স্কিমা অনুযায়ী) লিখুন:

```bat
python main.py sync --route archive-subject --subject-id 56 ^
  --exam-category "14th-20th Grade Non-Cadre Preparation" ^
  --sub-category "General Knowledge & Mixed Subjects" ^
  --db
```

`--db` বাদ দিলে এটা dry-run (শুধু ফেচ করে stdout-এ সামারি দেখাবে, ডাটাবেসে কিছু লিখবে না)।

### সব ক্যাটাগরি একসাথে (daily sync)

[`data/categories.json`](data/categories.json)-এ আপনার সব subject (ক্যাটাগরি/সাব-ক্যাটাগরি) যোগ করুন — ফরম্যাট দেখুন [`data/categories.sample.json`](data/categories.sample.json)-এ। `subject_id` পাবেন ব্রাউজারের URL থেকে: `app.livemcq.com/app/archive-subject/{id}` বা `app.livemcq.com/app/main-subject/{id}`।

কপি-পেস্ট কমান্ড ফাইলের উপরে। সংক্ষেপে:

```bat
python main.py sync-all --db
```

এটা প্রতিটা ক্যাটাগরির শুধু **নতুন বা না-পাঠানো** পরীক্ষাগুলো ফেচ করবে (`data/state.db`-তে লোকাল ট্র্যাকিং থাকে), তাই প্রতিদিন চালালেও পুরোনো সব আবার ডাউনলোড হবে না — শুধু নতুন পরীক্ষা বা নতুন করে "checked/answered" হওয়া পরীক্ষাগুলো সিঙ্ক হবে।

### প্রতিদিন অটো-সিঙ্ক (Windows Task Scheduler)

```powershell
cd backend\python-automation-ingestor
.\scripts\register_daily_task.ps1
```

এটা প্রতিদিন রাত ৩:৩০-এ `python main.py sync-all --db` চালানোর জন্য একটা Scheduled Task বানাবে। সরিয়ে ফেলতে:

```powershell
Unregister-ScheduledTask -TaskName "FarhanMCQ-LiveMCQ-DailySync" -Confirm:$false
```

ম্যানুয়ালি চাইলে যেকোনো সময় শুধু `python main.py sync-all --db` চালান।

## ৪. ডেটা কোথায় যায়

`backend/prisma/schema/exam.prisma`-এর স্কিমা অনুযায়ী:

```
ExamCategory  →  SubExamCategory  →  QuestionSet  →  Question
```

- `ExamCategory` / `SubExamCategory`: `--exam-category` / `--sub-category` (বা categories.json) থেকে নাম নিয়ে slug দিয়ে dedupe করে তৈরি/আপডেট হয়।
- `QuestionSet`: প্রতিটা LiveMCQ পরীক্ষা = একটা `QuestionSet` সারি (title + date দিয়ে dedupe)।
- `Question`: `slug` (ইউনিক) দিয়ে dedupe/আপডেট হয় — তাই একই পরীক্ষা বারবার সিঙ্ক করলে ডুপ্লিকেট হয় না, বরং উত্তর/ব্যাখ্যা পরে প্রকাশিত হলে আপডেট হয়ে যায়।

Python এখানে সরাসরি `psycopg2` দিয়ে Postgres-এ লেখে (Prisma/Node রানটাইম লাগে না), `DATABASE_URL` ব্যবহার করে — এটা `backend/.env` থেকে অটো পড়া হয়, আলাদা করে সেট করার দরকার নেই।

## ৫. Discovery: নতুন subject_id কীভাবে পাবেন

Home পেজের ক্যাটাগরি বাটনগুলো (যেমন "সাবজেক্ট কেয়ার", "৫২তম বিসিএস প্রস্তুতি") ফ্রন্টএন্ড JS বান্ডেলে হার্ডকোডেড — API কল করে এগুলো তালিকাবদ্ধ করা যায় না। প্রতিটা সাব-ক্যাটাগরিতে একবার ক্লিক করে ব্রাউজারের ঠিকানা বার থেকে URL কপি করুন (`/app/archive-subject/<id>` বা `/app/main-subject/<id>`), এরপর সেই `<id>` এবং নাম `data/categories.json`-এ যোগ করুন। এটা একবারই করতে হয় — নতুন subject_id যোগ হলে পরের সব `sync-all` রান থেকেই সেটা কভার হবে।

## সিকিউরিটি

- `secrets/cookies.txt` এবং `data/state.db` কখনো কমিট করবেন না (`.gitignore`-এ আগে থেকেই বাদ দেওয়া আছে)।
- সেশন কুকি চ্যাটে/লগে পেস্ট করবেন না।
- কুকি এক্সপোজ হয়ে গেলে সাথে সাথে LiveMCQ-তে লগআউট করে আবার লগইন করুন (session rotate)।
- `LIVEMCQ_REQUEST_DELAY` কমিয়ে খুব দ্রুত ক্রল করবেন না — এটা শুধু আপনার ব্যক্তিগত ব্যবহারের জন্য, LiveMCQ-র টার্মস/রেট-লিমিট মেনে চলুন।
- শুধু সেই কন্টেন্ট এক্সট্রাক্ট করুন যা আপনার নিজের অ্যাকাউন্ট দিয়ে অ্যাক্সেসযোগ্য।
