// ==============================================================
// AVNIET ARENA — GAME 3: NUMERICAL DEDUCTION
// Game ID: numerical_deduction | Skill: Numerical Reasoning
// ==============================================================

const crypto = require('crypto');

const OPS = ['+', '-', '×', '÷'];

function applyOp(a, op, b) {
  if (op === '+') return a + b;
  if (op === '-') return a - b;
  if (op === '×') return a * b;
  if (op === '÷') {
    if (b === 0 || a % b !== 0) return null; // Avoid invalid/fractional division
    return a / b;
  }
  return null;
}

/**
 * Deterministic mathematical expression evaluator respecting brackets and precedence.
 * Supports +, -, ×, ÷, and parentheses. Returns integer result or null if invalid division.
 */
function evaluateExpressionTokens(exprStr) {
  const normalized = exprStr.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-');
  // Strict allowlist check: only digits, whitespace, +, -, *, /, (, )
  if (!/^[\d\s+\-*/()]+$/.test(normalized)) return null;

  // Tokenize
  const tokens = normalized.match(/\d+|[+\-*/()]/g);
  if (!tokens) return null;

  let pos = 0;

  function parseExpr() {
    let val = parseTerm();
    if (val === null) return null;
    while (pos < tokens.length && (tokens[pos] === '+' || tokens[pos] === '-')) {
      const op = tokens[pos++];
      const rhs = parseTerm();
      if (rhs === null) return null;
      val = op === '+' ? val + rhs : val - rhs;
    }
    return val;
  }

  function parseTerm() {
    let val = parseFactor();
    if (val === null) return null;
    while (pos < tokens.length && (tokens[pos] === '*' || tokens[pos] === '/')) {
      const op = tokens[pos++];
      const rhs = parseFactor();
      if (rhs === null) return null;
      if (op === '*') {
        val = val * rhs;
      } else {
        if (rhs === 0 || val % rhs !== 0) return null; // Strict exact integer division
        val = val / rhs;
      }
    }
    return val;
  }

  function parseFactor() {
    if (pos >= tokens.length) return null;
    if (tokens[pos] === '(') {
      pos++;
      const val = parseExpr();
      if (val === null || tokens[pos] !== ')') return null;
      pos++;
      return val;
    }
    const num = Number(tokens[pos++]);
    return Number.isInteger(num) ? num : null;
  }

  const result = parseExpr();
  if (pos !== tokens.length || result === null || !Number.isFinite(result)) return null;
  return result;
}

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

