# Web trắc nghiệm trực tuyến — Cloudflare Worker + GitHub riêng tư

Web trắc nghiệm cho lớp học nhỏ (dưới 30 học sinh): học sinh chỉ nhận **một link**, nhập họ tên, bấm bắt đầu làm bài trên điện thoại hoặc laptop (không cần tài khoản GitHub/Cloudflare). Đề được đọc từ `KiemTra.txt` trong repo GitHub của bạn (để **công khai** hoặc **riêng tư** đều được); đáp án và giải thích không bao giờ được gửi xuống trình duyệt; mỗi bài nộp được chấm ở máy chủ và lưu ngay thành một file JSON riêng trong thư mục `ketqua/` của repo.

## 1. Cách hoạt động

```text
Điện thoại / laptop học sinh
   │  GET  /            → tải giao diện tĩnh (public/) do Cloudflare Worker phục vụ
   │  GET  /api/quiz    → Worker đọc KiemTra.txt từ GitHub (token bí mật nằm ở máy chủ)
   │                      và trả về câu hỏi + lựa chọn (không có đáp án/giải thích) + quizId
   │  POST /api/submit  → Worker đọc lại đề, kiểm tra quizId, chấm điểm,
   │                      ghi ketqua/<id>.json lên GitHub rồi trả điểm + số câu đúng + giờ nộp
   ▼
Cloudflare Worker (src/index.js) ──(fine-grained PAT)──► GitHub Contents API (repo riêng tư)
```

- **Không lộ đáp án:** `/api/quiz` chỉ trả nội dung câu hỏi và 3 lựa chọn A/B/C; `DAP AN` và `GIAI THICH` chỉ được xử lý ở máy chủ. Sau khi nộp, trình duyệt chỉ nhận điểm, số câu đúng, tổng số câu và thời gian nộp — không nhận đáp án đúng hay giải thích.
- **Lưu ngay, không ghi đè:** mỗi bài nộp tạo một file mới `ketqua/<UTC>-<6 ký tự ngẫu nhiên>.json`, nên nhiều học sinh nộp cùng lúc không xung đột và nộp lại chỉ tạo thêm file mới.
- **Không báo thành công giả:** nếu GitHub không ghi được kết quả, học sinh nhận thông báo lỗi, bài làm vẫn giữ nguyên trên màn hình để bấm nộp lại.
- **Sửa đề giữa giờ:** nếu giáo viên sửa nội dung câu hỏi, lựa chọn, đáp án hoặc tiêu đề, mã `quizId` thay đổi và bài nộp sẽ bị từ chối (`QUIZ_CHANGED`) kèm nút yêu cầu tải lại trang. Đổi phần `GIAI THICH` hoặc thêm ghi chú `#` **không** làm đổi `quizId`.
- **Repo công khai hay riêng tư?** Worker hoạt động giống hệt nhau. Nếu repo **công khai** (đơn giản nhất khi tạo): bất kỳ ai vào GitHub cũng đọc được `KiemTra.txt` (kể cả đáp án, giải thích) và `ketqua/` (họ tên, điểm, lựa chọn từng câu); API của web vẫn chỉ trả câu hỏi + lựa chọn, không trả đáp án/giải thích và học sinh chỉ nhận link web. Nếu repo **riêng tư**: chỉ người được cấp quyền repo mới xem được các file này, các bước triển khai không đổi.

## 2. Cấu trúc thư mục

```text
KiemTra.txt              Đề kiểm tra (nguồn chính — sửa đề tại đây)
wrangler.jsonc           Cấu hình Cloudflare Worker
package.json             Lệnh chạy thử / kiểm thử / triển khai
src/
  index.js               Worker: định tuyến API, CORS, lưu kết quả
  quiz-parser.js         Phân tích đề, tạo đề công khai, chấm điểm, kiểm tra họ tên
  github.js              Đọc/ghi file qua GitHub Contents API
public/                  Giao diện tĩnh (HTML/CSS/JS thuần, không dùng CDN hay font ngoài)
  index.html, styles.css, app.js, config.js, favicon.svg, _headers
scripts/mock-github.mjs  Giả lập GitHub API để chạy thử toàn bộ web ở máy
tests/                   Kiểm thử tự động (node --test)
.dev.vars.example        Mẫu biến môi trường khi chạy thử ở máy
BAO_CAO_KHA_THI.md       Báo cáo khả thi và phương án triển khai
README.md                Hướng dẫn này
```

