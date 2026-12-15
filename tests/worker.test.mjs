import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../src/index.js';

const quizSource = await readFile(new URL('../KiemTra.txt', import.meta.url), 'utf8');
const SAMPLE_ANSWERS = ['A', 'B', 'B', 'A', 'A', 'C', 'C', 'B', 'C', 'C'];
const CORRECT_ANSWERS = Object.fromEntries(SAMPLE_ANSWERS.map((answer, index) => [String(index + 1), answer]));
const WRONG_CHOICE = { A: 'B', B: 'A', C: 'A' };
const TOKEN = 'github_pat_test_secret_123';

function makeEnv(overrides = {}) {
  return {
    GITHUB_TOKEN: TOKEN,
    GITHUB_OWNER: 'co-giao',
    GITHUB_REPO: 'de-toan-3',
    GITHUB_BRANCH: 'main',
    QUIZ_PATH: 'KiemTra.txt',
    RESULTS_DIR: 'ketqua',
    ...overrides,
  };
}

function installGitHubMock(t, { quizText = quizSource, readStatus = 200, writeStatus = 201 } = {}) {
  const calls = [];
  const writes = [];
  const originalFetch = globalThis.fetch;

  globalThis.fetch = async (url, options = {}) => {
    const requestUrl = new URL(String(url));
    const method = (options.method || 'GET').toUpperCase();
    const headers = options.headers || {};
    calls.push({ method, url: requestUrl, headers });

    if (requestUrl.origin !== 'https://api.github.com') {
      throw new Error(`Unexpected origin: ${requestUrl.origin}`);
    }

    if (requestUrl.pathname === '/repos/co-giao/de-toan-3/contents/KiemTra.txt' && method === 'GET') {
      if (readStatus !== 200) {
        return new Response(JSON.stringify({ message: 'Mock read error' }), {
          status: readStatus,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(quizText, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    }

    const putMatch = requestUrl.pathname.match(/^\/repos\/co-giao\/de-toan-3\/contents\/(ketqua\/[^/]+)$/);
    if (putMatch && method === 'PUT') {
      const body = JSON.parse(options.body);
      const filePath = putMatch[1]
        .split('/')
        .map((segment) => decodeURIComponent(segment))
        .join('/');
      const content = Buffer.from(body.content, 'base64').toString('utf8');
      writes.push({ url: requestUrl, headers, body, filePath, content });

      if (writeStatus !== 201) {
        return new Response(JSON.stringify({ message: 'Mock write error' }), {
          status: writeStatus,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ content: { path: filePath, html_url: `mock://${filePath}` } }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    return new Response(JSON.stringify({ message: 'Not Found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  return { calls, writes };
}

async function fetchQuiz(env) {
  const response = await worker.fetch(new Request('https://quiz.example/api/quiz'), env);
  return { response, body: await response.json() };
}

function submitRequest(payload, headers = {}) {
  return new Request('https://quiz.example/api/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
  });
}

test('GET /api/quiz trả đề đã ẩn đáp án, giải thích và token', async (t) => {
  const env = makeEnv();
  const mock = installGitHubMock(t);

  const { response, body } = await fetchQuiz(env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(body.ok, true);
  assert.equal(body.quiz.title, 'Ôn tập Toán lớp 3 - Cuối học kì 1');
  assert.equal(body.quiz.totalQuestions, 10);
  assert.match(body.quiz.quizId, /^[a-f0-9]{64}$/);
  assert.equal(body.quiz.questions.length, 10);
  for (const question of body.quiz.questions) {
    assert.deepEqual(
      question.options.map((option) => option.key),
      ['A', 'B', 'C'],
    );
  }

  const serialized = JSON.stringify(body);
  for (const forbidden of ['"answer"', '"correctAnswer"', '"explanation"', 'Số liền sau lớn hơn', TOKEN, 'github_pat']) {
    assert.equal(serialized.includes(forbidden), false, `Không được lộ: ${forbidden}`);
  }

  assert.equal(mock.calls.length, 1);
  assert.equal(mock.calls[0].headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(mock.calls[0].headers.Accept, 'application/vnd.github.raw+json');
  assert.equal(mock.calls[0].url.searchParams.get('ref'), 'main');
});

test('POST /api/submit chấm điểm, lưu đủ tên/điểm/lựa chọn từng câu vào file JSON mới', async (t) => {
  const env = makeEnv();
  const mock = installGitHubMock(t);
  const { body: quizBody } = await fetchQuiz(env);

  const answers = { ...CORRECT_ANSWERS };
  for (const questionNumber of ['8', '9', '10']) {
    answers[questionNumber] = WRONG_CHOICE[answers[questionNumber]];
  }

  const response = await worker.fetch(
    submitRequest({ studentName: '  Nguyễn   Văn   An ', quizId: quizBody.quiz.quizId, answers }),
    env,
  );
  assert.equal(response.status, 201);
  assert.equal(response.headers.get('cache-control'), 'no-store');

  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.result.studentName, 'Nguyễn Văn An');
  assert.equal(body.result.score, 7);
  assert.equal(body.result.scoreScale, 10);
  assert.equal(body.result.correctCount, 7);
  assert.equal(body.result.totalQuestions, 10);
  assert.match(body.result.submittedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.match(body.result.submittedAtVietnam, /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/);

  const serializedResponse = JSON.stringify(body);
  for (const forbidden of ['"answers"', '"correctAnswer"', 'Số liền sau lớn hơn', TOKEN, 'github_pat']) {
    assert.equal(serializedResponse.includes(forbidden), false, `Response không được lộ: ${forbidden}`);
  }

  assert.equal(mock.writes.length, 1);
  const write = mock.writes[0];
  assert.match(write.filePath, /^ketqua\/\d{8}T\d{9}Z-[a-f0-9]{6}\.json$/);
  assert.equal(write.headers.Authorization, `Bearer ${TOKEN}`);
  assert.equal(write.headers['Content-Type'], 'application/json');
  assert.equal(write.body.branch, 'main');
  assert.match(write.body.message, /Nguyễn Văn An/);
  assert.match(write.body.message, /7\/10/);

  const record = JSON.parse(write.content);
  assert.equal(record.id, body.result.id);
  assert.equal(record.studentName, 'Nguyễn Văn An');
  assert.equal(record.score, 7);
  assert.equal(record.scoreScale, 10);
  assert.equal(record.correctCount, 7);
  assert.equal(record.totalQuestions, 10);
  assert.equal(record.quizTitle, quizBody.quiz.title);
  assert.equal(record.quizId, quizBody.quiz.quizId);
  assert.ok(!Number.isNaN(Date.parse(record.submittedAt)));
  assert.match(record.submittedAtVietnam, /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/);
  assert.equal(record.answers.length, 10);

  record.answers.forEach((item, index) => {
    const expectedSelected = answers[String(index + 1)];
    assert.equal(item.number, index + 1);
    assert.ok(item.question.length > 0);
    assert.equal(item.selected, expectedSelected);
    assert.ok(item.selectedText.length > 0);
    assert.equal(item.correctAnswer, SAMPLE_ANSWERS[index]);
    assert.equal(item.isCorrect, expectedSelected === SAMPLE_ANSWERS[index]);
  });
  assert.equal(record.answers.filter((item) => item.isCorrect).length, 7);
});

test('POST /api/submit từ chối bài thiếu câu, thừa câu, mã đề cũ hoặc tên không hợp lệ', async (t) => {
  t.mock.method(console, 'error', () => {});
  const env = makeEnv();
  const mock = installGitHubMock(t);
  const { body: quizBody } = await fetchQuiz(env);
  const quizId = quizBody.quiz.quizId;

  const missingOne = { ...CORRECT_ANSWERS };
  delete missingOne['10'];
  let response = await worker.fetch(submitRequest({ studentName: 'Nguyễn Văn An', quizId, answers: missingOne }), env);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'INVALID_ANSWERS');

  response = await worker.fetch(
    submitRequest({ studentName: 'Nguyễn Văn An', quizId, answers: { ...CORRECT_ANSWERS, 11: 'A' } }),
    env,
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'INVALID_ANSWERS');

  response = await worker.fetch(
    submitRequest({ studentName: 'Nguyễn Văn An', quizId, answers: { ...CORRECT_ANSWERS, 1: 'D' } }),
    env,
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'INVALID_ANSWERS');

  response = await worker.fetch(
    submitRequest({ studentName: 'Nguyễn Văn An', quizId: 'a'.repeat(64), answers: CORRECT_ANSWERS }),
    env,
  );
  assert.equal(response.status, 409);
  assert.equal((await response.json()).error.code, 'QUIZ_CHANGED');

  for (const badName of ['A', '   ', '!!! 123', 'Nguyễn\nVăn An', 123]) {
    response = await worker.fetch(submitRequest({ studentName: badName, quizId, answers: CORRECT_ANSWERS }), env);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error.code, 'INVALID_NAME');
  }

  response = await worker.fetch(submitRequest({ studentName: 'Nguyễn Văn An', quizId, answers: null }), env);
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'INVALID_ANSWERS');

  assert.equal(mock.writes.length, 0);
});

test('POST /api/submit kiểm tra Content-Type, JSON và giới hạn kích thước', async (t) => {
  const env = makeEnv();
  installGitHubMock(t);

  let response = await worker.fetch(
    new Request('https://quiz.example/api/submit', { method: 'POST', body: '{}' }),
    env,
  );
  assert.equal(response.status, 415);
  assert.equal((await response.json()).error.code, 'UNSUPPORTED_MEDIA_TYPE');

  response = await worker.fetch(
    new Request('https://quiz.example/api/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json',
    }),
    env,
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'INVALID_JSON');

  response = await worker.fetch(
    submitRequest({ studentName: 'Nguyễn Văn An', padding: 'x'.repeat(40 * 1024) }),
    env,
  );
  assert.equal(response.status, 413);
  assert.equal((await response.json()).error.code, 'PAYLOAD_TOO_LARGE');
});

test('Nếu GitHub không ghi được kết quả thì báo lỗi, không báo thành công giả', async (t) => {
  t.mock.method(console, 'error', () => {});
  const env = makeEnv();
  const mock = installGitHubMock(t, { writeStatus: 500 });
  const { body: quizBody } = await fetchQuiz(env);

  const response = await worker.fetch(
    submitRequest({ studentName: 'Nguyễn Văn An', quizId: quizBody.quiz.quizId, answers: CORRECT_ANSWERS }),
    env,
  );
  assert.equal(response.status, 502);
  const body = await response.json();
  assert.equal(body.ok, false);
  assert.equal(body.error.code, 'SAVE_FAILED');
  assert.match(body.error.message, /chưa được ghi nhận/i);
  assert.equal(JSON.stringify(body).includes(TOKEN), false);
  assert.equal(mock.writes.length, 1);
});

test('Lỗi đọc GitHub, đề sai định dạng và thiếu cấu hình trả mã lỗi phù hợp', async (t) => {
  t.mock.method(console, 'error', () => {});

  const rawQuizResponse = (env) => worker.fetch(new Request('https://quiz.example/api/quiz'), env);

  let mock = installGitHubMock(t, { readStatus: 404 });
  let response = await rawQuizResponse(makeEnv());
  assert.equal(response.status, 502);
  let body = await response.json();
  assert.equal(body.error.code, 'QUIZ_UNAVAILABLE');
  assert.equal(JSON.stringify(body).includes(TOKEN), false);
  assert.equal(mock.writes.length, 0);

  mock = installGitHubMock(t, { quizText: 'CAU 1: Hỏi?\nA. 1\nB. 2\nDAP AN: A\n' });
  response = await rawQuizResponse(makeEnv());
  assert.equal(response.status, 500);
  body = await response.json();
  assert.equal(body.error.code, 'QUIZ_INVALID');
  assert.ok(Array.isArray(body.error.details));
  assert.ok(body.error.details.some((issue) => issue.line >= 1 && /thiếu C/i.test(issue.message)));

  mock = installGitHubMock(t);
  response = await rawQuizResponse(makeEnv({ GITHUB_TOKEN: '' }));
  assert.equal(response.status, 500);
  body = await response.json();
  assert.equal(body.error.code, 'CONFIG_ERROR');
  assert.match(body.error.message, /GITHUB_TOKEN/);

  response = await rawQuizResponse(makeEnv({ GITHUB_OWNER: 'your-github-username' }));
  assert.equal(response.status, 500);
  body = await response.json();
  assert.equal(body.error.code, 'CONFIG_ERROR');
  assert.equal(mock.writes.length, 0);
});

test('CORS chỉ mở cho origin nằm trong ALLOWED_ORIGINS', async (t) => {
  const env = makeEnv({ ALLOWED_ORIGINS: 'https://co-giao.github.io, https://lop3.example' });
  installGitHubMock(t);

  const preflight = await worker.fetch(
    new Request('https://quiz.example/api/submit', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://co-giao.github.io',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
    }),
    env,
  );
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), 'https://co-giao.github.io');
  assert.match(preflight.headers.get('access-control-allow-methods'), /POST/);
  assert.match(preflight.headers.get('access-control-allow-headers'), /Content-Type/);

  const allowed = await worker.fetch(
    new Request('https://quiz.example/api/health', { headers: { Origin: 'https://co-giao.github.io' } }),
    env,
  );
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://co-giao.github.io');
  assert.equal(allowed.headers.get('vary'), 'Origin');

  const disallowed = await worker.fetch(
    new Request('https://quiz.example/api/health', { headers: { Origin: 'https://evil.example' } }),
    env,
  );
  assert.equal(disallowed.status, 200);
  assert.equal(disallowed.headers.get('access-control-allow-origin'), null);
  assert.equal(disallowed.headers.get('vary'), null);

  const noOrigin = await worker.fetch(new Request('https://quiz.example/api/health'), env);
  assert.equal(noOrigin.status, 200);
  assert.equal(noOrigin.headers.get('access-control-allow-origin'), null);
});

test('Định tuyến API, phương thức sai và file tĩnh', async (t) => {
  const env = makeEnv();
  installGitHubMock(t);

  let response = await worker.fetch(new Request('https://quiz.example/api/health'), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, service: 'kiemtra-lop3' });

  response = await worker.fetch(new Request('https://quiz.example/api/quiz', { method: 'POST' }), env);
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'GET, OPTIONS');
  assert.equal((await response.json()).error.code, 'METHOD_NOT_ALLOWED');

  response = await worker.fetch(new Request('https://quiz.example/api/submit'), env);
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('allow'), 'POST, OPTIONS');

  response = await worker.fetch(new Request('https://quiz.example/api/unknown'), env);
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error.code, 'NOT_FOUND');

  const { response: trailingSlashResponse } = await fetchQuiz(env);
  assert.equal(trailingSlashResponse.status, 200);
  response = await worker.fetch(new Request('https://quiz.example/api/quiz/'), env);
  assert.equal(response.status, 200);

  const envWithAssets = {
    ...env,
    ASSETS: {
      fetch: async (request) => new Response(`asset:${new URL(request.url).pathname}`, { status: 200 }),
    },
  };
  response = await worker.fetch(new Request('https://quiz.example/'), envWithAssets);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), 'asset:/');
});
