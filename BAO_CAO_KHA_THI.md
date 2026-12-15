# Báo cáo khả thi và phương án triển khai

**Cập nhật:** 15/12/2026 — thay thế bản nháp ban đầu bằng phương án đã chốt và đã kiểm thử.

**Dự án:** Web trắc nghiệm trực tuyến cho lớp học nhỏ (dưới 30 học sinh), đề đọc từ `KiemTra.txt`, học sinh chỉ cần vào link — nhập họ tên — làm bài; kết quả được lưu tự động.

## 1. Kết luận nhanh

**Khả thi**, chi phí 0 đồng, thao tác cho học sinh tối giản. Kiến trúc đã chọn:

> **Cloudflare Worker full-stack** (phục vụ giao diện tĩnh trong `public/` và API `/api/*`) + **repo GitHub của giáo viên** (Public hoặc Private) làm nơi lưu `KiemTra.txt` và kết quả `ketqua/*.json`.

- Không dùng GitHub Pages làm nơi chạy chính: GitHub Pages chỉ phục vụ file tĩnh, không tự ghi được kết quả vào repo; muốn ghi phải có thành phần máy chủ giữ token bí mật.
- Repo **Public** hoạt động bình thường, không cần GitHub Pro; đổi sang **Private** cũng không phải sửa code hay thêm bước.
- Học sinh không cần tài khoản GitHub/Cloudflare; cả em chỉ mở link Worker `https://kiemtra-lop3.<tài-khoản>.workers.dev`, nhập họ tên, bấm **Bắt đầu làm bài**.

## 2. Yêu cầu đã chốt và mức đáp ứng

| Yêu cầu | Đã chốt | Cách đáp ứng |
|---|---|---|
| Học sinh chỉ nhận link, không cần tài khoản | Có | Link Worker; giao diện tĩnh + API cùng một tên miền. |
| Đề lấy từ `KiemTra.txt`, thêm/bớt câu không sửa code | Có | Bộ phân tích ở máy chủ đọc `KiemTra.txt` từ GitHub; tự đếm số khối `CAU`; hỗ trợ 1 câu trở lên. |
| Không lộ đáp án, giải thích trên trang làm bài (kể cả sau khi nộp) | Có | `/api/quiz` chỉ trả câu hỏi + lựa chọn A/B/C; việc chấm điểm và ghi kết quả làm ở máy chủ; phản hồi sau khi nộp chỉ có điểm, số câu đúng, thời gian nộp. |
| Lưu họ tên, điểm, lựa chọn từng câu | Có | Mỗi bài nộp tạo ngay một file JSON mới trong `ketqua/` gồm đủ các trường; không cần Excel. |
| Quy mô dưới 30 học sinh | Có | Gói Free của Cloudflare + GitHub API dư sức; mỗi bài một file riêng nên không xung đột ghi. |
| Điện thoại và laptop, giao diện tiếng Việt | Có | HTML/CSS/JS thuần, responsive (1 cột trên điện thoại/máy tính bảng, 2 cột từ 900px), không dùng CDN/font ngoài. |
| Giáo viên tự sửa đề | Có | Sửa `KiemTra.txt` trực tiếp trên GitHub, không cần deploy lại. Sửa nội dung câu/đáp án/tiêu đề giữa giờ làm bài bị chặn bằng `quizId`. |
| Repo GitHub công khai, thao tác đơn giản | Có | Chỉ cần đưa `KiemTra.txt` lên repo Public; chấp nhận `KiemTra.txt` và `ketqua/` công khai trên GitHub (xem mục 5). |

## 3. Kiến trúc đã chọn

```text
Điện thoại / laptop học sinh
   │  GET  /            → tải giao diện tĩnh (public/)
   │  GET  /api/quiz    → nhận câu hỏi + lựa chọn + quizId (không có đáp án/giải thích)
   │  POST /api/submit  → gửi họ tên + quizId + lựa chọn từng câu
   ▼
Cloudflare Worker (src/index.js)
   ├─ đọc KiemTra.txt từ repo GitHub qua GitHub Contents API (token fine-grained nằm trong Worker secret)
   ├─ chấm điểm ở máy chủ, kiểm tra quizId
   └─ ghi ketqua/<UTC>-<ngẫu nhiên>.json lên repo GitHub rồi trả điểm + số câu đúng + giờ nộp
```

