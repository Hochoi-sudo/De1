const API_BASE = String((window.QUIZ_CONFIG && window.QUIZ_CONFIG.apiBase) || '').replace(/\/+$/, '');
const CHOICE_KEYS = ['A', 'B', 'C'];

class ApiError extends Error {
  constructor(message, code = 'API_ERROR', status = 0) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

const state = {
  quiz: null,
  studentName: '',
  currentIndex: 0,
  answers: {},
  submitting: false,
  result: null,
};

const els = {};
const screens = {};

document.addEventListener('DOMContentLoaded', init);

function init() {
  cacheElements();
  bindEvents();
  loadQuiz();
}

function cacheElements() {
  const ids = {
    loadingScreen: 'screen-loading',
    errorScreen: 'screen-error',
    startScreen: 'screen-start',
    quizScreen: 'screen-quiz',
    successScreen: 'screen-success',
    loadErrorMessage: 'load-error-message',
    btnRetryLoad: 'btn-retry-load',
    quizTitle: 'quiz-title',
    metaQuestions: 'meta-questions',
    startForm: 'start-form',
    studentName: 'student-name',
    nameError: 'name-error',
    quizStudentName: 'quiz-student-name',
    progressText: 'progress-text',
    progressPercent: 'progress-percent',
    progressTrack: 'progress-track',
    progressFill: 'progress-fill',
    questionNav: 'question-nav',
    questionCard: 'question-card',
    questionPosition: 'question-position',
    questionStatus: 'question-status',
    questionText: 'question-text',
    questionOptions: 'question-options',
    btnPrev: 'btn-prev',
    btnNext: 'btn-next',
    submitAlert: 'submit-alert',
    submitAlertText: 'submit-alert-text',
    btnReloadQuiz: 'btn-reload-quiz',
    submitCount: 'submit-count',
    submitHint: 'submit-hint',
    btnSubmit: 'btn-submit',
    successTitle: 'success-title',
    successName: 'success-name',
    successScore: 'success-score',
    scoreRing: 'score-ring',
    successCorrect: 'success-correct',
    successTime: 'success-time',
    confirmDialog: 'confirm-dialog',
    confirmSummary: 'confirm-summary',
  };

  for (const [key, id] of Object.entries(ids)) {
    els[key] = document.getElementById(id);
  }

  screens.loading = els.loadingScreen;
  screens.error = els.errorScreen;
  screens.start = els.startScreen;
  screens.quiz = els.quizScreen;
  screens.success = els.successScreen;
}

function bindEvents() {
  els.startForm.addEventListener('submit', handleStartSubmit);
  els.btnRetryLoad.addEventListener('click', loadQuiz);
  els.studentName.addEventListener('input', clearNameError);
  els.btnPrev.addEventListener('click', () => goToQuestion(state.currentIndex - 1));
  els.btnNext.addEventListener('click', () => goToQuestion(state.currentIndex + 1));
  els.btnSubmit.addEventListener('click', handleSubmitClick);
  els.btnReloadQuiz.addEventListener('click', () => window.location.reload());

  els.confirmDialog.addEventListener('close', () => {
    const shouldSubmit = els.confirmDialog.returnValue === 'confirm';
    els.confirmDialog.returnValue = '';
    if (shouldSubmit) {
      submitQuiz();
    }
  });

  els.confirmDialog.addEventListener('click', (event) => {
    if (event.target === els.confirmDialog) {
      els.confirmDialog.close('cancel');
    }
  });
}

function prefersReducedMotion() {
  return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function setScreen(name) {
  for (const [key, node] of Object.entries(screens)) {
    node.hidden = key !== name;
  }
}

async function apiRequest(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, { cache: 'no-store', ...options });
  } catch {
    throw new ApiError('Không thể kết nối đến máy chủ. Vui lòng kiểm tra mạng rồi thử lại.', 'NETWORK_ERROR', 0);
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok || !data || data.ok !== true) {
    const message =
      data && data.error && typeof data.error.message === 'string'
        ? data.error.message
        : 'Máy chủ đang gặp sự cố. Vui lòng thử lại sau.';
    const code = data && data.error && data.error.code ? data.error.code : 'HTTP_ERROR';
    throw new ApiError(message, code, response.status);
  }

  return data;
}

