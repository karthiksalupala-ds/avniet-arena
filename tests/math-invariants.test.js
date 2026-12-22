// ==============================================================
// AVNIET ARENA — MATHEMATICAL INVARIANTS & MONTE CARLO ADVERSARIAL SUITE
// 1. Property-Based Fuzzing across Levels 1-10 (3x3 to 6x6)
// 2. Monte Carlo Adversarial Bots (1-Key Spammer vs Random vs Solver)
// 3. State-Machine & Scoring Algebraic Invariants
// ==============================================================

const assert = require('assert');
const {
  registry,
  AdaptiveDifficultyEngine,
  ScoringEngine
} = require('../src/cognitive');
const { solveLatinSquareUnique, GLYPH_KEYS } = require('../src/cognitive/games/latinSquare');

const ls = registry.get('latin_square');

console.log('==============================================================');
console.log('📐 AVNIET ARENA — MATHEMATICAL INVARIANTS & MONTE CARLO SUITE');
console.log('==============================================================\n');

// --------------------------------------------------------------
// 1. PROPERTY-BASED FUZZING: 400 Random Puzzles across 3x3..6x6
// --------------------------------------------------------------
const levelSamples = [
  { level: 1, diff: 'Easy', size: 3, missing: 5, count: 100 },
  { level: 3, diff: 'Medium', size: 4, missing: 10, count: 100 },
  { level: 6, diff: 'Hard', size: 5, missing: 16, count: 100 },
  { level: 9, diff: 'Hard', size: 6, missing: 24, count: 100 }
];

let totalFuzzed = 0;
for (const spec of levelSamples) {
  for (let i = 0; i < spec.count; i++) {
    const q = ls.generateQuestion(spec.diff, { level: spec.level });
    assert.strictEqual(q.gridSize, spec.size, `Expected ${spec.size}x${spec.size}`);
    assert.strictEqual(q.missingCellsCount, spec.missing, `Expected ${spec.missing} missing`);

    const val = ls.validateQuestion(q);
    assert.strictEqual(val.valid, true, `Validation failed: ${val.errors.join(', ')}`);

    // Unique backtracking solution invariant
    const activeKeys = GLYPH_KEYS.slice(0, spec.size);
    const solved = solveLatinSquareUnique(q.grid, activeKeys);
    assert.strictEqual(solved.count, 1, 'Puzzle must have exactly 1 unique solution');
    assert.strictEqual(solved.solutionGrid[q.targetPos.r][q.targetPos.c], q.solution);

    // Error classification partition invariant
    assert.strictEqual(ls.classifyError(q, q.solution), null);
    for (const c of q.choices) {
      if (c.key !== q.solution) {
        const errType = ls.classifyError(q, c.key);
        assert(['row_collision', 'col_collision', 'logic_chain_fail'].includes(errType), `Invalid errorType ${errType}`);
      }
    }
    totalFuzzed++;
  }
}
console.log(`✅ [Property Fuzzing] ${totalFuzzed}/${totalFuzzed} random puzzles (3x3 to 6x6) proved uniquely solvable (0 failures)`);

// --------------------------------------------------------------
// 2. MONTE CARLO ADVERSARIAL SIMULATION (3,000 Simulated 25-Q Games)
// --------------------------------------------------------------
function simulateBot(strategy, games = 1000) {
  let sumScore = 0;
  let sumPeakLevel = 0;
  let sumAccuracy = 0;

  for (let g = 0; g < games; g++) {
    const adaptive = new AdaptiveDifficultyEngine({ mode: 'adaptive', useNumericLevels: true, startingLevel: 1 });
    const scorer = new ScoringEngine({ ...ls.scoringConfig, useLevelParScoring: true });

    for (let step = 0; step < 25; step++) {
      const q = ls.generateQuestion(adaptive.currentDifficulty, { level: adaptive.currentLevel });
      let pick;
      if (strategy === 'one_key') {
        pick = 'circle';
      } else if (strategy === 'random') {
        pick = q.choices[Math.floor(Math.random() * q.choices.length)].key;
      } else if (strategy === 'solver_90') {
        pick = Math.random() < 0.90 ? q.solution : q.choices.find(c => c.key !== q.solution).key;
      }

      const isCorrect = ls.validateAnswer(q, pick);
      const resTime = strategy === 'solver_90' ? 5000 : 800; // fast spam vs careful solve
      scorer.recordAttempt({
        difficulty: q.difficulty,
        level: q.level,
        parTimeMs: q.parTimeMs,
        isCorrect,
        responseTimeMs: resTime
      });
      adaptive.recordAttempt(isCorrect, resTime);

      // Algebraic invariants on every move
      assert(Number.isFinite(scorer.totalScore) && scorer.totalScore >= 0, 'Score invariant violated');
      assert(adaptive.currentLevel >= 1 && adaptive.peakLevel >= adaptive.currentLevel, 'Level invariant violated');
      assert(adaptive.abilityEstimate >= 0 && adaptive.abilityEstimate <= 3.0, 'Ability estimate out of bounds');
    }

    sumScore += scorer.totalScore;
    sumPeakLevel += adaptive.peakLevel;
    sumAccuracy += scorer.getAccuracyPct();
  }

  return {
    avgScore: Number((sumScore / games).toFixed(2)),
    avgPeakLevel: Number((sumPeakLevel / games).toFixed(2)),
    avgAccuracy: Number((sumAccuracy / games).toFixed(1))
  };
}

const oneKeyStats = simulateBot('one_key', 1000);
const randomStats = simulateBot('random', 1000);
const solverStats = simulateBot('solver_90', 1000);

console.log(`📊 [Monte Carlo 1,000 Games] 1-Key Spammer  : Avg Score=${oneKeyStats.avgScore}, Avg Peak Lv=${oneKeyStats.avgPeakLevel}, Acc=${oneKeyStats.avgAccuracy}%`);
console.log(`📊 [Monte Carlo 1,000 Games] Random Guesser : Avg Score=${randomStats.avgScore}, Avg Peak Lv=${randomStats.avgPeakLevel}, Acc=${randomStats.avgAccuracy}%`);
console.log(`📊 [Monte Carlo 1,000 Games] 90% Real Solver: Avg Score=${solverStats.avgScore}, Avg Peak Lv=${solverStats.avgPeakLevel}, Acc=${solverStats.avgAccuracy}%`);

// Mathematical dominance proof: Real Solver MUST vastly beat Spammer & Random Guesser
assert(solverStats.avgScore > randomStats.avgScore * 10, 'Real solver must strictly dominate random guessing');
assert(solverStats.avgScore > oneKeyStats.avgScore * 10, 'Real solver must strictly dominate 1-key spamming');
assert(oneKeyStats.avgPeakLevel < 4.5, '1-Key spammer must stay near bottom levels');
assert(solverStats.avgPeakLevel >= 10.0, '90% real solver must climb to high levels');

console.log('\n✅ [Mathematical Dominance Proof] Real Solver beats Spammer & Random Guesser by >10x with 0 invariant violations!');