Luồng chi tiết:

1. **Tải đề:** Worker đọc `KiemTra.txt` từ nhánh `main`, phân tích ở máy chủ, băm nội dung (tiêu đề + câu hỏi + lựa chọn + đáp án) thành `quizId` SHA-256 rồi mới trả đề đã ẩn đáp án/giải thích xuống trình duyệt.
2. **Làm bài:** học sinh nhập họ tên, chọn đáp án từng câu, có thể chuyển qua lại bằng nút hoặc danh sách câu, thấy tiến độ đã trả lời. Nếu bấm nộp khi còn câu trống, web cảnh báo và nhảy tới câu trống đầu tiên. Hộp thoại xác nhận hiện tên và số câu đã làm trước khi nộp.
3. **Nộp bài:** Worker đọc lại đề hiện tại, so khớp `quizId` (nếu đề vừa bị sửa → lỗi `409 QUIZ_CHANGED`, học sinh tải lại trang), kiểm tra đủ đáp án từng câu, chấm điểm, tạo file kết quả mới và ghi lên GitHub.
4. **Lưu kết quả:** mỗi bài nộp = một file mới `ketqua/<YYYYMMDDTHHMMSSmmmZ>-<6 hex>.json` (một commit), không ghi đè, không cần đọc trước file cũ nên nhiều học sinh nộp cùng lúc không xung đột.
5. **Khi lỗi ghi GitHub:** học sinh nhận thông báo lỗi, bài làm vẫn giữ nguyên trên màn hình để bấm nộp lại; hệ thống không bao giờ báo thành công giả.
6. **Sau khi nộp:** màn hình cảm ơn hiển thị họ tên, điểm thang 10, số câu đúng/tổng số câu và thời gian nộp (giờ Việt Nam). Không hiển thị đáp án đúng hay giải thích.

## 4. Vì sao chọn kiến trúc này

| Phương án | Ưu điểm | Nhược điểm | Kết luận |
|---|---|---|---|
| GitHub Pages thuần + token GitHub nhúng trong JavaScript | Chỉ cần GitHub | Token công khai cho mọi người, ai cũng sửa/xóa được repo; GitHub tự thu hồi token lộ; chấm điểm ở trình duyệt phải gửi đáp án xuống máy học sinh | Không dùng |
| GitHub Pages + Google Apps Script + Google Sheet | Quen thuộc, ghi đồng thời tốt | Thêm nền tảng Google, cấu hình quyền/cORS nhiều bước, phải xuất Excel dù không cần | Không chọn |
| Worker ghi trực tiếp một file Excel trên GitHub | Kết quả gọn trong 1 file | Phải đọc–sửa–ghi kèm `sha`, dễ xung đột khi cả lớp nộp cùng lúc, cần thư viện xử lý `.xlsx` | Không chọn |
| **Worker full-stack + mỗi bài một file JSON (đã chọn)** | Một nền tảng Cloudflare + GitHub; token chỉ ở máy chủ; chấm điểm máy chủ; không xung đột ghi; không cần Excel | Kết quả là nhiều file JSON, giáo viên xem trên GitHub (chưa có giao diện quản trị) | **Đã chọn** |

## 5. Bảo mật và giới hạn cần biết

