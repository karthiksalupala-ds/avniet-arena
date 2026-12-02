// ==============================================================
// AVNIET ARENA — GAME 2: SWITCH CHALLENGE
// Game ID: switch_challenge | Skill: Sequential and Logical Reasoning
// ==============================================================

const crypto = require('crypto');
const { GLYPHS, GLYPH_KEYS } = require('./latinSquare');

// Extended symbol pool for Hard mode (5-6 symbols)
const SWITCH_GLYPHS = {
  ...GLYPHS,
  hex: { key: 'hex', label: 'Hexagon', color: '#0ea5e9' }
};
const SWITCH_KEYS = [...GLYPH_KEYS, 'hex'];

const DIFFICULTY_SPEC = {
  Easy: { symbolCount: 3, switchSteps: 1 },
  Medium: { symbolCount: 4, switchSteps: 2 },
  Hard: { symbolCount: 5, switchSteps: 3 } // 5-6 symbols supported
};

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Deterministic 1-based permutation: output[i] = input[perm[i] - 1]
 */
function applySwitch(seq, perm) {
  return perm.map(idx => seq[idx - 1]);
}

function composePerms(p1, p2) {
  // Apply p1 first, then p2
  return p2.map(idx => p1[idx - 1]);
}

function randomNonIdentityPerm(n) {
  const base = Array.from({ length: n }, (_, i) => i + 1);
  for (let tries = 0; tries < 20; tries++) {
    const candidate = shuffle(base);
    const isIdentity = candidate.every((v, i) => v === i + 1);
    if (!isIdentity) return candidate;
  }
  return [base[1], base[0], ...base.slice(2)];
}

const SwitchChallengeGame = {
  id: 'switch_challenge',
  name: 'Switch Transformation Challenge',
  cognitiveSkill: 'Sequential and Logical Reasoning',
  supportedDifficulties: ['Easy', 'Medium', 'Hard'],
  scoringConfig: {
    basePoints: 12,
    difficultyMultipliers: { Easy: 1.0, Medium: 1.5, Hard: 2.0 },
    wrongPenalty: 0
  },
  timeConfig: {
    defaultDurationSeconds: 120,
    recommendedSecondsPerQuestion: 20
  },
  rules: [
    'An ordered input sequence of distinct symbols is transformed into a target output sequence.',
    'Each digit in the switch code specifies which 1-based input position moves to that output slot.',
    'Identify the exact deterministic switch permutation code.'
  ],
  analyticsMetrics: ['accuracy', 'avgResponseTimeMs', 'incorrectAttempts', 'highestDifficultyAchieved'],
  description: 'Decipher deterministic permutation switch operators across 3 to 6 symbol sequences.',

  generateQuestion(difficulty = 'Easy') {
    const spec = DIFFICULTY_SPEC[difficulty] || DIFFICULTY_SPEC.Easy;
    const n = difficulty === 'Hard' ? (Math.random() < 0.5 ? 5 : 6) : spec.symbolCount;
    const inputSeq = shuffle(SWITCH_KEYS.slice(0, n));

    // Build deterministic switching sequence (1 step for Easy, 2 for Medium, 3 for Hard)
    const operations = [];
    let effectivePerm = Array.from({ length: n }, (_, i) => i + 1);

    for (let s = 0; s < spec.switchSteps; s++) {
      const stepPerm = randomNonIdentityPerm(n);
      operations.push(stepPerm);
      effectivePerm = composePerms(effectivePerm, stepPerm);
    }

    // Ensure final composed permutation is non-identity
    if (effectivePerm.every((v, i) => v === i + 1)) {
      const extra = randomNonIdentityPerm(n);
      operations.push(extra);
      effectivePerm = composePerms(effectivePerm, extra);
    }

    const outputSeq = applySwitch(inputSeq, effectivePerm);
    const solution = effectivePerm.join(' ');

    // Generate 3 distinct distractors that produce different outputs
    const distractors = [];
    const seenPerms = new Set([solution]);
    for (let tries = 0; tries < 60 && distractors.length < 3; tries++) {
      const candPerm = randomNonIdentityPerm(n);
      const candKey = candPerm.join(' ');
      if (!seenPerms.has(candKey)) {
        const candOut = applySwitch(inputSeq, candPerm);
        if (candOut.join(',') !== outputSeq.join(',')) {
          seenPerms.add(candKey);
          distractors.push(candKey);
        }
      }
    }

    const allChoices = shuffle([solution, ...distractors]);
    const fingerprint = `sw:${n}:${inputSeq.join(',')}:${solution}`;

    return {
      questionId: `sw_${crypto.randomBytes(5).toString('hex')}`,
      gameId: 'switch_challenge',
      difficulty,
      symbolCount: n,
      switchSteps: spec.switchSteps,
      inputSeq,
      outputSeq,
      inputGlyphs: inputSeq.map(k => SWITCH_GLYPHS[k]),
      outputGlyphs: outputSeq.map(k => SWITCH_GLYPHS[k]),
      operations,
      solution,
      choices: allChoices.map(c => ({ key: c, label: c })),
      fingerprint
    };
  },

  validateQuestion(question) {
    const errors = [];
    const spec = DIFFICULTY_SPEC[question.difficulty];
    if (!spec) {
      return { valid: false, errors: [`Unsupported difficulty '${question.difficulty}'`] };
    }

    const { inputSeq, outputSeq, solution, choices } = question;
    if (!Array.isArray(inputSeq) || !Array.isArray(outputSeq) || inputSeq.length !== outputSeq.length) {
      errors.push('Input and output sequences must be arrays of equal length');
      return { valid: false, errors };
    }

    const n = inputSeq.length;
    if (question.difficulty === 'Easy' && n !== 3) errors.push('Easy requires 3 symbols');
    if (question.difficulty === 'Medium' && n !== 4) errors.push('Medium requires 4 symbols');
    if (question.difficulty === 'Hard' && (n < 5 || n > 6)) errors.push('Hard requires 5-6 symbols');

    if (new Set(inputSeq).size !== n) {
      errors.push('Input sequence contains duplicate symbols (ambiguous permutation)');
    }

    const perm = String(solution).trim().split(/\s+/).map(Number);
    if (perm.length !== n || perm.some(v => !Number.isInteger(v) || v < 1 || v > n) || new Set(perm).size !== n) {
      errors.push('Solution is not a valid 1-based permutation');
      return { valid: false, errors };
    }

    const expectedOut = applySwitch(inputSeq, perm);
    if (expectedOut.join(',') !== outputSeq.join(',')) {
      errors.push('Applying solution permutation does not produce outputSeq');
    }

    if (Array.isArray(choices)) {
      let validCount = 0;
      for (const ch of choices) {
        const cPerm = String(ch.key).trim().split(/\s+/).map(Number);
        if (cPerm.length === n && applySwitch(inputSeq, cPerm).join(',') === outputSeq.join(',')) {
          validCount++;
        }
      }
      if (validCount !== 1) {
        errors.push(`Ambiguous choices: ${validCount} choices match outputSeq`);
      }
    }

    return { valid: errors.length === 0, errors };
  },

  validateAnswer(question, candidateAnswer) {
    return String(candidateAnswer).trim() === String(question.solution).trim();
  }
};

module.exports = {
  SwitchChallengeGame,
  SWITCH_GLYPHS,
  applySwitch
};
