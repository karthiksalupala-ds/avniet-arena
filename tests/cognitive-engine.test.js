// ==============================================================
// AVNIET ARENA — COGNITIVE ASSESSMENT ENGINE AUTOMATED TEST SUITE
// Run with: node tests/cognitive-engine.test.js
// ==============================================================

const assert = require('assert');
const {
  registry,
  DIFFICULTIES,
  QuestionValidator,
  AdaptiveDifficultyEngine,
  ScoringEngine
} = require('../src/cognitive');
const { GameSessionManager, sanitizeQuestionForClient } = require('../src/cognitive/sessionManager');
const { evaluateExpressionTokens } = require('../src/cognitive/games/numericalDeduction');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`✅ ${name}`);
  } catch (err) {
    console.error(`❌ ${name}:`, err.message);
    process.exitCode = 1;
  }
}

console.log('==================================================');
console.log('🧪 AVNIET ARENA — COGNITIVE ENGINE TEST SUITE');
console.log('==================================================');

// 1. Game Registry
test('Game Registry registers all 3 initial independent games', () => {
  const games = registry.list(true);
  const ids = games.map(g => g.id);
  assert(ids.includes('latin_square'), 'Missing latin_square');
  assert(ids.includes('switch_challenge'), 'Missing switch_challenge');
  assert(ids.includes('numerical_deduction'), 'Missing numerical_deduction');
  games.forEach(g => {
    assert(g.cognitiveSkill, `Missing cognitiveSkill for ${g.id}`);
    assert.deepStrictEqual(g.supportedDifficulties, DIFFICULTIES);
  });
});

test('Game Registry supports enabling and disabling individual games', () => {
  registry.setEnabled('switch_challenge', false);
  assert.strictEqual(registry.list(false).some(g => g.id === 'switch_challenge'), false);
  registry.setEnabled('switch_challenge', true);
  assert.strictEqual(registry.list(false).some(g => g.id === 'switch_challenge'), true);
});

// 2. Generators & Validators across Easy, Medium, Hard
for (const gameId of ['latin_square', 'switch_challenge', 'numerical_deduction']) {
  for (const diff of DIFFICULTIES) {
    test(`${gameId} generates & validates 5 ${diff} questions with unique solutions`, () => {
      const mod = registry.get(gameId);
      const seen = new Set();
      for (let i = 0; i < 5; i++) {
        const q = QuestionValidator.generateVerified(mod, diff, { seenFingerprints: seen });
        const check = QuestionValidator.validate(mod, q, diff);
        assert.strictEqual(check.valid, true, check.errors.join(', '));
        assert.strictEqual(mod.validateAnswer(q, q.solution), true);
      }
    });
  }
}

test('Numerical Deduction respects mathematical precedence and brackets', () => {
  assert.strictEqual(evaluateExpressionTokens('(4 + 6) × 3 - 5'), 25);
  assert.strictEqual(evaluateExpressionTokens('4 + 6 × 3 - 5'), 17);
  assert.strictEqual(evaluateExpressionTokens('10 ÷ 3'), null, 'Non-integer division must be rejected');
  assert.strictEqual(evaluateExpressionTokens('10 ÷ 0'), null, 'Division by zero must be rejected');
});

