# Hướng dẫn thiết lập Supabase — Tạo đề & Chia sẻ link (Azotôm)

Tài liệu này hướng dẫn cấu hình backend miễn phí cho tính năng tạo đề & chia sẻ link
(`tao-de.html`, `de.html`). Không cần thẻ Visa, không thuê server.

## Thành phần đã có trong repo

| File | Vai trò |
|---|---|
| `supabase-setup.sql` | Tạo bảng `custom_exams`, `submissions`, trigger, bật RLS + policies |
| `supabase-client.js` | Khởi tạo Supabase, đăng nhập/đăng xuất Google, lưu/tải/sửa/xóa đề, nộp bài, gọi AI tách đề |
| `supabase/functions/parse-exam/index.ts` | Edge Function gọi Gemini tách đề từ văn bản thô (giữ key bí mật, yêu cầu đăng nhập, giới hạn 30.000 ký tự) |
| `HUONG-DAN-SUPABASE.md` | Chính tài liệu này |

> `supabase-client.js` cần được tải **sau** Supabase JS (CDN) và `custom-builder.js`:
>
> ```html
> <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
> <script src="custom-builder.js?v=20261221a"></script>
> <script src="supabase-client.js?v=20261221b"></script>
> ```

---

## Bước 1 — Tạo project Supabase (miễn phí)

1. Vào <https://supabase.com> → **Start your project** → đăng nhập bằng GitHub.
2. **New project**:
   - **Name**: `azotom` (tùy ý)
   - **Database Password**: đặt mật khẩu mạnh và lưu lại
   - **Region**: `Southeast Asia (Singapore)` cho gần Việt Nam
   - Gói **Free** (không cần thẻ)
3. Đợi ~1–2 phút để project khởi tạo xong.

> Lưu ý gói Free: project **tự tạm dừng (pause) sau 7 ngày không có truy cập**.
> Khi cần dùng lại, vào Dashboard bấm **Restore project** (vài phút là chạy lại, dữ liệu còn nguyên).

## Bước 2 — Chạy SQL tạo bảng + bật RLS

1. Trong Dashboard project, mở **SQL Editor** → **New query**.
2. Mở file `supabase-setup.sql` trong repo, copy toàn bộ nội dung, dán vào editor.
3. Bấm **Run** (hoặc `Ctrl + Enter`). Kết quả phải báo **Success**.
4. Kiểm tra lại ở **Table Editor**: thấy 2 bảng `custom_exams`, `submissions`.
   Vào **Authentication → Policies** (hoặc bảng → RLS) sẽ thấy RLS đang bật với các policy:
   - `custom_exams`: ai cũng đọc được; chỉ người đăng nhập mới thêm được (và `creator_id` phải là chính họ); chỉ chủ đề mới sửa/xóa được.
   - `submissions`: ai cũng nộp bài được; chỉ chủ đề mới xem/sửa/xóa bài nộp của đề mình.

File SQL chạy lại nhiều lần vẫn an toàn (idempotent).

## Bước 3 — Điền URL + anon key vào `supabase-client.js`

1. Trong Dashboard: **Project Settings (⚙) → API** (hoặc nút **Connect** → **App Frameworks**).
2. Copy 2 giá trị:
   - **Project URL**: dạng `https://abcdefghijkl.supabase.co`
   - **anon / public key**: chuỗi JWT dài bắt đầu bằng `eyJ...`
3. Mở `supabase-client.js`, sửa `DEFAULT_CONFIG` ở gần đầu file:

```js
const DEFAULT_CONFIG = {
  url: 'https://abcdefghijkl.supabase.co',
  anonKey: 'eyJhbGciOi...',          // anon public key
  redirectTo: '',                     // để trống = tự dùng tao-de.html cùng thư mục
  examsTable: 'custom_exams',
  submissionsTable: 'submissions'
};
```

- **KHÔNG** dùng `service_role` key (khóa bí mật toàn quyền) trong file public — chỉ dùng `anon public`.
- `anon key` được thiết kế để công khai phía client; dữ liệu được bảo vệ bằng **RLS** ở Bước 2.
- Khi chạy thử local, có thể không sửa file mà định nghĩa trước khi tải script:
  ```html
  <script>
    window.AZOTA_SUPABASE_CONFIG = {
      url: 'https://abcdefghijkl.supabase.co',
      anonKey: 'eyJhbGciOi...',
      redirectTo: 'http://localhost:5500/tao-de.html'
    };
  </script>
  ```

