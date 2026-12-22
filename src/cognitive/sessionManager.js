// ==============================================================
// AVNIET ARENA — SERVER-SIDE COGNITIVE SESSION & ANALYTICS MANAGER
// Handles authorization, session persistence/recovery, answer
// validation (never exposing keys to browser), duplicate submission
// prevention, risk-signal logging, and candidate analytics.
// ==============================================================

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const {
  registry,
  QuestionValidator,
  AdaptiveDifficultyEngine,
  ScoringEngine
} = require('./index');

const DATA_DIR = path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
const SESSIONS_FILE = path.join(DATA_DIR, 'game_sessions.json');
const RESULTS_FILE = path.join(DATA_DIR, 'candidate_game_results.json');

let sessionsCache = null;
let resultsCache = null;

function loadJson(file, fallback) {
  try {
    if (fs.existsSync(file)) {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    }
  } catch (e) {}
  return fallback;
}

const pendingWrites = new Map();
function scheduleJsonSave(file, getData) {
  if (pendingWrites.has(file)) return;
  const timer = setTimeout(() => {
    pendingWrites.delete(file);
    try {
      const data = getData();
      if (data) {
        fs.promises.writeFile(file, JSON.stringify(data), 'utf8').catch(() => {});
      }
    } catch (e) {}
  }, 200);
  if (typeof timer.unref === 'function') timer.unref();
  pendingWrites.set(file, timer);
}

/**
 * Strip answer keys / solutions before sending any question to the browser.
 */
function sanitizeQuestionForClient(q) {
  if (!q) return null;
  const { solution, operations, fingerprint, ...safe } = q;
  return safe;
}

class GameSessionManager {
  static getSessionsMap() {
    if (!sessionsCache) {
      sessionsCache = loadJson(SESSIONS_FILE, {});
    }
    return sessionsCache;
  }

  static persistSessions() {
    if (sessionsCache) scheduleJsonSave(SESSIONS_FILE, () => sessionsCache);
  }

  static getResultsList() {
    if (!resultsCache) {
      resultsCache = loadJson(RESULTS_FILE, []);
    }
    return resultsCache;
  }

  static persistResults() {
    if (resultsCache) scheduleJsonSave(RESULTS_FILE, () => resultsCache);
  }

