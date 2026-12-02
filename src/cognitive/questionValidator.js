// ==============================================================
// AVNIET ARENA — QUESTION GENERATION & VALIDATION ENGINE
// Ensures every generated puzzle is deterministic, uniquely
// solvable, difficulty-compliant, and has valid distractors.
// ==============================================================

class QuestionValidator {
  /**
   * Validate a generated cognitive question before it ever reaches a student.
   * @param {Object} gameModule - Registered game module
   * @param {Object} question - Generated question object (with solution)
   * @param {string} expectedDifficulty - 'Easy' | 'Medium' | 'Hard'
   * @param {Set<string>} seenFingerprints - Recent question fingerprints to avoid duplicates
   * @returns {{ valid: boolean, errors: string[] }}
   */
  static validate(gameModule, question, expectedDifficulty, seenFingerprints = new Set()) {
    const errors = [];

    if (!question || typeof question !== 'object') {
      return { valid: false, errors: ['Question object is null or invalid'] };
    }

    if (!question.questionId) errors.push('Missing questionId');
    if (question.difficulty !== expectedDifficulty) {
      errors.push(`Difficulty mismatch: expected '${expectedDifficulty}', got '${question.difficulty}'`);
    }

    if (Array.isArray(question.choices)) {
      if (question.choices.length < 2) {
        errors.push('At least 2 choices are required');
      }
      const keys = question.choices.map(c => String(c.key));
      const uniqueKeys = new Set(keys);
      if (uniqueKeys.size !== keys.length) {
        errors.push('Duplicate distractor/choice keys detected');
      }
      if (!uniqueKeys.has(String(question.solution))) {
        errors.push('Verified solution is not present in choices');
      }
    }

    if (question.fingerprint && seenFingerprints.has(question.fingerprint)) {
      errors.push(`Duplicate question fingerprint detected: ${question.fingerprint}`);
    }

    try {
      const moduleCheck = gameModule.validateQuestion(question);
      if (!moduleCheck || moduleCheck.valid !== true) {
        const modErrors = (moduleCheck && Array.isArray(moduleCheck.errors))
          ? moduleCheck.errors
          : ['Game module validation failed'];
        errors.push(...modErrors);
      }
    } catch (err) {
      errors.push(`Validator exception: ${err.message}`);
    }

    if (errors.length === 0) {
      const correctEval = gameModule.validateAnswer(question, question.solution);
      if (!correctEval) {
        errors.push('validateAnswer rejected the declared solution');
      }
      if (Array.isArray(question.choices)) {
        const matchingChoices = question.choices.filter(c => gameModule.validateAnswer(question, c.key));
        if (matchingChoices.length !== 1) {
          errors.push(`Expected exactly 1 valid choice, found ${matchingChoices.length}`);
        }
      }
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  /**
   * Generate and validate a puzzle with bounded retries to guarantee
   * a verified, non-duplicate question.
   */
  static generateVerified(gameModule, difficulty, context = {}, maxAttempts = 12) {
    const seen = context.seenFingerprints instanceof Set ? context.seenFingerprints : new Set();
    let lastErrors = [];

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const candidate = gameModule.generateQuestion(difficulty, context);
      const check = this.validate(gameModule, candidate, difficulty, seen);
      if (check.valid) {
        if (candidate.fingerprint) {
          seen.add(candidate.fingerprint);
        }
        return candidate;
      }
      lastErrors = check.errors;
    }

    throw new Error(
      `Failed to generate valid '${gameModule.id}' (${difficulty}) question after ${maxAttempts} attempts: ${lastErrors.join('; ')}`
    );
  }
}

module.exports = { QuestionValidator };