function normalizeQuizPayload(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new ApiError('Dữ liệu đề kiểm tra không hợp lệ. Vui lòng thử lại.', 'INVALID_QUIZ', 0);
  }
  const { quizId, title, questions } = raw;
  if (typeof quizId !== 'string' || !Array.isArray(questions) || questions.length === 0) {
    throw new ApiError('Dữ liệu đề kiểm tra không hợp lệ. Vui lòng thử lại.', 'INVALID_QUIZ', 0);
  }

  const normalizedQuestions = questions.map((question, index) => {
    if (!question || typeof question.text !== 'string' || !Array.isArray(question.options) || question.options.length !== 3) {
      throw new ApiError('Dữ liệu câu hỏi không hợp lệ. Vui lòng thử lại.', 'INVALID_QUIZ', 0);
    }

    const options = question.options.map((option) => {
      if (!option || typeof option.key !== 'string' || typeof option.text !== 'string' || !CHOICE_KEYS.includes(option.key)) {
        throw new ApiError('Dữ liệu lựa chọn không hợp lệ. Vui lòng thử lại.', 'INVALID_QUIZ', 0);
      }
      return { key: option.key, text: option.text };
    });

    if (new Set(options.map((option) => option.key)).size !== 3) {
      throw new ApiError('Dữ liệu lựa chọn không hợp lệ. Vui lòng thử lại.', 'INVALID_QUIZ', 0);
    }
    options.sort((first, second) => CHOICE_KEYS.indexOf(first.key) - CHOICE_KEYS.indexOf(second.key));

    return { number: index + 1, text: question.text, options };
  });

  return {
    quizId,
    title: typeof title === 'string' && title.trim() ? title.trim() : 'Bài kiểm tra',
    totalQuestions: normalizedQuestions.length,
    questions: normalizedQuestions,
  };
}

async function loadQuiz() {
  setScreen('loading');
  window.scrollTo({ top: 0 });

  try {
    const data = await apiRequest('/api/quiz', { headers: { Accept: 'application/json' } });
    const quiz = normalizeQuizPayload(data.quiz);

    state.quiz = quiz;
    state.studentName = '';
    state.currentIndex = 0;
    state.answers = {};
    state.submitting = false;
    state.result = null;

    document.title = quiz.title;
    els.quizTitle.textContent = quiz.title;
    els.metaQuestions.textContent = `${quiz.totalQuestions} câu hỏi`;
    els.studentName.value = '';
    clearNameError();

    setScreen('start');
  } catch (error) {
    els.loadErrorMessage.textContent =
      error instanceof ApiError ? error.message : 'Không thể tải đề kiểm tra. Vui lòng kiểm tra mạng và thử lại.';
    setScreen('error');
  }
}

function validateStudentName(rawValue) {
  const cleaned = String(rawValue || '').replace(/[\u200B-\u200D\uFEFF]/g, '');
  if (/[\u0000-\u001F\u007F]/.test(cleaned)) {
    return { valid: false, message: 'Họ và tên không được chứa ký tự xuống dòng.' };
  }
  const name = cleaned.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!name) return { valid: false, message: 'Em hãy nhập họ và tên trước khi bắt đầu.' };
  if (name.length < 2) return { valid: false, message: 'Họ và tên cần có ít nhất 2 ký tự.' };
  if (name.length > 80) return { valid: false, message: 'Họ và tên không được dài quá 80 ký tự.' };
  if (!/\p{L}/u.test(name)) return { valid: false, message: 'Họ và tên cần có chữ cái, ví dụ: Nguyễn Minh Anh.' };
  return { valid: true, name };
}

function clearNameError() {
  els.nameError.hidden = true;
  els.nameError.textContent = '';
  els.studentName.removeAttribute('aria-invalid');
}

function handleStartSubmit(event) {
  event.preventDefault();
  if (!state.quiz) return;

  const validation = validateStudentName(els.studentName.value);
  if (!validation.valid) {
    els.nameError.textContent = validation.message;
    els.nameError.hidden = false;
    els.studentName.setAttribute('aria-invalid', 'true');
    els.studentName.focus();
    return;
  }

  clearNameError();
  state.studentName = validation.name;
  state.answers = {};
  state.currentIndex = 0;
  state.submitting = false;
  state.result = null;

  els.quizStudentName.textContent = state.studentName;
  setScreen('quiz');
  renderQuiz();
  window.scrollTo({ top: 0 });
}