- **Token GitHub:** fine-grained PAT, chỉ chọn đúng 1 repo, quyền `Contents: Read and write`, lưu trong secret của Worker (`wrangler secret put GITHUB_TOKEN`), không gửi xuống trình duyệt, không commit lên repo. Token hết hạn thì tạo token mới và cập nhật secret.
- **Đáp án trên trang làm bài:** API không trả `answer`, `explanation` hay `correctAnswer` ở bất kỳ phản hồi nào; sau khi nộp chỉ trả điểm và số câu đúng.
- **Repo công khai:** khi chọn Public, `KiemTra.txt` (kể cả đáp án, giải thích) và `ketqua/` (họ tên, điểm, lựa chọn từng câu) công khai trên GitHub — đây là lựa chọn đổi lấy thao tác đơn giản và đã được giáo viên chấp nhận. Học sinh chỉ nhận link web, nhưng nếu biết tài khoản GitHub và tìm kiếm vẫn có thể xem repo. Nếu muốn che dữ liệu khỏi GitHub, chỉ cần chuyển repo sang Private, không phải sửa code.
- **Ai có link đều làm bài được:** không có đăng nhập/mã lớp; học sinh có thể nhập tên khác hoặc nộp lại nhiều lần — mỗi lượt tạo thêm một file kết quả có giờ nộp và `id` riêng để giáo viên đối chiếu. Không giới hạn 1 lượt/em, không lưu thời gian làm từng câu.
- **Không sửa `KiemTra.txt` khi học sinh đang làm bài:** các em sẽ gặp lỗi `QUIZ_CHANGED` và phải tải lại trang, làm lại từ đầu.
- **Hạn mức:** GitHub API cho phép 5.000 request/giờ/token; mỗi lượt tải đề dùng 1 request, mỗi lượt nộp dùng 2 request nên một lớp dưới 30 học sinh còn rất xa ngưỡng. Gói Free của Cloudflare Workers cũng vượt xa nhu cầu một lớp học.
- **Mất mạng / GitHub lỗi:** `GET /api/quiz` báo `QUIZ_UNAVAILABLE` (502) kèm nút **Thử lại**; `POST /api/submit` báo `SAVE_FAILED` (502), giữ nguyên bài làm để học sinh bấm nộp lại.

## 6. Dữ liệu

### 6.1. `KiemTra.txt`

- Dòng bắt đầu bằng `#` là ghi chú; dòng trống bỏ qua.
- `TIEU DE: ...` (không bắt buộc, đặt trước câu hỏi đầu tiên).
- Mỗi câu một khối: `CAU <số>: ...`, đủ 3 lựa chọn `A.`, `B.`, `C.`, một dòng `DAP AN: A|B|C`, có thể có `GIAI THICH: ...` (không bắt buộc).
- Web tự đếm số khối `CAU` theo thứ tự trong file; thêm/bớt câu bằng cách thêm/xóa cả khối. File sai định dạng → API báo `QUIZ_INVALID` kèm số dòng và mô tả lỗi.
- File phải lưu UTF-8; hiện cố định 3 lựa chọn A/B/C.

### 6.2. File kết quả `ketqua/<id>.json`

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

- `score = round(correctCount / totalQuestions × 10 × 100) / 100` (thang 10, làm tròn 2 chữ số thập phân).
- `answers` có đủ mọi câu: số thứ tự, nội dung câu, lựa chọn học sinh chọn (`selected`, `selectedText`), đáp án đúng (`correctAnswer`) và `isCorrect`.
- `answers` chỉ tồn tại trong file kết quả trên GitHub, không bao giờ trả về trình duyệt sau khi nộp.

## 7. Những gì đã hoàn thành và kiểm chứng (15/12/2026)

| Hạng mục | Tệp / kết quả |
|---|---|
| Đề mẫu 10 câu Toán lớp 3, 3 lựa chọn, có đáp án + giải thích | `KiemTra.txt` (đã kiểm tra cấu trúc, 0 lỗi) |
| Worker + phân tích đề + GitHub client | `src/index.js`, `src/quiz-parser.js`, `src/github.js` |
| Giao diện tiếng Việt responsive | `public/index.html`, `styles.css`, `app.js`, `config.js`, `favicon.svg`, `_headers` |
| Kiểm thử tự động | `tests/quiz-parser.test.mjs`, `tests/worker.test.mjs` — **16/16 đạt** |
| Chạy thử toàn bộ ở máy không cần tài khoản | `scripts/mock-github.mjs` + `wrangler dev`, kết quả mẫu trong `demo-data/ketqua/` |
| Đóng gói thử | `wrangler deploy --dry-run` thành công (6 tệp tĩnh + Worker) |
| Hướng dẫn triển khai | `README.md` |

