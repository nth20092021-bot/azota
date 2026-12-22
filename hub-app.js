(function () {
  const SUBJECT_STORAGE_KEY = 'azota_active_subject';
  const SUBJECT_PAGE_FILES = {
    su: 'su.html',
    eng: 'anh.html',
    sinh: 'sinh.html',
    hoa: 'hoa.html',
    cn: 'cn.html',
    lsck1: 'cuoi-ky-1.html',
    ktplck1: 'cuoi-ky-1.html',
    cnck1: 'cuoi-ky-1.html'
  };
  const SUBJECT_PAGE_TITLES = {
    su: 'Ôn tập Trắc nghiệm Lịch sử 12',
    eng: 'Ôn tập Trắc nghiệm Tiếng Anh 12',
    sinh: 'Ôn tập Trắc nghiệm Sinh học 12',
    hoa: 'Ôn tập Trắc nghiệm Hóa học 12',
    cn: 'Ôn tập Trắc nghiệm Công nghệ 12',
    lsck1: 'Đề cương ôn thi cuối kỳ I — Lịch sử 12',
    ktplck1: 'Đề cương kiểm tra cuối kì I — GD Kinh tế & Pháp luật 12',
    cnck1: 'Đề cương ôn thi cuối kỳ I — Công nghệ 12'
  };
  const GUIDE_CATALOG = {
    su: [
      { num: 1, file: 'su-dapan-1.html', label: 'Phần 1 (Đáp án)', desc: '29 Nhiều lựa chọn · 3 Đúng – Sai (32 câu có lời giải)', total: 32 },
      { num: 2, file: 'su-dapan-2.html', label: 'Phần 2 (Đáp án)', desc: '29 Nhiều lựa chọn · 2 Đúng – Sai (31 câu có lời giải)', total: 31 },
      { num: 3, file: 'su-dapan-3.html', label: 'Phần 3 (Đáp án)', desc: '28 Nhiều lựa chọn · 3 Đúng – Sai (31 câu có lời giải)', total: 31 }
    ],
    eng: [
      { num: 1, file: 'eng-dapan-1.html', label: 'Practice 1 (Đáp án)', desc: 'Urbanization & Lifelong Learning · 50 câu có giải thích', total: 50 },
      { num: 2, file: 'eng-dapan-2.html', label: 'Practice 2 (Đáp án)', desc: 'Heritage, Smart Cities & Heat · 50 câu có giải thích', total: 50 },
      { num: 3, file: 'eng-dapan-3.html', label: 'Practice 3 (Đáp án)', desc: 'Green Living & Future Work · 50 câu (đã sửa chuẩn)', total: 50 },
      { num: 4, file: 'eng-dapan-4.html', label: 'Practice 4 (Đáp án)', desc: 'Environment, Saigon & Meetings · 50 câu có giải thích', total: 50 },
      { num: 5, file: 'eng-dapan-5.html', label: 'Practice 5 (Đáp án)', desc: 'Urbanization & Eco-Friendly Home · 50 câu có giải thích', total: 50 },
      { num: 6, file: 'eng-dapan-6.html', label: 'Practice 6 (Đáp án)', desc: 'Culture, Green Cities & Learning · 50 câu có giải thích', total: 50 }
    ],
    sinh: [
      { num: 1, file: 'sinh-dapan-1.html', label: 'Phần 1 (Đáp án)', desc: '20 Nhiều lựa chọn · 4 Đúng – Sai · 5 Trả lời ngắn', total: 29 },
      { num: 2, file: 'sinh-dapan-2.html', label: 'Phần 2 (Đáp án)', desc: '19 Nhiều lựa chọn · 4 Đúng – Sai · 5 Trả lời ngắn', total: 28 },
      { num: 3, file: 'sinh-dapan-3.html', label: 'Phần 3 (Đáp án)', desc: '19 Nhiều lựa chọn · 4 Đúng – Sai · 5 Trả lời ngắn', total: 28 }
    ],
    hoa: [
      { num: 0, file: 'hoa-dapan-tonghop.html', label: 'Tổng hợp (Đề cương Đáp án)', desc: 'Đầy đủ 175 câu: 128 Nhiều lựa chọn · 23 Đúng – Sai · 24 Trả lời ngắn', total: 175, fullWidth: true },
      { num: 1, file: 'hoa-dapan-1.html', label: 'Phần 1 (Đáp án)', desc: '32 Nhiều lựa chọn · 6 Đúng – Sai · 6 Trả lời ngắn', total: 44 },
      { num: 2, file: 'hoa-dapan-2.html', label: 'Phần 2 (Đáp án)', desc: '32 Nhiều lựa chọn · 6 Đúng – Sai · 6 Trả lời ngắn', total: 44 },
      { num: 3, file: 'hoa-dapan-3.html', label: 'Phần 3 (Đáp án)', desc: '32 Nhiều lựa chọn · 6 Đúng – Sai · 6 Trả lời ngắn', total: 44 },
      { num: 4, file: 'hoa-dapan-4.html', label: 'Phần 4 (Đáp án)', desc: '32 Nhiều lựa chọn · 5 Đúng – Sai · 6 Trả lời ngắn', total: 43 }
    ],
    cn: [
      { num: 1, file: 'cn-dapan-1.html', label: 'Đề số 1 (Đáp án)', desc: '24 Nhiều lựa chọn · 4 Đúng – Sai (Lâm nghiệp – Thuỷ sản)', total: 28 },
      { num: 2, file: 'cn-dapan-chude3.html', label: 'Chủ đề 3 (Đáp án)', desc: '23 Nhiều lựa chọn · 2 Đúng – Sai (Bảo vệ & khai thác rừng)', total: 25 },
      { num: 3, file: 'cn-dapan-chude4.html', label: 'Chủ đề 4 (Đáp án)', desc: '33 Nhiều lựa chọn · 3 Đúng – Sai (Giới thiệu chung về thuỷ sản)', total: 36 }
    ],
    lsck1: [
      { num: 1, file: 'ls-ck1-dapan-bai6.html', label: 'Bài 6 (Đáp án)', desc: 'Cách mạng tháng Tám năm 1945 · 10 câu có giải thích', total: 10 },
      { num: 2, file: 'ls-ck1-dapan-bai7.html', label: 'Bài 7 (Đáp án)', desc: 'Cuộc kháng chiến chống thực dân Pháp · 10 câu có giải thích', total: 10 },
      { num: 3, file: 'ls-ck1-dapan-bai8.html', label: 'Bài 8 (Đáp án)', desc: 'Cuộc kháng chiến chống Mỹ, cứu nước · 10 câu có giải thích', total: 10 },
      { num: 4, file: 'ls-ck1-dapan-bai9.html', label: 'Bài 9 (Đáp án)', desc: 'Đấu tranh bảo vệ Tổ quốc từ 1975 đến nay · 10 câu có giải thích', total: 10 },
      { num: 5, file: 'ls-ck1-dapan-bai10.html', label: 'Bài 10 (Đáp án)', desc: 'Khái quát về công cuộc đổi mới từ 1986 · 10 câu có giải thích', total: 10 }
    ],
    ktplck1: [
      { num: 1, file: 'ktpl-ck1-dapan-phan1.html', label: 'Phần I (Đáp án)', desc: 'Trắc nghiệm nhiều phương án lựa chọn · 51 câu có giải thích', total: 51 },
      { num: 2, file: 'ktpl-ck1-dapan-phan2.html', label: 'Phần II (Đáp án)', desc: 'Trắc nghiệm Đúng – Sai · 8 câu (32 ý) có giải thích', total: 8 }
    ],
    cnck1: [
      { num: 0, file: 'cn-ck1-dapan.html', label: 'Tổng hợp (Đáp án)', desc: 'Đầy đủ 87 câu: 67 Nhiều lựa chọn · 20 Đúng – Sai (có lọc & tự nhẩm)', total: 87, fullWidth: true }
    ]
  };

  function syncBrowserLocation(subjectKey, preserveGenericIndex) {
    const targetFile = SUBJECT_PAGE_FILES[subjectKey];
    if (!targetFile) return;
    if (SUBJECT_PAGE_TITLES[subjectKey] && (!preserveGenericIndex || window.INITIAL_SUBJECT)) {
      document.title = SUBJECT_PAGE_TITLES[subjectKey];
    }
    if (preserveGenericIndex) return;
    try {
      const url = new URL(targetFile, window.location.href);
      history.replaceState(null, '', url.toString());
    } catch {}
  }

  window.initQuizHub = function initQuizHub(forcedSubject) {
    const subjects = window.QuizHub.getSubjects();
    const initialSub = forcedSubject || window.INITIAL_SUBJECT || '';
    const params = new URLSearchParams(window.location.search);
    const queryMon = params.get('mon');

    let activeSubject = 'su';
    let cameFromExplicitSubject = false;

    if (initialSub && subjects[initialSub]) {
      activeSubject = initialSub;
      cameFromExplicitSubject = true;
    } else if (queryMon && subjects[queryMon]) {
      activeSubject = queryMon;
      cameFromExplicitSubject = true;
      syncBrowserLocation(activeSubject, false);
    } else {
      try {
        const saved = localStorage.getItem(SUBJECT_STORAGE_KEY);
        if (saved && subjects[saved]) activeSubject = saved;
      } catch {}
    }

    function renderHub() {
      const subject = subjects[activeSubject];
      try { localStorage.setItem(SUBJECT_STORAGE_KEY, activeSubject); } catch {}
      if (cameFromExplicitSubject) {
        document.title = SUBJECT_PAGE_TITLES[activeSubject] || subject.examTitle;
      }

      const badgeEl = document.getElementById('brand-badge');
      if (badgeEl) badgeEl.textContent = subject.badge;
      document.getElementById('exam-title').textContent = subject.examTitle;
      const codeEl = document.getElementById('exam-code');
      if (codeEl && codeEl.parentElement) codeEl.parentElement.style.display = 'none';
      document.getElementById('exam-total').textContent = subject.totalQuestions + ' câu';

      const breakdownParts = [`${subject.totalMcq} Trắc nghiệm`];
      if (subject.totalTrueFalse) breakdownParts.push(`${subject.totalTrueFalse} Đúng – Sai`);
      if (subject.totalShortAnswer) breakdownParts.push(`${subject.totalShortAnswer} Trả lời ngắn`);
      document.getElementById('exam-breakdown').textContent = breakdownParts.join(' · ');

      const descEl = document.getElementById('exam-desc');
      if (descEl) descEl.style.display = 'none';

      document.querySelectorAll('#subject-tabs .subject-tab').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-subject') === activeSubject);
      });

      const partKeys = Object.keys(subject.parts).sort((a, b) => Number(a) - Number(b));
      const hasFeaturedPart = partKeys.some((k) => subject.parts[k].fullWidth);
      const grid = document.getElementById('parts-grid');
      grid.className = (hasFeaturedPart || subject.totalParts === 2 || subject.totalParts === 4) ? 'parts-grid two-cols' : 'parts-grid';

      grid.innerHTML = partKeys.map((k) => {
        const part = subject.parts[k];
        const sum = window.QuizHub.getSummary(activeSubject, k);
        const pct = Math.round((sum.done / sum.total) * 100);
        const mcqCount = part.questions.filter((q) => q.type === 'mcq').length;
        const tfCount = part.questions.filter((q) => q.type === 'true_false').length;
        const shortCount = part.questions.filter((q) => q.type === 'short_answer').length;
        const isFinished = sum.done === sum.total;

        const countParts = [];
        if (mcqCount > 0) countParts.push(`${mcqCount} Nhiều lựa chọn`);
        if (tfCount > 0) countParts.push(`${tfCount} Đúng – Sai`);
        if (shortCount > 0) countParts.push(`${shortCount} Trả lời ngắn`);
        const countsLine = countParts.join(' · ');

        const tagTxt = part.tagLabel || `Trang ${k} / ${subject.totalParts}`;
        const cardTitle = part.cardTitle || `Phần ${k}`;

        return `
          <article class="part-card ${part.fullWidth ? 'part-card-full' : ''}">
            <div>
              <div class="part-card-top">
                <span class="part-tag">${tagTxt}</span>
                <span class="part-count-badge">${sum.total} câu</span>
              </div>
              <h2>${cardTitle}</h2>
              <p>${countsLine}</p>
            </div>

            <div class="part-stats">
              <div class="part-stats-row">
                <span>Đã thuộc</span>
                <strong style="color:${isFinished ? 'var(--success)' : 'var(--text)'};">${sum.done} / ${sum.total} (${pct}%)</strong>
              </div>
              <div class="progress-track">
                <div class="progress-fill" style="width:${pct}%;background:${isFinished ? 'var(--success)' : 'var(--primary)'};"></div>
              </div>
            </div>

            <div class="part-card-actions">
              <a class="btn ${isFinished ? 'btn-success' : 'btn-primary'} btn-full" href="${part.file}">
                ${sum.done === 0 ? 'Bắt đầu luyện tập' : isFinished ? '✓ Đã xong · Vào ôn lại' : 'Tiếp tục làm bài'}
              </a>
              ${sum.done > 0 ? `<button type="button" class="btn btn-outline btn-sm" data-reset-part="${k}" title="Xóa tiến độ ${cardTitle}">↺</button>` : ''}
            </div>
          </article>
        `;
      }).join('');

      const totalAll = subject.totalQuestions;
      const totalDone = window.QuizHub.getSubjectUniqueDone(activeSubject);
      document.getElementById('overall-text').textContent = `${totalDone} / ${totalAll} câu`;
      const totalPct = totalAll ? Math.round((totalDone / totalAll) * 100) : 0;
      document.getElementById('overall-bar').style.width = totalPct + '%';

      grid.querySelectorAll('[data-reset-part]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const p = btn.getAttribute('data-reset-part');
          if (confirm(`Xóa tiến độ Phần ${p} (${subject.name})?`)) {
            window.QuizHub.resetPart(activeSubject, p);
            renderHub();
          }
        });
      });

      const guidesWrap = document.getElementById('sinh-guides-wrap');
      const guidesGrid = document.getElementById('sinh-guides-grid');
      const guidesTitle = document.getElementById('guides-section-title');
      const guideDefs = GUIDE_CATALOG[activeSubject];
      if (guideDefs) {
        guidesWrap.style.display = 'flex';
        const hasFeaturedGuide = guideDefs.some((g) => g.fullWidth);
        guidesGrid.className = (hasFeaturedGuide || guideDefs.length === 2) ? 'parts-grid two-cols' : 'parts-grid';
        if (guidesTitle) {
          if (activeSubject === 'hoa') {
            guidesTitle.textContent = '📖 Đề cương & Đáp án chi tiết';
          } else {
            guidesTitle.textContent = '📖 Đáp án & Giải thích chi tiết';
          }
        }
        guidesGrid.innerHTML = guideDefs.map((g) => `
          <article class="part-card ${g.fullWidth ? 'part-card-full' : ''}">
            <div>
              <div class="part-card-top">
                <span class="part-tag is-guide">Đáp án &amp; Lời giải</span>
                <span class="part-count-badge">${g.total} câu</span>
              </div>
              <h2>${g.label}</h2>
              <p>${g.desc}</p>
            </div>
            <div class="part-card-actions">
              <a class="btn btn-soft btn-full" href="${g.file}">📖 Xem đáp án dạng lướt</a>
            </div>
          </article>
        `).join('');
      } else {
        guidesWrap.style.display = 'none';
      }
    }

    document.querySelectorAll('#subject-tabs .subject-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextSub = btn.getAttribute('data-subject');
        if (!subjects[nextSub] || nextSub === activeSubject) return;
        activeSubject = nextSub;
        cameFromExplicitSubject = true;
        syncBrowserLocation(activeSubject, false);
        renderHub();
      });
    });

    document.getElementById('reset-subject-btn').addEventListener('click', () => {
      const subject = subjects[activeSubject];
      if (confirm(`Bạn muốn xóa toàn bộ tiến độ của ${subject.name}?`)) {
        window.QuizHub.resetSubject(activeSubject);
        renderHub();
      }
    });

    renderHub();
  };
})();
