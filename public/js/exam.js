// Normalizes Question and Options (Handles questions with embedded options in stem)
function normalizeQuestionData(q) {
  if (!q) return q;
  let text = q.question || '';
  
  // Detect if options like A\n... B\n... or A. ... B. ... are embedded inside question text
  const splitRegex = /\n\s*([A-D])\s*[\.\:\)]?\s*\n?\s*([\s\S]*?)(?=\n\s*[A-D]\s*[\.\:\)]?\s*\n?|$)/gi;
  const matches = [...text.matchAll(splitRegex)];

  if (matches.length >= 3) {
    const cleanStem = text.substring(0, text.indexOf(matches[0][0])).trim();
    const extractedOptions = matches.map(m => m[2].trim());
    
    if (!Array.isArray(q.options) || q.options.length < 2 || q.options.every(o => /^[A-D\.\s\:]+$/i.test(String(o).trim()))) {
      q.options = extractedOptions;
    }
    q.question = cleanStem;
  }

  if (!Array.isArray(q.options) || q.options.length === 0) {
    q.options = ["Option A", "Option B", "Option C", "Option D"];
  }
  return q;
}

// ==============================================================
// TCS iON / HACKERRANK STYLE ASSESSMENT ENGINE
// With Anti-WhatsApp Shuffling & Proctoring Hooks
// ==============================================================

let currentIdx = 0;
let examStates = {};
let EXAM_TOTAL_SECONDS = 15 * 60;
let timerRemaining = EXAM_TOTAL_SECONDS;
let examTimerInterval = null;
let activeQuestions = [];
let currentLoadedExam = null;

function getCurrentActiveExam() {
  try {
    const params = new URLSearchParams(window.location.search);
    const examId = params.get('examId');
    if (examId && typeof ExamRegistry !== 'undefined') {
      return ExamRegistry.getExamById(examId);
    }
    if (typeof ExamRegistry !== 'undefined') {
      return ExamRegistry.getActiveLiveExam();
    }
  } catch(e) {}
  return null;
}

// Randomized Question & Option Shuffling (Anti-WhatsApp group leaks)
function prepareShuffledContest() {
  currentLoadedExam = getCurrentActiveExam();

  if (currentLoadedExam) {
    const isGame = currentLoadedExam.type === "game" || 
      currentLoadedExam.type === "deductive" || 
      (currentLoadedExam.category && (
        currentLoadedExam.category.toLowerCase().includes("game") || 
        currentLoadedExam.category.toLowerCase().includes("cognitive") ||
        currentLoadedExam.category.toLowerCase().includes("deductive")
      ));
    if (isGame) {
      window.location.replace(`game.html?examId=${encodeURIComponent(currentLoadedExam.id)}`);
      return;
    }
  }
  
  let sourceQuestions = typeof EXAM_QUESTIONS !== 'undefined' ? EXAM_QUESTIONS : [];
  if (currentLoadedExam && currentLoadedExam.questions && currentLoadedExam.questions.length > 0) {
    sourceQuestions = currentLoadedExam.questions;
  }

  if (currentLoadedExam && currentLoadedExam.durationMinutes) {
    EXAM_TOTAL_SECONDS = currentLoadedExam.durationMinutes * 60;
    timerRemaining = EXAM_TOTAL_SECONDS;
  }

  let cloned = JSON.parse(JSON.stringify(sourceQuestions)).map(q => normalizeQuestionData(q));

  try {
    const savedCfg = JSON.parse(localStorage.getItem('avniet_exam_config') || '{}');
    if (savedCfg.qCount && parseInt(savedCfg.qCount) < cloned.length && (!currentLoadedExam || !currentLoadedExam.questionCount)) {
      cloned = cloned.slice(0, parseInt(savedCfg.qCount));
    }
  } catch(e) {}

  // 1. Shuffle Question Order (Fisher-Yates)
  for (let i = cloned.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cloned[i], cloned[j]] = [cloned[j], cloned[i]];
  }

  // 2. Permute Options for each Question
  cloned.forEach(q => {
    const correctText = q.options[q.correct];
    for (let i = q.options.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [q.options[i], q.options[j]] = [q.options[j], q.options[i]];
    }
    // Re-index correct answer to new shuffled position
    q.correct = q.options.indexOf(correctText);
  });

  activeQuestions = cloned;
}

function startOfficialTest() {
  if (typeof showSection === 'function') {
    showSection('exam');
  }

  // Prepare randomized instance of the contest
  prepareShuffledContest();

  // Reset exam question states
  examStates = {};
  for (let i = 0; i < activeQuestions.length; i++) {
    examStates[i] = {
      selected: null,
      isMarked: false,
      visited: false
    };
  }
  currentIdx = 0;
  timerRemaining = EXAM_TOTAL_SECONDS;

  examStates[0].visited = true;
  renderActiveQuestion();
  renderTCSQuestionPalette();
  startExamTimer();

  // Activate AI Proctoring & Lockdown Shield
  if (typeof ProctorEngine !== 'undefined') {
    ProctorEngine.startSession();
  }
}