## Bước 4 — Bật đăng nhập Google (Google OAuth)

### 4.1. Tạo OAuth Client trên Google Cloud

1. Vào <https://console.cloud.google.com> → tạo project mới (vd. `azotom-auth`).
2. **APIs & Services → OAuth consent screen**:
   - User type: **External** → **Create**.
   - App name: `Azotôm`; User support email: email của bạn; Developer contact: email của bạn.
   - **Scopes**: giữ mặc định `email`, `profile` (không cần scope nhạy cảm).
   - Nếu app đang ở chế độ **Testing**, thêm email của bạn và người dùng thử vào **Test users** (tối đa 100).
3. **APIs & Services → Credentials → + Create Credentials → OAuth client ID**:
   - Application type: **Web application**
   - Name: `Azotôm Web`
   - **Authorized JavaScript origins**:
     - `https://nth20092021-bot.github.io`
     - `http://localhost:5500`
   - **Authorized redirect URIs** (chỉ cần đúng 1 URI của Supabase):
     - `https://<project-ref>.supabase.co/auth/v1/callback`
       (thay `<project-ref>` bằng phần đầu trong Project URL, vd. `abcdefghijkl`)
   - Bấm **Create** → copy **Client ID** và **Client Secret**.

### 4.2. Dán vào Supabase

1. Supabase Dashboard → **Authentication → Providers → Google** → bật **Enable**.
2. Dán **Client ID** và **Client Secret** vừa tạo → **Save**.

### 4.3. Cấu hình URL chuyển hướng

Supabase Dashboard → **Authentication → URL Configuration**:

- **Site URL**: `https://nth20092021-bot.github.io/azota/`
- **Redirect URLs** (bấm Add URL cho từng dòng):
  - `https://nth20092021-bot.github.io/azota/tao-de.html`
  - `https://nth20092021-bot.github.io/azota/de.html`
  - `http://localhost:5500/tao-de.html`
  - `http://localhost:5500/de.html`

> Nếu thiếu URL localhost, khi chạy thử local Google sẽ báo lỗi `redirect_uri_mismatch`
> hoặc quay về trang chủ GitHub Pages.

## Bước 5 — Bật tách đề bằng AI (Gemini) qua Edge Function

Nút **✨ Tách lại bằng AI** / **✨ Tách văn bản thô bằng AI** và tuỳ chọn **Tự động dùng AI sau khi tải .docx**
gọi Edge Function `parse-exam`. Function giữ `GEMINI_API_KEY` trong secret của Supabase
(không nằm trong mã nguồn công khai), kiểm tra tài khoản đã đăng nhập và giới hạn
30.000 ký tự mỗi lần gọi. Cách đọc `.docx` thường bằng Mammoth.js vẫn là mặc định và
hoạt động bình thường dù chưa bật AI.

### 5.1. Chuẩn bị

1. Cài Supabase CLI (cần Node.js):

   ```powershell
   npm.cmd install -g supabase
   supabase --version
   ```

2. Tạo API key Gemini: vào <https://aistudio.google.com/apikey> → **Create API key** → copy key.
3. Lấy `project-ref`: phần đầu trong Project URL `https://<project-ref>.supabase.co`.

### 5.2. Đặt secret và deploy (Windows PowerShell)

Mở PowerShell tại thư mục repo:

```powershell
cd "d:\lưu trữ\projet\azota su"
supabase login
supabase link --project-ref <PROJECT_REF>
supabase secrets set GEMINI_API_KEY="<GEMINI_API_KEY>"
supabase functions deploy parse-exam
```

- Thay `<PROJECT_REF>` và `<GEMINI_API_KEY>` bằng giá trị thật. **Không** dán key thật vào bất kỳ file nào trong repo.
- `supabase login` mở trình duyệt để lấy access token (hoặc dùng `supabase login --token <TOKEN>`).
- Nếu `supabase link` hỏi database password, nhập mật khẩu đã đặt ở Bước 1.
- Có thể đặt secret trực tiếp trên Dashboard: **Edge Functions → Manage secrets → Add new secret** với tên `GEMINI_API_KEY` (function tự đọc khi gọi).
- Kiểm tra secret đã có (chỉ hiện tên, không in đầy đủ): `supabase secrets list`.
- Sau khi sửa `supabase/functions/parse-exam/index.ts`, deploy lại: `supabase functions deploy parse-exam`.

