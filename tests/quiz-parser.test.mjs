import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  QuizParseError,
  SubmissionError,
  computeQuizId,
  gradeSubmission,
  normalizeStudentName,
  parseQuiz,
  toPublicQuiz,
} from '../src/quiz-parser.js';

const quizSource = await readFile(new URL('../KiemTra.txt', import.meta.url), 'utf8');
const SAMPLE_ANSWERS = ['A', 'B', 'B', 'A', 'A', 'C', 'C', 'B', 'C', 'C'];

test('parseQuiz đọc đúng KiemTra.txt mẫu 10 câu', () => {
  const quiz = parseQuiz(quizSource);
  assert.equal(quiz.title, 'Ôn tập Toán lớp 3 - Cuối học kì 1');
  assert.equal(quiz.questions.length, 10);

  quiz.questions.forEach((question, index) => {
    assert.equal(question.number, index + 1);
    assert.ok(question.text.length > 0);
    assert.deepEqual(Object.keys(question.options), ['A', 'B', 'C']);
    assert.ok(['A', 'B', 'C'].includes(question.answer));
    assert.match(question.answer, /^[A-C]$/);
    assert.ok(question.explanation.length > 0);
  });

  assert.deepEqual(
    quiz.questions.map((question) => question.answer),
    SAMPLE_ANSWERS,
  );
  assert.equal(quiz.questions[3].options.A, '783');
  assert.equal(quiz.questions[9].options.C, '72 kg');
});

test('parseQuiz bỏ qua BOM, CRLF, ghi chú và chấp nhận khóa không phân biệt hoa thường', () => {
  const source = '\uFEFF# ghi chú\r\n\r\ntieu de: Đề thử\r\n\r\ncau 5: Câu một?\r\na. Một\r\nb. Hai\r\nc. Ba\r\ndap an: b\r\n\r\nCAU 9: Câu hai?\r\nA. X\r\nB. Y\r\nC. Z\r\nDAP AN: C\r\nGIAI THICH: Vì Z đúng.\r\n';
  const quiz = parseQuiz(source);
  assert.equal(quiz.title, 'Đề thử');
  assert.equal(quiz.questions.length, 2);
  assert.equal(quiz.questions[0].number, 1);
  assert.equal(quiz.questions[1].number, 2);
  assert.equal(quiz.questions[0].answer, 'B');
  assert.equal(quiz.questions[1].explanation, 'Vì Z đúng.');
  assert.deepEqual(quiz.questions[0].options, { A: 'Một', B: 'Hai', C: 'Ba' });
});

test('parseQuiz báo lỗi rõ ràng với đề sai định dạng', () => {
  const cases = [
    ['thiếu lựa chọn C', 'CAU 1: Hỏi?\nA. 1\nB. 2\nDAP AN: A\n', /thiếu C/i],
    ['đáp án ngoài A-C', 'CAU 1: Hỏi?\nA. 1\nB. 2\nC. 3\nDAP AN: D\n', /A, B hoặc C/i],
    ['thiếu đáp án', 'CAU 1: Hỏi?\nA. 1\nB. 2\nC. 3\n', /thiếu đáp án/i],
    ['lựa chọn trùng', 'CAU 1: Hỏi?\nA. 1\nA. 2\nB. 2\nC. 3\nDAP AN: A\n', /bị trùng/i],
    ['lựa chọn D', 'CAU 1: Hỏi?\nA. 1\nB. 2\nC. 3\nD. 4\nDAP AN: A\n', /Chỉ hỗ trợ 3 lựa chọn/i],
    ['lựa chọn rỗng', 'CAU 1: Hỏi?\nA.\nB. 2\nC. 3\nDAP AN: A\n', /chưa có nội dung/i],
    ['nội dung câu rỗng', 'CAU 1:\nA. 1\nB. 2\nC. 3\nDAP AN: A\n', /Câu hỏi chưa có nội dung/i],
    ['dòng lạ', 'CAU 1: Hỏi?\nA. 1\nB. 2\nC. 3\nDòng thừa\nDAP AN: A\n', /Không nhận diện được/i],
    ['câu hỏi xuống dòng', 'CAU 1: Hỏi?\nDòng 2\nA. 1\nB. 2\nC. 3\nDAP AN: A\n', /Không nhận diện được/i],
    ['tiêu đề sau câu hỏi', 'CAU 1: Hỏi?\nA. 1\nB. 2\nC. 3\nDAP AN: A\nTIEU DE: Muộn\n', /trước câu hỏi đầu tiên/i],
    ['không có câu hỏi', '# chỉ có ghi chú\n', /ít nhất 1 câu hỏi/i],
  ];

  for (const [name, source, pattern] of cases) {
    assert.throws(
      () => parseQuiz(source),
      (error) => {
        assert.ok(error instanceof QuizParseError, `${name}: phải là QuizParseError`);
        assert.ok(error.issues.length > 0, `${name}: phải có issues`);
        assert.ok(error.issues.some((issue) => typeof issue.line === 'number' && issue.message.length > 0));
        assert.match(error.issues.map((issue) => issue.message).join(' '), pattern, name);
        return true;
      },
      name,
    );
  }
});