  /**
   * Verify candidate & exam authorization, prevent duplicate completed submissions,
   * and either resume an active session (for refresh/network recovery) or start a new one.
   */
  static startOrResumeSession({ exam, student, requestedGameId }) {
    if (!student || !student.roll || student.roll.trim().length < 3) {
      return { error: 'Valid candidate hall ticket / roll number is required.', status: 400 };
    }

    const roll = student.roll.trim().toUpperCase();
    const examId = exam ? exam.id : 'EXAM-AVN-2026-COG';

    if (exam && exam.status && exam.status !== 'LIVE') {
      return { error: `Assessment '${exam.title}' is currently ${exam.status} and not open for attempts.`, status: 403 };
    }

    // Check duplicate completed submission
    const results = this.getResultsList();
    const alreadySubmitted = results.find(
      r => r.examId === examId && r.roll === roll
    );
    if (alreadySubmitted) {
      return {
        error: `Duplicate submission blocked: Candidate ${roll} has already completed ${examId}.`,
        status: 409,
        duplicate: true,
        existingResult: alreadySubmitted
      };
    }

    const sessions = this.getSessionsMap();
    // Resume active in-progress session for (examId, roll)
    const activeSession = Object.values(sessions).find(
      s => s.examId === examId && s.roll === roll && s.status === 'IN_PROGRESS'
    );

    if (activeSession) {
      const elapsedSec = Math.floor((Date.now() - new Date(activeSession.startedAt).getTime()) / 1000);
      const remainingSeconds = Math.max(0, activeSession.durationSeconds - elapsedSec);
      const currentQ = activeSession.currentQuestion;
      return {
        resumed: true,
        session: {
          sessionId: activeSession.sessionId,
          examId: activeSession.examId,
          gameId: activeSession.gameId,
          mode: activeSession.adaptiveState.policy.mode,
          currentDifficulty: activeSession.adaptiveState.currentDifficulty,
          currentLevel: activeSession.adaptiveState.currentLevel || 1,
          peakLevel: activeSession.adaptiveState.peakLevel || 1,
          durationSeconds: activeSession.durationSeconds,
          remainingSeconds,
          maxQuestions: activeSession.maxQuestions,
          questionsAnswered: activeSession.attempts.length,
          scoreSummary: activeSession.scoringState,
          currentQuestion: sanitizeQuestionForClient(currentQ),
          gameMeta: this.getPublicGameMeta(activeSession.gameId)
        }
      };
    }

    // Resolve game configuration from exam or request
    const gameConfig = (exam && exam.gameConfig) ? exam.gameConfig : {};
    const gameId = requestedGameId || (exam && exam.gameDriver) || gameConfig.gameId || 'latin_square';
    const gameModule = registry.get(gameId);
    if (!gameModule || !gameModule.enabled) {
      return { error: `Cognitive game '${gameId}' is not available or disabled.`, status: 400 };
    }

    const mode = gameConfig.mode || 'adaptive';
    const startingDifficulty = gameConfig.startingDifficulty || 'Easy';
    const durationSeconds = gameConfig.durationSeconds || ((exam && exam.durationMinutes) ? exam.durationMinutes * 60 : gameModule.timeConfig.defaultDurationSeconds);
    const maxQuestions = gameConfig.maxQuestions || 25;

    const useNumericLevels = gameId === 'latin_square';
    const defaultStartLevel = startingDifficulty === 'Hard' ? 6 : (startingDifficulty === 'Medium' ? 3 : 1);
    const adaptiveEngine = new AdaptiveDifficultyEngine({
      mode,
      startingDifficulty,
      minDifficulty: gameConfig.minDifficulty || 'Easy',
      maxDifficulty: gameConfig.maxDifficulty || 'Hard',
      consecutiveCorrectThreshold: gameConfig.consecutiveCorrectThreshold || 2,
      consecutiveWrongThreshold: gameConfig.consecutiveWrongThreshold || 2,
      useNumericLevels,
      startingLevel: gameConfig.startingLevel || defaultStartLevel
    });

    const scoringEngine = new ScoringEngine({
      ...gameModule.scoringConfig,
      ...(gameConfig.scoringConfig || {}),
      useLevelParScoring: useNumericLevels
    });

    const seenFingerprints = new Set();
    const firstQuestion = QuestionValidator.generateVerified(
      gameModule,
      adaptiveEngine.currentDifficulty,
      { seenFingerprints, level: adaptiveEngine.currentLevel }
    );

    const sessionId = `GS-${crypto.randomBytes(6).toString('hex')}`;
    const sessionRecord = {
      sessionId,
      examId,
      examTitle: exam ? exam.title : gameModule.name,
      roll,
      branch: student.branch || 'CSE',
      batch: student.batch || '2028',
      gameId,
      status: 'IN_PROGRESS',
      durationSeconds,
      maxQuestions,
      startedAt: new Date().toISOString(),
      questionIssuedAt: Date.now(),
      seenFingerprints: Array.from(seenFingerprints),
      adaptiveState: adaptiveEngine.getState(),
      scoringState: scoringEngine.getSummary(),
      currentQuestion: firstQuestion,
      attempts: [],
      riskSignals: []
    };

    sessions[sessionId] = sessionRecord;
    this.persistSessions();

    return {
      resumed: false,
      session: {
        sessionId,
        examId,
        gameId,
        mode,
        currentDifficulty: adaptiveEngine.currentDifficulty,
        currentLevel: adaptiveEngine.currentLevel,
        peakLevel: adaptiveEngine.peakLevel,
        durationSeconds,
        remainingSeconds: durationSeconds,
        maxQuestions,
        questionsAnswered: 0,
        scoreSummary: scoringEngine.getSummary(),
        currentQuestion: sanitizeQuestionForClient(firstQuestion),
        gameMeta: this.getPublicGameMeta(gameId)
      }
    };
  }

