// ==============================================================
// AVNIET ARENA — ADAPTIVE DIFFICULTY ENGINE
// Configurable threshold-based progression & ability tracking.
// Note: Threshold-based heuristic engine (not IRT calibrated).
// ==============================================================

const { DIFFICULTIES } = require('./gameRegistry');

const DEFAULT_ADAPTIVE_POLICY = {
  mode: 'adaptive', // 'adaptive' | 'fixed'
  startingDifficulty: 'Easy',
  minDifficulty: 'Easy',
  maxDifficulty: 'Hard',
  consecutiveCorrectThreshold: 2,
  consecutiveWrongThreshold: 2,
  useNumericLevels: false,
  startingLevel: 1
};

class AdaptiveDifficultyEngine {
  constructor(policy = {}) {
    this.policy = {
      ...DEFAULT_ADAPTIVE_POLICY,
      ...policy
    };

    const minIdx = Math.max(0, DIFFICULTIES.indexOf(this.policy.minDifficulty));
    const maxIdx = Math.max(minIdx, DIFFICULTIES.indexOf(this.policy.maxDifficulty));
    this.minIdx = minIdx;
    this.maxIdx = maxIdx;

    let startIdx = DIFFICULTIES.indexOf(this.policy.startingDifficulty);
    if (startIdx === -1) startIdx = 0;
    startIdx = Math.min(Math.max(startIdx, this.minIdx), this.maxIdx);

    this.currentDifficulty = DIFFICULTIES[startIdx];
    this.highestDifficultyAchieved = this.currentDifficulty;
    this.currentLevel = this.policy.startingLevel || 1;
    this.peakLevel = this.currentLevel;
    this.consecutiveCorrect = 0;
    this.consecutiveWrong = 0;
    this.responseTimesMs = [];
    // Separate heuristic ability estimate (0.0 - 3.0 scale, distinct from raw score)
    this.abilityEstimate = startIdx + 0.5;
    this.transitions = [];
  }

  static fromState(state) {
    const engine = new AdaptiveDifficultyEngine(state.policy || {});
    engine.currentDifficulty = state.currentDifficulty || engine.currentDifficulty;
    engine.highestDifficultyAchieved = state.highestDifficultyAchieved || engine.currentDifficulty;
    engine.currentLevel = typeof state.currentLevel === 'number' ? state.currentLevel : 1;
    engine.peakLevel = typeof state.peakLevel === 'number' ? state.peakLevel : engine.currentLevel;
    engine.consecutiveCorrect = state.consecutiveCorrect || 0;
    engine.consecutiveWrong = state.consecutiveWrong || 0;
    engine.responseTimesMs = Array.isArray(state.responseTimesMs) ? [...state.responseTimesMs] : [];
    engine.abilityEstimate = typeof state.abilityEstimate === 'number' ? state.abilityEstimate : 0.5;
    engine.transitions = Array.isArray(state.transitions) ? [...state.transitions] : [];
    return engine;
  }

  getState() {
    return {
      policy: { ...this.policy },
      currentDifficulty: this.currentDifficulty,
      highestDifficultyAchieved: this.highestDifficultyAchieved,
      currentLevel: this.currentLevel,
      peakLevel: this.peakLevel,
      consecutiveCorrect: this.consecutiveCorrect,
      consecutiveWrong: this.consecutiveWrong,
      responseTimesMs: [...this.responseTimesMs],
      abilityEstimate: Number(this.abilityEstimate.toFixed(3)),
      transitions: [...this.transitions]
    };
  }

  recordAttempt(isCorrect, responseTimeMs = 0) {
    const prevDiff = this.currentDifficulty;
    const prevIdx = DIFFICULTIES.indexOf(prevDiff);

    if (typeof responseTimeMs === 'number' && responseTimeMs >= 0) {
      this.responseTimesMs.push(responseTimeMs);
    }

    const step = isCorrect ? 0.25 : -0.25;
    this.abilityEstimate = Math.min(3.0, Math.max(0.0, this.abilityEstimate + step));

    if (isCorrect) {
      this.consecutiveCorrect += 1;
      this.consecutiveWrong = 0;
    } else {
      this.consecutiveWrong += 1;
      this.consecutiveCorrect = 0;
    }

    if (this.policy.mode === 'fixed') {
      return {
        previousDifficulty: prevDiff,
        nextDifficulty: prevDiff,
        previousLevel: this.currentLevel,
        nextLevel: this.currentLevel,
        transitioned: false,
        reason: null,
        abilityEstimate: Number(this.abilityEstimate.toFixed(3))
      };
    }

    const prevLevel = this.currentLevel;
    if (isCorrect) {
      this.currentLevel += 1;
    } else {
      this.currentLevel = Math.max(1, this.currentLevel - 1);
    }
    if (this.currentLevel > this.peakLevel) {
      this.peakLevel = this.currentLevel;
    }

    let nextIdx = prevIdx;
    let reason = null;

    if (this.policy.useNumericLevels) {
      if (this.currentLevel <= 2) nextIdx = 0;
      else if (this.currentLevel <= 5) nextIdx = 1;
      else nextIdx = 2;
      if (nextIdx !== prevIdx) {
        reason = `Level ${prevLevel} -> ${this.currentLevel}`;
      }
    } else if (this.consecutiveCorrect >= this.policy.consecutiveCorrectThreshold) {
      if (prevIdx < this.maxIdx) {
        nextIdx = prevIdx + 1;
        reason = `${this.consecutiveCorrect} consecutive correct`;
      }
      this.consecutiveCorrect = 0;
    } else if (this.consecutiveWrong >= this.policy.consecutiveWrongThreshold) {
      if (prevIdx > this.minIdx) {
        nextIdx = prevIdx - 1;
        reason = `${this.consecutiveWrong} consecutive wrong`;
      }
      this.consecutiveWrong = 0;
    }

    nextIdx = Math.min(Math.max(nextIdx, this.minIdx), this.maxIdx);
    const nextDiff = DIFFICULTIES[nextIdx];
    const transitioned = nextDiff !== prevDiff;

    if (transitioned) {
      this.currentDifficulty = nextDiff;
      const highestIdx = DIFFICULTIES.indexOf(this.highestDifficultyAchieved);
      if (nextIdx > highestIdx) {
        this.highestDifficultyAchieved = nextDiff;
      }
      this.transitions.push({
        from: prevDiff,
        to: nextDiff,
        reason,
        timestamp: new Date().toISOString()
      });
    }

    return {
      previousDifficulty: prevDiff,
      nextDifficulty: nextDiff,
      previousLevel: prevLevel,
      nextLevel: this.currentLevel,
      transitioned,
      reason,
      abilityEstimate: Number(this.abilityEstimate.toFixed(3))
    };
  }
}

module.exports = {
  AdaptiveDifficultyEngine,
  DEFAULT_ADAPTIVE_POLICY
};
