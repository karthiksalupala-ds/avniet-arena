// ==============================================================
// AVNIET ARENA — CONFIGURABLE SCORING ENGINE
// Accuracy-first scoring without arbitrary streak inflation.
// Preserves raw performance separately from calculated scores.
// ==============================================================

const DEFAULT_SCORING_CONFIG = {
  basePoints: 10,
  difficultyMultipliers: {
    Easy: 1.0,
    Medium: 1.5,
    Hard: 2.0
  },
  wrongPenalty: 0,
  minResponseTimeMsForFullCredit: 300
};

class ScoringEngine {
  constructor(config = {}) {
    this.config = {
      ...DEFAULT_SCORING_CONFIG,
      ...config,
      difficultyMultipliers: {
        ...DEFAULT_SCORING_CONFIG.difficultyMultipliers,
        ...(config.difficultyMultipliers || {})
      }
    };

    this.totalScore = 0;
    this.rawCorrect = 0;
    this.rawIncorrect = 0;
    this.totalAttempts = 0;
    this.currentStreak = 0;
    this.maxStreak = 0;
    this.totalResponseTimeMs = 0;
    this.highestDifficultyAchieved = 'Easy';
    this.byDifficulty = {
      Easy: { attempts: 0, correct: 0 },
      Medium: { attempts: 0, correct: 0 },
      Hard: { attempts: 0, correct: 0 }
    };
  }

  static fromState(state) {
    const engine = new ScoringEngine(state.config || {});
    engine.totalScore = state.totalScore || 0;
    engine.rawCorrect = state.rawCorrect || 0;
    engine.rawIncorrect = state.rawIncorrect || 0;
    engine.totalAttempts = state.totalAttempts || 0;
    engine.currentStreak = state.currentStreak || 0;
    engine.maxStreak = state.maxStreak || 0;
    engine.totalResponseTimeMs = state.totalResponseTimeMs || 0;
    engine.highestDifficultyAchieved = state.highestDifficultyAchieved || 'Easy';
    if (state.byDifficulty) {
      engine.byDifficulty = JSON.parse(JSON.stringify(state.byDifficulty));
    }
    return engine;
  }

  recordAttempt({ difficulty = 'Easy', level = null, parTimeMs = null, isCorrect, responseTimeMs = 0 }) {
    this.totalAttempts += 1;
    this.totalResponseTimeMs += Math.max(0, responseTimeMs || 0);

    if (!this.byDifficulty[difficulty]) {
      this.byDifficulty[difficulty] = { attempts: 0, correct: 0 };
    }
    this.byDifficulty[difficulty].attempts += 1;

    const order = { Easy: 1, Medium: 2, Hard: 3 };
    if ((order[difficulty] || 1) > (order[this.highestDifficultyAchieved] || 1)) {
      this.highestDifficultyAchieved = difficulty;
    }

    const multiplier = this.config.difficultyMultipliers[difficulty] || 1.0;
    let pointsDelta = 0;

    if (isCorrect) {
      this.rawCorrect += 1;
      this.byDifficulty[difficulty].correct += 1;
      this.currentStreak += 1;
      if (this.currentStreak > this.maxStreak) {
        this.maxStreak = this.currentStreak;
      }
      if (this.config.useLevelParScoring && typeof level === 'number' && level >= 1) {
        const parSec = Math.max(1, (parTimeMs || 10000) / 1000);
        const timeSec = Math.max(0.5, (responseTimeMs || 0) / 1000);
        const speedFactor = Math.max(0.5, 2.0 - (timeSec / parSec));
        pointsDelta = Number((level * level * speedFactor).toFixed(2));
      } else {
        pointsDelta = Number((this.config.basePoints * multiplier).toFixed(2));
      }
    } else {
      this.rawIncorrect += 1;
      this.currentStreak = 0;
      if (this.config.useLevelParScoring && typeof level === 'number' && level >= 1) {
        pointsDelta = -Number((0.5 * level * level).toFixed(2));
      } else {
        pointsDelta = this.config.wrongPenalty ? -Math.abs(this.config.wrongPenalty) : 0;
      }
    }

    this.totalScore = Math.max(0, Number((this.totalScore + pointsDelta).toFixed(2)));

    return {
      pointsDelta,
      multiplier,
      totalScore: this.totalScore,
      accuracyPct: this.getAccuracyPct()
    };
  }

  getAccuracyPct() {
    if (this.totalAttempts === 0) return 0;
    return Number(((this.rawCorrect / this.totalAttempts) * 100).toFixed(1));
  }

  getAverageResponseTimeMs() {
    if (this.totalAttempts === 0) return 0;
    return Math.round(this.totalResponseTimeMs / this.totalAttempts);
  }

  getSummary() {
    return {
      config: this.config,
      totalScore: this.totalScore,
      rawCorrect: this.rawCorrect,
      rawIncorrect: this.rawIncorrect,
      totalAttempts: this.totalAttempts,
      accuracyPct: this.getAccuracyPct(),
      currentStreak: this.currentStreak,
      maxStreak: this.maxStreak,
      totalResponseTimeMs: this.totalResponseTimeMs,
      avgResponseTimeMs: this.getAverageResponseTimeMs(),
      highestDifficultyAchieved: this.highestDifficultyAchieved,
      byDifficulty: this.byDifficulty
    };
  }
}

module.exports = {
  ScoringEngine,
  DEFAULT_SCORING_CONFIG
};
