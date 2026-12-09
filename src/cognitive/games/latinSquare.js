// ==============================================================
// AVNIET ARENA — GAME 1: DEDUCTIVE SUDOKU / LATIN SQUARE
// Game ID: latin_square | Skill: Deductive Reasoning
// ==============================================================

const crypto = require('crypto');

const GLYPHS = {
  circle: { key: 'circle', label: 'Circle', color: '#10b981' },
  diamond: { key: 'diamond', label: 'Diamond', color: '#0284c7' },
  triangle: { key: 'triangle', label: 'Triangle', color: '#ca8a04' },
  square: { key: 'square', label: 'Square', color: '#db2777' },
  star: { key: 'star', label: 'Star', color: '#7c3aed' },
  hex: { key: 'hex', label: 'Hexagon', color: '#0ea5e9' }
};

const GLYPH_KEYS = ['circle', 'diamond', 'triangle', 'square', 'star', 'hex'];

const DIFFICULTY_SPEC = {
  Easy: { gridSize: 3, missingCells: 5, parTimeMs: 6000 },
  Medium: { gridSize: 4, missingCells: 10, parTimeMs: 10000 },
  Hard: { gridSize: 5, missingCells: 16, parTimeMs: 16000 }
};

function getSpecForQuestion(difficulty, level) {
  if (typeof level === 'number' && level >= 1) {
    if (level <= 2) return { gridSize: 3, missingCells: 5, parTimeMs: 6000 };
    if (level <= 5) return { gridSize: 4, missingCells: 10, parTimeMs: 10000 };
    if (level <= 8) return { gridSize: 5, missingCells: 16, parTimeMs: 16000 };
    return { gridSize: 6, missingCells: 24, parTimeMs: 25000 };
  }
  return DIFFICULTY_SPEC[difficulty] || DIFFICULTY_SPEC.Easy;
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function generateCompleteLatinSquare(size) {
  const symbols = shuffle(GLYPH_KEYS.slice(0, size));
  const grid = Array.from({ length: size }, () => Array(size).fill(null));

  function fill(r, c) {
    if (r === size) return true;
    const nextR = c + 1 === size ? r + 1 : r;
    const nextC = c + 1 === size ? 0 : c + 1;

    const candidates = shuffle(symbols);
    for (const sym of candidates) {
      let conflict = false;
      for (let i = 0; i < size; i++) {
        if (grid[r][i] === sym || grid[i][c] === sym) {
          conflict = true;
          break;
        }
      }
      if (!conflict) {
        grid[r][c] = sym;
        if (fill(nextR, nextC)) return true;
        grid[r][c] = null;
      }
    }
    return false;
  }

  fill(0, 0);
  return grid;
}

/**
 * Exact backtracking solver that counts valid Latin square completions (capped at 2).
 * Also returns the solved grid when a unique solution exists.
 */
function solveLatinSquareUnique(puzzleGrid, symbols) {
  const size = puzzleGrid.length;
  const work = puzzleGrid.map(row => row.map(cell => (cell === '?' || cell === '' || cell === null ? null : cell)));
  let solutions = 0;
  let firstSolution = null;

  function backtrack() {
    if (solutions >= 2) return;

    // Pick empty cell with Minimum Remaining Values (MRV) for speed
    let bestR = -1;
    let bestC = -1;
    let bestCands = null;

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (work[r][c] === null) {
          const used = new Set();
          for (let i = 0; i < size; i++) {
            if (work[r][i] !== null) used.add(work[r][i]);
            if (work[i][c] !== null) used.add(work[i][c]);
          }
          const cands = symbols.filter(s => !used.has(s));
          if (cands.length === 0) return; // Dead end
          if (bestCands === null || cands.length < bestCands.length) {
            bestR = r;
            bestC = c;
            bestCands = cands;
          }
        }
      }
    }

    if (bestR === -1) {
      solutions += 1;
      if (!firstSolution) {
        firstSolution = work.map(r => [...r]);
      }
      return;
    }

    for (const sym of bestCands) {
      work[bestR][bestC] = sym;
      backtrack();
      work[bestR][bestC] = null;
      if (solutions >= 2) return;
    }
  }

  backtrack();
  return { count: solutions, solutionGrid: firstSolution };
}

