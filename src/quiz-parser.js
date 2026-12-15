/**
 * Phân tích KiemTra.txt, tạo dữ liệu đề công khai (không kèm đáp án)
 * và chấm điểm bài làm ở phía máy chủ.
 */

export const CHOICE_KEYS = Object.freeze(['A', 'B', 'C']);
export const NAME_MAX_LENGTH = 80;

export class QuizParseError extends Error {
  constructor(issues) {
    super(`Đề kiểm tra có ${issues.length} lỗi định dạng.`);
    this.name = 'QuizParseError';
    this.issues = issues;
  }
}

export class SubmissionError extends Error {
  constructor(message, code = 'INVALID_ANSWERS') {
    super(message);
    this.name = 'SubmissionError';
    this.code = code;
  }
}

/**
 * Đọc nội dung KiemTra.txt.
 * Quy ước:
 *   TIEU DE: ...
 *   CAU 1: ...
 *   A. ...
 *   B. ...
 *   C. ...
 *   DAP AN: A
 *   GIAI THICH: ... (không bắt buộc)
 * Dòng bắt đầu bằng # và dòng trống được bỏ qua.
 * Số câu hiển thị được đánh lại theo thứ tự các khối CAU trong file.
 */
export function parseQuiz(source) {
  if (typeof source !== 'string') {
    throw new QuizParseError([{ line: 1, message: 'Nội dung đề không hợp lệ.' }]);
  }

  const issues = [];
  const addIssue = (line, message) => issues.push({ line, message });

  const normalized = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const rawBlocks = [];
  let title = '';
  let titleSeen = false;
  let block = null;

  const finishBlock = () => {
    if (!block) return;

    const missing = CHOICE_KEYS.filter((key) => !(key in block.options));
    if (!block.text) addIssue(block.startLine, 'Câu hỏi chưa có nội dung sau "CAU <số>:".');
    if (missing.length > 0) {
      addIssue(block.startLine, `Câu hỏi phải có đủ 3 lựa chọn A, B, C (thiếu ${missing.join(', ')}).`);
    }
    if (!block.answer) {
      addIssue(block.startLine, 'Câu hỏi thiếu đáp án đúng (DAP AN: A, B hoặc C).');
    } else if (!(block.answer in block.options)) {
      addIssue(block.startLine, `Đáp án ${block.answer} không khớp với lựa chọn nào.`);
    }

    if (block.text && block.answer && missing.length === 0 && block.answer in block.options) {
      rawBlocks.push({
        text: block.text,
        options: { A: block.options.A, B: block.options.B, C: block.options.C },
        answer: block.answer,
        explanation: block.explanation ?? '',
      });
    }
    block = null;
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim();
    const lineNumber = index + 1;
    if (!line || line.startsWith('#')) continue;

    let match;

    if ((match = line.match(/^TIEU DE\s*:\s*(.*)$/i))) {
      const value = match[1].trim();
      if (titleSeen) {
        addIssue(lineNumber, 'Dòng TIEU DE bị lặp lại.');
      } else if (block || rawBlocks.length > 0) {
        addIssue(lineNumber, 'TIEU DE phải đặt trước câu hỏi đầu tiên.');
      } else if (!value) {
        addIssue(lineNumber, 'Tiêu đề (TIEU DE:) không được để trống.');
      } else {
        title = value;
        titleSeen = true;
      }
      continue;
    }

    if ((match = line.match(/^CAU\s+(\d+)\s*:\s*(.*)$/i))) {
      finishBlock();
      block = {
        startLine: lineNumber,
        text: match[2].trim(),
        options: {},
        answer: null,
        answerSeen: false,
        explanation: null,
        explanationSeen: false,
      };
      continue;
    }

    if (!block) {
      addIssue(lineNumber, 'Không nhận diện được dòng này. Kiểm tra tiêu đề, số câu hoặc nội dung bị xuống dòng.');
      continue;
    }

    if ((match = line.match(/^([A-Z])\.\s*(.*)$/i))) {
      const key = match[1].toUpperCase();
      const value = match[2].trim();
      if (!CHOICE_KEYS.includes(key)) {
        addIssue(lineNumber, `Chỉ hỗ trợ 3 lựa chọn A, B, C (gặp lựa chọn ${key}).`);
      } else if (!value) {
        addIssue(lineNumber, `Lựa chọn ${key} chưa có nội dung.`);
      } else if (Object.prototype.hasOwnProperty.call(block.options, key)) {
        addIssue(lineNumber, `Lựa chọn ${key} bị trùng.`);
      } else {
        block.options[key] = value;
      }
      continue;
    }

    if ((match = line.match(/^DAP AN\s*:\s*(.*)$/i))) {
      if (block.answerSeen) {
        addIssue(lineNumber, 'Mỗi câu chỉ được có một dòng DAP AN.');
        continue;
      }
      block.answerSeen = true;
      const value = match[1].trim().toUpperCase();
      if (!/^[A-C]$/.test(value)) {
        addIssue(lineNumber, 'Đáp án đúng phải là một chữ cái A, B hoặc C (ví dụ: DAP AN: B).');
        continue;
      }
      block.answer = value;
      continue;
    }

    if ((match = line.match(/^GIAI THICH\s*:\s*(.*)$/i))) {
      if (block.explanationSeen) {
        addIssue(lineNumber, 'Mỗi câu chỉ được có một dòng GIAI THICH.');
        continue;
      }
      block.explanationSeen = true;
      block.explanation = match[1].trim();
      continue;
    }

    addIssue(
      lineNumber,
      'Không nhận diện được dòng này. Mỗi ý phải nằm trên một dòng và bắt đầu bằng CAU, A., B., C., DAP AN hoặc GIAI THICH.',
    );
  }

  finishBlock();

  if (rawBlocks.length === 0 && issues.length === 0) {
    addIssue(1, 'File đề phải có ít nhất 1 câu hỏi (ví dụ: CAU 1: ...).');
  }
  if (issues.length > 0) {
    throw new QuizParseError(issues);
  }

  const questions = rawBlocks.map((item, index) => ({
    number: index + 1,
    text: item.text,
    options: item.options,
    answer: item.answer,
    explanation: item.explanation,
  }));

  return {
    title: title || 'Bài kiểm tra',
    questions,
  };
}