  static getPublicGameMeta(gameId) {
    const g = registry.get(gameId);
    if (!g) return null;
    return {
      id: g.id,
      name: g.name,
      cognitiveSkill: g.cognitiveSkill,
      rules: g.rules,
      description: g.description
    };
  }

  /**
   * Validate candidate answer strictly on the server, update AdaptiveDifficultyEngine
   * and ScoringEngine, record attempt, and issue next verified puzzle (or complete).
   */
  static submitAnswer({ sessionId, questionId, answer }) {
    const sessions = this.getSessionsMap();
    const session = sessions[sessionId];
    if (!session) {
      return { error: 'Game session not found.', status: 404 };
    }
    if (session.status !== 'IN_PROGRESS') {
      return { error: 'Game session is already completed.', status: 409 };
    }
    if (!session.currentQuestion || session.currentQuestion.questionId !== questionId) {
      return { error: 'Question ID mismatch or already answered.', status: 400 };
    }

    const gameModule = registry.get(session.gameId);
    const adaptiveEngine = AdaptiveDifficultyEngine.fromState(session.adaptiveState);
    const scoringEngine = ScoringEngine.fromState(session.scoringState);

    const nowMs = Date.now();
    const responseTimeMs = Math.max(0, nowMs - (session.questionIssuedAt || nowMs));
    const isCorrect = gameModule.validateAnswer(session.currentQuestion, answer);
    const errorType = !isCorrect && typeof gameModule.classifyError === 'function'
      ? gameModule.classifyError(session.currentQuestion, answer)
      : null;

    const qLevel = session.currentQuestion.level || adaptiveEngine.currentLevel || 1;
    const scoreResult = scoringEngine.recordAttempt({
      difficulty: session.currentQuestion.difficulty,
      level: qLevel,
      parTimeMs: session.currentQuestion.parTimeMs,
      isCorrect,
      responseTimeMs
    });

    const transition = adaptiveEngine.recordAttempt(isCorrect, responseTimeMs);

    session.attempts.push({
      attemptIndex: session.attempts.length + 1,
      questionId: session.currentQuestion.questionId,
      gameId: session.gameId,
      difficulty: session.currentQuestion.difficulty,
      level: qLevel,
      gridSize: session.currentQuestion.gridSize || null,
      parTimeMs: session.currentQuestion.parTimeMs || null,
      answer: String(answer),
      isCorrect,
      errorType,
      responseTimeMs,
      pointsDelta: scoreResult.pointsDelta,
      difficultyTransition: transition.transitioned ? `${transition.previousDifficulty} -> ${transition.nextDifficulty}` : null,
      timestamp: new Date().toISOString()
    });

    session.adaptiveState = adaptiveEngine.getState();
    session.scoringState = scoringEngine.getSummary();

    const elapsedSec = Math.floor((nowMs - new Date(session.startedAt).getTime()) / 1000);
    const remainingSeconds = Math.max(0, session.durationSeconds - elapsedSec);
    const reachedLimit = session.attempts.length >= session.maxQuestions || remainingSeconds <= 0;

    let nextQuestion = null;
    if (!reachedLimit) {
      const seen = new Set(session.seenFingerprints || []);
      nextQuestion = QuestionValidator.generateVerified(
        gameModule,
        adaptiveEngine.currentDifficulty,
        { seenFingerprints: seen, level: adaptiveEngine.currentLevel }
      );
      session.seenFingerprints = Array.from(seen);
      session.currentQuestion = nextQuestion;
      session.questionIssuedAt = Date.now();
    } else {
      session.currentQuestion = null;
    }

    this.persistSessions();

    return {
      isCorrect,
      pointsDelta: scoreResult.pointsDelta,
      totalScore: scoreResult.totalScore,
      accuracyPct: scoreResult.accuracyPct,
      currentDifficulty: adaptiveEngine.currentDifficulty,
      currentLevel: adaptiveEngine.currentLevel,
      peakLevel: adaptiveEngine.peakLevel,
      solvedCount: scoringEngine.rawCorrect,
      errorType,
      transitioned: transition.transitioned,
      transitionReason: transition.reason,
      abilityEstimate: transition.abilityEstimate,
      questionsAnswered: session.attempts.length,
      maxQuestions: session.maxQuestions,
      remainingSeconds,
      completed: reachedLimit,
      nextQuestion: sanitizeQuestionForClient(nextQuestion),
      scoreSummary: session.scoringState
    };
  }