function renderQuiz() {
  els.quizStudentName.textContent = state.studentName;
  buildNavigator();
  renderQuestion({ focus: false, scroll: false });
  updateNavigatorState();
  updateProgress();
  hideSubmitAlert();
}

function buildNavigator() {
  els.questionNav.replaceChildren();
  state.quiz.questions.forEach((question, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'nav-btn';
    button.textContent = String(index + 1);
    button.addEventListener('click', () => goToQuestion(index));
    els.questionNav.append(button);
  });
}

function renderQuestion({ focus = false, scroll = false } = {}) {
  const { quiz, currentIndex } = state;
  if (!quiz) return;

  const question = quiz.questions[currentIndex];
  const selected = state.answers[question.number];
  const answered = Boolean(selected);

  els.questionPosition.textContent = `Câu ${currentIndex + 1} / ${quiz.totalQuestions}`;
  els.questionText.textContent = question.text;
  els.questionStatus.textContent = answered ? 'Đã trả lời' : 'Chưa trả lời';
  els.questionStatus.classList.toggle('is-answered', answered);

  els.questionOptions.replaceChildren();
  for (const option of question.options) {
    const label = document.createElement('label');
    label.className = 'option';
    if (selected === option.key) {
      label.classList.add('is-selected');
    }

    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'answer';
    input.value = option.key;
    input.checked = selected === option.key;
    input.addEventListener('change', () => selectAnswer(question.number, option.key));

    const letter = document.createElement('span');
    letter.className = 'option-letter';
    letter.textContent = option.key;
    letter.setAttribute('aria-hidden', 'true');

    const text = document.createElement('span');
    text.className = 'option-text';
    text.textContent = option.text;

    label.append(input, letter, text);
    els.questionOptions.append(label);
  }

  els.btnPrev.disabled = currentIndex === 0;
  els.btnNext.hidden = currentIndex >= quiz.totalQuestions - 1;

  if (scroll) {
    els.questionCard.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'start',
    });
  }
  if (focus) {
    els.questionText.focus({ preventScroll: true });
  }
}

function selectAnswer(questionNumber, key) {
  state.answers[questionNumber] = key;

  for (const label of els.questionOptions.querySelectorAll('.option')) {
    const input = label.querySelector('input');
    label.classList.toggle('is-selected', Boolean(input) && input.value === key);
  }

  els.questionStatus.textContent = 'Đã trả lời';
  els.questionStatus.classList.add('is-answered');

  if (!els.submitAlert.hidden && els.submitAlert.classList.contains('is-warning')) {
    hideSubmitAlert();
  }

  updateNavigatorState();
  updateProgress();
}

function goToQuestion(index, { focus = true, scroll = true } = {}) {
  if (!state.quiz) return;
  if (index < 0 || index >= state.quiz.questions.length) return;

  state.currentIndex = index;
  renderQuestion({ focus, scroll });
  updateNavigatorState();
  updateProgress();
}

function updateNavigatorState() {
  if (!state.quiz) return;
  const buttons = els.questionNav.querySelectorAll('.nav-btn');
  buttons.forEach((button, index) => {
    const question = state.quiz.questions[index];
    const answered = Boolean(state.answers[question.number]);
    const current = index === state.currentIndex;

    button.classList.toggle('is-answered', answered);
    button.classList.toggle('is-current', current);
    button.setAttribute('aria-current', current ? 'true' : 'false');
    button.setAttribute(
      'aria-label',
      `Câu ${index + 1}${answered ? ', đã trả lời' : ', chưa trả lời'}${current ? ', đang xem' : ''}`,
    );
  });
}

function updateProgress() {
  if (!state.quiz) return;
  const total = state.quiz.questions.length;
  const answered = state.quiz.questions.filter((question) => Boolean(state.answers[question.number])).length;
  const percent = total > 0 ? Math.round((answered / total) * 100) : 0;

  els.progressText.textContent = `Đã trả lời ${answered}/${total} câu`;
  els.progressPercent.textContent = `${percent}%`;
  els.progressTrack.setAttribute('aria-valuenow', String(percent));
  els.progressFill.style.width = `${percent}%`;

  if (answered === total) {
    els.submitCount.textContent = `Đã trả lời đủ ${total}/${total} câu`;
    els.submitHint.textContent = 'Em có thể kiểm tra lại trước khi nộp bài.';
  } else {
    els.submitCount.textContent = `${answered}/${total} câu đã trả lời`;
    els.submitHint.textContent = 'Hãy trả lời hết các câu trước khi nộp bài.';
  }
}