// 3. Adaptive Difficulty Engine boundaries
test('AdaptiveDifficultyEngine transitions across all policy boundaries', () => {
  const engine = new AdaptiveDifficultyEngine({ mode: 'adaptive', startingDifficulty: 'Easy' });

  // Easy -> 1 correct -> stays Easy
  let t = engine.recordAttempt(true, 1200);
  assert.strictEqual(t.nextDifficulty, 'Easy');
  assert.strictEqual(t.transitioned, false);

  // Easy -> 2 consecutive correct -> Medium
  t = engine.recordAttempt(true, 1100);
  assert.strictEqual(t.nextDifficulty, 'Medium');
  assert.strictEqual(t.transitioned, true);

  // Medium -> 2 consecutive correct -> Hard
  engine.recordAttempt(true, 1000);
  t = engine.recordAttempt(true, 1000);
  assert.strictEqual(t.nextDifficulty, 'Hard');
  assert.strictEqual(t.transitioned, true);

  // Hard -> 2 consecutive correct -> clamped at Hard
  engine.recordAttempt(true, 900);
  t = engine.recordAttempt(true, 900);
  assert.strictEqual(t.nextDifficulty, 'Hard');
  assert.strictEqual(t.transitioned, false);

  // Hard -> 2 consecutive wrong -> Medium
  engine.recordAttempt(false, 2000);
  t = engine.recordAttempt(false, 2000);
  assert.strictEqual(t.nextDifficulty, 'Medium');
  assert.strictEqual(t.transitioned, true);

  // Medium -> 2 consecutive wrong -> Easy
  engine.recordAttempt(false, 2000);
  t = engine.recordAttempt(false, 2000);
  assert.strictEqual(t.nextDifficulty, 'Easy');
  assert.strictEqual(t.transitioned, true);

  // Easy -> 2 consecutive wrong -> clamped at Easy
  engine.recordAttempt(false, 2000);
  t = engine.recordAttempt(false, 2000);
  assert.strictEqual(t.nextDifficulty, 'Easy');
  assert.strictEqual(t.transitioned, false);
});

// 4. Fixed Assessment Mode
test('Fixed mode never changes difficulty automatically', () => {
  const engine = new AdaptiveDifficultyEngine({ mode: 'fixed', startingDifficulty: 'Medium' });
  for (let i = 0; i < 6; i++) {
    const t = engine.recordAttempt(true, 1000);
    assert.strictEqual(t.nextDifficulty, 'Medium');
    assert.strictEqual(t.transitioned, false);
  }
});

// 5. Scoring Engine
test('ScoringEngine applies difficulty multipliers without guessing reward', () => {
  const scorer = new ScoringEngine({ basePoints: 10 });
  const r1 = scorer.recordAttempt({ difficulty: 'Easy', isCorrect: true, responseTimeMs: 1200 });
  assert.strictEqual(r1.pointsDelta, 10);
  const r2 = scorer.recordAttempt({ difficulty: 'Hard', isCorrect: true, responseTimeMs: 1500 });
  assert.strictEqual(r2.pointsDelta, 20);
  const r3 = scorer.recordAttempt({ difficulty: 'Hard', isCorrect: false, responseTimeMs: 500 });
  assert.strictEqual(r3.pointsDelta, 0);
  const summary = scorer.getSummary();
  assert.strictEqual(summary.totalScore, 30);
  assert.strictEqual(summary.rawCorrect, 2);
  assert.strictEqual(summary.rawIncorrect, 1);
  assert.strictEqual(summary.accuracyPct, 66.7);
});

// 6. Security, Sanitization, Authorization, Recovery & Duplicate Prevention
test('Answer keys are stripped before reaching browser', () => {
  const q = QuestionValidator.generateVerified(registry.get('latin_square'), 'Easy');
  const safe = sanitizeQuestionForClient(q);
  assert.strictEqual(safe.solution, undefined, 'solution must never be exposed');
  assert.strictEqual(safe.fingerprint, undefined);
});

test('Session authorization rejects non-LIVE exam', () => {
  const res = GameSessionManager.startOrResumeSession({
    exam: { id: 'EXAM-DRAFT-TEST', title: 'Draft', status: 'DRAFT' },
    student: { roll: '24TEST001', branch: 'CSE', batch: '2028' }
  });
  assert.strictEqual(res.status, 403);
});

