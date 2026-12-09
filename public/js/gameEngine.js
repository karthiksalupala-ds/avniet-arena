/**
 * ==============================================================
 * AVNIET ARENA — COGNITIVE GAME CLIENT CONTROLLER
 * Server-validated puzzle lifecycle, session recovery, audio
 * synthesis with mute control, and non-punitive risk telemetry.
 * ==============================================================
 */

(function(global) {
  'use strict';

  class AudioEngine {
    constructor() {
      this.ctx = null;
      this.enabled = true;
    }

    init() {
      if (!this.ctx && typeof window !== 'undefined') {
        const AudioContext = window.AudioContext || window.webkitAudioContext;
        if (AudioContext) {
          this.ctx = new AudioContext();
        }
      }
      if (this.ctx && this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
    }

    setMuted(muted) {
      this.enabled = !muted;
      return this.enabled;
    }

    playTone(freq, type = 'sine', duration = 0.12, vol = 0.16) {
      if (!this.enabled) return;
      try {
        this.init();
        if (!this.ctx) return;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, this.ctx.currentTime);
        gain.gain.setValueAtTime(vol, this.ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start();
        osc.stop(this.ctx.currentTime + duration);
      } catch (e) {}
    }

    playCorrect() {
      this.playTone(523.25, 'sine', 0.08);
      setTimeout(() => this.playTone(659.25, 'sine', 0.14), 70);
    }

    playWrong() {
      this.playTone(220.0, 'triangle', 0.16, 0.18);
    }

    playTierUp() {
      [440, 554.37, 659.25, 880].forEach((freq, idx) => {
        setTimeout(() => this.playTone(freq, 'sine', 0.11), idx * 55);
      });
    }

    playTick() {
      this.playTone(880, 'sine', 0.02, 0.04);
    }
  }

  class CognitiveAssessmentClient {
    constructor() {
      this.audio = new AudioEngine();
      this.drivers = new Map();
      this.sessionId = null;
      this.exam = null;
      this.student = { roll: '', batch: '2028', branch: 'CSE' };
      this.gameId = 'latin_square';
      this.mode = 'adaptive';
      this.currentDifficulty = 'Easy';
      this.currentLevel = 1;
      this.peakLevel = 1;
      this.solvedCount = 0;
      this.score = 0;
      this.accuracyPct = 0;
      this.questionsAnswered = 0;
      this.maxQuestions = 20;
      this.initialDuration = 90;
      this.remainingSeconds = 90;
      this.timerInterval = null;
      this.isRunning = false;
      this.isSubmitting = false;
      this.currentQuestion = null;
      this.lastFeedback = null;
      this.onStateChangeCallbacks = [];
      this.onFeedbackCallback = null;
      this.onFinishCallback = null;
      this._visibilityHandler = null;
    }

    registerDriver(id, driver) {
      this.drivers.set(id, driver);
      return this;
    }

    getDriver(id) {
      return this.drivers.get(id);
    }

    initSession({ exam, student, driverId = 'latin_square' }) {
      this.exam = exam || null;
      this.student = student || { roll: '', batch: '2028', branch: 'CSE' };
      this.gameId = (exam && exam.gameDriver) ? exam.gameDriver : driverId;
      return this;
    }

    async start() {
      if (this.isRunning) return;
      this.audio.init();

      const res = await fetch('/api/game/session/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          examId: this.exam ? this.exam.id : null,
          gameId: this.gameId,
          student: this.student
        })
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Unable to start cognitive assessment session.');
      }

      const s = data.session;
      this.sessionId = s.sessionId;
      this.gameId = s.gameId;
      this.mode = s.mode;
      this.currentDifficulty = s.currentDifficulty;
      this.currentLevel = s.currentLevel || 1;
      this.peakLevel = s.peakLevel || 1;
      this.initialDuration = s.durationSeconds;
      this.remainingSeconds = s.remainingSeconds;
      this.maxQuestions = s.maxQuestions;
      this.questionsAnswered = s.questionsAnswered || 0;
      this.solvedCount = s.scoreSummary ? (s.scoreSummary.rawCorrect || 0) : 0;
      this.score = s.scoreSummary ? s.scoreSummary.totalScore : 0;
      this.accuracyPct = s.scoreSummary ? s.scoreSummary.accuracyPct : 0;
      this.currentQuestion = s.currentQuestion;
      this.isRunning = true;

      this.attachRiskListeners();
      this.notifyState();

      clearInterval(this.timerInterval);
      this.timerInterval = setInterval(() => {
        this.remainingSeconds--;
        if (this.remainingSeconds <= 10 && this.remainingSeconds > 0) {
          this.audio.playTick();
        }
        this.notifyState();

        if (this.remainingSeconds <= 0) {
          this.finish();
        }
      }, 1000);
    }

    attachRiskListeners() {
      this.detachRiskListeners();
      this._visibilityHandler = () => {
        if (!this.isRunning || !this.sessionId) return;
        if (document.hidden) {
          // Record tab-switch strictly as a risk signal; never auto-disqualify
          fetch(`/api/game/session/${encodeURIComponent(this.sessionId)}/risk-signal`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              signalType: 'TAB_SWITCH',
              detail: 'Candidate switched browser tab or minimized window'
            })
          }).catch(() => {});
        }
      };
      document.addEventListener('visibilitychange', this._visibilityHandler);
    }

    detachRiskListeners() {
      if (this._visibilityHandler) {
        document.removeEventListener('visibilitychange', this._visibilityHandler);
        this._visibilityHandler = null;
      }
    }

    async submitChoice(choiceKey) {
      if (!this.isRunning || !this.currentQuestion || !this.sessionId || this.isSubmitting) return;
      const now = Date.now();
      if (this._lastSubmitAt && (now - this._lastSubmitAt) < 400) return;
      this._lastSubmitAt = now;
      this.isSubmitting = true;

      try {
        const res = await fetch(`/api/game/session/${encodeURIComponent(this.sessionId)}/answer`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            questionId: this.currentQuestion.questionId,
            answer: choiceKey
          })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          throw new Error(data.error || 'Answer submission failed.');
        }

        if (data.isCorrect) {
          if (data.transitioned) this.audio.playTierUp();
          else this.audio.playCorrect();
        } else {
          this.audio.playWrong();
        }

        if (typeof this.onFeedbackCallback === 'function') {
          try {
            this.onFeedbackCallback({ choiceKey, isCorrect: data.isCorrect });
          } catch (e) {}
          await new Promise(r => setTimeout(r, 320));
        }

        this.score = data.totalScore;
        this.accuracyPct = data.accuracyPct;
        this.currentDifficulty = data.currentDifficulty;
        this.currentLevel = data.currentLevel || this.currentLevel;
        this.peakLevel = data.peakLevel || this.peakLevel;
        this.solvedCount = typeof data.solvedCount === 'number' ? data.solvedCount : this.solvedCount;
        this.questionsAnswered = data.questionsAnswered;
        this.remainingSeconds = data.remainingSeconds;
        this.currentQuestion = data.nextQuestion;
        this.lastFeedback = {
          isCorrect: data.isCorrect,
          pointsDelta: data.pointsDelta,
          transitioned: data.transitioned,
          newDifficulty: data.currentDifficulty
        };

        this.notifyState();

        if (data.completed || !this.currentQuestion) {
          await this.finish();
        }
      } finally {
        this.isSubmitting = false;
      }
    }

    async finish() {
      if (!this.isRunning) return;
      this.isRunning = false;
      clearInterval(this.timerInterval);
      this.detachRiskListeners();

      if (!this.sessionId) return;

      const res = await fetch(`/api/game/session/${encodeURIComponent(this.sessionId)}/complete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await res.json();
      const result = data.result || {};

      if (typeof this.onFinishCallback === 'function') {
        this.onFinishCallback(result);
      }
      return result;
    }

    onStateChange(cb) {
      if (typeof cb === 'function') this.onStateChangeCallbacks.push(cb);
    }

    onAnswerFeedback(cb) {
      this.onFeedbackCallback = cb;
    }

    onFinish(cb) {
      this.onFinishCallback = cb;
    }

    notifyState() {
      const state = {
        isRunning: this.isRunning,
        gameId: this.gameId,
        mode: this.mode,
        currentDifficulty: this.currentDifficulty,
        currentLevel: this.currentLevel,
        peakLevel: this.peakLevel,
        solvedCount: this.solvedCount,
        score: this.score,
        accuracyPct: this.accuracyPct,
        questionsAnswered: this.questionsAnswered,
        maxQuestions: this.maxQuestions,
        remainingSeconds: this.remainingSeconds,
        initialDuration: this.initialDuration,
        progressPercent: this.initialDuration > 0 ? (this.remainingSeconds / this.initialDuration) * 100 : 0,
        currentPuzzle: this.currentQuestion,
        lastFeedback: this.lastFeedback
      };
      this.onStateChangeCallbacks.forEach(cb => {
        try { cb(state); } catch (e) {}
      });
    }
  }

  global.GameEngine = new CognitiveAssessmentClient();
})(typeof window !== 'undefined' ? window : this);
