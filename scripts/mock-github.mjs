/**
 * Mock GitHub Contents API để chạy thử toàn bộ web ở máy (không cần token thật).
 * Chạy: npm run mock:github
 * Dữ liệu kết quả mô phỏng được ghi vào demo-data/ketqua/.
 */
import { createServer } from 'node:http';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const demoDir = path.join(projectRoot, 'demo-data');
const demoResultsDir = path.join(demoDir, 'ketqua');
const quizFile = path.join(projectRoot, 'KiemTra.txt');
const port = Number(process.env.MOCK_GITHUB_PORT || 8788);
const host = '127.0.0.1';
const MAX_BODY_BYTES = 1024 * 1024;

await rm(demoDir, { recursive: true, force: true });
await mkdir(demoResultsDir, { recursive: true });

function sendJson(response, status, payload) {
  const body = JSON.stringify(payload);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  response.end(body);
}

async function readBody(request) {
  const chunks = [];
  let total = 0;
  for await (const chunk of request) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      const error = new Error('Payload quá lớn');
      error.code = 'TOO_LARGE';
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, `http://${host}:${port}`);
    const auth = request.headers.authorization || '';
    if (!auth.startsWith('Bearer ') || auth.slice(7).trim().length === 0) {
      return sendJson(response, 401, { message: 'Bad credentials (mock cần Authorization: Bearer ...)' });
    }

    const match = url.pathname.match(/^\/repos\/([^/]+)\/([^/]+)\/contents\/(.+)$/);
    if (!match) {
      return sendJson(response, 404, { message: 'Not Found' });
    }

    const filePath = match[3]
      .split('/')
      .map((segment) => decodeURIComponent(segment))
      .join('/');

    if (request.method === 'GET') {
      if (filePath !== 'KiemTra.txt') {
        return sendJson(response, 404, { message: 'Not Found' });
      }
      const content = await readFile(quizFile, 'utf8');
      response.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Length': Buffer.byteLength(content, 'utf8'),
      });
      return response.end(content);
    }

    if (request.method === 'PUT') {
      if (!filePath.startsWith('ketqua/')) {
        return sendJson(response, 422, { message: 'Mock chỉ cho ghi vào thư mục ketqua/' });
      }
      const fileName = filePath.slice('ketqua/'.length);
      if (!/^[A-Za-z0-9._-]+\.json$/.test(fileName)) {
        return sendJson(response, 422, { message: 'Tên file không hợp lệ' });
      }

      const rawBody = await readBody(request);
      let payload;
      try {
        payload = JSON.parse(rawBody);
      } catch {
        return sendJson(response, 400, { message: 'Invalid JSON' });
      }
      if (!payload || typeof payload.content !== 'string') {
        return sendJson(response, 422, { message: 'Thiếu nội dung file (content)' });
      }

      const destination = path.join(demoResultsDir, fileName);
      try {
        await stat(destination);
        return sendJson(response, 422, { message: "sha wasn't supplied" });
      } catch {
        // File chưa tồn tại: ghi mới.
      }

      const content = Buffer.from(payload.content, 'base64');
      await writeFile(destination, content);
      console.log(`[mock-github] Đã lưu demo-data/ketqua/${fileName}`);
      return sendJson(response, 201, {
        content: { path: filePath, html_url: `mock://ketqua/${fileName}` },
        commit: { message: payload.message || '' },
      });
    }

    response.setHeader('Allow', 'GET, PUT');
    return sendJson(response, 405, { message: 'Method Not Allowed' });
  } catch (error) {
    if (error?.code === 'TOO_LARGE') {
      return sendJson(response, 413, { message: 'Payload quá lớn' });
    }
    console.error('[mock-github] Lỗi:', error);
    return sendJson(response, 500, { message: 'Internal mock error' });
  }
});

server.listen(port, host, () => {
  console.log(`[mock-github] Đang chạy tại http://${host}:${port}`);
  console.log('[mock-github] Kết quả mô phỏng ghi vào demo-data/ketqua/');
});
