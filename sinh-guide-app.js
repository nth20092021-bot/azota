(function () {
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatRichText(str) {
    return escapeHtml(str)
      .replace(/X\^([A-Za-z])/g, 'X<sup>$1</sup>')
      .replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/g, '<u class="q-underline">$1</u>');
  }

  function formatPassageHtml(passage) {
    if (!passage) return '';
    const lines = String(passage).split('\n').filter((l) => l.trim().length > 0);
    const parts = lines.map((line, idx) => {
      const rendered = formatRichText(line).replace(/(\(\d+\)\s*_+|_+\s*\(\d+\))/g, '<mark class="blank-focus">$1</mark>');
      if (idx === 0 && lines.length > 1 && line.length < 90 && !/[.?!]$/.test(line.trim())) {
        return `<div class="passage-title">${rendered}</div>`;
      }
      return `<p class="passage-para">${rendered}</p>`;
    });
    return `<div class="passage-box">${parts.join('')}</div>`;
  }

  function initGuidePage(partNum, subjectKey) {
    const key = subjectKey || 'sinh';
    if (key === 'su' && (!window.QUIZ_SUBJECTS || !window.QUIZ_SUBJECTS.su) && window.QUIZ_PARTS) {
      window.QUIZ_SUBJECTS = window.QUIZ_SUBJECTS || {};
      window.QUIZ_SUBJECTS.su = {
        key: 'su',
        name: 'Môn Lịch sử',
        parts: window.QUIZ_PARTS
      };
    }
    const subject = window.QUIZ_SUBJECTS && window.QUIZ_SUBJECTS[key];
    if (!subject) return;
    const part = subject.parts[String(partNum)];
    if (!part) return;

    const allExplanations = window.QUIZ_EXPLANATIONS || {};
    const explanations =
      allExplanations[key] || (key === 'sinh' ? window.SINH_EXPLANATIONS : window.HOA_EXPLANATIONS) || {};
    let activeFilter = 'all';
    let hideAnswers = false;
    let fontSize = 16;

    try {
      const saved = JSON.parse(localStorage.getItem('azota_lichsu_settings_v1') || '{}');
      if (saved && saved.fontSize) fontSize = saved.fontSize;
    } catch {}
    document.documentElement.style.setProperty('--q-font-size', fontSize + 'px');

    const host = document.getElementById('guide-list-host');
    const filterBar = document.getElementById('guide-filter-bar');
    const hideToggle = document.getElementById('toggle-hide-ans');
    const fontDec = document.getElementById('font-dec');
    const fontInc = document.getElementById('font-inc');
    const settingsBtn = document.getElementById('settings-toggle-btn');
    const topbarRight = document.getElementById('topbar-right');

    const counts = {
      all: part.questions.length,
      mcq: part.questions.filter((q) => q.type === 'mcq').length,
      true_false: part.questions.filter((q) => q.type === 'true_false').length,
      short_answer: part.questions.filter((q) => q.type === 'short_answer').length
    };

    const hasMixedTypes =
      (counts.mcq > 0 ? 1 : 0) + (counts.true_false > 0 ? 1 : 0) + (counts.short_answer > 0 ? 1 : 0) > 1;

    function getRangeMatch(q, filterKey) {
      if (filterKey === 'all') return true;
      if (hasMixedTypes) return q.type === filterKey;
      const n = Number(q.origNum || 0);
      if (filterKey === 'part1') return n <= 22;
      if (filterKey === 'part2') return n >= 23 && n <= 40;
      if (filterKey === 'part3') return n >= 41;
      return true;
    }

    function renderFilters() {
      const tabs = [{ k: 'all', label: `Tất cả (${counts.all})` }];
      if (hasMixedTypes) {
        if (counts.mcq > 0) tabs.push({ k: 'mcq', label: `Nhiều lựa chọn (${counts.mcq})` });
        if (counts.true_false > 0) tabs.push({ k: 'true_false', label: `Đúng / Sai (${counts.true_false})` });
        if (counts.short_answer > 0) tabs.push({ k: 'short_answer', label: `Trả lời ngắn (${counts.short_answer})` });
      } else if (key === 'eng' && counts.all === 50) {
        tabs.push({ k: 'part1', label: 'Đọc điền & Sắp xếp (1–22)' });
        tabs.push({ k: 'part2', label: 'Đọc hiểu (23–40)' });
        tabs.push({ k: 'part3', label: 'Ngữ pháp & Từ vựng (41–50)' });
      }
      filterBar.innerHTML = tabs
        .map(
          (t) =>
            `<button type="button" class="guide-filter-btn ${activeFilter === t.k ? 'active' : ''}" data-filter="${t.k}">${t.label}</button>`
        )
        .join('');
      filterBar.querySelectorAll('[data-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeFilter = btn.getAttribute('data-filter');
          renderFilters();
          renderList();
        });
      });
    }

    function renderList() {
      const filtered =
        activeFilter === 'all'
          ? part.questions
          : part.questions.filter((q) => getRangeMatch(q, activeFilter));

      let lastSection = '';
      let lastPassage = '';
      const blocks = [];

      filtered.forEach((q, idx) => {
        const globalNum = part.questions.indexOf(q) + 1;
        if (q.section !== lastSection) {
          lastSection = q.section;
          lastPassage = '';
          blocks.push(`<div class="guide-section-divider">${escapeHtml(q.section)}</div>`);
        }
        if (q.passage && q.passage !== lastPassage) {
          lastPassage = q.passage;
          blocks.push(formatPassageHtml(q.passage));
        }

        const imageHtml = q.image
          ? `<div class="q-image-wrap"><img src="${escapeHtml(q.image)}" alt="Bảng số liệu câu hỏi" class="q-image" /></div>`
          : '';
        const explainText = explanations[q.id] || '';

        let innerHtml = '';
        if (q.type === 'mcq') {
          const optsHtml = q.options
            .map((o) => {
              const isRight = o.key === q.correct;
              return `
                <div class="guide-opt ${isRight && !hideAnswers ? 'is-correct' : ''}">
                  <span class="guide-opt-letter">${o.key}</span>
                  <span class="guide-opt-text">${formatRichText(o.text)}</span>
                  ${isRight && !hideAnswers ? '<span class="guide-ans-tag">✓ Đáp án đúng</span>' : ''}
                </div>
              `;
            })
            .join('');

          innerHtml = `
            <div class="q-prompt">${formatRichText(q.prompt)}</div>
            ${imageHtml}
            <div class="guide-opts-list">${optsHtml}</div>
          `;
        } else if (q.type === 'true_false') {
          const stmtsHtml = q.statements
            .map((s) => {
              const badge = s.correct
                ? '<span class="guide-tf-badge is-true">Đúng</span>'
                : '<span class="guide-tf-badge is-false">Sai</span>';
              return `
                <div class="guide-tf-row">
                  <div class="guide-tf-text"><span class="tf-key">${s.key})</span>${formatRichText(s.text)}</div>
                  ${!hideAnswers ? badge : '<span class="guide-tf-badge is-hidden">?</span>'}
                </div>
              `;
            })
            .join('');

          innerHtml = `
            <div class="q-prompt">${formatRichText(q.prompt)}</div>
            ${imageHtml}
            <div class="guide-tf-list">${stmtsHtml}</div>
          `;
        } else {
          innerHtml = `
            <div class="q-prompt">${formatRichText(q.prompt)}</div>
            ${imageHtml}
            <div class="guide-short-ans">
              ${
                !hideAnswers
                  ? `<span class="guide-short-label">✓ Đáp án đúng:</span> <strong class="guide-short-val">${escapeHtml(q.correct)}</strong>${q.note ? ` <span class="guide-short-note">(${escapeHtml(q.note)})</span>` : ''}`
                  : '<span class="guide-short-label">Đang ẩn đáp án — bấm "Hiện đáp án" để kiểm tra</span>'
              }
            </div>
          `;
        }

        const explainHtml =
          explainText && !hideAnswers
            ? `<div class="guide-explain"><strong>Giải thích:</strong> ${formatRichText(explainText)}</div>`
            : '';

        blocks.push(`
          <article class="guide-card" id="q-${globalNum}">
            <div class="guide-card-head">
              <span class="guide-q-num">Câu ${globalNum} / ${part.questions.length}</span>
              <div class="question-badges">
                <span class="q-meta-chip">Đề gốc: Câu ${q.origNum}</span>
                <span class="q-meta-chip q-id-chip">ID:${q.id}</span>
              </div>
            </div>
            ${innerHtml}
            ${explainHtml}
          </article>
        `);
      });

      host.innerHTML = blocks.join('');
    }

    hideToggle.addEventListener('click', () => {
      hideAnswers = !hideAnswers;
      hideToggle.classList.toggle('active', hideAnswers);
      hideToggle.textContent = hideAnswers ? '👁 Hiện đáp án' : '🙈 Tự nhẩm (ẩn đáp án)';
      renderList();
    });

    fontDec.addEventListener('click', () => {
      fontSize = Math.max(13, fontSize - 1);
      document.documentElement.style.setProperty('--q-font-size', fontSize + 'px');
    });
    fontInc.addEventListener('click', () => {
      fontSize = Math.min(22, fontSize + 1);
      document.documentElement.style.setProperty('--q-font-size', fontSize + 'px');
    });

    if (settingsBtn && topbarRight) {
      settingsBtn.addEventListener('click', () => {
        const isOpen = topbarRight.classList.toggle('open');
        settingsBtn.classList.toggle('active', isOpen);
      });
    }

    renderFilters();
    renderList();
  }

  window.initGuidePage = initGuidePage;
  window.initSinhGuidePage = function initSinhGuidePage(partNum) {
    return initGuidePage(partNum, 'sinh');
  };
})();