Kết quả kiểm chứng thực tế:

- `npm test`: 16/16 bài đạt — phân tích đề hợp lệ và 11 trường hợp sai định dạng, chống rò rỉ đáp án/giải thích/token trong `/api/quiz` và `/api/submit`, lưu đúng file JSON, các mã lỗi 400/409/413/415/500/502, CORS chỉ mở cho origin khai báo, định tuyến API và tệp tĩnh.
- `npm run check`: không lỗi cú pháp.
- Chạy thử trình duyệt với mock GitHub: nhập tên (chặn tên rỗng/không hợp lệ), làm 10 câu, cảnh báo khi còn câu trống và nhảy tới câu trống đầu tiên, hộp thoại xác nhận, nộp thành công 10/10 và 7/10, file kết quả chứa đúng họ tên + điểm + lựa chọn từng câu; khi giả lập lỗi lưu GitHub, web báo lỗi đỏ, giữ nguyên đáp án và cho nộp lại; sau khi nộp không có đáp án/giải thích trong DOM; bố cục hiển thị tốt ở 800px và 1024px; trang tĩnh có đủ header CSP, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`.

**Chưa thực hiện được:** deploy lên Cloudflare và ghi kết quả thật lên GitHub của giáo viên, vì cần tài khoản Cloudflare và repo/PAT của giáo viên.

## 8. Việc giáo viên cần làm để đưa lên mạng

1. Tạo repo GitHub **Public** (hoặc Private) và đưa `KiemTra.txt` lên gốc repo (chỉ cần file này).
2. Tạo fine-grained PAT chỉ cho repo đó, quyền `Contents: Read and write`.
3. Điền `GITHUB_OWNER`, `GITHUB_REPO` (và `GITHUB_BRANCH` nếu khác `main`) trong `wrangler.jsonc`.
4. Trên máy: `npx wrangler login` → `npx wrangler secret put GITHUB_TOKEN` (dán token) → `npm run deploy`.
5. Mở link `https://kiemtra-lop3.<tài-khoản>.workers.dev`, kiểm tra `/api/health`, nộp thử 1 bài và xem file mới trong `ketqua/` trên GitHub; sau đó gửi link Worker cho học sinh.

Chi tiết từng bước xem `README.md` mục 5. Sau khi deploy, laptop/tải máy giáo viên có thể tắt; web chạy trên hạ tầng Cloudflare và dữ liệu nằm trên GitHub.

## 9. Rủi ro và cách xử lý

| Rủi ro | Mức độ | Cách xử lý |
|---|---|---|
| Học sinh tò mò tìm thấy repo công khai và xem đáp án | Đã chấp nhận | Nếu đổi ý, chuyển repo sang Private trên GitHub — không cần sửa code hay deploy lại. |
| Lộ token GitHub | Thấp | Token chỉ nằm trong Worker secret; không dán vào file được commit; hết hạn thì tạo token mới, cập nhật secret. |
| Sửa `KiemTra.txt` giữa giờ làm bài | Thấp | `quizId` đổi → API trả `409 QUIZ_CHANGED`, web hiện nút **Tải lại đề**. |
| GitHub tạm lỗi hoặc token hết hạn lúc nộp bài | Thấp | Web báo `SAVE_FAILED`, giữ nguyên bài làm để nộp lại; cập nhật token nếu hết hạn. |
| Nộp trùng / nhập tên người khác | Thấp | Mỗi lượt nộp là một file riêng có giờ + `id`; giáo viên đối chiếu danh sách lớp và thời gian nộp. Có thể bổ sung mã lớp/giới hạn lượt sau nếu cần. |
| Học sinh mở tab khác hoặc tra cứu khi làm bài | Thấp | Giám sát trong lớp; hệ thống không lưu thời gian từng câu. |
| Quá tải khi cả lớp nộp cùng lúc | Rất thấp | Mỗi bài một file riêng, không ghi đè; quy mô dưới 30 học sinh nằm xa giới hạn GitHub/Cloudflare. |
