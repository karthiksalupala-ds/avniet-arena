// ==============================================================
// AVNIET ARENA — COGNITIVE ASSESSMENT ENGINE ENTRYPOINT
// Wires GameRegistry, independent game modules, QuestionValidator,
// AdaptiveDifficultyEngine, and ScoringEngine.
// ==============================================================

const { GameRegistry, DIFFICULTIES } = require('./gameRegistry');
const { QuestionValidator } = require('./questionValidator');
const { AdaptiveDifficultyEngine, DEFAULT_ADAPTIVE_POLICY } = require('./adaptiveEngine');
const { ScoringEngine, DEFAULT_SCORING_CONFIG } = require('./scoringEngine');
const { LatinSquareGame } = require('./games/latinSquare');
const { SwitchChallengeGame } = require('./games/switchChallenge');
const { NumericalDeductionGame } = require('./games/numericalDeduction');

const registry = new GameRegistry();
registry.register(LatinSquareGame);
registry.register(SwitchChallengeGame);
registry.register(NumericalDeductionGame);

module.exports = {
  registry,
  DIFFICULTIES,
  QuestionValidator,
  AdaptiveDifficultyEngine,
  DEFAULT_ADAPTIVE_POLICY,
  ScoringEngine,
  DEFAULT_SCORING_CONFIG
};