test('Server-side validation, session recovery, risk signals & duplicate prevention', () => {
  const examId = `EXAM-TEST-${Date.now()}`;
  const roll = `24QA${Date.now().toString().slice(-4)}`;
  const exam = {
    id: examId,
    title: 'QA Cognitive Test',
    status: 'LIVE',
    gameDriver: 'numerical_deduction',
    gameConfig: { mode: 'adaptive', startingDifficulty: 'Easy', maxQuestions: 5, durationSeconds: 120 }
  };

  // Start session
  const start = GameSessionManager.startOrResumeSession({ exam, student: { roll, branch: 'CSE', batch: '2028' } });
  assert.strictEqual(start.resumed, false);
  assert.strictEqual(start.session.currentQuestion.solution, undefined);

  // Resume session (refresh recovery)
  const resumed = GameSessionManager.startOrResumeSession({ exam, student: { roll, branch: 'CSE', batch: '2028' } });
  assert.strictEqual(resumed.resumed, true);
  assert.strictEqual(resumed.session.sessionId, start.session.sessionId);

  // Tab switch risk signal does NOT auto-disqualify
  const risk = GameSessionManager.recordRiskSignal({ sessionId: start.session.sessionId, signalType: 'TAB_SWITCH' });
  assert.strictEqual(risk.autoDisqualified, false);

  // Submit answer on server
  const ans = GameSessionManager.submitAnswer({
    sessionId: start.session.sessionId,
    questionId: start.session.currentQuestion.questionId,
    answer: '+'
  });
  assert.strictEqual(typeof ans.isCorrect, 'boolean');
  assert.strictEqual(ans.questionsAnswered, 1);

  // Complete session
  const done = GameSessionManager.completeSession(start.session.sessionId);
  assert.strictEqual(done.duplicate, false);
  assert.strictEqual(done.result.examId, examId);

  // Duplicate submission blocked
  const dupStart = GameSessionManager.startOrResumeSession({ exam, student: { roll, branch: 'CSE', batch: '2028' } });
  assert.strictEqual(dupStart.status, 409);
  assert.strictEqual(dupStart.duplicate, true);
});

// 8. Level 9+ 6x6 Latin Square & Error Classification
test('latin_square generates & validates Level 9 (6x6) puzzles and classifies errors', () => {
  const ls = registry.get('latin_square');
  const q6 = QuestionValidator.generateVerified(ls, 'Hard', { level: 9 });
  assert.strictEqual(q6.gridSize, 6);
  assert.strictEqual(q6.choices.length, 6);
  assert.strictEqual(ls.classifyError(q6, q6.solution), null);

  // Pick a symbol present in target row (if any) to verify row_collision
  const { r, c } = q6.targetPos;
  const rowSym = q6.grid[r].find((cell, idx) => idx !== c && cell && cell !== '?' && cell !== '');
  if (rowSym) {
    assert.strictEqual(ls.classifyError(q6, rowSym), 'row_collision');
  }
});

// 9. Numeric Level (+1/-1) Progression & AI Coach Feedback
test('Numeric level progression (+1/-1 floor 1) and AI coach feedback work end-to-end', () => {
  const engine = new AdaptiveDifficultyEngine({ mode: 'adaptive', useNumericLevels: true, startingLevel: 1 });
  engine.recordAttempt(true, 1500);
  assert.strictEqual(engine.currentLevel, 2);
  engine.recordAttempt(true, 1500);
  assert.strictEqual(engine.currentLevel, 3);
  assert.strictEqual(engine.currentDifficulty, 'Medium');
  engine.recordAttempt(false, 1500);
  assert.strictEqual(engine.currentLevel, 2);
  assert.strictEqual(engine.currentDifficulty, 'Easy');
  engine.recordAttempt(false, 1500);
  engine.recordAttempt(false, 1500);
  assert.strictEqual(engine.currentLevel, 1);

  const feedback = GameSessionManager.buildCoachFeedback({
    peakLevel: 6,
    accuracyPct: 88,
    rawCorrect: 10,
    totalAttempts: 12,
    errorBreakdown: { row_collision: 2, col_collision: 0, logic_chain_fail: 0 },
    avgCorrectMs: 4200,
    avgWrongMs: 1800
  });
  assert.ok(feedback.includes('Level 6'));
  assert.ok(feedback.includes('row collisions'));
});

console.log(`\n🎉 Test Summary: ${passed} passed.`);
