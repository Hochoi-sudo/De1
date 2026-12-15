import {
  QuizParseError,
  SubmissionError,
  computeQuizId,
  gradeSubmission,
  normalizeStudentName,
  parseQuiz,
  toPublicQuiz,
} from './quiz-parser.js';
import {
  ConfigError,
  GitHubError,
  createRepoFile,
  getGitHubSettings,
  readRepoTextFile,
} from './github.js';

const MAX_SUBMIT_BYTES = 32 * 1024;

class AppError extends Error {
  constructor(status, code, message, details, cause) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.cause = cause;
  }
}

function jsonResponse(payload, status = 200, headers = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    },
  });
}

function errorResponse(status, code, message, headers = {}, details) {
  const error = { code, message };
  if (Array.isArray(details) && details.length > 0) {
    error.details = details;
  }
  return jsonResponse({ ok: false, error }, status, headers);
}

/**
 * Chỉ trả CORS cho các origin được liệt kê trong ALLOWED_ORIGINS.
 * Khi giao diện và API cùng chạy trên một Worker thì không cần CORS.
 */
export function getCorsHeaders(request, env = {}) {
  const origin = request.headers.get('Origin');
  if (!origin) return {};

  const allowedOrigins = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((value) => value.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  if (!allowedOrigins.includes(origin)) return {};

  return {
    'Access-Control-Allow-Origin': origin,
    Vary: 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

export function formatVietnamTime(date) {
  const vietnam = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const pad = (value) => String(value).padStart(2, '0');
  return `${pad(vietnam.getUTCDate())}/${pad(vietnam.getUTCMonth() + 1)}/${vietnam.getUTCFullYear()} ${pad(
    vietnam.getUTCHours(),
  )}:${pad(vietnam.getUTCMinutes())}:${pad(vietnam.getUTCSeconds())}`;
}

function makeResultId(date) {
  const compactTimestamp = date.toISOString().replace(/[-:]/g, '').replace('.', '');
  const randomBytes = crypto.getRandomValues(new Uint8Array(3));
  const randomPart = Array.from(randomBytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${compactTimestamp}-${randomPart}`;
}

async function loadCurrentQuiz(env) {
  const settings = getGitHubSettings(env);

  let source;
  try {
    source = await readRepoTextFile(settings, settings.quizPath);
  } catch (error) {
    if (error instanceof GitHubError) {
      throw new AppError(
        502,
        'QUIZ_UNAVAILABLE',
        'Chưa tải được đề kiểm tra từ GitHub. Giáo viên vui lòng kiểm tra repo, nhánh và quyền token.',
        undefined,
        error,
      );
    }
    throw error;
  }

  const quiz = parseQuiz(source);
  const quizId = await computeQuizId(quiz);
  return { settings, quiz, quizId };
}

async function handleGetQuiz(env, corsHeaders) {
  const { quiz, quizId } = await loadCurrentQuiz(env);
  return jsonResponse({ ok: true, quiz: toPublicQuiz(quiz, quizId) }, 200, corsHeaders);
}

async function handleSubmit(request, env, corsHeaders) {
  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  if (!contentType.startsWith('application/json')) {
    return errorResponse(415, 'UNSUPPORTED_MEDIA_TYPE', 'Yêu cầu phải có Content-Type: application/json.', corsHeaders);
  }

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).length > MAX_SUBMIT_BYTES) {
    return errorResponse(413, 'PAYLOAD_TOO_LARGE', 'Dữ liệu gửi lên quá lớn.', corsHeaders);
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return errorResponse(400, 'INVALID_JSON', 'Dữ liệu gửi lên không phải JSON hợp lệ.', corsHeaders);
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return errorResponse(400, 'INVALID_PAYLOAD', 'Dữ liệu bài làm không hợp lệ.', corsHeaders);
  }

  const studentName = normalizeStudentName(payload.studentName);
  if (!studentName) {
    return errorResponse(
      400,
      'INVALID_NAME',
      'Họ và tên không hợp lệ (cần từ 2 đến 80 ký tự và có chữ cái).',
      corsHeaders,
    );
  }

  if (typeof payload.quizId !== 'string' || !/^[a-f0-9]{64}$/i.test(payload.quizId)) {
    return errorResponse(400, 'INVALID_QUIZ_ID', 'Thiếu mã đề kiểm tra. Vui lòng tải lại trang.', corsHeaders);
  }

  const { settings, quiz, quizId } = await loadCurrentQuiz(env);
  if (payload.quizId.toLowerCase() !== quizId) {
    return errorResponse(
      409,
      'QUIZ_CHANGED',
      'Đề kiểm tra vừa được cập nhật. Vui lòng tải lại trang và làm lại bài.',
      corsHeaders,
    );
  }

  let graded;
  try {
    graded = gradeSubmission(quiz, payload.answers);
  } catch (error) {
    if (error instanceof SubmissionError) {
      return errorResponse(400, 'INVALID_ANSWERS', error.message, corsHeaders);
    }
    throw error;
  }

  const now = new Date();
  const id = makeResultId(now);
  const record = {
    id,
    studentName,
    score: graded.score,
    scoreScale: graded.scoreScale,
    correctCount: graded.correctCount,
    totalQuestions: graded.totalQuestions,
    submittedAt: now.toISOString(),
    submittedAtVietnam: formatVietnamTime(now),
    quizTitle: quiz.title,
    quizId,
    answers: graded.details,
  };

  const resultPath = `${settings.resultsDir}/${id}.json`;
  try {
    await createRepoFile(
      settings,
      resultPath,
      `${JSON.stringify(record, null, 2)}\n`,
      `Lưu kết quả: ${studentName} - ${graded.score}/${graded.scoreScale}`,
    );
  } catch (error) {
    if (error instanceof GitHubError) {
      throw new AppError(
        502,
        'SAVE_FAILED',
        'Chưa lưu được kết quả lên GitHub. Bài làm của em chưa được ghi nhận, vui lòng thử lại.',
        undefined,
        error,
      );
    }
    throw error;
  }

  return jsonResponse(
    {
      ok: true,
      result: {
        id,
        studentName,
        score: graded.score,
        scoreScale: graded.scoreScale,
        correctCount: graded.correctCount,
        totalQuestions: graded.totalQuestions,
        submittedAt: record.submittedAt,
        submittedAtVietnam: record.submittedAtVietnam,
      },
    },
    201,
    corsHeaders,
  );
}

async function handleApi(request, env, path) {
  const corsHeaders = getCorsHeaders(request, env);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  try {
    if (path === '/api/health' && request.method === 'GET') {
      return jsonResponse({ ok: true, service: 'kiemtra-lop3' }, 200, corsHeaders);
    }

    if (path === '/api/quiz') {
      if (request.method !== 'GET') {
        return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.', {
          ...corsHeaders,
          Allow: 'GET, OPTIONS',
        });
      }
      return await handleGetQuiz(env, corsHeaders);
    }

    if (path === '/api/submit') {
      if (request.method !== 'POST') {
        return errorResponse(405, 'METHOD_NOT_ALLOWED', 'Phương thức không được hỗ trợ.', {
          ...corsHeaders,
          Allow: 'POST, OPTIONS',
        });
      }
      return await handleSubmit(request, env, corsHeaders);
    }

    return errorResponse(404, 'NOT_FOUND', 'Không tìm thấy đường dẫn API.', corsHeaders);
  } catch (error) {
    if (error instanceof AppError) {
      console.error(`[${error.code}] ${error.message}`, error.cause || '');
      return errorResponse(error.status, error.code, error.message, corsHeaders, error.details);
    }
    if (error instanceof QuizParseError) {
      console.error('[QUIZ_INVALID]', JSON.stringify(error.issues));
      return errorResponse(
        500,
        'QUIZ_INVALID',
        'File KiemTra.txt chưa đúng định dạng. Giáo viên vui lòng kiểm tra lại.',
        corsHeaders,
        error.issues.slice(0, 20),
      );
    }
    if (error instanceof ConfigError) {
      console.error('[CONFIG_ERROR]', error.message);
      return errorResponse(500, 'CONFIG_ERROR', `Máy chủ chưa được cấu hình đầy đủ: ${error.message}`, corsHeaders);
    }

    console.error('[INTERNAL_ERROR]', error);
    return errorResponse(500, 'INTERNAL_ERROR', 'Có lỗi không mong muốn trên máy chủ. Vui lòng thử lại.', corsHeaders);
  }
}

export default {
  async fetch(request, env = {}) {
    const url = new URL(request.url);
    let path = url.pathname;
    if (path.length > 1) {
      path = path.replace(/\/+$/, '');
    }

    if (path === '/api' || path.startsWith('/api/')) {
      return handleApi(request, env, path);
    }

    if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }

    return new Response('Không tìm thấy trang.', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  },
};