function showSubmitAlert(message, { type = 'error', showReload = false } = {}) {
  els.submitAlertText.textContent = message;
  els.submitAlert.classList.toggle('is-error', type === 'error');
  els.submitAlert.classList.toggle('is-warning', type === 'warning');
  els.submitAlert.hidden = false;
  els.btnReloadQuiz.hidden = !showReload;
}

function hideSubmitAlert() {
  els.submitAlert.hidden = true;
  els.submitAlertText.textContent = '';
  els.btnReloadQuiz.hidden = true;
  els.submitAlert.classList.remove('is-error', 'is-warning');
}

function handleSubmitClick() {
  if (state.submitting || !state.quiz) return;

  const missing = state.quiz.questions.filter((question) => !state.answers[question.number]);
  if (missing.length > 0) {
    const firstMissingIndex = state.quiz.questions.findIndex((question) => !state.answers[question.number]);
    goToQuestion(firstMissingIndex);
    showSubmitAlert(
      `Em còn ${missing.length} câu chưa trả lời. Hãy hoàn thành tất cả câu hỏi trước khi nộp bài.`,
      { type: 'warning' },
    );
    return;
  }

  hideSubmitAlert();
  els.confirmSummary.textContent = `Học sinh: ${state.studentName}\nEm đã trả lời đủ ${state.quiz.totalQuestions}/${state.quiz.totalQuestions} câu.`;

  if (typeof els.confirmDialog.showModal === 'function') {
    els.confirmDialog.returnValue = '';
    els.confirmDialog.showModal();
  } else if (window.confirm(`Nộp bài với tên ${state.studentName}?`)) {
    submitQuiz();
  }
}

async function submitQuiz() {
  if (state.submitting || !state.quiz) return;

  state.submitting = true;
  els.btnSubmit.disabled = true;
  els.btnSubmit.textContent = 'Đang nộp bài...';
  els.btnPrev.disabled = true;
  els.btnNext.disabled = true;
  els.questionOptions.querySelectorAll('input').forEach((input) => {
    input.disabled = true;
  });
  hideSubmitAlert();

  try {
    const answers = {};
    for (const question of state.quiz.questions) {
      answers[String(question.number)] = state.answers[question.number];
    }

    const data = await apiRequest('/api/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        studentName: state.studentName,
        quizId: state.quiz.quizId,
        answers,
      }),
    });

    if (!data.result) {
      throw new ApiError('Máy chủ trả về kết quả không hợp lệ. Vui lòng thử lại.', 'INVALID_RESPONSE', 0);
    }

    state.result = data.result;
    showSuccess(data.result);
  } catch (error) {
    const isApiError = error instanceof ApiError;
    const message = isApiError ? error.message : 'Không thể gửi bài. Vui lòng kiểm tra mạng và thử lại.';
    const showReload = isApiError && error.code === 'QUIZ_CHANGED';
    showSubmitAlert(message, { type: 'error', showReload });
    els.submitAlert.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'nearest',
    });
  } finally {
    state.submitting = false;
    els.btnSubmit.disabled = false;
    els.btnSubmit.textContent = 'Nộp bài';
    els.btnPrev.disabled = state.currentIndex === 0;
    els.btnNext.disabled = false;
    els.questionOptions.querySelectorAll('input').forEach((input) => {
      input.disabled = false;
    });
  }
}

function formatScore(value) {
  if (Number.isInteger(value)) return String(value);
  return value.toFixed(2).replace(/0+$/, '').replace('.', ',');
}

function showSuccess(result) {
  const score = Number(result.score);
  const scale = Number(result.scoreScale) || 10;
  const safeScore = Number.isFinite(score) ? Math.max(0, Math.min(scale, score)) : 0;
  const ratio = Math.max(0, Math.min(1, safeScore / scale));

  els.successName.textContent = result.studentName || state.studentName;
  els.successScore.textContent = formatScore(safeScore);
  els.scoreRing.style.setProperty('--score-angle', `${ratio * 360}deg`);
  els.successCorrect.textContent = `${result.correctCount}/${result.totalQuestions} câu`;
  els.successTime.textContent = result.submittedAtVietnam || '';

  setScreen('success');
  window.scrollTo({ top: 0, behavior: 'auto' });
  els.successTitle.focus({ preventScroll: true });
}