function startExamTimer() {
  if (examTimerInterval) clearInterval(examTimerInterval);
  refreshTimerClockDisplay();

  examTimerInterval = setInterval(() => {
    timerRemaining--;
    refreshTimerClockDisplay();

    if (timerRemaining <= 0) {
      clearInterval(examTimerInterval);
      alert("Time is up! Submitting your test automatically.");
      executeFinalSubmit();
    }
  }, 1000);
}

function refreshTimerClockDisplay() {
  const mins = Math.floor(timerRemaining / 60);
  const secs = timerRemaining % 60;
  const str = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  const disp = document.getElementById('examClockDisplay');
  if (disp) {
    disp.innerText = str;
    if (timerRemaining < 180) {
      disp.classList.add('danger');
    } else {
      disp.classList.remove('danger');
    }
  }
}

function renderActiveQuestion() {
  if (!activeQuestions || activeQuestions.length === 0) {
    prepareShuffledContest();
  }
  const q = activeQuestions[currentIdx];
  examStates[currentIdx].visited = true;

  const qNumTag = document.getElementById('currentQNumTag');
  const qTopicTag = document.getElementById('currentQTopicTag');
  const qStem = document.getElementById('currentQStem');

  if (qNumTag) qNumTag.innerText = `Question No. ${currentIdx + 1} of ${activeQuestions.length}`;
  if (qTopicTag) qTopicTag.innerText = q.topic;
  if (qStem) qStem.innerText = q.question;

  // Proctoring time logger
  if (typeof ProctorEngine !== 'undefined') {
    ProctorEngine.logQuestionStart(currentIdx);
  }

  // Toggle button label
  const btnMark = document.getElementById('btnToggleMarkReview');
  if (btnMark) {
    btnMark.innerText = examStates[currentIdx].isMarked ? "Unmark Review" : "Mark for Review & Next";
  }

  // Render options list
  const container = document.getElementById('currentOptionsList');
  if (!container) return;
  container.innerHTML = '';
  const letters = ['A', 'B', 'C', 'D'];

  normalizeQuestionData(q);
  if (qStem) qStem.innerText = q.question;

  q.options.forEach((optText, optIdx) => {
    const isSelected = examStates[currentIdx].selected === optIdx;
    const row = document.createElement('div');
    row.className = `option-paper-row option-select-row ${isSelected ? 'selected' : ''}`;
    row.style.cursor = 'pointer';

    row.innerHTML = `
      <div class="option-letter-circle option-bullet">${letters[optIdx]}</div>
      <div class="option-statement option-label-text">${optText}</div>
      <div class="option-radio-indicator" style="width: 22px; height: 22px; border-radius: 50%; border: 2px solid ${isSelected ? '#2563eb' : '#cbd5e1'}; background: ${isSelected ? '#2563eb' : '#ffffff'}; display: flex; align-items: center; justify-content: center; flex-shrink: 0; transition: all 0.2s;">
        ${isSelected ? '<span style="color: #ffffff; font-size: 12px; font-weight: 800;">✓</span>' : ''}
      </div>
    `;

    row.onclick = () => selectOptionForQuestion(optIdx);
    container.appendChild(row);
  });

  renderTCSQuestionPalette();
}

function selectOptionForQuestion(optIdx) {
  examStates[currentIdx].selected = optIdx;

  if (typeof ProctorEngine !== 'undefined') {
    ProctorEngine.logQuestionAnswered(currentIdx);
  }

  // Instant Visual Update on Option Cards
  const container = document.getElementById('currentOptionsList');
  if (container) {
    const rows = container.querySelectorAll('.option-paper-row, .option-select-row');
    rows.forEach((r, idx) => {
      const isSel = idx === optIdx;
      if (isSel) {
        r.classList.add('selected');
      } else {
        r.classList.remove('selected');
      }
      const ind = r.querySelector('.option-radio-indicator');
      if (ind) {
        ind.style.borderColor = isSel ? '#2563eb' : '#cbd5e1';
        ind.style.background = isSel ? '#2563eb' : '#ffffff';
        ind.innerHTML = isSel ? '<span style="color: #ffffff; font-size: 12px; font-weight: 800;">✓</span>' : '';
      }
    });
  }

  renderTCSQuestionPalette();
}

function clearOptionChoice() {
  examStates[currentIdx].selected = null;
  renderActiveQuestion();
}

function toggleMarkReview() {
  examStates[currentIdx].isMarked = !examStates[currentIdx].isMarked;
  if (currentIdx < activeQuestions.length - 1) {
    currentIdx++;
  }
  renderActiveQuestion();
}