test('toPublicQuiz không chứa đáp án hay giải thích', async () => {
  const quiz = parseQuiz(quizSource);
  const quizId = await computeQuizId(quiz);
  assert.match(quizId, /^[a-f0-9]{64}$/);

  const publicQuiz = toPublicQuiz(quiz, quizId);
  assert.equal(publicQuiz.totalQuestions, 10);
  assert.equal(publicQuiz.quizId, quizId);
  assert.equal(publicQuiz.title, quiz.title);

  const serialized = JSON.stringify(publicQuiz);
  assert.equal(serialized.includes('"answer"'), false);
  assert.equal(serialized.includes('"correctAnswer"'), false);
  assert.equal(serialized.includes('"explanation"'), false);
  assert.equal(serialized.includes('"GIAI THICH"'), false);
  assert.equal(serialized.includes('Số liền sau lớn hơn'), false);
  assert.equal(serialized.includes('783'), true);

  for (const question of publicQuiz.questions) {
    assert.deepEqual(
      question.options.map((option) => option.key),
      ['A', 'B', 'C'],
    );
    assert.deepEqual(Object.keys(question).sort(), ['number', 'options', 'text']);
  }
});

test('computeQuizId ổn định khi chỉ đổi ghi chú hoặc giải thích', async () => {
  const quiz = parseQuiz(quizSource);
  const baseId = await computeQuizId(quiz);

  const noComments = quizSource
    .split('\n')
    .filter((line) => !line.trim().startsWith('#'))
    .join('\n')
    .replace('GIAI THICH: 236 + 547 = 783.', 'GIAI THICH: Giải thích khác.');
  const changedQuiz = parseQuiz(noComments);
  assert.equal(await computeQuizId(changedQuiz), baseId);

  const changedQuestion = parseQuiz(quizSource.replace('236 + 547', '236 + 548'));
  assert.notEqual(await computeQuizId(changedQuestion), baseId);
});

test('gradeSubmission chấm đúng, làm tròn 2 chữ số và trả chi tiết từng câu', () => {
  const quiz = parseQuiz(quizSource);
  const allCorrect = gradeSubmission(quiz, Object.fromEntries(SAMPLE_ANSWERS.map((answer, index) => [String(index + 1), answer])));
  assert.equal(allCorrect.correctCount, 10);
  assert.equal(allCorrect.totalQuestions, 10);
  assert.equal(allCorrect.score, 10);
  assert.equal(allCorrect.scoreScale, 10);
  assert.equal(allCorrect.details.length, 10);
  assert.ok(allCorrect.details.every((detail) => detail.isCorrect));
  assert.equal(allCorrect.details[0].selectedText, '4 896');
  assert.equal(allCorrect.details[0].correctAnswer, 'A');

  const answers = {};
  SAMPLE_ANSWERS.forEach((answer, index) => {
    const question = quiz.questions[index];
    if (index < 7) {
      answers[String(index + 1)] = answer;
    } else {
      answers[String(index + 1)] = Object.keys(question.options).find((key) => key !== answer);
    }
  });
  const sevenCorrect = gradeSubmission(quiz, answers);
  assert.equal(sevenCorrect.correctCount, 7);
  assert.equal(sevenCorrect.score, 7);
  assert.equal(sevenCorrect.details.filter((detail) => detail.isCorrect).length, 7);

  const threeQuestionQuiz = parseQuiz('CAU 1: A?\nA. x\nB. y\nC. z\nDAP AN: A\nCAU 2: B?\nA. x\nB. y\nC. z\nDAP AN: B\nCAU 3: C?\nA. x\nB. y\nC. z\nDAP AN: C\n');
  const partial = gradeSubmission(threeQuestionQuiz, { 1: 'A', 2: 'b', 3: 'A' });
  assert.equal(partial.correctCount, 2);
  assert.equal(partial.score, 6.67);
  assert.equal(partial.details[1].selected, 'B');
  assert.equal(partial.details[2].isCorrect, false);
});

test('gradeSubmission từ chối dữ liệu thiếu, thừa hoặc không hợp lệ', () => {
  const quiz = parseQuiz('CAU 1: Hỏi?\nA. 1\nB. 2\nC. 3\nDAP AN: A\nCAU 2: Hỏi 2?\nA. 1\nB. 2\nC. 3\nDAP AN: B\n');
  assert.throws(() => gradeSubmission(quiz, null), SubmissionError);
  assert.throws(() => gradeSubmission(quiz, []), SubmissionError);
  assert.throws(() => gradeSubmission(quiz, { 1: 'A' }), /đầy đủ/i);
  assert.throws(() => gradeSubmission(quiz, { 1: 'A', 2: 'B', 3: 'C' }), /đầy đủ/i);
  assert.throws(() => gradeSubmission(quiz, { 1: 'A', 2: 'D' }), /không hợp lệ/i);
  assert.throws(() => gradeSubmission(quiz, { 1: 'A', 2: 2 }), /không hợp lệ/i);
});

test('normalizeStudentName chuẩn hóa và kiểm tra họ tên', () => {
  assert.equal(normalizeStudentName('  Nguyễn   Văn   An '), 'Nguyễn Văn An');
  assert.equal(normalizeStudentName('Lê\u200B Thị Hoa'), 'Lê Thị Hoa');
  assert.equal(normalizeStudentName('An'), 'An');
  assert.equal(normalizeStudentName('A'), null);
  assert.equal(normalizeStudentName('   '), null);
  assert.equal(normalizeStudentName('!!! 123'), null);
  assert.equal(normalizeStudentName('Nguyễn\nVăn An'), null);
  assert.equal(normalizeStudentName('a'.repeat(81)), null);
  assert.equal(normalizeStudentName(123), null);
});