## 3. Yêu cầu

- Tài khoản GitHub và một repo (Public hoặc Private — đều miễn phí; không cần GitHub Pages, không cần GitHub Pro).
- Tài khoản Cloudflare (gói Free đủ dùng cho quy mô lớp học).
- Máy tính cài **Node.js 20 trở lên** (kèm npm) để chạy Wrangler; git hoặc GitHub Desktop nếu muốn đưa mã nguồn lên repo.
- Học sinh **không cần tài khoản gì**: chỉ cần trình duyệt, mở link và nhập họ tên.

## 4. Chạy thử ở máy (không cần tài khoản)

```bash
npm install
npm test          # 16 bài kiểm thử tự động
npm run check     # kiểm tra cú pháp các file JS
```

Chạy thử toàn bộ web với GitHub giả lập:

1. Sao chép `.dev.vars.example` thành `.dev.vars` (file này đã nằm trong `.gitignore`, không được đẩy lên GitHub). Các giá trị demo trong file đã trỏ sẵn tới mock server, không cần sửa.
2. Mở 2 cửa sổ terminal tại thư mục dự án:
   - `npm run mock:github` — máy chủ giả lập GitHub ở `http://127.0.0.1:8788`, đọc `KiemTra.txt` thật trong dự án và lưu kết quả mô phỏng vào `demo-data/ketqua/`.
   - `npm run dev` — Cloudflare Worker chạy ở `http://localhost:8787`.
3. Mở `http://localhost:8787` trên trình duyệt, làm bài thử. Kết quả xem trong `demo-data/ketqua/`.

## 5. Triển khai thật (làm một lần)

### Bước 1 — Tạo repo GitHub và đưa `KiemTra.txt` lên

Repo chỉ cần chứa `KiemTra.txt`; mã nguồn không bắt buộc phải đưa lên GitHub vì Worker được deploy từ máy này. Cách gọn nhất:

1. GitHub → **New repository** → đặt tên (ví dụ `de-toan-lop3`) → chọn **Public** (đơn giản nhất) hoặc **Private** → **Create repository**.
2. Trong repo → **Add file → Upload files** → kéo thả `KiemTra.txt` → **Commit changes**. File phải nằm ở gốc repo, đúng tên `KiemTra.txt` (hoặc khớp `QUIZ_PATH`).
3. Có thể sửa trực tiếp `KiemTra.txt` trên GitHub để cập nhật đề mà không cần deploy lại.
4. Không cần tạo thư mục `ketqua/` trước; GitHub sẽ tự tạo khi file kết quả đầu tiên được ghi.

Nếu chọn **Public**: bất kỳ ai vào GitHub cũng xem được `KiemTra.txt` (kể cả đáp án/giải thích) và `ketqua/` (họ tên, điểm, lựa chọn từng câu của học sinh). Trang làm bài của học sinh vẫn không hiển thị đáp án, và học sinh chỉ nhận link web (link Worker), không nhận link repo. Nếu muốn giấu các file này khỏi GitHub, chọn **Private** — các bước còn lại giống hệt. Muốn sao lưu mã nguồn lên GitHub thì đưa thêm các file còn lại sau (không bắt buộc).

### Bước 2 — Tạo token GitHub (fine-grained PAT)

1. GitHub → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. **Repository access:** *Only select repositories* → chọn đúng repo ở Bước 1.
3. **Repository permissions:** mục **Contents** → *Read and write* (Metadata sẽ tự động *Read-only*).
4. Đặt thời hạn (ví dụ 90 ngày) rồi tạo token. Sao chép token ngay vì GitHub chỉ hiển thị một lần.