const LatinSquareGame = {
  id: 'latin_square',
  name: 'Deductive Sudoku / Latin Square',
  cognitiveSkill: 'Deductive Reasoning',
  supportedDifficulties: ['Easy', 'Medium', 'Hard'],
  scoringConfig: {
    basePoints: 10,
    difficultyMultipliers: { Easy: 1.0, Medium: 1.5, Hard: 2.0 },
    wrongPenalty: 5
  },
  timeConfig: {
    defaultDurationSeconds: 90,
    recommendedSecondsPerQuestion: 15
  },
  rules: [
    'Every row must contain every symbol exactly once.',
    'Every column must contain every symbol exactly once.',
    'No duplicate symbols are permitted in any row or column.',
    'Deduce the unique missing symbol marked by the [ ? ] target cell.'
  ],
  analyticsMetrics: ['accuracy', 'avgResponseTimeMs', 'highestDifficultyAchieved', 'gridSizeSolved'],
  description: 'Deduce the missing symbol in a Sudoku-style Latin square matrix with unique-solution verification.',

  generateQuestion(difficulty = 'Easy', context = {}) {
    const level = (context && typeof context.level === 'number') ? context.level : null;
    const spec = getSpecForQuestion(difficulty, level);
    const size = spec.gridSize;
    const activeKeys = GLYPH_KEYS.slice(0, size);

    for (let retry = 0; retry < 40; retry++) {
      const complete = generateCompleteLatinSquare(size);
      const puzzleGrid = complete.map(r => [...r]);

      const allCoords = [];
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          allCoords.push([r, c]);
        }
      }
      const shuffledCoords = shuffle(allCoords);
      const [targetR, targetC] = shuffledCoords[0];
      const solution = complete[targetR][targetC];
      puzzleGrid[targetR][targetC] = '?';

      // Remove additional cells while preserving unique solvability
      let removed = 1;
      for (let i = 1; i < shuffledCoords.length && removed < spec.missingCells; i++) {
        const [hr, hc] = shuffledCoords[i];
        const backup = puzzleGrid[hr][hc];
        puzzleGrid[hr][hc] = '';
        const check = solveLatinSquareUnique(puzzleGrid, activeKeys);
        if (check.count === 1) {
          removed++;
        } else {
          puzzleGrid[hr][hc] = backup;
        }
      }

      if (removed === spec.missingCells) {
        const check = solveLatinSquareUnique(puzzleGrid, activeKeys);
        if (check.count === 1 && check.solutionGrid[targetR][targetC] === solution) {
          const fingerprint = `ls:${size}:${JSON.stringify(puzzleGrid)}`;
          return {
            questionId: `ls_${crypto.randomBytes(5).toString('hex')}`,
            gameId: 'latin_square',
            difficulty,
            level: level || (difficulty === 'Hard' ? 6 : (difficulty === 'Medium' ? 3 : 1)),
            parTimeMs: spec.parTimeMs,
            gridSize: size,
            missingCellsCount: removed,
            grid: puzzleGrid,
            targetPos: { r: targetR, c: targetC },
            solution,
            choices: activeKeys.map(k => ({ key: k, label: GLYPHS[k].label, glyph: GLYPHS[k] })),
            fingerprint
          };
        }
      }
    }

    throw new Error(`Unable to construct uniquely solvable ${size}x${size} Latin Square`);
  },

  validateQuestion(question) {
    const errors = [];
    if (!DIFFICULTY_SPEC[question.difficulty]) {
      errors.push(`Unsupported difficulty '${question.difficulty}'`);
      return { valid: false, errors };
    }
    const spec = getSpecForQuestion(question.difficulty, question.level);

    const size = spec.gridSize;
    if (!Array.isArray(question.grid) || question.grid.length !== size) {
      errors.push(`Expected ${size}x${size} grid`);
      return { valid: false, errors };
    }

    const activeKeys = GLYPH_KEYS.slice(0, size);
    let missingCount = 0;
    let targetCount = 0;

    for (let r = 0; r < size; r++) {
      if (!Array.isArray(question.grid[r]) || question.grid[r].length !== size) {
        errors.push(`Row ${r} has invalid length`);
        continue;
      }
      const rowSeen = new Set();
      for (let c = 0; c < size; c++) {
        const val = question.grid[r][c];
        if (val === '?') {
          targetCount++;
          missingCount++;
        } else if (val === '' || val === null) {
          missingCount++;
        } else {
          if (!activeKeys.includes(val)) errors.push(`Invalid symbol '${val}' at (${r},${c})`);
          if (rowSeen.has(val)) errors.push(`Duplicate symbol '${val}' in row ${r}`);
          rowSeen.add(val);
        }
      }
    }

    for (let c = 0; c < size; c++) {
      const colSeen = new Set();
      for (let r = 0; r < size; r++) {
        const val = question.grid[r][c];
        if (val && val !== '?' && val !== '') {
          if (colSeen.has(val)) errors.push(`Duplicate symbol '${val}' in col ${c}`);
          colSeen.add(val);
        }
      }
    }

    if (targetCount !== 1) errors.push(`Expected exactly 1 '?' target cell, found ${targetCount}`);
    if (missingCount !== spec.missingCells) {
      errors.push(`Expected ${spec.missingCells} missing cells for ${question.difficulty}, found ${missingCount}`);
    }

    if (errors.length === 0) {
      const solved = solveLatinSquareUnique(question.grid, activeKeys);
      if (solved.count !== 1) {
        errors.push(`Puzzle does not have a unique solution (found ${solved.count} solutions)`);
      } else {
        const { r, c } = question.targetPos || {};
        if (solved.solutionGrid[r][c] !== question.solution) {
          errors.push('Declared solution does not match unique backtracking solution');
        }
      }
    }

    return { valid: errors.length === 0, errors };
  },

  validateAnswer(question, candidateAnswer) {
    return String(candidateAnswer) === String(question.solution);
  },

  /**
   * Classify why a wrong answer occurred:
   * - 'row_collision': selected symbol already appears in the target row
   * - 'col_collision': selected symbol already appears in the target column
   * - 'logic_chain_fail': symbol not in immediate row/col (missed multi-step deduction)
   */
  classifyError(question, candidateAnswer) {
    const ans = String(candidateAnswer);
    if (ans === String(question.solution)) return null;
    if (!question || !Array.isArray(question.grid) || !question.targetPos) return 'logic_chain_fail';

    const { r, c } = question.targetPos;
    const size = question.grid.length;
    for (let col = 0; col < size; col++) {
      if (col !== c && String(question.grid[r][col]) === ans) {
        return 'row_collision';
      }
    }
    for (let row = 0; row < size; row++) {
      if (row !== r && String(question.grid[row][c]) === ans) {
        return 'col_collision';
      }
    }
    return 'logic_chain_fail';
  }
};

module.exports = {
  LatinSquareGame,
  GLYPHS,
  GLYPH_KEYS,
  solveLatinSquareUnique
};