/**
 * Mã đề ổn định theo nội dung câu hỏi + đáp án (không tính ghi chú/giải thích).
 */
export async function computeQuizId(quiz) {
  const canonical = {
    title: quiz.title,
    questions: quiz.questions.map((question) => ({
      number: question.number,
      text: question.text,
      options: question.options,
      answer: question.answer,
    })),
  };
  const bytes = new TextEncoder().encode(JSON.stringify(canonical));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Dữ liệu gửi xuống trình duyệt: tuyệt đối không chứa answer/explanation.
 */
export function toPublicQuiz(quiz, quizId) {
  return {
    quizId,
    title: quiz.title,
    totalQuestions: quiz.questions.length,
    questions: quiz.questions.map((question) => ({
      number: question.number,
      text: question.text,
      options: CHOICE_KEYS.map((key) => ({ key, text: question.options[key] })),
    })),
  };
}

/**
 * Chấm bài ở máy chủ. Trả về chi tiết từng câu để lưu kết quả.
 */
export function gradeSubmission(quiz, answers) {
  if (answers === null || typeof answers !== 'object' || Array.isArray(answers)) {
    throw new SubmissionError('Dữ liệu câu trả lời không hợp lệ.');
  }

  const expectedKeys = quiz.questions.map((question) => String(question.number));
  const actualKeys = Object.keys(answers);
  if (actualKeys.length !== expectedKeys.length || actualKeys.some((key) => !expectedKeys.includes(key))) {
    throw new SubmissionError('Vui lòng trả lời đầy đủ tất cả các câu hỏi trước khi nộp bài.');
  }

  const details = quiz.questions.map((question) => {
    const raw = answers[String(question.number)];
    const selected = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
    if (!CHOICE_KEYS.includes(selected) || !(selected in question.options)) {
      throw new SubmissionError(`Câu ${question.number}: lựa chọn không hợp lệ.`);
    }
    return {
      number: question.number,
      question: question.text,
      selected,
      selectedText: question.options[selected],
      correctAnswer: question.answer,
      isCorrect: selected === question.answer,
    };
  });

  const totalQuestions = details.length;
  const correctCount = details.filter((item) => item.isCorrect).length;
  const score = Math.round((correctCount / totalQuestions) * 1000) / 100;

  return {
    correctCount,
    totalQuestions,
    score,
    scoreScale: 10,
    details,
  };
}

/**
 * Chuẩn hóa họ tên học sinh. Trả về null nếu không hợp lệ.
 */
export function normalizeStudentName(value) {
  if (typeof value !== 'string') return null;
  if (/[\u0000-\u001F\u007F]/.test(value)) return null;

  const name = value
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();

  if (name.length < 2 || name.length > NAME_MAX_LENGTH) return null;
  if (!/\p{L}/u.test(name)) return null;
  return name;
}