Không dán token vào `wrangler.jsonc`, `public/` hay bất kỳ file nào được commit. Token chỉ nằm trong secret của Worker (và trong `.dev.vars` khi chạy thử ở máy).

### Bước 3 — Điền cấu hình repo

Mở `wrangler.jsonc` và sửa:

```jsonc
"GITHUB_OWNER": "ten-tai-khoan-github-cua-ban",
"GITHUB_REPO": "de-toan-lop3",
```

Giữ nguyên các giá trị mặc định khác nếu `KiemTra.txt` nằm ở gốc repo, nhánh `main`, kết quả lưu trong `ketqua/`:

```jsonc
"GITHUB_BRANCH": "main",
"QUIZ_PATH": "KiemTra.txt",
"RESULTS_DIR": "ketqua"
```

### Bước 4 — Đăng nhập Cloudflare và nạp token

```bash
npx wrangler login
npx wrangler secret put GITHUB_TOKEN
```

Khi được hỏi, dán token ở Bước 2 rồi Enter.

### Bước 5 — Triển khai

```bash
npm run deploy
```

Wrangler in ra địa chỉ dạng `https://kiemtra-lop3.<tên-tài-khoản>.workers.dev`. Lần đầu Cloudflare có thể đề nghị đăng ký tên miền con `workers.dev` — làm theo hướng dẫn trên trình duyệt. Có thể đổi tên Worker ở trường `name` trong `wrangler.jsonc`.

### Bước 6 — Kiểm tra trước khi giao cho học sinh

1. Mở `https://<địa-chỉ-worker>/api/health` → phải thấy `{"ok":true,"service":"kiemtra-lop3"}`.
2. Mở link bằng cả điện thoại và laptop; thử nộp 1 bài.
3. Vào repo GitHub kiểm tra thư mục `ketqua/` có file JSON mới với đúng họ tên, điểm và lựa chọn từng câu.
4. Gửi link Worker cho học sinh (không gửi link GitHub hay token).

### Cập nhật về sau

- **Sửa đề:** sửa `KiemTra.txt` trong repo, không cần deploy lại. Không sửa khi học sinh đang làm bài.
- **Đổi giao diện / mã nguồn:** `npm run deploy`.
- **Token hết hạn:** tạo token mới ở Bước 2 rồi chạy lại `npx wrangler secret put GITHUB_TOKEN`.

## 6. Cấu hình

| Biến | Nơi đặt | Bắt buộc | Mặc định | Ý nghĩa |
|---|---|---|---|---|
| `GITHUB_TOKEN` | Secret (`npx wrangler secret put GITHUB_TOKEN`) hoặc `.dev.vars` khi chạy thử | Có | — | Fine-grained PAT, quyền `Contents: Read and write` trên đúng repo. |
| `GITHUB_OWNER` | `vars` trong `wrangler.jsonc` | Có | — | Tài khoản/tổ chức GitHub sở hữu repo. |
| `GITHUB_REPO` | `vars` trong `wrangler.jsonc` | Có | — | Tên repo riêng tư. |
| `GITHUB_BRANCH` | `vars` | Không | `main` | Nhánh chứa `KiemTra.txt` và nhận file kết quả. |
| `QUIZ_PATH` | `vars` | Không | `KiemTra.txt` | Đường dẫn file đề trong repo. |
| `RESULTS_DIR` | `vars` | Không | `ketqua` | Thư mục lưu kết quả trong repo. |
| `ALLOWED_ORIGINS` | `vars` | Không | (trống) | Các origin được phép gọi API từ nơi khác, cách nhau dấu phẩy. Chỉ dùng khi tách giao diện sang host khác (mục 10). |
| `GITHUB_API_BASE` | `.dev.vars` | Không | `https://api.github.com` | Chỉ đổi khi chạy thử với mock server. |