> Edge Function dùng endpoint native `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent`
> với header `x-goog-api-key` (không dùng `/v1beta/openai`) và ép JSON bằng `responseSchema`.
> CORS được function xử lý sẵn cho `https://nth20092021-bot.github.io`, `http://localhost:5500`
> và `http://127.0.0.1:5500`. Nếu chạy local ở cổng khác, sửa `ALLOWED_ORIGINS` trong `index.ts` rồi deploy lại.

### 5.3. Dùng thử

- Chưa đăng nhập: bấm “Tách lại bằng AI” sẽ báo cần đăng nhập Google (function cũng trả lỗi 401 nếu gọi trực tiếp).
- Đăng nhập Google → tải `.docx` → bấm **✨ Tách lại bằng AI** (hoặc tick tự động dùng AI).
- Văn bản dài hơn 30.000 ký tự sẽ báo lỗi rõ ràng và không gọi AI; hãy chia nhỏ đề.
- Đáp án AI không chắc chắn được để trống (`""` / `unknown`) để bạn tự nhập ở bước 2 như bình thường.
- Nếu AI lỗi hoặc hết quota, kết quả đọc thường trước đó vẫn được giữ nguyên.

### 5.4. Hạn mức & bảo mật

- Dùng hạn mức miễn phí của Google AI Studio (tính theo request/token); function giới hạn 30.000 ký tự và bắt buộc đăng nhập để tránh bị lạm dụng.
- **Không** chia sẻ hoặc commit `GEMINI_API_KEY`. Nếu lộ, thu hồi key trên AI Studio rồi đặt secret mới và deploy lại.

## Bước 6 — Chạy thử local

Mở PowerShell tại thư mục project:

```powershell
cd "d:\lưu trữ\projet\azota su"
python -m http.server 5500
```

Sau khi hoàn thành `tao-de.html`, mở trình duyệt: <http://localhost:5500/tao-de.html>.

> **Trạng thái hiện tại:** giao diện `tao-de.html`, `de.html` và backend đã có trong repo.
> Luồng tải `.docx`, nhập đáp án, xuất bản, “Đề của tôi”, trang làm bài và luồng AI đã được
> kiểm thử local bằng Chrome thật (với server giả lập cho Auth/REST/Edge Function). Đăng nhập
> Google thật, RLS thật và gọi Gemini thật cần project Supabase + `GEMINI_API_KEY` thật để kiểm tra.

## Kiểm thử nhanh `supabase-client.js` (không cần mạng)

Có thể chạy test bằng Node (mock đối tượng `supabase.createClient`) mà không cần
project Supabase thật. Script test đặt ngoài repo, không ảnh hưởng GitHub Pages.

Khi có project thật (và sau khi đã điền cấu hình), kiểm tra lần lượt trong
Console trình duyệt (F12) tại `http://localhost:5500/tao-de.html`:

```js
// 1. Đã cấu hình đúng chưa?
AzotaSupabase.isConfigured() // -> true

// 2. Đăng nhập Google
await AzotaSupabase.signInWithGoogle() // -> chuyển sang trang chọn tài khoản Google

// 3. Sau khi quay lại trang, kiểm tra phiên
await AzotaSupabase.getUser() // -> { id, email, ... }

// 4. Lưu thử một đề rồi mở link chia sẻ
const row = await AzotaSupabase.saveExam({
  title: 'Đề thử nghiệm',
  questions: [ /* ... câu hỏi hợp lệ ... */ ]
}, { timeLimit: 15 });
AzotaSupabase.getShareUrl(row.id) // -> http://localhost:5500/de.html?id=...

// 5. Đọc đề không cần đăng nhập (mở tab ẩn danh)
await AzotaSupabase.loadExam(row.id)

// 6. Xóa đề thử
await AzotaSupabase.deleteExam(row.id)
```

## Bảng dữ liệu (tóm tắt)

### `custom_exams`

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | uuid | khóa chính, tự sinh |
| `creator_id` | uuid | mặc định `auth.uid()`, tham chiếu `auth.users` |
| `title` | text | 1–200 ký tự |
| `time_limit` | integer | phút, 1–600 hoặc `null` |
| `questions` | jsonb | mảng câu hỏi đúng schema `quiz-app.js` |
| `created_at`, `updated_at` | timestamptz | tự cập nhật `updated_at` khi sửa |