  /**
   * Record tab-switch / focus-loss events strictly as risk signals,
   * never automatically disqualifying candidates based solely on tab switching.
   */
  static recordRiskSignal({ sessionId, signalType, detail }) {
    const sessions = this.getSessionsMap();
    const session = sessions[sessionId];
    if (!session) return { error: 'Session not found.', status: 404 };

    const signal = {
      type: signalType || 'TAB_SWITCH',
      detail: detail || 'Window focus changed',
      timestamp: new Date().toISOString()
    };
    session.riskSignals.push(signal);
    this.persistSessions();

    return {
      success: true,
      totalRiskSignals: session.riskSignals.length,
      autoDisqualified: false
    };
  }

  /**
   * Finalize session, prevent duplicate completion, and build full Candidate Analytics report.
   */
  static completeSession(sessionId, onPersistSubmission) {
    const sessions = this.getSessionsMap();
    const session = sessions[sessionId];
    if (!session) return { error: 'Session not found.', status: 404 };

    const results = this.getResultsList();
    const existing = results.find(r => r.sessionId === sessionId || (r.examId === session.examId && r.roll === session.roll));
    if (session.status === 'COMPLETED' && existing) {
      return { duplicate: true, result: existing };
    }

    session.status = 'COMPLETED';
    session.completedAt = new Date().toISOString();
    session.currentQuestion = null;

    const summary = session.scoringState;
    const adaptive = session.adaptiveState;
    const gameMeta = this.getPublicGameMeta(session.gameId);

    const timeSpentSec = Math.max(
      1,
      Math.min(
        session.durationSeconds,
        Math.floor((new Date(session.completedAt).getTime() - new Date(session.startedAt).getTime()) / 1000)
      )
    );
    const formattedTime = `${Math.floor(timeSpentSec / 60)}m ${timeSpentSec % 60}s`;
    const riskCount = (session.riskSignals || []).length;
    const trustNum = Math.max(0, 100 - riskCount * 10);
    const statusLabel = riskCount >= 3 ? 'RISK_FLAGGED' : 'VERIFIED';

    const difficultyBreakdown = {};
    for (const diff of ['Easy', 'Medium', 'Hard']) {
      const d = summary.byDifficulty[diff] || { attempts: 0, correct: 0 };
      difficultyBreakdown[diff] = {
        attempts: d.attempts,
        correct: d.correct,
        accuracyPct: d.attempts > 0 ? Number(((d.correct / d.attempts) * 100).toFixed(1)) : 0
      };
    }

    const errorBreakdown = { row_collision: 0, col_collision: 0, logic_chain_fail: 0 };
    const wrongTimes = [];
    const correctTimes = [];
    for (const att of (session.attempts || [])) {
      if (att.isCorrect) {
        correctTimes.push(att.responseTimeMs || 0);
      } else {
        wrongTimes.push(att.responseTimeMs || 0);
        if (att.errorType && Object.prototype.hasOwnProperty.call(errorBreakdown, att.errorType)) {
          errorBreakdown[att.errorType] += 1;
        }
      }
    }
    const avgCorrectMs = correctTimes.length ? Math.round(correctTimes.reduce((a, b) => a + b, 0) / correctTimes.length) : 0;
    const avgWrongMs = wrongTimes.length ? Math.round(wrongTimes.reduce((a, b) => a + b, 0) / wrongTimes.length) : 0;
    const peakLevel = adaptive.peakLevel || 1;
    const coachFeedback = this.buildCoachFeedback({
      peakLevel,
      accuracyPct: summary.accuracyPct,
      rawCorrect: summary.rawCorrect,
      totalAttempts: summary.totalAttempts,
      errorBreakdown,
      avgCorrectMs,
      avgWrongMs
    });

    const resultRecord = {
      sessionId: session.sessionId,
      roll: session.roll,
      examId: session.examId,
      examTitle: session.examTitle,
      gameId: session.gameId,
      gameName: gameMeta ? gameMeta.name : session.gameId,
      cognitiveSkill: gameMeta ? gameMeta.cognitiveSkill : 'Cognitive Reasoning',
      branch: session.branch,
      batch: session.batch,
      mode: adaptive.policy.mode,
      score: summary.totalScore,
      rawCorrect: summary.rawCorrect,
      rawIncorrect: summary.rawIncorrect,
      totalAttempts: summary.totalAttempts,
      accuracy: `${summary.accuracyPct}%`,
      accuracyPct: summary.accuracyPct,
      avgResponseTimeMs: summary.avgResponseTimeMs,
      avgCorrectMs,
      avgWrongMs,
      peakLevel,
      finalLevel: adaptive.currentLevel || 1,
      errorBreakdown,
      coachFeedback,
      highestDifficultyAchieved: adaptive.highestDifficultyAchieved,
      abilityEstimate: adaptive.abilityEstimate,
      difficultyTransitions: adaptive.transitions,
      difficultyBreakdown,
      completionRatePct: session.maxQuestions > 0
        ? Number(((summary.totalAttempts / session.maxQuestions) * 100).toFixed(1))
        : 100,
      timeSpent: formattedTime,
      trustScore: `${trustNum}%`,
      riskSignalsCount: riskCount,
      status: statusLabel,
      startedAt: session.startedAt,
      completedAt: session.completedAt
    };

    results.unshift(resultRecord);
    this.persistSessions();
    this.persistResults();

    if (typeof onPersistSubmission === 'function') {
      onPersistSubmission(resultRecord);
    }

    return { duplicate: false, result: resultRecord };
  }

