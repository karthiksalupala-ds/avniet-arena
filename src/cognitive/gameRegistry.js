// ==============================================================
// AVNIET ARENA — CENTRALIZED COGNITIVE GAME REGISTRY
// Pluggable architecture supporting independent game modules
// ==============================================================

const DIFFICULTIES = ['Easy', 'Medium', 'Hard'];

class GameRegistry {
  constructor() {
    this.games = new Map();
  }

  /**
   * Register an independent cognitive game module.
   * Enforces the standard Game Module Contract so new games
   * (Matrix Reasoning, Pattern Recognition, Shape Rotation, etc.)
   * can be added without modifying the central adaptive engine.
   */
  register(gameModule) {
    const requiredFields = [
      'id',
      'name',
      'cognitiveSkill',
      'supportedDifficulties',
      'scoringConfig',
      'timeConfig',
      'rules',
      'analyticsMetrics'
    ];

    for (const field of requiredFields) {
      if (!gameModule || gameModule[field] === undefined || gameModule[field] === null) {
        throw new Error(`Game module registration failed: missing required field '${field}'`);
      }
    }

    if (typeof gameModule.generateQuestion !== 'function') {
      throw new Error(`Game '${gameModule.id}' must implement generateQuestion(difficulty, context)`);
    }
    if (typeof gameModule.validateAnswer !== 'function') {
      throw new Error(`Game '${gameModule.id}' must implement validateAnswer(question, candidateAnswer)`);
    }
    if (typeof gameModule.validateQuestion !== 'function') {
      throw new Error(`Game '${gameModule.id}' must implement validateQuestion(question)`);
    }

    const normalized = {
      enabled: gameModule.enabled !== false,
      ...gameModule
    };

    this.games.set(normalized.id, normalized);
    return normalized;
  }

  get(gameId) {
    return this.games.get(gameId) || null;
  }

  has(gameId) {
    return this.games.has(gameId);
  }

  setEnabled(gameId, enabled) {
    const game = this.games.get(gameId);
    if (!game) return null;
    game.enabled = Boolean(enabled);
    return game;
  }

  list(includeDisabled = false) {
    const result = [];
    for (const game of this.games.values()) {
      if (!includeDisabled && !game.enabled) continue;
      result.push({
        id: game.id,
        name: game.name,
        cognitiveSkill: game.cognitiveSkill,
        supportedDifficulties: game.supportedDifficulties,
        scoringConfig: game.scoringConfig,
        timeConfig: game.timeConfig,
        rules: game.rules,
        analyticsMetrics: game.analyticsMetrics,
        enabled: game.enabled,
        description: game.description || ''
      });
    }
    return result;
  }
}

module.exports = {
  GameRegistry,
  DIFFICULTIES
};