Không đặt `GITHUB_TOKEN` trong mục `vars` của `wrangler.jsonc`.

## 7. Soạn đề `KiemTra.txt`

Quy ước (chi tiết có sẵn ở đầu file `KiemTra.txt`):

- Dòng bắt đầu bằng `#` là ghi chú; dòng trống được bỏ qua.
- `TIEU DE: ...` là tiêu đề (không bắt buộc, nếu có phải đặt trước câu hỏi đầu tiên).
- Mỗi câu là một khối, mỗi ý nằm trên một dòng:

```text
CAU 1: Nội dung câu hỏi?
A. Lựa chọn A
B. Lựa chọn B
C. Lựa chọn C
DAP AN: B
GIAI THICH: Nội dung giải thích (không bắt buộc)
```

- **Thêm câu:** thêm khối mới; **bớt câu:** xóa cả khối. Web tự đếm số khối `CAU` và hiển thị theo thứ tự trong file (không cần đánh lại số; số trên `CAU` chỉ để dễ đọc).
- Mỗi câu phải có đủ 3 lựa chọn `A.`, `B.`, `C.` và một dòng `DAP AN:` là `A`, `B` hoặc `C`. Hiện cố định 3 lựa chọn; muốn 4 lựa chọn phải sửa cả `src/quiz-parser.js` và giao diện.
- `GIAI THICH:` không bắt buộc, không ảnh hưởng điểm và **không bao giờ** được gửi xuống trình duyệt.
- Nếu file sai định dạng, API trả lỗi `QUIZ_INVALID` kèm danh sách `{line, message}` (số dòng tính từ 1, kể cả dòng trống/ghi chú) để giáo viên sửa.
- Lưu file bằng **UTF-8** để không lỗi tiếng Việt.

## 8. Kết quả lưu trên GitHub

Mỗi bài nộp tạo một file mới trong `ketqua/`, tên dạng `<giờ UTC>-<6 ký tự ngẫu nhiên>.json`, ví dụ `ketqua/20261215T145119127Z-1b4811.json`. Sắp xếp theo tên file chính là sắp xếp theo thời gian nộp.

```json
{
  "id": "20261215T145119127Z-1b4811",
  "studentName": "Lê Thị Hoa",
  "score": 7,
  "scoreScale": 10,
  "correctCount": 7,
  "totalQuestions": 10,
  "submittedAt": "2026-12-15T14:51:19.127Z",
  "submittedAtVietnam": "15/12/2026 21:51:19",
  "quizTitle": "Ôn tập Toán lớp 3 - Cuối học kì 1",
  "quizId": "175c4d909406c9c0294343736fc661321b25d1496ed55487e7dd230b303a7453",
  "answers": [
    {
      "number": 1,
      "question": "Số liền sau của số 4 895 là số nào?",
      "selected": "A",
      "selectedText": "4 896",
      "correctAnswer": "A",
      "isCorrect": true
    }
  ]
}
```

- `score`: thang 10, làm tròn 2 chữ số thập phân (`round(correctCount / totalQuestions × 10 × 100) / 100`).
- `submittedAt`: giờ UTC (ISO 8601); `submittedAtVietnam`: giờ Việt Nam (UTC+7) dạng `dd/mm/yyyy hh:mm:ss`.
- `answers`: với **mọi** câu hỏi — số thứ tự, nội dung câu, lựa chọn học sinh chọn (`selected`, `selectedText`), đáp án đúng (`correctAnswer`) và đúng/sai (`isCorrect`).
- Không có giao diện quản trị hay xuất Excel: giáo viên xem trực tiếp các file JSON trong repo riêng tư (hoặc tải repo về xử lý). Nộp lại sẽ tạo thêm file mới, không ghi đè file cũ.

## 9. Bảo mật và giới hạn cần biết