function stepSaveAndNext() {
  if (currentIdx < activeQuestions.length - 1) {
    currentIdx++;
    renderActiveQuestion();
  }
}

function stepPreviousQuestion() {
  if (currentIdx > 0) {
    currentIdx--;
    renderActiveQuestion();
  }
}

function jumpToQuestionIdx(idx) {
  currentIdx = idx;
  renderActiveQuestion();
}

function filterQuestionsSection(secKey) {
  document.querySelectorAll('.sec-pill-btn').forEach(btn => btn.classList.remove('active'));
  if (event && event.target) {
    event.target.classList.add('active');
  }

  if (secKey === 'ALL') {
    jumpToQuestionIdx(0);
    return;
  }
  const firstMatch = activeQuestions.findIndex(q => q.section === secKey);
  if (firstMatch !== -1) {
    jumpToQuestionIdx(firstMatch);
  }
}

function renderTCSQuestionPalette() {
  const grid = document.getElementById('tcsNumbersGrid');
  if (!grid) return;
  grid.innerHTML = '';

  let cAnswered = 0;
  let cNotAnswered = 0;
  let cMarked = 0;
  let cNotVisited = 0;

  activeQuestions.forEach((q, idx) => {
    const state = examStates[idx];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pal-formal-btn pal-num-btn';
    btn.innerText = idx + 1;

    const isAnswered = state && state.selected !== null;
    const isMarked = state && state.isMarked;
    const isVisited = state && state.visited;

    if (!isVisited) {
      cNotVisited++;
      btn.classList.add('not-visited');
    } else if (isMarked && isAnswered) {
      cMarked++;
      btn.classList.add('marked-answered');
    } else if (isMarked) {
      cMarked++;
      btn.classList.add('marked');
    } else if (isAnswered) {
      cAnswered++;
      btn.classList.add('answered');
    } else {
      cNotAnswered++;
      btn.classList.add('not-answered');
    }

    if (idx === currentIdx) {
      btn.classList.add('current');
    }

    btn.onclick = () => jumpToQuestionIdx(idx);
    grid.appendChild(btn);
  });

  const elA = document.getElementById('countAnswered');
  const elNA = document.getElementById('countNotAnswered');
  const elM = document.getElementById('countMarked');
  const elNV = document.getElementById('countNotVisited');
  const elAtt = document.getElementById('palAttemptedLabel');

  if (elA) elA.innerText = cAnswered;
  if (elNA) elNA.innerText = cNotAnswered;
  if (elM) elM.innerText = cMarked;
  if (elNV) elNV.innerText = cNotVisited;
  if (elAtt) elAtt.innerText = `${cAnswered}/${activeQuestions.length} Attempted`;
}

function showSubmitTestModal() {
  let answered = 0;
  let marked = 0;
  let notAnswered = 0;

  activeQuestions.forEach((q, idx) => {
    const st = examStates[idx];
    if (st && st.selected !== null) answered++;
    if (st && st.isMarked) marked++;
    if (!st || st.selected === null) notAnswered++;
  });

  document.getElementById('modalCountAnswered').innerText = answered;
  document.getElementById('modalCountReview').innerText = marked;
  document.getElementById('modalCountNotAnswered').innerText = notAnswered;

  document.getElementById('submitModal').style.display = 'flex';
}

function closeSubmitModal() {
  document.getElementById('submitModal').style.display = 'none';
}

