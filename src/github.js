/**
 * Giao tiếp với GitHub REST API bằng token chỉ nằm ở phía máy chủ (Worker secret).
 * Repo riêng tư lưu KiemTra.txt và các file kết quả JSON.
 */

const PLACEHOLDER_OWNER = 'your-github-username';
const PLACEHOLDER_REPO = 'your-private-repo';
const GITHUB_API_VERSION = '2022-11-28';

export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ConfigError';
  }
}

export class GitHubError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'GitHubError';
    this.status = status;
  }
}

function normalizeRepoPath(value, variableName) {
  if (typeof value !== 'string') {
    throw new ConfigError(`${variableName} không hợp lệ.`);
  }
  const cleaned = value.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const parts = cleaned.split('/');
  if (!cleaned || parts.some((part) => !part || part === '.' || part === '..')) {
    throw new ConfigError(`${variableName} không hợp lệ.`);
  }
  return parts.join('/');
}

/**
 * Đọc và kiểm tra cấu hình GitHub từ biến môi trường của Worker.
 */
export function getGitHubSettings(env = {}) {
  const token = typeof env.GITHUB_TOKEN === 'string' ? env.GITHUB_TOKEN.trim() : '';
  const owner = typeof env.GITHUB_OWNER === 'string' ? env.GITHUB_OWNER.trim() : '';
  const repo = typeof env.GITHUB_REPO === 'string' ? env.GITHUB_REPO.trim() : '';

  const missing = [];
  if (!token) missing.push('GITHUB_TOKEN');
  if (!owner) missing.push('GITHUB_OWNER');
  if (!repo) missing.push('GITHUB_REPO');
  if (missing.length > 0) {
    throw new ConfigError(`Thiếu cấu hình: ${missing.join(', ')}.`);
  }
  if (owner === PLACEHOLDER_OWNER || repo === PLACEHOLDER_REPO) {
    throw new ConfigError('Chưa điền GITHUB_OWNER / GITHUB_REPO thật trong wrangler.jsonc.');
  }
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner)) {
    throw new ConfigError('GITHUB_OWNER không hợp lệ.');
  }
  if (!/^[A-Za-z0-9._-]+$/.test(repo)) {
    throw new ConfigError('GITHUB_REPO không hợp lệ.');
  }

  const branch = (typeof env.GITHUB_BRANCH === 'string' ? env.GITHUB_BRANCH.trim() : '') || 'main';
  const quizPath = normalizeRepoPath(
    typeof env.QUIZ_PATH === 'string' && env.QUIZ_PATH.trim() ? env.QUIZ_PATH : 'KiemTra.txt',
    'QUIZ_PATH',
  );
  const resultsDir = normalizeRepoPath(
    typeof env.RESULTS_DIR === 'string' && env.RESULTS_DIR.trim() ? env.RESULTS_DIR : 'ketqua',
    'RESULTS_DIR',
  );
  const apiBase = (
    (typeof env.GITHUB_API_BASE === 'string' && env.GITHUB_API_BASE.trim()) || 'https://api.github.com'
  ).replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(apiBase)) {
    throw new ConfigError('GITHUB_API_BASE không hợp lệ.');
  }

  return { token, owner, repo, branch, quizPath, resultsDir, apiBase };
}

function encodeRepoPath(path) {
  return path.split('/').map((segment) => encodeURIComponent(segment)).join('/');
}

function contentsUrl(settings, path) {
  return `${settings.apiBase}/repos/${encodeURIComponent(settings.owner)}/${encodeURIComponent(
    settings.repo,
  )}/contents/${encodeRepoPath(path)}`;
}

function baseHeaders(settings, accept) {
  return {
    Accept: accept,
    Authorization: `Bearer ${settings.token}`,
    'X-GitHub-Api-Version': GITHUB_API_VERSION,
    'User-Agent': 'kiemtra-lop3-worker',
  };
}

async function requestGitHub(settings, url, options) {
  try {
    return await fetch(url, options);
  } catch (error) {
    throw new GitHubError(0, `Không kết nối được GitHub API: ${error?.message || String(error)}`);
  }
}

async function readErrorDetail(response) {
  try {
    return (await response.text()).replace(/\s+/g, ' ').trim().slice(0, 300);
  } catch {
    return '';
  }
}

export function toBase64Utf8(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]);
  }
  return btoa(binary);
}

/**
 * Đọc nội dung text của một file trong repo (dùng media type raw của GitHub).
 */
export async function readRepoTextFile(settings, filePath) {
  const url = `${contentsUrl(settings, filePath)}?ref=${encodeURIComponent(settings.branch)}`;
  const response = await requestGitHub(settings, url, {
    method: 'GET',
    headers: baseHeaders(settings, 'application/vnd.github.raw+json'),
  });

  if (!response.ok) {
    const detail = await readErrorDetail(response);
    throw new GitHubError(
      response.status,
      `Không đọc được ${filePath} từ GitHub (HTTP ${response.status})${detail ? `: ${detail}` : ''}`,
    );
  }
  return response.text();
}

/**
 * Tạo file mới trong repo. File kết quả luôn có tên duy nhất nên không cần sha.
 */
export async function createRepoFile(settings, filePath, content, commitMessage) {
  const url = contentsUrl(settings, filePath);
  const body = JSON.stringify({
    message: commitMessage,
    content: toBase64Utf8(content),
    branch: settings.branch,
  });

  const response = await requestGitHub(settings, url, {
    method: 'PUT',
    headers: {
      ...baseHeaders(settings, 'application/vnd.github+json'),
      'Content-Type': 'application/json',
    },
    body,
  });

  if (!response.ok) {
    const detail = await readErrorDetail(response);
    throw new GitHubError(
      response.status,
      `Không ghi được ${filePath} lên GitHub (HTTP ${response.status})${detail ? `: ${detail}` : ''}`,
    );
  }

  try {
    return await response.json();
  } catch {
    return null;
  }
}
