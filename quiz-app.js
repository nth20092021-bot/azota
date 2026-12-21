(function () {
  const STORAGE_KEY_PREFIX = 'azota_lichsu_part_';
  const SETTINGS_KEY = 'azota_lichsu_settings_v1';

  function loadSettings() {
    try {
      const merged = Object.assign(
        { fontSize: 16, sound: true, autoNext: false, instantMcq: false, shuffle: true },
        JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')
      );
      merged.autoNext = false;
      merged.instantMcq = false;
      merged.shuffle = true;
      return merged;
    } catch {
      return { fontSize: 16, sound: true, autoNext: false, instantMcq: false, shuffle: true };
    }
  }

  function shuffleArray(arr) {
    const a = [...arr];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  function createAttemptPlan(questions) {
    const mcqs = shuffleArray(questions.filter((q) => q.type === 'mcq'));
    const tfs = shuffleArray(questions.filter((q) => q.type === 'true_false'));
    const shorts = shuffleArray(questions.filter((q) => q.type === 'short_answer'));
    const orderIds = [...mcqs, ...tfs, ...shorts].map((q) => q.id);
    const itemOrders = {};
    questions.forEach((q) => {
      if (q.type === 'mcq') {
        itemOrders[q.id] = shuffleArray(['A', 'B', 'C', 'D']);
      } else if (q.type === 'true_false') {
        itemOrders[q.id] = shuffleArray(q.statements.map((s) => s.key));
      }
    });
    return { orderIds, itemOrders };
  }

  function buildQuestionsFromPlan(rawQuestions, plan, shuffleQuestions, shuffleOptions) {
    if (shuffleOptions === undefined) shuffleOptions = shuffleQuestions;
    if ((!shuffleQuestions && !shuffleOptions) || !plan) {
      return rawQuestions.map((q) => ({ ...q }));
    }
    let ordered;
    if (shuffleQuestions) {
      const byId = new Map(rawQuestions.map((q) => [q.id, q]));
      ordered = [];
      (plan.orderIds || []).forEach((id) => {
        if (byId.has(id)) {
          ordered.push(byId.get(id));
          byId.delete(id);
        }
      });
      byId.forEach((q) => ordered.push(q));
    } else {
      ordered = rawQuestions;
    }

    return ordered.map((q) => {
      if (!shuffleOptions) return { ...q };
      const perm = plan.itemOrders && plan.itemOrders[q.id];
      if (q.type === 'mcq') {
        const letters = ['A', 'B', 'C', 'D'];
        const optMap = new Map(q.options.map((o) => [o.key, o.text]));
        const srcKeys = Array.isArray(perm) && perm.length === 4 ? perm : letters;
        let newCorrect = q.correct;
        const newOptions = srcKeys.map((origKey, idx) => {
          const newKey = letters[idx];
          if (origKey === q.correct) newCorrect = newKey;
          return { key: newKey, text: optMap.get(origKey) };
        });
        return { ...q, options: newOptions, correct: newCorrect, _origCorrect: q.correct };
      } else if (q.type === 'true_false') {
        const origKeys = q.statements.map((s) => s.key);
        const stmtMap = new Map(q.statements.map((s) => [s.key, s]));
        const srcKeys = Array.isArray(perm) && perm.length === origKeys.length ? perm : origKeys;
        const newStatements = srcKeys.map((origKey, idx) => {
          const orig = stmtMap.get(origKey) || q.statements[idx];
          return { key: origKeys[idx], text: orig.text, correct: orig.correct };
        });
        return { ...q, statements: newStatements };
      } else {
        return { ...q };
      }
    });
  }

  function adjustExplanationForShuffle(expTxt, q) {
    if (!expTxt || !q || q.type !== 'mcq' || !q._origCorrect || q.correct === q._origCorrect) {
      return expTxt;
    }
    const oldL = q._origCorrect;
    const newL = q.correct;
    return String(expTxt)
      .replace(new RegExp(`^Đáp án\\s+${oldL}(?=\\s*[:.–-])`), `Đáp án ${newL} (đề gốc ${oldL})`)
      .replace(new RegExp(`^${oldL}(?=\\s*[.–:])`), `${newL} (đề gốc ${oldL})`);
  }

  function saveSettings(s) {
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch {}
  }

  function getSubjects() {
    const subjects = (window.QUIZ_SUBJECTS = window.QUIZ_SUBJECTS || {});
    if (!subjects.su && window.QUIZ_PARTS) {
      const meta = window.EXAM_META || {};
      subjects.su = {
        key: 'su',
        name: 'Môn Lịch sử',
        shortLabel: 'Lịch sử 12',
        badge: 'LS',
        examTitle: meta.examTitle || 'Ôn luyện môn Lịch sử _ 12A6, 12A8',
        examCode: meta.examCode || 'scl0bg',
        totalQuestions: meta.totalQuestions || 94,
        totalMcq: meta.totalMcq || 86,
        totalTrueFalse: meta.totalTrueFalse || 8,
        totalParts: meta.totalParts || Object.keys(window.QUIZ_PARTS).length || 3,
        storagePrefix: STORAGE_KEY_PREFIX,
        homeUrl: 'su.html',
        parts: window.QUIZ_PARTS
      };
    }
    return subjects;
  }

  function loadPartProgress(prefix, partNum) {
    try {
      return JSON.parse(localStorage.getItem(prefix + partNum) || 'null');
    } catch {
      return null;
    }
  }

  function savePartProgress(prefix, partNum, data) {
    try { localStorage.setItem(prefix + partNum, JSON.stringify(data)); } catch {}
  }

  function playTone(type) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      if (type === 'ok') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(523.25, now);
        osc.frequency.setValueAtTime(659.25, now + 0.08);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
        osc.start(now);
        osc.stop(now + 0.25);
      } else {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.setValueAtTime(175, now + 0.09);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.start(now);
        osc.stop(now + 0.23);
      }
      setTimeout(() => ctx.close().catch(() => {}), 350);
    } catch {}
  }

  function formatTime(sec) {
    const h = String(Math.floor(sec / 3600)).padStart(2, '0');
    const m = String(Math.floor((sec % 3600) / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return `${h} : ${m} : ${s}`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatRichText(str) {
    return escapeHtml(str).replace(/X\^([A-Za-z])/g, 'X<sup>$1</sup>');
  }

  function formatPassageHtml(passage, origNum) {
    if (!passage) return '';
    const lines = String(passage).split('\n').filter((l) => l.trim().length > 0);
    const blankRe = origNum
      ? new RegExp('((?:_+\\s*)?\\(' + String(origNum) + '\\)(?:\\s*_+)?)', 'g')
      : null;

    const renderLine = (raw) => {
      let safe = escapeHtml(raw);
      safe = safe.replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/g, '<u class="q-underline">$1</u>');
      if (blankRe) {
        safe = safe.replace(blankRe, '<mark class="blank-focus">$1</mark>');
      }
      return safe;
    };

    const parts = lines.map((line, idx) => {
      const rendered = renderLine(line);
      if (idx === 0 && lines.length > 1 && line.length < 90 && !/[.?!]$/.test(line.trim())) {
        return `<div class="passage-title">${rendered}</div>`;
      }
      return `<p class="passage-para">${rendered}</p>`;
    });

    return `<div class="passage-box">${parts.join('')}</div>`;
  }

  function normalizeShortAnswer(val) {
    return String(val || '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '')
      .replace(/\./g, ',')
      .replace(/%$/, '');
  }

  function splitPassage(prompt) {
    // Format historical reading passages nicely for Đúng/Sai questions
    const m = prompt.match(/^(Đọc đoạn tư liệu sau[^:]*:)\s*([\s\S]+)$/i);
    if (!m) return { intro: null, body: prompt, source: null };
    const intro = m[1];
    let body = m[2].trim();
    let source = null;
    const srcMatch = body.match(/(\([^()]{12,}\)\.?)\s*$/);
    if (srcMatch) {
      source = srcMatch[1];
      body = body.slice(0, srcMatch.index).trim();
    }
    return { intro, body, source };
  }

  // Expose helper for Hub page
  window.QuizHub = {
    getSubjects,
    getSummary(subjectKey, partNum) {
      const subjects = getSubjects();
      const subject = subjects[subjectKey];
      const part = subject.parts[String(partNum)];
      const prog = loadPartProgress(subject.storagePrefix, partNum);
      const total = part.questions.length;
      const solvedIds = prog && prog.solved ? Object.keys(prog.solved) : [];
      return {
        total,
        done: solvedIds.length,
        elapsed: prog ? prog.elapsed || 0 : 0,
        firstTryCount: prog && prog.firstTry ? Object.keys(prog.firstTry).length : 0
      };
    },
    getSubjectUniqueDone(subjectKey) {
      const subject = getSubjects()[subjectKey];
      const uniqueSolved = new Set();
      Object.keys(subject.parts).forEach((p) => {
        const prog = loadPartProgress(subject.storagePrefix, p);
        if (prog && prog.solved) {
          Object.keys(prog.solved).forEach((id) => uniqueSolved.add(id));
        }
      });
      return uniqueSolved.size;
    },
    resetPart(subjectKey, partNum) {
      const subject = getSubjects()[subjectKey];
      localStorage.removeItem(subject.storagePrefix + partNum);
    },
    resetSubject(subjectKey) {
      const subject = getSubjects()[subjectKey];
      Object.keys(subject.parts).forEach((p) => localStorage.removeItem(subject.storagePrefix + p));
    },
    resetAll() {
      const subjects = getSubjects();
      Object.keys(subjects).forEach((k) => {
        const sub = subjects[k];
        Object.keys(sub.parts).forEach((p) => localStorage.removeItem(sub.storagePrefix + p));
      });
    }
  };

  window.initQuizPage = function initQuizPage(partNum, subjectKey) {
    const subject = getSubjects()[subjectKey || 'su'];
    if (!subject) return;
    const part = subject.parts[String(partNum)];
    if (!part) return;

    const settings = loadSettings();
    const lockNoShuffle = !!subject.noShuffle;
    const keepQuestionOrder = subject.key === 'eng' || !!subject.keepQuestionOrder;
    document.documentElement.style.setProperty('--q-font-size', settings.fontSize + 'px');

    let activeList = [];
    let attemptPlan = null;
    let attemptCount = 1;
    let reviewMistakesOnly = false;
    let retryRound = 0;
    let retryBaseQuestions = null;
    let currentIdx = 0;
    let elapsed = 0;
    let solved = {};      // id -> true
    let firstTry = {};    // id -> true (answered right on first attempt)
    let wrongCounts = {}; // id -> number of wrong attempts
    let wrongHistory = {}; // id -> array of wrong answers/keys recorded in this attempt
    let showBanner = false;
    let autoTimer = null;

    // Ephemeral state for the question currently on screen
    let wrongMcqKeys = new Set();
    let selectedMcqKey = null;
    let mcqSolvedNow = false;
    let hintShown = false;

    let tfSelections = {}; // {a: true/false/null, ...}
    let tfCheckedWrongKeys = new Set();
    let tfCheckedRightKeys = new Set();
    let tfSolvedNow = false;

    let shortInput = '';
    let shortCheckedWrong = false;
    let shortSolvedNow = false;

    const saved = loadPartProgress(subject.storagePrefix, partNum);
    let planWasReset = false;
    if (saved) {
      solved = saved.solved || {};
      firstTry = saved.firstTry || {};
      wrongCounts = saved.wrongCounts || {};
      wrongHistory = saved.wrongHistory || {};
      elapsed = saved.elapsed || 0;
      attemptCount = saved.attemptCount || 1;
      if (saved.attemptPlan && Array.isArray(saved.attemptPlan.orderIds)) {
        attemptPlan = saved.attemptPlan;
      }
      if (typeof saved.currentIdx === 'number' && saved.currentIdx < part.questions.length) {
        currentIdx = saved.currentIdx;
      }
    }

    // Ngân hàng câu hỏi được cập nhật (subject.dataRevision tăng): bỏ kế hoạch tráo câu cũ
    // để tạo kế hoạch mới cho đủ câu mới, nhưng vẫn giữ tiến độ solved/firstTry… theo id.
    if (saved && subject.dataRevision !== undefined && saved.dataRevision !== subject.dataRevision) {
      attemptPlan = null;
      currentIdx = 0;
      planWasReset = true;
    }

    if (!attemptPlan || !attemptPlan.itemOrders) {
      attemptPlan = createAttemptPlan(part.questions);
    }
    if (planWasReset && !reviewMistakesOnly) persist();
    activeList = buildQuestionsFromPlan(
      part.questions,
      attemptPlan,
      !lockNoShuffle && !keepQuestionOrder && settings.shuffle,
      !lockNoShuffle && settings.shuffle
    );

    // DOM refs
    const els = {
      partTitle: document.getElementById('part-title'),
      timer: document.getElementById('timer-text'),
      mastery: document.getElementById('mastery-text'),
      banner: document.getElementById('shortcut-banner'),
      shortcutList: document.getElementById('shortcut-list'),
      bannerClose: document.getElementById('banner-close'),
      cardHost: document.getElementById('card-host'),
      dots: document.getElementById('dots-strip'),
      qCounterBtn: document.getElementById('q-counter-btn'),
      qCounterText: document.getElementById('q-counter-text'),
      resetBtn: document.getElementById('reset-btn'),
      actionBtn: document.getElementById('primary-action-btn'),
      prevBtn: document.getElementById('prev-btn'),
      modal: document.getElementById('q-modal'),
      modalClose: document.getElementById('modal-close'),
      qNavGrid: document.getElementById('q-nav-grid'),
      fontDec: document.getElementById('font-dec'),
      fontInc: document.getElementById('font-inc'),
      soundToggle: document.getElementById('sound-toggle'),
      autoToggle: document.getElementById('auto-toggle'),
      shuffleToggle: document.getElementById('shuffle-toggle'),
      fullscreenBtn: document.getElementById('fullscreen-btn')
    };

    els.partTitle.textContent = `${part.navLabel || `Phần ${partNum}/${subject.totalParts}`} · ${subject.shortLabel}`;

    function persist() {
      if (!reviewMistakesOnly) {
        savePartProgress(subject.storagePrefix, partNum, {
          solved,
          firstTry,
          wrongCounts,
          wrongHistory,
          elapsed,
          currentIdx,
          attemptCount,
          attemptPlan,
          dataRevision: subject.dataRevision
        });
      }
    }

    function applyShuffle(resetIdx, forceNewPlan) {
      const baseQuestions = (reviewMistakesOnly && Array.isArray(retryBaseQuestions)) ? retryBaseQuestions : part.questions;
      const useShufQ = !lockNoShuffle && !keepQuestionOrder && settings.shuffle;
      const useShufOpts = !lockNoShuffle && settings.shuffle;
      if (useShufOpts && (forceNewPlan || !attemptPlan)) {
        attemptPlan = createAttemptPlan(baseQuestions);
      }
      const built = buildQuestionsFromPlan(baseQuestions, attemptPlan, useShufQ, useShufOpts);
      if (useShufQ) {
        const unsolved = built.filter((q) => !solved[q.id]);
        const done = built.filter((q) => solved[q.id]);
        activeList = [...unsolved, ...done];
      } else {
        activeList = built;
      }
      if (resetIdx) currentIdx = 0;
    }

    function startMistakeRetryRound(targetQuestions) {
      const mistakeIds = new Set((targetQuestions || []).map((q) => q.id));
      const rawMistakes = part.questions.filter((q) => mistakeIds.has(q.id));
      if (!rawMistakes.length) return;

      retryRound += 1;
      reviewMistakesOnly = true;
      retryBaseQuestions = rawMistakes;
      rawMistakes.forEach((q) => {
        delete solved[q.id];
        delete firstTry[q.id];
        delete wrongCounts[q.id];
        delete wrongHistory[q.id];
      });
      attemptPlan = createAttemptPlan(rawMistakes);
      applyShuffle(true, false);
      resetEphemeral();
      els.modal.classList.remove('open');
      render();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function resetEphemeral() {
      if (autoTimer) {
        clearTimeout(autoTimer);
        autoTimer = null;
      }
      wrongMcqKeys = new Set();
      selectedMcqKey = null;
      mcqSolvedNow = false;
      hintShown = false;
      tfSelections = { a: null, b: null, c: null, d: null };
      tfCheckedWrongKeys = new Set();
      tfCheckedRightKeys = new Set();
      tfSolvedNow = false;
      shortInput = '';
      shortCheckedWrong = false;
      shortSolvedNow = false;
    }

    function syncTopControls() {
      els.soundToggle.classList.toggle('active', settings.sound);
      els.soundToggle.textContent = settings.sound ? '🔊 Âm thanh' : '🔇 Tắt tiếng';
      els.autoToggle.classList.toggle('active', settings.autoNext);
      els.autoToggle.title = 'Tự động sang câu tiếp theo khi trả lời đúng';
      els.autoToggle.textContent = settings.autoNext ? '⚡ Tự qua câu: Bật' : '⚡ Tự qua câu: Tắt';
      if (lockNoShuffle) {
        els.shuffleToggle.classList.remove('active');
        els.shuffleToggle.disabled = true;
        els.shuffleToggle.textContent = '🔀 Thứ tự gốc';
        els.shuffleToggle.title = 'Giữ nguyên thứ tự câu và đáp án gốc';
      } else if (keepQuestionOrder) {
        els.shuffleToggle.disabled = false;
        els.shuffleToggle.classList.toggle('active', settings.shuffle);
        els.shuffleToggle.textContent = settings.shuffle ? '🔀 Đảo A B C D: Bật' : '🔀 Đáp án gốc';
        els.shuffleToggle.title = 'Giữ nguyên thứ tự câu hỏi trong đề, chỉ đảo vị trí đáp án A, B, C, D';
      } else {
        els.shuffleToggle.disabled = false;
        els.shuffleToggle.classList.toggle('active', settings.shuffle);
        els.shuffleToggle.textContent = settings.shuffle ? '🔀 Tráo câu: Bật' : '🔀 Thứ tự gốc';
      }
    }

    function updateMastery() {
      const doneCount = activeList.filter((q) => solved[q.id]).length;
      els.mastery.textContent = `Đã đúng: ${doneCount}/${activeList.length}`;
      els.timer.textContent = formatTime(elapsed);
      if (reviewMistakesOnly) {
        els.partTitle.textContent = `🔁 Ôn câu sai (Vòng ${retryRound}) · ${subject.shortLabel}`;
      } else {
        els.partTitle.textContent = `${part.navLabel || `Phần ${partNum}/${subject.totalParts}`} · ${subject.shortLabel}`;
      }
    }

    function getCurrentQuestion() {
      return activeList[currentIdx] || null;
    }

    function findNextUnsolvedIndex(fromIdx) {
      for (let i = fromIdx + 1; i < activeList.length; i++) {
        if (!solved[activeList[i].id]) return i;
      }
      for (let i = 0; i < fromIdx; i++) {
        if (!solved[activeList[i].id]) return i;
      }
      return -1;
    }

    function isNearPageBottom() {
      const doc = document.documentElement;
      const scrollTop = window.scrollY || window.pageYOffset || doc.scrollTop || 0;
      const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
      return maxScroll > 10 && (maxScroll - scrollTop) <= 140;
    }

    function renderWithBottomAnchor(wasAtBottom) {
      render();
      if (!wasAtBottom) return;
      requestAnimationFrame(() => {
        const doc = document.documentElement;
        const nextMaxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
        if (nextMaxScroll > 0) {
          window.scrollTo({ top: nextMaxScroll, behavior: 'auto' });
        }
      });
    }

    function advanceAfterCorrect() {
      const wasAtBottom = isNearPageBottom();
      if (currentIdx + 1 < activeList.length) {
        currentIdx += 1;
        resetEphemeral();
        persist();
        renderWithBottomAnchor(wasAtBottom);
        return;
      }
      const nextUnsolved = findNextUnsolvedIndex(currentIdx);
      if (nextUnsolved !== -1) {
        currentIdx = nextUnsolved;
        resetEphemeral();
        persist();
        renderWithBottomAnchor(wasAtBottom);
        return;
      }
      // All done!
      currentIdx = activeList.length;
      resetEphemeral();
      persist();
      render();
    }

    function markSolved(q) {
      if (!solved[q.id]) {
        solved[q.id] = true;
        if (!wrongCounts[q.id]) {
          firstTry[q.id] = true;
        }
      }
      persist();
      updateMastery();
    }

    function handleMcqChoice(key) {
      const q = getCurrentQuestion();
      if (!q || q.type !== 'mcq' || mcqSolvedNow) return;

      if (!settings.instantMcq) {
        selectedMcqKey = key;
        renderQuestionCard();
        updateBottomBar();
        return;
      }

      evaluateMcq(key);
    }

    function evaluateMcq(key) {
      const q = getCurrentQuestion();
      if (!q || !key || mcqSolvedNow) return;
      selectedMcqKey = key;

      if (key === q.correct) {
        mcqSolvedNow = true;
        if (settings.sound) playTone('ok');
        markSolved(q);
        renderQuestionCard();
        updateBottomBar();
        if (settings.autoNext) {
          autoTimer = setTimeout(() => {
            advanceAfterCorrect();
          }, 620);
        }
      } else {
        wrongMcqKeys.add(key);
        selectedMcqKey = null;
        wrongCounts[q.id] = (wrongCounts[q.id] || 0) + 1;
        const prevWrong = Array.isArray(wrongHistory[q.id]) ? wrongHistory[q.id] : [];
        if (!prevWrong.includes(key)) wrongHistory[q.id] = [...prevWrong, key];
        if (settings.sound) playTone('err');
        persist();
        renderQuestionCard();
        updateBottomBar();
      }
    }

    function evaluateShort() {
      const q = getCurrentQuestion();
      if (!q || q.type !== 'short_answer' || shortSolvedNow) return;
      const userNorm = normalizeShortAnswer(shortInput);
      if (!userNorm) return;
      const expectedNorm = normalizeShortAnswer(q.correct);
      const uNum = Number(userNorm.replace(',', '.'));
      const eNum = Number(expectedNorm.replace(',', '.'));
      const numericMatch = userNorm !== '' && expectedNorm !== '' && Number.isFinite(uNum) && Number.isFinite(eNum) && Math.abs(uNum - eNum) < 1e-6;

      if (userNorm === expectedNorm || numericMatch) {
        shortSolvedNow = true;
        shortCheckedWrong = false;
        if (settings.sound) playTone('ok');
        markSolved(q);
        renderQuestionCard();
        updateBottomBar();
        if (settings.autoNext) {
          autoTimer = setTimeout(() => {
            advanceAfterCorrect();
          }, 680);
        }
      } else {
        shortCheckedWrong = true;
        wrongCounts[q.id] = (wrongCounts[q.id] || 0) + 1;
        const rawAttempt = String(shortInput || '').trim();
        const prevWrong = Array.isArray(wrongHistory[q.id]) ? wrongHistory[q.id] : [];
        if (rawAttempt && !prevWrong.includes(rawAttempt)) wrongHistory[q.id] = [...prevWrong, rawAttempt];
        if (settings.sound) playTone('err');
        persist();
        renderQuestionCard();
        updateBottomBar();
      }
    }

    function handleTfSelect(stmtKey, val) {
      const q = getCurrentQuestion();
      if (!q || q.type !== 'true_false' || tfSolvedNow) return;
      tfSelections[stmtKey] = val;
      // Clear previous wrong highlight on that row when user changes it
      tfCheckedWrongKeys.delete(stmtKey);
      tfCheckedRightKeys.delete(stmtKey);
      renderQuestionCard();
      updateBottomBar();
    }

    function evaluateTf() {
      const q = getCurrentQuestion();
      if (!q || q.type !== 'true_false' || tfSolvedNow) return;
      const allPicked = q.statements.every((s) => tfSelections[s.key] !== null);
      if (!allPicked) return;

      tfCheckedWrongKeys = new Set();
      tfCheckedRightKeys = new Set();
      let allCorrect = true;

      q.statements.forEach((s) => {
        if (tfSelections[s.key] === s.correct) {
          tfCheckedRightKeys.add(s.key);
        } else {
          tfCheckedWrongKeys.add(s.key);
          allCorrect = false;
        }
      });

      if (allCorrect) {
        tfSolvedNow = true;
        if (settings.sound) playTone('ok');
        markSolved(q);
        renderQuestionCard();
        updateBottomBar();
        if (settings.autoNext) {
          autoTimer = setTimeout(() => {
            advanceAfterCorrect();
          }, 750);
        }
      } else {
        wrongCounts[q.id] = (wrongCounts[q.id] || 0) + 1;
        const prevWrong = Array.isArray(wrongHistory[q.id]) ? wrongHistory[q.id] : [];
        const wrongKeys = Array.from(tfCheckedWrongKeys);
        wrongHistory[q.id] = Array.from(new Set([...prevWrong, ...wrongKeys]));
        if (settings.sound) playTone('err');
        persist();
        renderQuestionCard();
        updateBottomBar();
      }
    }

    function renderShortcutBanner(q) {
      if (!showBanner || !q) {
        els.banner.style.display = 'none';
        return;
      }
      els.banner.style.display = 'flex';
      if (q.type === 'mcq') {
        els.shortcutList.innerHTML = `
          <span><strong>Phím tắt:</strong></span>
          <span><span class="kbd">1</span> Chọn A</span>
          <span><span class="kbd">2</span> Chọn B</span>
          <span><span class="kbd">3</span> Chọn C</span>
          <span><span class="kbd">4</span> Chọn D</span>
          <span><span class="kbd">Enter</span> Kiểm tra / Câu tiếp theo</span>
        `;
      } else if (q.type === 'true_false') {
        els.shortcutList.innerHTML = `
          <span><strong>Câu Đúng – Sai:</strong></span>
          <span>Chọn <strong>Đúng</strong> hoặc <strong>Sai</strong> cho cả ${q.statements.length} ý</span>
          <span><span class="kbd">Enter</span> Kiểm tra / Câu tiếp theo</span>
        `;
      } else {
        els.shortcutList.innerHTML = `
          <span><strong>Trả lời ngắn:</strong></span>
          <span>Nhập đáp án vào ô trống (dùng dấu phẩy <strong>,</strong> hoặc chấm <strong>.</strong> đều được)</span>
          <span><span class="kbd">Enter</span> Kiểm tra / Câu tiếp theo</span>
        `;
      }
    }

    function renderCompletion() {
      els.banner.style.display = 'none';
      const total = activeList.length;
      const firstCount = activeList.filter((q) => firstTry[q.id]).length;
      const mistakeQs = activeList.filter((q) => (wrongCounts[q.id] || 0) > 0);
      const partLabel = part.cardTitle || `Phần ${partNum}`;
      const nextPart = partNum > 0 ? (subject.parts[String(partNum + 1)] || null) : null;
      const allExps = window.QUIZ_EXPLANATIONS || {};
      const expMap =
        allExps[subject.key] ||
        (subject.key === 'sinh' ? window.SINH_EXPLANATIONS : subject.key === 'hoa' ? window.HOA_EXPLANATIONS : subject.key === 'eng' ? window.ENG_EXPLANATIONS : {}) ||
        {};
      let reviewFilter = 'all';

      els.cardHost.innerHTML = `
        <div class="completion-card">
          <div class="completion-icon">✓</div>
          <h2 style="margin:0 0 6px;">${reviewMistakesOnly ? (mistakeQs.length > 0 ? `Xong Vòng ${retryRound} — Vẫn còn ${mistakeQs.length} câu sai!` : `Hoàn thành toàn bộ câu sai (Vòng ${retryRound})!`) : `Hoàn thành ${escapeHtml(partLabel)}!`}</h2>
          <p style="margin:0;color:var(--text-secondary);">
            ${reviewMistakesOnly
              ? (mistakeQs.length > 0
                ? `Bạn đã làm lại ${total} câu nhưng còn ${mistakeQs.length} câu bị chọn sai trong vòng này. Tiếp tục làm lại ${mistakeQs.length} câu đó cho đến khi đúng hết 100%.`
                : `Tuyệt vời! Bạn đã trả lời đúng ngay 100% toàn bộ các câu sai sau ${retryRound} vòng ôn tập.`)
              : (mistakeQs.length > 0
                ? `Bạn đã hoàn thành ${total} câu hỏi trong ${escapeHtml(part.title)} (lần thứ ${attemptCount}), còn ${mistakeQs.length} câu từng làm sai. Bạn có thể làm lại riêng các câu sai cho đến khi đúng hết!`
                : `Xuất sắc! Bạn đã hoàn thành toàn bộ ${total} câu hỏi trong ${escapeHtml(part.title)} (lần thứ ${attemptCount}) mà không sai câu nào.`)}
          </p>
          <div class="completion-stats completion-stats-4">
            <div class="stat-box">
              <div class="val" style="color:var(--success);">${total}/${total}</div>
              <div class="lbl">Câu đã hoàn thành</div>
            </div>
            <div class="stat-box">
              <div class="val" style="color:var(--primary);">${firstCount}/${total}</div>
              <div class="lbl">Đúng ngay lần đầu</div>
            </div>
            <div class="stat-box">
              <div class="val" style="color:${mistakeQs.length > 0 ? 'var(--error)' : 'var(--success)'};">${mistakeQs.length}</div>
              <div class="lbl">${reviewMistakesOnly ? 'Còn sai trong vòng này' : 'Câu từng làm sai'}</div>
            </div>
            <div class="stat-box">
              <div class="val">${formatTime(elapsed)}</div>
              <div class="lbl">Thời gian ôn luyện</div>
            </div>
          </div>
          <div class="completion-actions">
            ${mistakeQs.length > 0 ? `
              <button type="button" class="btn btn-primary" id="review-mistakes-btn">
                🔁 Làm lại ${mistakeQs.length} câu sai${retryRound > 0 ? ` (Vòng ${retryRound + 1})` : ''}
              </button>
            ` : ''}
            <button type="button" class="btn btn-soft" id="scroll-review-btn">
              📋 Xem lại đúng / sai &amp; đáp án
            </button>
            <button type="button" class="btn btn-outline" id="restart-part-btn">Làm lại cả đề</button>
            <a class="btn btn-outline" href="${subject.homeUrl}">Về trang chủ</a>
            ${nextPart ? `
              <a class="btn ${mistakeQs.length > 0 ? 'btn-outline' : 'btn-primary'}" href="${nextPart.file}">Sang ${escapeHtml(nextPart.cardTitle || `Phần ${partNum + 1}`)} (${nextPart.questions.length} câu) →</a>
            ` : ''}
          </div>
        </div>

        <section class="completion-review-wrap" id="completion-review-wrap">
          <div class="completion-review-head">
            <div>
              <h3>Chi tiết bài làm &amp; Đáp án (${total} câu)</h3>
            </div>
            <div class="guide-filter-bar" id="review-filter-bar" style="margin:0;"></div>
          </div>
          <div class="review-list" id="review-list-host"></div>
        </section>
      `;

      function formatReviewText(str) {
        return formatRichText(str).replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/g, '<u class="q-underline">$1</u>');
      }

      function renderReviewSection() {
        const filterBar = document.getElementById('review-filter-bar');
        const listHost = document.getElementById('review-list-host');
        if (!filterBar || !listHost) return;

        const filterTabs = [
          { k: 'all', label: `Tất cả (${total})` },
          { k: 'correct', label: `✓ Đúng ngay (${firstCount})` },
          { k: 'wrong', label: `✕ Từng sai (${mistakeQs.length})` }
        ];
        filterBar.innerHTML = filterTabs
          .map(
            (t) =>
              `<button type="button" class="guide-filter-btn ${reviewFilter === t.k ? 'active' : ''}" data-rev-filter="${t.k}">${t.label}</button>`
          )
          .join('');
        filterBar.querySelectorAll('[data-rev-filter]').forEach((btn) => {
          btn.addEventListener('click', () => {
            reviewFilter = btn.getAttribute('data-rev-filter');
            renderReviewSection();
          });
        });

        const visible = activeList
          .map((q, idx) => ({ q, idx }))
          .filter(({ q }) => {
            const wrongs = wrongCounts[q.id] || 0;
            if (reviewFilter === 'correct') return wrongs === 0;
            if (reviewFilter === 'wrong') return wrongs > 0;
            return true;
          });

        if (visible.length === 0) {
          listHost.innerHTML = `
            <div class="guide-card" style="text-align:center;color:var(--text-secondary);">
              ${reviewFilter === 'wrong'
                ? 'Tuyệt vời! Bạn không làm sai câu nào trong mục này.'
                : 'Chưa có câu nào đúng ngay lần đầu ở mục này.'}
            </div>
          `;
          return;
        }

        listHost.innerHTML = visible
          .map(({ q, idx }) => {
            const wCount = wrongCounts[q.id] || 0;
            const wHist = Array.isArray(wrongHistory[q.id]) ? wrongHistory[q.id] : [];
            const statusBadge =
              wCount > 0
                ? `<span class="review-status-badge is-wrong">✕ Từng sai ${wCount} lần</span>`
                : `<span class="review-status-badge is-right">✓ Đúng ngay lần đầu</span>`;

            const passageHtml = q.passage
              ? `<details class="review-passage-details"><summary>📄 Xem đoạn văn / bài đọc câu ${idx + 1}</summary>${formatPassageHtml(q.passage, q.origNum)}</details>`
              : '';
            const imgHtml = q.image
              ? `<div class="q-image-wrap"><img src="${escapeHtml(q.image)}" alt="Bảng số liệu câu hỏi" class="q-image" /></div>`
              : '';

            let ansHtml = '';
            if (q.type === 'mcq') {
              ansHtml = `
                <div class="guide-opts-list">
                  ${q.options
                    .map((o) => {
                      const isRight = o.key === q.correct;
                      const wasWrongPick = !isRight && wHist.includes(o.key);
                      let cls = 'guide-opt';
                      if (isRight) cls += ' is-correct';
                      else if (wasWrongPick) cls += ' is-picked-wrong';
                      return `
                        <div class="${cls}">
                          <span class="guide-opt-letter">${o.key}</span>
                          <span class="guide-opt-text">${formatReviewText(o.text)}</span>
                          ${isRight ? '<span class="guide-ans-tag">✓ Đáp án đúng</span>' : ''}
                          ${wasWrongPick ? '<span class="review-wrong-tag">✕ Bạn đã chọn</span>' : ''}
                        </div>
                      `;
                    })
                    .join('')}
                </div>
              `;
            } else if (q.type === 'true_false') {
              ansHtml = `
                <div class="guide-tf-list">
                  ${q.statements
                    .map((s) => {
                      const missed = wHist.includes(s.key);
                      return `
                        <div class="guide-tf-row ${missed ? 'is-missed-tf' : ''}">
                          <div class="guide-tf-text">
                            <span class="tf-key">${s.key})</span>${formatReviewText(s.text)}
                            ${missed ? '<span class="review-wrong-inline"> (từng chọn nhầm)</span>' : ''}
                          </div>
                          <span class="guide-tf-badge ${s.correct ? 'is-true' : 'is-false'}">${s.correct ? 'Đúng' : 'Sai'}</span>
                        </div>
                      `;
                    })
                    .join('')}
                </div>
              `;
            } else {
              const wrongInputsHtml =
                wHist.length > 0
                  ? `<div class="review-short-wrong">✕ Bạn từng nhập: <strong>${wHist.map(escapeHtml).join(', ')}</strong></div>`
                  : '';
              ansHtml = `
                ${wrongInputsHtml}
                <div class="guide-short-ans">
                  <span class="guide-short-label">✓ Đáp án đúng:</span>
                  <strong class="guide-short-val">${escapeHtml(q.correct)}</strong>
                  ${q.note ? `<span class="guide-short-note">(${escapeHtml(q.note)})</span>` : ''}
                </div>
              `;
            }

            const expTxt = adjustExplanationForShuffle(expMap[q.id] || '', q);
            const expHtml = expTxt
              ? `<div class="guide-explain"><strong>Giải thích:</strong> ${formatReviewText(expTxt)}</div>`
              : '';

            return `
              <article class="guide-card ${wCount > 0 ? 'review-card-wrong' : 'review-card-right'}">
                <div class="guide-card-head">
                  <span class="guide-q-num">Câu ${idx + 1} / ${total}</span>
                  <div class="question-badges">
                    ${statusBadge}
                    <span class="q-meta-chip">Đề gốc: Câu ${q.origNum}</span>
                  </div>
                </div>
                ${passageHtml}
                <div class="q-prompt">${formatReviewText(q.prompt)}</div>
                ${imgHtml}
                ${ansHtml}
                ${expHtml}
              </article>
            `;
          })
          .join('');
      }

      renderReviewSection();

      const scrollBtn = document.getElementById('scroll-review-btn');
      if (scrollBtn) {
        scrollBtn.addEventListener('click', () => {
          const wrap = document.getElementById('completion-review-wrap');
          if (wrap) wrap.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }

      const revBtn = document.getElementById('review-mistakes-btn');
      if (revBtn) {
        revBtn.addEventListener('click', () => {
          startMistakeRetryRound(mistakeQs);
        });
      }
      document.getElementById('restart-part-btn').addEventListener('click', restartAll);
    }

    function renderQuestionCard() {
      const q = getCurrentQuestion();
      if (!q) {
        renderCompletion();
        return;
      }

      const prevWrongCount = wrongCounts[q.id] || 0;
      const isAlreadyDone = !!solved[q.id];

      const imageHtml = q.image
        ? `<div class="q-image-wrap"><img src="${escapeHtml(q.image)}" alt="Bảng số liệu câu hỏi" class="q-image" /></div>`
        : '';
      const readingPassageHtml = q.passage ? formatPassageHtml(q.passage, q.origNum) : '';

      const inlineActionHtml = `
        <div class="card-check-wrap">
          <button type="button" id="inline-action-btn" class="btn btn-primary btn-inline-check">Kiểm tra</button>
        </div>
      `;

      let bodyHtml = '';
      if (q.type === 'mcq') {
        const optsHtml = q.options
          .map((opt) => {
            const isRight = mcqSolvedNow && opt.key === q.correct;
            const isWrong = wrongMcqKeys.has(opt.key);
            const isSel = !settings.instantMcq && selectedMcqKey === opt.key && !isRight && !isWrong;
            const isHint = hintShown && opt.key === q.correct && !mcqSolvedNow;
            let cls = 'option-btn';
            if (isRight) cls += ' correct';
            else if (isWrong) cls += ' wrong';
            else if (isSel) cls += ' selected';
            if (isHint) cls += ' hinted';

            let statusTxt = '';
            if (isRight) statusTxt = '<span class="option-status">✓ Chính xác</span>';
            else if (isWrong) statusTxt = '<span class="option-status">✕ Sai</span>';
            else if (isHint) statusTxt = '<span class="option-status" style="color:var(--warn);">Gợi ý</span>';

            return `
              <button type="button" class="${cls}" data-opt="${opt.key}" ${mcqSolvedNow || isWrong ? 'disabled' : ''}>
                <span class="option-letter">${opt.key}</span>
                <span class="option-text">${formatRichText(opt.text)}</span>
                ${statusTxt}
              </button>
            `;
          })
          .join('');

        let feedbackHtml = '';
        if (mcqSolvedNow) {
          feedbackHtml = `
            <div class="feedback-banner success">
              <span>✓ Chính xác! Đáp án đúng là <strong>${q.correct}</strong>.${q.note ? ` (${escapeHtml(q.note)})` : ''}${settings.autoNext ? ' Đang chuyển câu tiếp theo...' : ''}</span>
            </div>
          `;
        } else if (wrongMcqKeys.size > 0 && !selectedMcqKey) {
          feedbackHtml = `
            <div class="feedback-banner error">
              <span>✕ Chưa đúng! Chọn đáp án khác rồi bấm <strong>Kiểm tra</strong>.</span>
              ${!hintShown ? '<button type="button" class="hint-btn" id="show-hint-btn">Xem gợi ý</button>' : '<span style="color:var(--warn);font-size:13px;">Đã gợi ý đáp án đúng</span>'}
            </div>
          `;
        }

        bodyHtml = `
          ${readingPassageHtml}
          <div class="q-prompt">${formatRichText(q.prompt)}</div>
          ${imageHtml}
          <div class="instruction-divider" aria-hidden="true"></div>
          <div class="options-list">${optsHtml}</div>
          ${inlineActionHtml}
          ${feedbackHtml}
        `;
      } else if (q.type === 'true_false') {
        const parsed = splitPassage(q.prompt || '');
        const promptHtml = !q.prompt
          ? `<div class="q-prompt" style="color:var(--text-secondary);font-weight:600;">Xác định tính Đúng hoặc Sai của các nhận định sau:</div>`
          : parsed.intro
            ? `
              <div class="passage-intro">${formatRichText(parsed.intro)}</div>
              <div class="passage-box">
                <div>${formatRichText(parsed.body)}</div>
                ${parsed.source ? `<div class="passage-source">${formatRichText(parsed.source)}</div>` : ''}
              </div>
            `
            : `<div class="q-prompt">${formatRichText(q.prompt)}</div>`;

        const stmtsHtml = q.statements
          .map((s) => {
            const pick = tfSelections[s.key];
            const isRight = tfCheckedRightKeys.has(s.key) || tfSolvedNow;
            const isWrong = tfCheckedWrongKeys.has(s.key);
            let rowCls = 'tf-row';
            if (isRight) rowCls += ' tf-correct';
            else if (isWrong) rowCls += ' tf-wrong';

            const hintTrue = hintShown && s.correct === true && !tfSolvedNow;
            const hintFalse = hintShown && s.correct === false && !tfSolvedNow;

            let trueCls = 'tf-toggle';
            if (isRight && s.correct === true) trueCls += ' checked-right';
            else if (isWrong && pick === true) trueCls += ' checked-wrong';
            else if (pick === true) trueCls += ' active-true';
            if (hintTrue) trueCls += ' hinted';

            let falseCls = 'tf-toggle';
            if (isRight && s.correct === false) falseCls += ' checked-right';
            else if (isWrong && pick === false) falseCls += ' checked-wrong';
            else if (pick === false) falseCls += ' active-false';
            if (hintFalse) falseCls += ' hinted';

            return `
              <div class="${rowCls}">
                <div class="tf-row-text">
                  <span class="tf-key">${s.key})</span>${formatRichText(s.text)}
                </div>
                <div class="tf-controls">
                  <button type="button" class="${trueCls}" data-tf-key="${s.key}" data-tf-val="true" ${tfSolvedNow ? 'disabled' : ''}>Đúng</button>
                  <button type="button" class="${falseCls}" data-tf-key="${s.key}" data-tf-val="false" ${tfSolvedNow ? 'disabled' : ''}>Sai</button>
                </div>
              </div>
            `;
          })
          .join('');

        let feedbackHtml = '';
        if (tfSolvedNow) {
          feedbackHtml = `
            <div class="feedback-banner success">
              <span>✓ Chính xác cả ${q.statements.length} ý!${q.note ? ` (${escapeHtml(q.note)})` : ''}${settings.autoNext ? ' Đang chuyển câu tiếp theo...' : ''}</span>
            </div>
          `;
        } else if (tfCheckedWrongKeys.size > 0) {
          feedbackHtml = `
            <div class="feedback-banner error">
              <span>✕ Còn ${tfCheckedWrongKeys.size} ý chưa đúng. Sửa lại rồi bấm <strong>Kiểm tra</strong>!</span>
              ${!hintShown ? '<button type="button" class="hint-btn" id="show-hint-btn">Xem gợi ý</button>' : '<span style="color:var(--warn);font-size:13px;">Đã gợi ý đáp án đúng</span>'}
            </div>
          `;
        }

        bodyHtml = `
          ${promptHtml}
          ${imageHtml}
          <div class="instruction-divider" aria-hidden="true"></div>
          <div class="tf-list">${stmtsHtml}</div>
          ${inlineActionHtml}
          ${feedbackHtml}
        `;
      } else {
        let inputCls = 'short-input';
        if (shortSolvedNow) inputCls += ' correct';
        else if (shortCheckedWrong) inputCls += ' wrong';

        let feedbackHtml = '';
        if (shortSolvedNow) {
          feedbackHtml = `
            <div class="feedback-banner success">
              <span>✓ Chính xác! Đáp án đúng là <strong>${escapeHtml(q.correct)}</strong>.${q.note ? ` (${escapeHtml(q.note)})` : ''}${settings.autoNext ? ' Đang chuyển câu tiếp theo...' : ''}</span>
            </div>
          `;
        } else if (shortCheckedWrong) {
          feedbackHtml = `
            <div class="feedback-banner error">
              <span>✕ Chưa đúng! Sửa lại rồi bấm <strong>Kiểm tra</strong>.</span>
              ${!hintShown ? '<button type="button" class="hint-btn" id="show-hint-btn">Xem gợi ý</button>' : `<span style="color:var(--warn);font-size:13px;">Gợi ý: <strong>${escapeHtml(q.correct)}</strong>${q.note ? ` (${escapeHtml(q.note)})` : ''}</span>`}
            </div>
          `;
        }

        bodyHtml = `
          <div class="q-prompt">${formatRichText(q.prompt)}</div>
          ${imageHtml}
          <div class="instruction-divider" aria-hidden="true"></div>
          <div class="short-answer-box">
            <label for="short-answer-input" class="short-label">Đáp án:</label>
            <input id="short-answer-input" type="text" inputmode="decimal" autocomplete="off" class="${inputCls}" placeholder="Nhập đáp án..." value="${escapeHtml(shortInput)}" ${shortSolvedNow ? 'disabled' : ''} />
          </div>
          ${inlineActionHtml}
          ${feedbackHtml}
        `;
      }

      els.cardHost.innerHTML = `
        <div class="question-card">
          <div class="section-header-row">
            <span class="section-name">${escapeHtml(q.section)}</span>
            <div class="question-badges">
              <span class="q-meta-chip">Đề gốc: Câu ${q.origNum}</span>
              ${retryRound > 0 ? `<span class="q-meta-chip retry">🔁 Vòng ${retryRound} · Ôn câu sai</span>` : ''}
              ${isAlreadyDone ? '<span class="q-meta-chip" style="color:var(--success);border-color:#bbf7d0;background:var(--success-bg);">✓ Đã thuộc</span>' : ''}
              ${prevWrongCount > 0 ? `<span class="q-meta-chip retry">Sai ${prevWrongCount} lần</span>` : ''}
            </div>
          </div>
          <div class="q-number-line">
            <span class="q-number-title">Câu ${currentIdx + 1} / ${activeList.length}</span>
          </div>
          ${bodyHtml}
        </div>
      `;

      // Attach listeners
      els.cardHost.querySelectorAll('[data-opt]').forEach((btn) => {
        btn.addEventListener('click', () => handleMcqChoice(btn.getAttribute('data-opt')));
      });

      els.cardHost.querySelectorAll('[data-tf-key]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const k = btn.getAttribute('data-tf-key');
          const v = btn.getAttribute('data-tf-val') === 'true';
          handleTfSelect(k, v);
        });
      });

      const shortEl = document.getElementById('short-answer-input');
      if (shortEl) {
        shortEl.addEventListener('input', () => {
          shortInput = shortEl.value;
          if (shortCheckedWrong) {
            shortCheckedWrong = false;
            shortEl.classList.remove('wrong');
          }
          updateBottomBar();
        });
      }

      const hintBtn = document.getElementById('show-hint-btn');
      if (hintBtn) {
        hintBtn.addEventListener('click', () => {
          hintShown = true;
          render();
        });
      }

      const inlineBtn = document.getElementById('inline-action-btn');
      if (inlineBtn) {
        inlineBtn.addEventListener('click', () => els.actionBtn.click());
      }
    }

    function syncInlineActionBtn() {
      const inlineBtn = document.getElementById('inline-action-btn');
      if (!inlineBtn) return;
      inlineBtn.className = `${els.actionBtn.className} btn-inline-check`;
      inlineBtn.disabled = els.actionBtn.disabled;
      inlineBtn.textContent = els.actionBtn.textContent;
      inlineBtn.style.display = els.actionBtn.style.display;
    }

    function updateBottomBar() {
      const q = getCurrentQuestion();
      if (!q) {
        els.qCounterText.textContent = `Hoàn thành ${activeList.length}/${activeList.length}`;
        els.dots.innerHTML = '';
        els.actionBtn.style.display = 'none';
        els.prevBtn.style.display = 'none';
        return;
      }

      els.actionBtn.style.display = 'inline-flex';
      els.prevBtn.style.display = 'inline-flex';
      els.prevBtn.disabled = currentIdx === 0;
      els.qCounterText.textContent = `Câu ${currentIdx + 1}/${activeList.length}`;

      els.dots.innerHTML = activeList
        .map((item, idx) => {
          let cls = 'dot';
          if (idx === currentIdx) cls += ' current';
          else if (solved[item.id]) cls += ' done';
          else if ((wrongCounts[item.id] || 0) > 0) cls += ' had-wrong';
          return `<button type="button" class="${cls}" data-jump="${idx}" title="Câu ${idx + 1}"></button>`;
        })
        .join('');

      els.dots.querySelectorAll('[data-jump]').forEach((d) => {
        d.addEventListener('click', () => jumpTo(Number(d.getAttribute('data-jump'))));
      });

      if (q.type === 'mcq') {
        if (mcqSolvedNow) {
          els.actionBtn.className = 'btn btn-success';
          els.actionBtn.disabled = false;
          els.actionBtn.textContent = currentIdx + 1 < activeList.length ? 'Câu tiếp theo →' : 'Hoàn thành ✓';
        } else if (!settings.instantMcq) {
          if (selectedMcqKey) {
            els.actionBtn.className = 'btn btn-primary';
            els.actionBtn.disabled = false;
            els.actionBtn.textContent = 'Kiểm tra';
          } else if (solved[q.id]) {
            els.actionBtn.className = 'btn btn-outline';
            els.actionBtn.disabled = false;
            els.actionBtn.textContent = 'Câu tiếp theo →';
          } else {
            els.actionBtn.className = 'btn btn-primary';
            els.actionBtn.disabled = true;
            els.actionBtn.textContent = 'Kiểm tra';
          }
        } else if (solved[q.id]) {
          els.actionBtn.className = 'btn btn-outline';
          els.actionBtn.disabled = false;
          els.actionBtn.textContent = 'Câu tiếp theo →';
        } else {
          els.actionBtn.className = 'btn btn-primary';
          els.actionBtn.disabled = true;
          els.actionBtn.textContent = 'Chọn đáp án đúng để qua câu';
        }
      } else if (q.type === 'true_false') {
        if (tfSolvedNow) {
          els.actionBtn.className = 'btn btn-success';
          els.actionBtn.disabled = false;
          els.actionBtn.textContent = currentIdx + 1 < activeList.length ? 'Câu tiếp theo →' : 'Hoàn thành ✓';
        } else {
          const allPicked = q.statements.every((s) => tfSelections[s.key] !== null);
          els.actionBtn.className = 'btn btn-primary';
          els.actionBtn.disabled = !allPicked;
          els.actionBtn.textContent = 'Kiểm tra';
        }
      } else {
        if (shortSolvedNow) {
          els.actionBtn.className = 'btn btn-success';
          els.actionBtn.disabled = false;
          els.actionBtn.textContent = currentIdx + 1 < activeList.length ? 'Câu tiếp theo →' : 'Hoàn thành ✓';
        } else if (shortInput.trim().length > 0) {
          els.actionBtn.className = 'btn btn-primary';
          els.actionBtn.disabled = false;
          els.actionBtn.textContent = 'Kiểm tra';
        } else if (solved[q.id]) {
          els.actionBtn.className = 'btn btn-outline';
          els.actionBtn.disabled = false;
          els.actionBtn.textContent = 'Câu tiếp theo →';
        } else {
          els.actionBtn.className = 'btn btn-primary';
          els.actionBtn.disabled = true;
          els.actionBtn.textContent = 'Kiểm tra';
        }
      }
      syncInlineActionBtn();
    }

    function jumpTo(idx) {
      if (idx < 0 || idx >= activeList.length) return;
      const wasAtBottom = isNearPageBottom();
      currentIdx = idx;
      resetEphemeral();
      persist();
      renderWithBottomAnchor(wasAtBottom);
      els.modal.classList.remove('open');
    }

    function openQuestionModal() {
      let retryBar = document.getElementById('modal-retry-bar');
      if (!retryBar && els.qNavGrid && els.qNavGrid.parentNode) {
        retryBar = document.createElement('div');
        retryBar.id = 'modal-retry-bar';
        retryBar.className = 'modal-retry-bar';
        els.qNavGrid.parentNode.insertBefore(retryBar, els.qNavGrid);
      }
      const currentMistakes = activeList.filter((q) => (wrongCounts[q.id] || 0) > 0);
      if (retryBar) {
        if (currentMistakes.length > 0) {
          retryBar.style.display = 'flex';
          retryBar.innerHTML = `
            <span class="modal-retry-info">Đang có <strong>${currentMistakes.length}</strong> câu bị sai${retryRound > 0 ? ` trong Vòng ${retryRound}` : ''}.</span>
            <button type="button" class="btn btn-soft btn-sm" id="modal-retry-wrong-btn">🔁 Làm lại ${currentMistakes.length} câu sai ngay</button>
          `;
          const btn = document.getElementById('modal-retry-wrong-btn');
          if (btn) {
            btn.addEventListener('click', () => startMistakeRetryRound(currentMistakes));
          }
        } else {
          retryBar.style.display = 'none';
          retryBar.innerHTML = '';
        }
      }

      els.qNavGrid.innerHTML = activeList
        .map((item, idx) => {
          let cls = 'q-nav-btn';
          if (idx === currentIdx) cls += ' current';
          else if (solved[item.id]) cls += ' done';
          else if ((wrongCounts[item.id] || 0) > 0) cls += ' had-wrong';
          return `
            <button type="button" class="${cls}" data-modal-jump="${idx}">
              ${idx + 1}
              ${item.type === 'true_false' ? '<span class="tf-mini">Đ/S</span>' : item.type === 'short_answer' ? '<span class="tf-mini">TLN</span>' : ''}
            </button>
          `;
        })
        .join('');
      els.qNavGrid.querySelectorAll('[data-modal-jump]').forEach((b) => {
        b.addEventListener('click', () => jumpTo(Number(b.getAttribute('data-modal-jump'))));
      });
      els.modal.classList.add('open');
    }

    function restartAll() {
      reviewMistakesOnly = false;
      retryRound = 0;
      retryBaseQuestions = null;
      attemptPlan = null;
      solved = {};
      firstTry = {};
      wrongCounts = {};
      wrongHistory = {};
      elapsed = 0;
      currentIdx = 0;
      attemptCount += 1;
      applyShuffle(true, true);
      resetEphemeral();
      persist();
      render();
    }

    function render() {
      updateMastery();
      syncTopControls();
      renderShortcutBanner(getCurrentQuestion());
      renderQuestionCard();
      updateBottomBar();
    }

    // Event bindings
    els.bannerClose.addEventListener('click', () => {
      showBanner = false;
      renderShortcutBanner(getCurrentQuestion());
    });

    els.prevBtn.addEventListener('click', () => {
      if (currentIdx > 0) jumpTo(currentIdx - 1);
    });

    els.actionBtn.addEventListener('click', () => {
      const q = getCurrentQuestion();
      if (!q) return;
      if (q.type === 'mcq') {
        if (mcqSolvedNow || (solved[q.id] && !selectedMcqKey)) {
          advanceAfterCorrect();
        } else if (!settings.instantMcq && selectedMcqKey) {
          evaluateMcq(selectedMcqKey);
        }
      } else if (q.type === 'true_false') {
        if (tfSolvedNow) {
          advanceAfterCorrect();
        } else {
          evaluateTf();
        }
      } else {
        if (shortSolvedNow || (solved[q.id] && !shortInput.trim())) {
          advanceAfterCorrect();
        } else {
          evaluateShort();
        }
      }
    });

    els.resetBtn.addEventListener('click', () => {
      const msg = retryRound > 0
        ? 'Bạn muốn thoát chế độ ôn câu sai và làm lại toàn bộ đề từ đầu?'
        : 'Bạn muốn làm lại từ đầu phần này?';
      if (confirm(msg)) {
        restartAll();
      }
    });

    els.qCounterBtn.addEventListener('click', openQuestionModal);
    els.modalClose.addEventListener('click', () => els.modal.classList.remove('open'));
    els.modal.addEventListener('click', (e) => {
      if (e.target === els.modal) els.modal.classList.remove('open');
    });

    els.fontDec.addEventListener('click', () => {
      settings.fontSize = Math.max(13, settings.fontSize - 1);
      document.documentElement.style.setProperty('--q-font-size', settings.fontSize + 'px');
      saveSettings(settings);
    });
    els.fontInc.addEventListener('click', () => {
      settings.fontSize = Math.min(22, settings.fontSize + 1);
      document.documentElement.style.setProperty('--q-font-size', settings.fontSize + 'px');
      saveSettings(settings);
    });

    els.soundToggle.addEventListener('click', () => {
      settings.sound = !settings.sound;
      saveSettings(settings);
      syncTopControls();
    });

    els.autoToggle.addEventListener('click', () => {
      settings.autoNext = !settings.autoNext;
      saveSettings(settings);
      syncTopControls();
    });

    els.shuffleToggle.addEventListener('click', () => {
      if (lockNoShuffle) return;
      settings.shuffle = !settings.shuffle;
      saveSettings(settings);
      applyShuffle(!keepQuestionOrder, settings.shuffle);
      resetEphemeral();
      persist();
      render();
    });

    els.fullscreenBtn.addEventListener('click', () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });

    const settingsToggleBtn = document.getElementById('settings-toggle-btn');
    const topbarRight = document.getElementById('topbar-right');
    if (settingsToggleBtn && topbarRight) {
      settingsToggleBtn.addEventListener('click', () => {
        const isOpen = topbarRight.classList.toggle('open');
        settingsToggleBtn.classList.toggle('active', isOpen);
      });
    }

    // Keyboard shortcuts matching Azota
    document.addEventListener('keydown', (e) => {
      if (els.modal.classList.contains('open')) {
        if (e.key === 'Escape') els.modal.classList.remove('open');
        return;
      }
      const q = getCurrentQuestion();
      if (!q) return;

      if (q.type === 'mcq') {
        const keyMap = { '1': 'A', '2': 'B', '3': 'C', '4': 'D' };
        if (keyMap[e.key] && !mcqSolvedNow) {
          const letter = keyMap[e.key];
          if (!wrongMcqKeys.has(letter)) {
            handleMcqChoice(letter);
          }
          return;
        }
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        if (!els.actionBtn.disabled) {
          els.actionBtn.click();
        }
      }
    });

    // Timer
    setInterval(() => {
      if (currentIdx < activeList.length) {
        elapsed += 1;
        els.timer.textContent = formatTime(elapsed);
        if (elapsed % 5 === 0) persist();
      }
    }, 1000);

    // If part was already fully finished when reopening, start at 0 or completion
    if (activeList.every((q) => solved[q.id])) {
      currentIdx = activeList.length;
    }

    render();
  };
})();