- Token GitHub chỉ nằm ở secret của Worker, không gửi xuống trình duyệt; API không trả `answer`, `explanation` hay `correctAnswer` trong bất kỳ phản hồi nào.
- **Ai có link đều làm bài được.** Không có đăng nhập hay mã lớp; học sinh có thể nhập tên khác hoặc nộp nhiều lần (mỗi lượt tạo thêm một file JSON). Phù hợp lớp nhỏ có giáo viên giám sát và đối chiếu danh sách lớp.
- Không lưu thời gian làm từng câu hay thời gian bắt đầu; chỉ có thời điểm nộp.
- Không sửa `KiemTra.txt` khi học sinh đang làm bài — các em sẽ phải tải lại trang và làm lại từ đầu.
- **Repo công khai hay riêng tư:** với repo **công khai**, `KiemTra.txt` (đáp án, giải thích) và `ketqua/` (họ tên, điểm, lựa chọn từng câu) ai cũng đọc được trên GitHub; API của web vẫn không trả đáp án/giải thích, nhưng học sinh tò mò có thể tìm thấy repo nếu biết tài khoản GitHub. Chọn repo **riêng tư** nếu muốn che dữ liệu này khỏi GitHub; chỉ cấp quyền repo cho người cần xem.
- GitHub API giới hạn 5.000 request/giờ cho token: mỗi lượt tải đề dùng 1 request, mỗi lượt nộp dùng 2 request — một lớp dưới 30 học sinh còn rất xa ngưỡng này.
- Hạn mức gói Free của Cloudflare Workers vượt xa nhu cầu một lớp học vài chục học sinh. Nếu sau này cần hàng trăm học sinh, giới hạn lượt làm, mã lớp hay xuất Excel, nên bổ sung thêm (ví dụ Durable Object/D1 và giao diện quản trị).

## 10. Tách giao diện sang host khác (tùy chọn)

Mặc định **không cần** làm mục này. Nếu muốn đặt giao diện ở nơi khác (ví dụ GitHub Pages của tài khoản có gói hỗ trợ repo riêng tư, hoặc một host tĩnh khác):

1. Sửa `public/config.js`: `window.QUIZ_CONFIG = { apiBase: "https://kiemtra-lop3.<tên-tài-khoản>.workers.dev" };`
2. Thêm vào `vars` trong `wrangler.jsonc`: `"ALLOWED_ORIGINS": "https://dia-chi-host-giao-dien"` (nhiều origin cách nhau dấu phẩy).
3. Chạy `npm run deploy`, rồi đưa nội dung thư mục `public/` lên host tĩnh. Không bao giờ đưa `KiemTra.txt`, `ketqua/`, `src/` hay `.dev.vars` lên host công khai.
4. CORS chỉ mở cho đúng origin đã khai báo; CSP trong `public/_headers` cho phép `connect-src https:` nên gọi được Worker qua HTTPS.

## 11. API tóm tắt

| Phương thức & đường dẫn | Mô tả |
|---|---|
| `GET /api/health` | `{ "ok": true, "service": "kiemtra-lop3" }` |
| `GET /api/quiz` | `{ "ok": true, "quiz": { quizId, title, totalQuestions, questions: [{ number, text, options: [{ key, text }] }] } }` — không có đáp án/giải thích. |
| `POST /api/submit` | Body JSON `{ studentName, quizId, answers: { "1": "A", "2": "B", ... } }` (đủ mọi câu). Trả `201 { ok: true, result: { id, studentName, score, scoreScale, correctCount, totalQuestions, submittedAt, submittedAtVietnam } }`. |

Mã lỗi của `/api/submit` (dạng `{ ok: false, error: { code, message, details? } }`):