const NumericalDeductionGame = {
  id: 'numerical_deduction',
  name: 'Numerical Deduction',
  cognitiveSkill: 'Numerical Reasoning',
  supportedDifficulties: ['Easy', 'Medium', 'Hard'],
  scoringConfig: {
    basePoints: 10,
    difficultyMultipliers: { Easy: 1.0, Medium: 1.5, Hard: 2.0 },
    wrongPenalty: 0
  },
  timeConfig: {
    defaultDurationSeconds: 90,
    recommendedSecondsPerQuestion: 15
  },
  rules: [
    'Deduce the unique missing mathematical operator (+, −, ×, ÷) that makes the equation true.',
    'Standard mathematical operator precedence (BODMAS / PEMDAS) applies.',
    'All divisions are exact integer divisions with non-zero divisors.'
  ],
  analyticsMetrics: ['accuracy', 'avgResponseTimeMs', 'highestDifficultyAchieved'],
  description: 'Evaluate single-operator, mixed-operator, and bracketed multi-step equations under precedence rules.',

  generateQuestion(difficulty = 'Easy') {
    for (let attempt = 0; attempt < 80; attempt++) {
      const chosenOp = OPS[Math.floor(Math.random() * OPS.length)];
      let template = '';
      let targetResult = null;

      if (difficulty === 'Easy') {
        // Simple arithmetic, single operator: a [?] b = result
        let a, b;
        if (chosenOp === '+') {
          a = randInt(5, 35);
          b = randInt(5, 35);
        } else if (chosenOp === '-') {
          a = randInt(20, 60);
          b = randInt(4, a - 2);
        } else if (chosenOp === '×') {
          a = randInt(3, 12);
          b = randInt(3, 12);
        } else {
          b = randInt(2, 9);
          const q = randInt(3, 12);
          a = b * q;
        }
        template = `${a} ? ${b}`;
        targetResult = applyOp(a, chosenOp, b);
      } else if (difficulty === 'Medium') {
        // Larger numbers & mixed operators (2 operators)
        const fixedOp = OPS[Math.floor(Math.random() * 3)]; // +, -, ×
        let a = randInt(12, 48);
        let b = randInt(4, 18);
        let c = randInt(3, 15);
        if (chosenOp === '÷') {
          c = randInt(2, 9);
          b = c * randInt(2, 8);
        }
        template = `${a} ${fixedOp} ${b} ? ${c}`;
        targetResult = evaluateExpressionTokens(template.replace('?', chosenOp));
      } else {
        // Hard: Multi-step equations with brackets & operator precedence
        let a = randInt(8, 25);
        let b = randInt(4, 16);
        let c = randInt(2, 12);
        let d = randInt(3, 15);
        if (chosenOp === '÷') {
          d = randInt(2, 8);
          c = d * randInt(2, 6);
        }
        const pattern = Math.random() < 0.5
          ? `(${a} + ${b}) × ${c} ? ${d}`
          : `${a} + ${b} × ${c} ? ${d}`;
        template = pattern;
        targetResult = evaluateExpressionTokens(template.replace('?', chosenOp));
      }

      if (targetResult === null || !Number.isInteger(targetResult)) continue;

      // Verify EXACTLY ONE operator in OPS produces targetResult
      const matchingOps = OPS.filter(op => evaluateExpressionTokens(template.replace('?', op)) === targetResult);
      if (matchingOps.length !== 1 || matchingOps[0] !== chosenOp) continue;

      const equationDisplay = `${template} = ${targetResult}`;
      const fingerprint = `nd:${difficulty}:${equationDisplay}`;

      return {
        questionId: `nd_${crypto.randomBytes(5).toString('hex')}`,
        gameId: 'numerical_deduction',
        difficulty,
        expressionTemplate: template,
        targetResult,
        equationDisplay,
        solution: chosenOp,
        choices: OPS.map(op => ({ key: op, label: op })),
        fingerprint
      };
    }

    throw new Error(`Failed to generate uniquely valid Numerical Deduction (${difficulty}) question`);
  },

  validateQuestion(question) {
    const errors = [];
    if (!question.expressionTemplate || typeof question.targetResult !== 'number') {
      errors.push('Missing expressionTemplate or targetResult');
      return { valid: false, errors };
    }

    if (question.difficulty === 'Hard' && !question.expressionTemplate.includes('(')) {
      // Allow precedence multi-step with at least 3 operators or brackets
      const opCount = (question.expressionTemplate.match(/[+\-×÷?]/g) || []).length;
      if (opCount < 3) errors.push('Hard equation must be multi-step with brackets or precedence');
    }

    const matching = OPS.filter(
      op => evaluateExpressionTokens(question.expressionTemplate.replace('?', op)) === question.targetResult
    );

    if (matching.length !== 1) {
      errors.push(`Expected exactly 1 valid operator, found ${matching.length}`);
    } else if (matching[0] !== question.solution) {
      errors.push(`Declared solution '${question.solution}' does not match evaluated '${matching[0]}'`);
    }

    return { valid: errors.length === 0, errors };
  },

  validateAnswer(question, candidateAnswer) {
    return String(candidateAnswer).trim() === String(question.solution).trim();
  }
};

module.exports = {
  NumericalDeductionGame,
  evaluateExpressionTokens,
  OPS
};