  static buildCoachFeedback({ peakLevel, accuracyPct, rawCorrect, totalAttempts, errorBreakdown, avgCorrectMs, avgWrongMs }) {
    if (totalAttempts === 0) {
      return 'No puzzles were attempted in this session. Try solving carefully at Level 1 to build your baseline.';
    }
    const tips = [];
    if (errorBreakdown.row_collision >= 2 && avgWrongMs > 0 && avgWrongMs < 3000) {
      tips.push(`You had ${errorBreakdown.row_collision} fast row collisions (${(avgWrongMs / 1000).toFixed(1)}s avg) — slow down and scan the full horizontal row before clicking.`);
    } else if (errorBreakdown.col_collision >= 2) {
      tips.push(`You had ${errorBreakdown.col_collision} column collisions — double-check the vertical column of [ ? ] before selecting.`);
    } else if (errorBreakdown.logic_chain_fail >= 2) {
      tips.push(`You had ${errorBreakdown.logic_chain_fail} multi-step logic misses — try solving an adjacent empty cell first on 4×4+ grids.`);
    }

    if (accuracyPct >= 85 && peakLevel >= 6) {
      tips.unshift(`Strong deductive accuracy (${accuracyPct}%) reaching Level ${peakLevel}!`);
    } else if (accuracyPct >= 75) {
      tips.unshift(`Solid ${accuracyPct}% accuracy across ${rawCorrect} solved puzzles (Peak Level ${peakLevel}).`);
    } else if (avgWrongMs > 0 && avgCorrectMs > 0 && avgWrongMs < avgCorrectMs * 0.6) {
      tips.unshift(`Wrong clicks averaged ${(avgWrongMs / 1000).toFixed(1)}s vs ${(avgCorrectMs / 1000).toFixed(1)}s on correct solves — avoid rushing guesses.`);
    } else {
      tips.unshift(`Solved ${rawCorrect} of ${totalAttempts} puzzles (Peak Level ${peakLevel}, ${accuracyPct}% accuracy).`);
    }
    return tips.join(' ');
  }

  static getCandidateAnalytics(roll) {
    const norm = roll.trim().toUpperCase();
    const results = this.getResultsList().filter(r => r.roll === norm);
    return {
      roll: norm,
      assessmentsCompleted: results.length,
      results
    };
  }
}

module.exports = {
  GameSessionManager,
  sanitizeQuestionForClient
};