| HTTP | `code` | Khi nào |
|---|---|---|
| 400 | `INVALID_JSON`, `INVALID_PAYLOAD`, `INVALID_NAME`, `INVALID_QUIZ_ID`, `INVALID_ANSWERS` | Dữ liệu gửi lên thiếu/sai (thiếu câu, lựa chọn ngoài A–C, họ tên không hợp lệ...). |
| 409 | `QUIZ_CHANGED` | Đề đã bị sửa từ lúc học sinh tải trang; cần tải lại trang. |
| 413 | `PAYLOAD_TOO_LARGE` | Body quá 32 KB. |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Không phải `Content-Type: application/json`. |
| 500 | `CONFIG_ERROR`, `QUIZ_INVALID` | Worker chưa cấu hình đủ, hoặc `KiemTra.txt` sai định dạng (kèm `details`). |
| 502 | `QUIZ_UNAVAILABLE`, `SAVE_FAILED` | Không đọc được đề từ GitHub, hoặc không ghi được kết quả (học sinh cần bấm nộp lại). |

## 12. Kiểm thử

- `npm test`: 16 bài kiểm thử — phân tích `KiemTra.txt` (hợp lệ và 11 trường hợp sai), không rò rỉ đáp án trong `/api/quiz`, chấm điểm/làm tròn, chuẩn hóa họ tên, lưu file JSON đủ trường, các mã lỗi 400/409/413/415/500/502, CORS và định tuyến.
- `npm run check`: kiểm tra cú pháp toàn bộ file JavaScript.
- Đã chạy thử thực tế ngày 15/12/2026 với `mock:github` + `wrangler dev`: tải đề, làm bài, cảnh báo còn câu trống và nhảy tới câu đầu tiên chưa làm, hộp thoại xác nhận, lưu file kết quả, nộp lại khi máy chủ lỗi (giữ nguyên bài làm), màn hình kết quả 7/10 và 10/10 (không lộ đáp án/giải thích trong DOM), giao diện 800px và 1024px, header CSP/`nosniff`/`X-Frame-Options` trên trang tĩnh. Toàn bộ luồng được kiểm tra lại bằng `npm test` sau khi hoàn thiện.

## 13. Xử lý sự cố

| Hiện tượng | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| `CONFIG_ERROR` — `Thiếu cấu hình: GITHUB_TOKEN` | Chưa đặt secret khi deploy, hoặc `.dev.vars` thiếu khi chạy dev. | Chạy `npx wrangler secret put GITHUB_TOKEN` rồi mở lại trang (không cần deploy lại nếu chỉ đổi secret). Kiểm tra tên secret bằng `npx wrangler secret list`. |
| `CONFIG_ERROR` — `Chưa điền GITHUB_OWNER / GITHUB_REPO thật` | `wrangler.jsonc` còn giá trị mẫu. | Sửa `wrangler.jsonc` rồi `npm run deploy`. |
| `QUIZ_UNAVAILABLE` (502) | Token sai/hết hạn/thiếu quyền `Contents`, sai `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH` hoặc `QUIZ_PATH`. | Kiểm tra lại token và cấu hình; thử mở file `KiemTra.txt` trên GitHub đúng nhánh. |
| `SAVE_FAILED` (502) | Token chỉ có quyền đọc, hoặc GitHub tạm lỗi. | Cấp quyền `Contents: Read and write` cho token mới và cập nhật secret; nếu GitHub tạm lỗi, học sinh bấm nộp lại. |
| `QUIZ_INVALID` (500) | `KiemTra.txt` sai định dạng. | Xem `error.details` trong phản hồi (hoặc tab Network) để biết số dòng và lỗi cụ thể; sửa file trên GitHub rồi tải lại trang. |
| `QUIZ_CHANGED` (409) | Đề vừa bị sửa trong lúc làm bài. | Bấm **Tải lại đề** và làm lại; nhắc học sinh không làm trong lúc giáo viên sửa đề. |
| Trang trắng / không tải được đề | Mất mạng hoặc Worker chưa deploy đúng. | Kiểm tra `/api/health`; bấm **Thử lại**. |
| `wrangler` báo chưa đăng nhập | Chưa chạy `npx wrangler login` hoặc phiên hết hạn. | Chạy lại `npx wrangler login`. |