let isSubmittingExam = false;
function executeFinalSubmit(isDisqualified = false) {
  if (isSubmittingExam) return;
  isSubmittingExam = true;
  if (examTimerInterval) clearInterval(examTimerInterval);
  closeSubmitModal();

  // Get Proctoring Audit Report
  let auditReport = { trustScore: "100%", tabSwitches: 0, status: "VERIFIED" };
  if (typeof ProctorEngine !== 'undefined') {
    auditReport = ProctorEngine.getAuditReport();
    ProctorEngine.stopSession();
  }

  if (isDisqualified) {
    auditReport.status = "DISQUALIFIED (Malpractice)";
    auditReport.trustScore = "0%";
  }

  const timeSpentSec = EXAM_TOTAL_SECONDS - timerRemaining;
  const minsSpent = Math.floor(timeSpentSec / 60);
  const secsSpent = timeSpentSec % 60;
  const timeFormatted = `${minsSpent}m ${secsSpent}s`;

  let score = 0;
  let correct = 0;
  let wrong = 0;
  let unanswered = 0;

  const solContainer = document.getElementById('solutionsCardList');
  if (solContainer) {
    solContainer.innerHTML = '';
  }
  const letters = ['A', 'B', 'C', 'D'];

  const plusMark = currentLoadedExam && currentLoadedExam.marksPerCorrect !== undefined ? currentLoadedExam.marksPerCorrect : 1.0;
  const minusMark = currentLoadedExam && currentLoadedExam.negativeMark !== undefined ? currentLoadedExam.negativeMark : 0.25;

  activeQuestions.forEach((q, idx) => {
    const state = examStates[idx];
    const chosen = state ? state.selected : null;
    let cardClass = 'unanswered';
    let badgeHtml = '<span style="color: var(--text-tertiary); font-weight:700;">Unattempted (0 pts)</span>';

    if (chosen === null) {
      unanswered++;
    } else if (chosen === q.correct) {
      score += plusMark;
      correct++;
      cardClass = 'correct';
      badgeHtml = `<span style="color: var(--accent-emerald); font-weight:800;">✓ Correct (+${plusMark} pt)</span>`;
    } else {
      score -= minusMark;
      wrong++;
      cardClass = 'wrong';
      badgeHtml = `<span style="color: var(--accent-rose); font-weight:800;">✗ Incorrect (-${minusMark} pt)</span>`;
    }

    if (solContainer) {
      const chosenLabel = chosen !== null ? `${letters[chosen]}. ${q.options[chosen]}` : 'Not Attempted';
      const correctLabel = `${letters[q.correct]}. ${q.options[q.correct]}`;

      const card = document.createElement('div');
      card.className = `solution-accordion-item ${cardClass}`;
      card.innerHTML = `
        <div class="sol-item-top">
          <span style="font-weight: 700; color: #fff;">Q${idx + 1} — ${q.topic}</span>
          <div>${badgeHtml}</div>
        </div>
        <div class="sol-item-question">${q.question}</div>
        <div class="sol-item-answers">
          <div><span style="color: var(--text-tertiary);">Your Response:</span> <strong style="color: ${chosen === q.correct ? 'var(--accent-emerald)' : (chosen === null ? '#888' : 'var(--accent-rose)')};">${chosenLabel}</strong></div>
          <div><span style="color: var(--text-tertiary);">Correct Answer:</span> <strong style="color: var(--accent-emerald);">${correctLabel}</strong></div>
        </div>
        <div class="sol-explanation-well">
          <strong>Step-by-Step Solution:</strong><br>${q.solution.replace(/\n/g, '<br>')}
        </div>
      `;
      solContainer.appendChild(card);
    }
  });

  // If candidate was disqualified for malpractice, zero out marks
  if (isDisqualified) {
    score = 0;
  } else {
    score = Math.max(0, Number(score.toFixed(2)));
  }

  const totalAttempted = correct + wrong;
  const accuracyPercent = totalAttempted > 0 ? Math.round((correct / totalAttempted) * 100) : 0;

  // Update Summary Indicators if present
  const elFinalScore = document.getElementById('finalScoreDisplay');
  if (elFinalScore) elFinalScore.innerText = score;

  // Populate Formal Confirmation Receipt
  const elRoll = document.getElementById('receiptRollNumber');
  const elDept = document.getElementById('receiptBatchDept');
  const elTime = document.getElementById('receiptTimestamp');
  const elAtt = document.getElementById('receiptAttemptedCount');
  const elTaken = document.getElementById('receiptTimeTaken');
  const elProc = document.getElementById('receiptProctorStatus');

  if (elRoll && typeof currentStudent !== 'undefined') elRoll.innerText = currentStudent.roll;
  if (elDept && typeof currentStudent !== 'undefined') elDept.innerText = `Batch ${currentStudent.batch} • ${currentStudent.branch}`;
  if (elTime) elTime.innerText = new Date().toLocaleTimeString() + " (" + new Date().toLocaleDateString() + ")";
  if (elAtt) elAtt.innerText = `${correct + wrong} of ${activeQuestions.length} Questions`;
  if (elTaken) elTaken.innerText = timeFormatted;
  if (elProc) {
    elProc.innerText = `${auditReport.status} (Trust: ${auditReport.trustScore})`;
    if (auditReport.status.includes('DISQUALIFIED')) {
      elProc.style.color = "var(--color-danger)";
    } else {
      elProc.style.color = "var(--color-success)";
    }
  }

  // Switch to Receipt Screen (Client View)
  document.querySelectorAll('.exam-screen-pane').forEach(p => p.classList.remove('active'));
  const receiptPane = document.getElementById('screenReceipt');
  if (receiptPane) {
    receiptPane.classList.add('active');
  }

  // Fallback for dashboard results if view exists
  if (typeof showSection === 'function') {
    showSection('results');
  }

  // Google Sheets & Local Sync with Anti-Cheat Audit
  if (typeof syncResultToGoogleSheets === 'function') {
    syncResultToGoogleSheets(score, `${accuracyPercent}%`, timeFormatted, auditReport);
  }
}