### `submissions`

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | uuid | khóa chính |
| `exam_id` | uuid | tham chiếu `custom_exams(id)`, xóa đề thì xóa bài nộp theo |
| `student_name`, `student_class` | text | tên, lớp học sinh |
| `answers` | jsonb | đáp án học sinh đã chọn |
| `score` | numeric(6,2) | điểm |
| `correct_count`, `total_count` | integer | số câu đúng / tổng số câu |
| `submitted_at` | timestamptz | thời điểm nộp |

## API `supabase-client.js` (tóm tắt)

| Hàm | Mô tả |
|---|---|
| `isConfigured()` | `true` nếu đã điền URL + anon key hợp lệ |
| `configure({ url, anonKey, redirectTo })` | Ghi đè cấu hình lúc chạy |
| `signInWithGoogle({ redirectTo }?)` | Chuyển sang trang đăng nhập Google |
| `signOut()` | Đăng xuất |
| `getSession()` / `getUser()` | Phiên hiện tại / thông tin người dùng |
| `onAuthStateChange((event, session) => {})` | Lắng nghe đăng nhập/đăng xuất; trả về hàm hủy đăng ký |
| `saveExam(exam, { timeLimit })` | Lưu đề mới (cần đăng nhập) → `{ id, title, timeLimit, questions, ... }` |
| `updateExam(id, exam, { timeLimit })` | Sửa đề của chính mình |
| `deleteExam(id)` | Xóa đề của chính mình |
| `loadExam(id)` | Tải đề theo id (không cần đăng nhập) → object hoặc `null` |
| `listMyExams()` | Danh sách đề của tôi (kèm `questionCount`) |
| `getShareUrl(id)` | Tạo link `de.html?id=...` cùng domain đang chạy |
| `saveSubmission(examId, { studentName, studentClass, answers, score, correctCount, totalCount })` | Lưu bài nộp (không cần đăng nhập) |
| `listSubmissions(examId)` | Chủ đề xem bài nộp của đề mình |
| `parseExamWithAI(text, { source }?)` | Gọi Edge Function `parse-exam` (cần đăng nhập, tối đa 30.000 ký tự) → `{ ok, title, questions, stats, model }` |

## Xử lý sự cố thường gặp

| Hiện tượng | Nguyên nhân / cách xử lý |
|---|---|
| `Chưa cấu hình Supabase...` | Chưa điền `url` / `anonKey` hoặc còn chuỗi mẫu `YOUR-...` |
| `Chưa tải Supabase JS (CDN)` | Thiếu `<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>` |
| Google báo `redirect_uri_mismatch` | Chưa thêm `https://<project-ref>.supabase.co/auth/v1/callback` vào Authorized redirect URIs của Google Cloud |
| Đăng nhập xong quay về sai trang | Chưa thêm URL vào **Authentication → URL Configuration → Redirect URLs** |
| `Bạn không có quyền thực hiện thao tác này` | Chưa đăng nhập, hoặc đang sửa/xóa đề của người khác (RLS chặn) |
| `new row violates row-level security policy` | Chưa chạy hết `supabase-setup.sql` (thiếu policy/grant) hoặc chưa đăng nhập khi lưu đề |
| Trang trắng / không bấm được nút | Kiểm tra Console (F12) xem có lỗi tải script CDN không |
| Project tự dừng sau vài ngày | Gói Free pause sau 7 ngày không truy cập → bấm **Restore project** trong Dashboard |
| `Chưa triển khai Edge Function “parse-exam”` (404) | Chưa chạy `supabase functions deploy parse-exam` hoặc deploy nhầm project |
| `Edge Function chưa được cấu hình GEMINI_API_KEY` | Chưa đặt secret: chạy `supabase secrets set GEMINI_API_KEY="..."` rồi gọi lại (hoặc deploy lại) |
| `Gemini từ chối yêu cầu` (400/403) | `GEMINI_API_KEY` sai/hết hiệu lực hoặc chưa bật Gemini API cho key → tạo key mới ở AI Studio |
| `Hạn mức gọi AI đã hết` (429) | Hết quota miễn phí của key → chờ hoặc đổi key/gói |
| `Cần đăng nhập bằng Google` / 401 khi dùng AI | Đăng nhập lại; Edge Function bắt buộc Bearer token hợp lệ |
| `Văn bản quá dài` (413) | Văn bản vượt 30.000 ký tự → chia nhỏ đề hoặc dùng cách đọc `.docx` thường |
| AI báo lỗi CORS trên trình duyệt | Kiểm tra origin đang chạy có trong `ALLOWED_ORIGINS` của `index.ts`; deploy lại sau khi sửa |
