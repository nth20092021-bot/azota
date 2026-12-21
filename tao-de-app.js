/* Azotôm — Tạo đề & Chia sẻ link
 * Phụ thuộc: theme.js, styles.css, tao-de.css,
 *            mammoth.js (CDN), custom-builder.js, supabase-client.js
 */
(function () {
  'use strict';

  var TYPE_LABELS = {
    mcq: 'Nhiều lựa chọn',
    true_false: 'Đúng – Sai',
    short_answer: 'Trả lời ngắn'
  };
  var TYPE_BADGES = {
    mcq: 'type-mcq',
    true_false: 'type-tf',
    short_answer: 'type-short'
  };
  var TYPE_SHORT = {
    mcq: 'TN',
    true_false: 'Đ/S',
    short_answer: 'TLN'
  };

  var state = {
    configured: false,
    user: null,
    authError: '',
    authUnsub: null,
    exams: [],
    examsLoading: false,
    examsError: '',
    exam: null,
    editingId: '',
    sourceName: '',
    activeTab: 'docx',
    parsing: false,
    aiLoading: false,
    aiTextLoading: false,
    aiAuto: false,
    aiSeq: 0,
    docxRawText: '',
    docxFileName: '',
    saving: false,
    publishAttempted: false,
    published: null
  };

  var toastTimer = null;
  var els = {};

  function $(id) {
    return document.getElementById(id);
  }

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatRichText(value) {
    return escapeHtml(value)
      .replace(/X\^([A-Za-z])/g, 'X<sup>$1</sup>')
      .replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/g, '<u class="q-underline">$1</u>');
  }

  function titleFromFile(name) {
    var base = String(name || '').replace(/\.docx$/i, '').replace(/[_]+/g, ' ').trim();
    return base || 'Đề tự tạo';
  }

  function formatBytes(bytes) {
    var n = Number(bytes) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function formatDate(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    try {
      return d.toLocaleString('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (e) {
      return d.toLocaleString();
    }
  }

  function initials(name) {
    var parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return 'A';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }

  function showToast(message, type) {
    if (!els.toast) return;
    els.toast.textContent = String(message || '');
    els.toast.className = 'builder-toast show' + (type === 'error' ? ' is-error' : type === 'success' ? ' is-success' : '');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      els.toast.classList.remove('show');
    }, 3000);
  }

  function copyText(text) {
    var value = String(text == null ? '' : text);
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(value).then(
        function () { return true; },
        function () { return fallbackCopy(value); }
      );
    }
    return Promise.resolve(fallbackCopy(value));
  }

  function fallbackCopy(value) {
    try {
      var area = document.createElement('textarea');
      area.value = value;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.top = '-9999px';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      var ok = document.execCommand('copy');
      document.body.removeChild(area);
      return !!ok;
    } catch (e) {
      return false;
    }
  }

  // ---------------------------------------------------------------------------
  // Kiểm tra đáp án
  // ---------------------------------------------------------------------------
  function isAnswerComplete(q) {
    if (!q) return false;
    if (q.type === 'mcq') return ['A', 'B', 'C', 'D'].indexOf(q.correct) !== -1;
    if (q.type === 'true_false') {
      return Array.isArray(q.statements) && q.statements.length > 0 &&
        q.statements.every(function (s) { return typeof s.correct === 'boolean'; });
    }
    if (q.type === 'short_answer') {
      return String(q.correct == null ? '' : q.correct).trim().length > 0;
    }
    return false;
  }

  function structuralErrors(q) {
    var CB = window.CustomBuilder;
    if (!CB || typeof CB.validateQuestion !== 'function' || !q) return [];
    var clone;
    try {
      clone = JSON.parse(JSON.stringify(q));
    } catch (e) {
      return CB.validateQuestion(q);
    }
    if (clone.type === 'mcq') clone.correct = 'A';
    else if (clone.type === 'true_false') {
      (clone.statements || []).forEach(function (s) {
        if (typeof s.correct !== 'boolean') s.correct = true;
      });
    } else if (clone.type === 'short_answer') {
      if (!String(clone.correct == null ? '' : clone.correct).trim()) clone.correct = 'x';
    }
    return CB.validateQuestion(clone);
  }

  function getCompleteness() {
    var questions = state.exam && Array.isArray(state.exam.questions) ? state.exam.questions : [];
    var info = {
      total: questions.length,
      complete: 0,
      missing: [],
      structural: [],
      byType: {
        mcq: { done: 0, total: 0 },
        true_false: { done: 0, total: 0 },
        short_answer: { done: 0, total: 0 }
      },
      ready: false
    };
    questions.forEach(function (q, index) {
      var bucket = info.byType[q && q.type];
      if (bucket) bucket.total += 1;
      var complete = isAnswerComplete(q);
      if (complete) {
        info.complete += 1;
        if (bucket) bucket.done += 1;
      } else {
        info.missing.push({ index: index, question: q });
      }
      var errs = structuralErrors(q);
      if (errs.length) info.structural.push({ index: index, question: q, errors: errs });
    });
    info.ready = info.total > 0 && info.missing.length === 0 && info.structural.length === 0;
    return info;
  }

  function formatNumList(nums, max) {
    var limit = max || 12;
    if (!nums.length) return '';
    var shown = nums.slice(0, limit).map(function (n) { return 'Câu ' + n; }).join(', ');
    if (nums.length > limit) shown += ' và ' + (nums.length - limit) + ' câu khác';
    return shown;
  }

  // ---------------------------------------------------------------------------
  // Trạng thái đáp án / thanh công cụ
  // ---------------------------------------------------------------------------
  function updateCompletenessUI() {
    var info = getCompleteness();
    var pct = info.total ? Math.round((info.complete / info.total) * 100) : 0;

    els.statusText.className = 'builder-status-text ' + (info.ready ? 'is-ready' : info.missing.length ? 'is-missing' : '');
    if (!info.total) {
      els.statusText.textContent = 'Chưa có câu hỏi';
    } else if (info.missing.length) {
      els.statusText.textContent = 'Đã đủ đáp án: ' + info.complete + '/' + info.total + ' câu (còn thiếu ' + info.missing.length + ' câu)';
    } else if (info.structural.length) {
      els.statusText.textContent = 'Đã đủ đáp án: ' + info.complete + '/' + info.total + ' câu (còn ' + info.structural.length + ' câu lỗi cấu trúc)';
    } else {
      els.statusText.textContent = 'Đã đủ đáp án: ' + info.complete + '/' + info.total + ' câu (sẵn sàng xuất bản)';
    }

    els.statusSub.textContent = info.total
      ? info.total + ' câu · ' + info.byType.mcq.total + ' TN · ' + info.byType.true_false.total + ' Đ/S · ' + info.byType.short_answer.total + ' TLN'
      : '';

    els.progressFill.style.width = pct + '%';
    els.progressFill.classList.toggle('is-ready', info.ready);

    var chips = [];
    ['mcq', 'true_false', 'short_answer'].forEach(function (type) {
      var b = info.byType[type];
      if (!b.total) return;
      var done = b.done === b.total;
      chips.push(
        '<span class="builder-chip' + (done ? ' is-done' : '') + '">' +
          TYPE_SHORT[type] + ' ' + b.done + '/' + b.total +
        '</span>'
      );
    });
    els.typeChips.innerHTML = chips.join('');

    els.bottombarStatus.className = 'builder-bottombar-status ' + (info.ready ? 'is-ready' : info.missing.length ? 'is-missing' : '');
    if (!info.total) {
      els.bottombarStatus.textContent = 'Chưa có câu hỏi';
    } else if (info.missing.length) {
      els.bottombarStatus.textContent = 'Đã đủ đáp án: ' + info.complete + '/' + info.total + ' câu (còn thiếu ' + info.missing.length + ' câu)';
    } else if (info.structural.length) {
      els.bottombarStatus.textContent = 'Đã đủ đáp án: ' + info.complete + '/' + info.total + ' câu (còn ' + info.structural.length + ' câu lỗi cấu trúc)';
    } else {
      els.bottombarStatus.textContent = 'Đã đủ đáp án: ' + info.complete + '/' + info.total + ' câu (sẵn sàng xuất bản)';
    }

    updatePublishButton();
    if (state.publishAttempted) syncMissingHighlights(info);
    return info;
  }

  function updatePublishButton() {
    if (!els.publishBtn) return;
    els.publishBtn.disabled = state.saving || !(state.exam && state.exam.questions && state.exam.questions.length);
    els.publishBtn.textContent = state.saving
      ? 'Đang lưu...'
      : (state.editingId ? 'Lưu cập nhật & Lấy link' : 'Xuất bản & Lấy link');
    els.publishBtn.setAttribute('aria-busy', state.saving ? 'true' : 'false');
  }

  function syncMissingHighlights(info) {
    if (!els.previewList) return;
    var missing = new Set(info.missing.map(function (x) { return x.index; }));
    var structural = new Set(info.structural.map(function (x) { return x.index; }));
    els.previewList.querySelectorAll('.builder-q').forEach(function (card) {
      var index = Number(card.getAttribute('data-q-index'));
      var isMissing = state.publishAttempted && missing.has(index);
      var isStructural = state.publishAttempted && !missing.has(index) && structural.has(index);
      card.classList.toggle('is-missing', isMissing);
      card.classList.toggle('is-structural', isStructural);
      var input = card.querySelector('[data-action="short"]');
      if (input) input.classList.toggle('is-missing', isMissing);
    });
  }

  function setPublishMessage(html, type) {
    if (!html) {
      els.publishAlert.innerHTML = '';
      return;
    }
    els.publishAlert.innerHTML = '<div class="builder-alert is-' + (type || 'info') + '"><span>' + html + '</span></div>';
  }

  function updatePublishAlert(info, focusFirst) {
    if (!state.publishAttempted) {
      els.publishAlert.innerHTML = '';
      return;
    }
    if (info.ready) {
      setPublishMessage('✅ Đã đủ đáp án ' + info.total + '/' + info.total + ' câu. Bấm <strong>Xuất bản &amp; Lấy link</strong> để tạo link chia sẻ.', 'success');
      return;
    }

    var parts = [];
    if (info.missing.length) {
      parts.push('Còn thiếu đáp án ở <strong>' + info.missing.length + '</strong> câu: ' +
        escapeHtml(formatNumList(info.missing.map(function (x) { return x.index + 1; }))) +
        '. Các câu này được khoanh đỏ bên dưới.');
    }
    if (info.structural.length) {
      parts.push('Còn <strong>' + info.structural.length + '</strong> câu lỗi cấu trúc: ' +
        escapeHtml(formatNumList(info.structural.map(function (x) { return x.index + 1; }))) +
        '. Cần sửa nội dung trong file .docx rồi tải lại.');
    }
    setPublishMessage('⚠️ <span>' + parts.join('<br>') + '</span>', 'error');

    if (focusFirst) {
      var first = info.missing[0] || info.structural[0];
      if (first) focusQuestion(first.index, info.missing.length ? 'missing' : 'structural');
    }
  }

  function focusQuestion(index, kind) {
    var card = els.previewList.querySelector('.builder-q[data-q-index="' + index + '"]');
    if (!card) return;
    var q = state.exam.questions[index];
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.add('is-focus-target');
    setTimeout(function () { card.classList.remove('is-focus-target'); }, 1400);

    var target = null;
    if (kind === 'missing' && q) {
      if (q.type === 'mcq') {
        target = card.querySelector('[data-action="mcq"]');
      } else if (q.type === 'true_false') {
        var unset = (q.statements || []).filter(function (s) { return typeof s.correct !== 'boolean'; })[0];
        var key = unset ? unset.key : (q.statements && q.statements[0] && q.statements[0].key);
        if (key) target = card.querySelector('[data-action="tf"][data-key="' + key + '"][data-val="true"]');
      } else if (q.type === 'short_answer') {
        target = card.querySelector('[data-action="short"]');
      }
    }
    if (!target) target = card;
    try {
      target.focus({ preventScroll: true });
    } catch (e) {
      try { target.focus(); } catch (e2) { /* bỏ qua */ }
    }
  }

  // ---------------------------------------------------------------------------
  // Render preview
  // ---------------------------------------------------------------------------
  function renderQuestionCard(q, index) {
    var type = q && q.type;
    var typeLabel = TYPE_LABELS[type] || 'Không xác định';
    var typeClass = TYPE_BADGES[type] || '';
    var complete = isAnswerComplete(q);
    var errs = structuralErrors(q);
    var html = [];

    html.push('<article class="builder-q" id="builder-q-' + index + '" data-q-index="' + index + '" tabindex="-1">');
    html.push('<div class="builder-q-head">');
    html.push('<div class="builder-q-head-left">');
    html.push('<span class="builder-q-num">Câu ' + (index + 1) + '</span>');
    html.push('<span class="builder-type-badge ' + typeClass + '">' + escapeHtml(typeLabel) + '</span>');
    if (q && q.section) html.push('<span class="builder-q-section">' + escapeHtml(q.section) + '</span>');
    html.push('</div>');
    html.push('<span class="builder-q-state ' + (complete ? 'ok' : 'missing') + '">' + (complete ? '✓ Đủ đáp án' : 'Thiếu đáp án') + '</span>');
    html.push('</div>');

    if (q && q.prompt) {
      html.push('<div class="builder-q-prompt">' + formatRichText(q.prompt) + '</div>');
    } else if (q) {
      html.push('<div class="builder-q-prompt" style="color:var(--text-muted);">(Câu hỏi chưa có nội dung)</div>');
    }

    if (type === 'mcq') {
      html.push('<div class="builder-opts">');
      (q.options || []).forEach(function (opt) {
        var selected = opt && opt.key === q.correct;
        html.push(
          '<button type="button" class="builder-opt' + (selected ? ' is-selected' : '') + '" ' +
            'data-action="mcq" data-q="' + index + '" data-key="' + escapeHtml(opt.key) + '" ' +
            'aria-pressed="' + (selected ? 'true' : 'false') + '">' +
            '<span class="builder-opt-letter">' + escapeHtml(opt.key) + '</span>' +
            '<span class="builder-opt-text">' + formatRichText(opt.text) + '</span>' +
            '<span class="builder-opt-mark">✓ Đáp án</span>' +
          '</button>'
        );
      });
      html.push('</div>');
    } else if (type === 'true_false') {
      var statements = Array.isArray(q.statements) ? q.statements : [];
      if (!statements.length) {
        html.push('<div class="builder-empty">Câu Đúng/Sai này chưa có mệnh đề a, b, c, d.</div>');
      } else {
        html.push('<div class="builder-tf-list">');
        statements.forEach(function (stmt) {
          var isSet = typeof stmt.correct === 'boolean';
          var rowClass = 'builder-tf-row ' + (isSet ? 'is-answered' : 'is-unset');
          html.push('<div class="' + rowClass + '" data-tf-row="' + escapeHtml(stmt.key) + '">');
          html.push('<div class="builder-tf-text"><span class="tf-key">' + escapeHtml(stmt.key) + ')</span> ' + formatRichText(stmt.text) + '</div>');
          html.push('<div class="builder-tf-controls">');
          html.push(
            '<button type="button" class="builder-tf-btn' + (stmt.correct === true ? ' is-true' : '') + '" ' +
              'data-action="tf" data-q="' + index + '" data-key="' + escapeHtml(stmt.key) + '" data-val="true" ' +
              'aria-pressed="' + (stmt.correct === true ? 'true' : 'false') + '">Đúng</button>'
          );
          html.push(
            '<button type="button" class="builder-tf-btn' + (stmt.correct === false ? ' is-false' : '') + '" ' +
              'data-action="tf" data-q="' + index + '" data-key="' + escapeHtml(stmt.key) + '" data-val="false" ' +
              'aria-pressed="' + (stmt.correct === false ? 'true' : 'false') + '">Sai</button>'
          );
          html.push('</div>');
          html.push('</div>');
        });
        html.push('</div>');
      }
    } else if (type === 'short_answer') {
      html.push('<div class="builder-short-row">');
      html.push('<label class="builder-short-label" for="builder-short-' + index + '">Đáp án đúng:</label>');
      html.push(
        '<input id="builder-short-' + index + '" class="builder-short-input" type="text" ' +
          'data-action="short" data-q="' + index + '" autocomplete="off" spellcheck="false" ' +
          'placeholder="Nhập đáp án chính xác..." value="' + escapeHtml(q.correct == null ? '' : q.correct) + '" />'
      );
      html.push('<span class="builder-short-hint">Học sinh nhập đáp án này. Hệ thống so khớp không phân biệt hoa thường và bỏ khoảng trắng.</span>');
      html.push('</div>');
    } else {
      html.push('<div class="builder-empty">Loại câu không được hỗ trợ: ' + escapeHtml(type || 'không rõ') + '</div>');
    }

    if (errs.length) {
      html.push('<div class="builder-q-error"><strong>Lỗi cấu trúc:</strong><ul>');
      errs.forEach(function (msg) { html.push('<li>' + escapeHtml(msg) + '</li>'); });
      html.push('</ul></div>');
    }

    html.push('</article>');
    return html.join('');
  }

  function renderPreviewList() {
    var questions = state.exam && state.exam.questions ? state.exam.questions : [];
    els.previewList.innerHTML = questions.map(function (q, i) {
      return renderQuestionCard(q, i);
    }).join('');
  }

  function renderPreview() {
    var hasQuestions = !!(state.exam && state.exam.questions && state.exam.questions.length);
    if (!hasQuestions) {
      els.previewStep.classList.add('de-hidden');
      els.bottombar.classList.add('de-hidden');
      document.body.classList.remove('has-builder-bar');
      return;
    }
    els.previewStep.classList.remove('de-hidden');
    els.bottombar.classList.remove('de-hidden');
    document.body.classList.add('has-builder-bar');
    els.titleInput.value = state.exam.title || 'Đề tự tạo';
    renderPreviewList();
    updateCompletenessUI();
  }

  function refreshCardState(index) {
    var card = els.previewList.querySelector('.builder-q[data-q-index="' + index + '"]');
    if (!card) return;
    var q = state.exam && state.exam.questions ? state.exam.questions[index] : null;
    var complete = isAnswerComplete(q);
    var badge = card.querySelector('.builder-q-state');
    if (badge) {
      badge.className = 'builder-q-state ' + (complete ? 'ok' : 'missing');
      badge.textContent = complete ? '✓ Đủ đáp án' : 'Thiếu đáp án';
    }
    updateCompletenessUI();
    if (state.publishAttempted) updatePublishAlert(getCompleteness(), false);
  }

  function afterQuestionEdited(index) {
    var q = state.exam && state.exam.questions ? state.exam.questions[index] : null;
    if (q) {
      try { delete q._hasError; } catch (e) { /* bỏ qua */ }
    }
    refreshCardState(index);
  }

  // ---------------------------------------------------------------------------
  // Đọc file / văn bản
  // ---------------------------------------------------------------------------
  function showParseFeedback(html, type) {
    els.parseFeedback.innerHTML = html
      ? '<div class="builder-alert is-' + (type || 'info') + '"><span>' + html + '</span></div>'
      : '';
  }

  function setDocxStatus(text) {
    els.docxParseStatus.textContent = text || '';
  }

  function renderParseIssues(issues) {
    var list = Array.isArray(issues) ? issues : [];
    if (!list.length) {
      els.parseIssuesWrap.classList.add('de-hidden');
      els.parseIssuesList.innerHTML = '';
      return;
    }
    var errors = list.filter(function (i) { return i.level === 'error'; }).length;
    var warns = list.filter(function (i) { return i.level === 'warning'; }).length;
    els.parseIssuesSummary.textContent = 'Chi tiết khi đọc file: ' + errors + ' lỗi, ' + warns + ' cảnh báo';
    var shown = list.slice(0, 12);
    els.parseIssuesList.innerHTML = shown.map(function (i) {
      return '<li class="is-' + escapeHtml(i.level || 'warning') + '">' +
        escapeHtml(i.message || '') +
        (i.line ? ' (dòng ' + escapeHtml(i.line) + ')' : '') +
        '</li>';
    }).join('') + (list.length > shown.length
      ? '<li class="is-warning">… và ' + (list.length - shown.length) + ' mục khác</li>'
      : '');
    els.parseIssuesWrap.classList.remove('de-hidden');
    els.parseIssuesWrap.open = false;
  }

  function readFileBuffer(file) {
    if (file && typeof file.arrayBuffer === 'function') return file.arrayBuffer();
    return new Promise(function (resolve, reject) {
      try {
        var reader = new FileReader();
        reader.onload = function () { resolve(reader.result); };
        reader.onerror = function () { reject(reader.error || new Error('Không đọc được file.')); };
        reader.readAsArrayBuffer(file);
      } catch (e) {
        reject(e);
      }
    });
  }

  function applyParsedExam(exam, meta) {
    meta = meta || {};
    var questions = exam && Array.isArray(exam.questions) ? exam.questions : [];
    questions.forEach(function (q) {
      try { delete q._hasError; } catch (e) { /* bỏ qua */ }
    });

    var fallbackTitle = meta.fileName ? titleFromFile(meta.fileName) : 'Đề tự tạo';
    var parsedTitle = exam && exam.title && exam.title !== 'Đề tự tạo' ? exam.title : fallbackTitle;

    state.exam = {
      title: parsedTitle,
      questions: questions,
      issues: (exam && exam.issues) || []
    };
    state.editingId = meta.editingId || '';
    state.sourceName = meta.fileName || meta.sourceLabel || '';
    state.published = null;
    state.publishAttempted = false;
    state.saving = false;

    els.titleInput.value = parsedTitle;
    els.timeInput.value = meta.timeLimit === undefined || meta.timeLimit === null ? '' : String(meta.timeLimit);
    els.publishResult.innerHTML = '';
    els.publishAlert.innerHTML = '';
    renderParseIssues(state.exam.issues);
    renderPreview();

    if (questions.length) {
      var stats = window.CustomBuilder.countByType(questions);
      var label = meta.fileName
        ? ('file <strong>' + escapeHtml(meta.fileName) + '</strong>')
        : (meta.sourceLabel ? escapeHtml(meta.sourceLabel) : 'đề đã lưu');
      var note;
      if (meta.editingId) {
        note = 'Đang sửa đề ' + label + '. Nhập/sửa đáp án rồi bấm <strong>Lưu cập nhật &amp; Lấy link</strong>.';
      } else if (meta.method === 'ai') {
        note = 'AI đã tách <strong>' + questions.length + ' câu</strong> từ ' + label +
          ' (' + stats.mcq + ' TN · ' + stats.true_false + ' Đ/S · ' + stats.short_answer + ' TLN). ' +
          'Hãy kiểm tra kỹ câu hỏi và nhập đáp án còn thiếu.';
      } else {
        note = 'Đã đọc <strong>' + questions.length + ' câu</strong> từ ' + label +
          ' (' + stats.mcq + ' TN · ' + stats.true_false + ' Đ/S · ' + stats.short_answer + ' TLN). ' +
          'Hãy kiểm tra và nhập đáp án còn thiếu.';
      }
      showParseFeedback(note, meta.editingId ? 'info' : 'success');
      setTimeout(function () {
        els.previewStep.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 50);
    } else {
      showParseFeedback('Không tìm thấy câu hỏi nào trong nội dung vừa tải. Hãy kiểm tra lại file .docx hoặc văn bản.', 'error');
    }
  }

  function parseDocxForBuilder(buffer) {
    var opts = { styleMap: ['u => u', 'sup => sup', 'sub => sub'] };
    return window.mammoth.convertToHtml({ arrayBuffer: buffer }, opts).then(function (result) {
      var html = (result && result.value) || '';
      var exam = window.CustomBuilder.parseDocxHtml(html);
      var warnings = ((result && result.messages) || []).filter(function (x) { return x && x.type === 'warning'; });
      if (warnings.length) {
        exam.issues.push({
          level: 'warning',
          message: 'Mammoth cảnh báo ' + warnings.length + ' mục khi đọc .docx (ví dụ: ' + String(warnings[0].message || '').slice(0, 120) + ').',
          line: null,
          block: null
        });
      }
      var doc = window.CustomBuilder.htmlToDocLines(html);
      var rawLines = ((doc && doc.lines) || []).map(function (line) {
        return line && line.text ? line.text : '';
      });
      return { exam: exam, rawText: rawLines.join('\n') };
    });
  }

  function handleFile(file) {
    if (!file || state.parsing) return;
    if (!/\.docx$/i.test(file.name || '')) {
      showParseFeedback('Chỉ hỗ trợ file Word <strong>.docx</strong> (Word 2007 trở lên). Nếu đang có file .doc, hãy mở bằng Word rồi lưu lại dưới dạng .docx.', 'error');
      return;
    }
    if (!window.CustomBuilder) {
      showParseFeedback('Không tải được <code>custom-builder.js</code>. Hãy tải lại trang rồi thử lại.', 'error');
      return;
    }
    if (!window.mammoth || typeof window.mammoth.convertToHtml !== 'function') {
      showParseFeedback('Không tải được thư viện đọc .docx (Mammoth.js) từ CDN. Hãy kiểm tra kết nối mạng rồi tải lại trang.', 'error');
      return;
    }

    // Hủy yêu cầu AI cũ (nếu đang chạy) để kết quả cũ không ghi đè file mới.
    if (state.aiLoading) {
      state.aiSeq += 1;
      state.aiLoading = false;
      state.aiTextLoading = false;
      updateAiButtons();
    }

    state.parsing = true;
    els.docxDropzone.classList.add('is-busy');
    els.docxFileMeta.textContent = (file.name || '') + ' · ' + formatBytes(file.size);
    setDocxStatus('Đang đọc file .docx...');
    showParseFeedback('', 'info');
    setAiStatus(els.aiParseStatus, '', '');

    readFileBuffer(file)
      .then(function (buffer) {
        return parseDocxForBuilder(buffer);
      })
      .then(function (result) {
        state.parsing = false;
        els.docxDropzone.classList.remove('is-busy');
        setDocxStatus('');
        state.docxRawText = result.rawText || '';
        state.docxFileName = file.name || 'file .docx';
        // Hủy kết quả AI cũ (nếu đang chạy) để không ghi đè file mới.
        if (state.aiLoading) {
          state.aiSeq += 1;
          state.aiLoading = false;
        }
        applyParsedExam(result.exam, { fileName: state.docxFileName });
        updateAiButtons();
        if (state.aiAuto) {
          if (state.docxRawText.trim()) {
            runAiParse(state.docxRawText, { source: 'docx', fileName: state.docxFileName, auto: true });
          } else {
            setAiStatus(els.aiParseStatus, 'File .docx không có văn bản để AI đọc.', 'error');
          }
        }
      })
      .catch(function (err) {
        state.parsing = false;
        els.docxDropzone.classList.remove('is-busy');
        setDocxStatus('');
        state.docxRawText = '';
        state.docxFileName = '';
        updateAiButtons();
        showParseFeedback('Không đọc được file .docx: ' + escapeHtml(err && err.message ? err.message : String(err)), 'error');
      });
  }

  // ---------------------------------------------------------------------------
  // Tách đề bằng AI (Edge Function parse-exam)
  // ---------------------------------------------------------------------------
  function setAiStatus(el, text, type) {
    if (!el) return;
    if (!text) {
      el.innerHTML = '';
      el.classList.remove('is-error', 'is-success');
      return;
    }
    var safe = escapeHtml(text);
    if (type === 'loading') {
      el.innerHTML = '<span class="builder-spinner" aria-hidden="true"></span>' + safe;
      el.classList.remove('is-error', 'is-success');
    } else {
      el.textContent = text;
      el.classList.toggle('is-error', type === 'error');
      el.classList.toggle('is-success', type === 'success');
    }
  }

  function updateAiButtons() {
    if (els.aiRetryBtn) {
      els.aiRetryBtn.disabled = state.aiLoading || !state.docxRawText.trim();
      els.aiRetryBtn.textContent = (state.aiLoading && state.activeTab === 'docx' && !state.aiTextLoading)
        ? '⏳ AI đang tách...'
        : '✨ Tách lại bằng AI';
      els.aiRetryBtn.setAttribute('aria-busy', state.aiLoading ? 'true' : 'false');
    }
    if (els.aiTextAiBtn) {
      els.aiTextAiBtn.disabled = state.aiLoading;
      els.aiTextAiBtn.textContent = (state.aiLoading && state.aiTextLoading)
        ? '⏳ AI đang tách...'
        : '✨ Tách văn bản thô bằng AI';
      els.aiTextAiBtn.setAttribute('aria-busy', state.aiLoading ? 'true' : 'false');
    }
    if (els.aiAutoToggle) els.aiAutoToggle.disabled = state.aiLoading;
  }

  function runAiParse(text, meta) {
    meta = meta || {};
    if (state.aiLoading) return;
    var source = meta.source === 'ai-text' ? 'ai-text' : 'docx';
    var statusEl = source === 'ai-text' ? els.aiTextAiStatus : els.aiParseStatus;
    var raw = String(text == null ? '' : text).replace(/\r\n?/g, '\n').trim();

    if (!raw) {
      setAiStatus(statusEl, 'Chưa có văn bản để AI tách đề.', 'error');
      return;
    }
    if (!window.AzotaSupabase || typeof window.AzotaSupabase.parseExamWithAI !== 'function') {
      setAiStatus(statusEl, 'Không tải được supabase-client.js. Hãy tải lại trang rồi thử lại.', 'error');
      return;
    }
    if (!state.configured) {
      setAiStatus(statusEl, '⚙️ Chưa cấu hình Supabase nên chưa dùng được AI. Quản trị viên hãy điền url + anonKey trong supabase-client.js rồi tải lại trang.', 'error');
      return;
    }
    if (!state.user) {
      setAiStatus(statusEl, '🔐 Hãy đăng nhập bằng Google ở góc trên bên phải để dùng AI tách đề.', 'error');
      var loginBtn = els.auth.querySelector('[data-auth-action="login"]');
      if (loginBtn) {
        loginBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        try { loginBtn.focus(); } catch (e) { /* bỏ qua */ }
      }
      showToast('Hãy đăng nhập bằng Google để dùng AI tách đề.', 'error');
      return;
    }

    var limit = Number(window.AzotaSupabase.AI_TEXT_LIMIT) || 30000;
    if (raw.length > limit) {
      setAiStatus(statusEl, 'Văn bản dài ' + raw.length.toLocaleString('vi-VN') + ' ký tự, vượt giới hạn ' +
        limit.toLocaleString('vi-VN') + ' ký tự mỗi lần dùng AI. Hãy chia nhỏ đề hoặc dùng cách đọc thường.', 'error');
      return;
    }

    var seq = ++state.aiSeq;
    state.aiLoading = true;
    state.aiTextLoading = source === 'ai-text';
    setAiStatus(statusEl, 'AI đang đọc và tách đề... Quá trình này thường mất 10–30 giây.', 'loading');
    updateAiButtons();

    window.AzotaSupabase.parseExamWithAI(raw, { source: source }).then(function (result) {
      if (seq !== state.aiSeq) return;
      state.aiLoading = false;
      state.aiTextLoading = false;
      var count = Array.isArray(result.questions) ? result.questions.length : 0;
      setAiStatus(statusEl, '✅ AI đã tách ' + count + ' câu. Hãy kiểm tra kỹ nội dung và đáp án ở bước 2.', 'success');
      updateAiButtons();
      applyParsedExam(
        { title: result.title, questions: result.questions, issues: [] },
        source === 'ai-text'
          ? { sourceLabel: 'văn bản thô (AI)', method: 'ai' }
          : { fileName: meta.fileName || state.docxFileName || 'file .docx', method: 'ai' }
      );
      showToast('AI đã tách xong ' + count + ' câu.', 'success');
    }).catch(function (err) {
      if (seq !== state.aiSeq) return;
      state.aiLoading = false;
      state.aiTextLoading = false;
      updateAiButtons();
      var message = err && err.message ? err.message : String(err);
      setAiStatus(statusEl, '❌ ' + message, 'error');
      showToast('AI chưa tách được đề. Xem chi tiết thông báo phía trên.', 'error');
    });
  }

  function handleAiParse() {
    if (!window.CustomBuilder) {
      showParseFeedback('Không tải được <code>custom-builder.js</code>. Hãy tải lại trang rồi thử lại.', 'error');
      return;
    }
    var text = els.aiText.value.trim();
    if (!text) {
      showParseFeedback('Hãy dán văn bản đã chuyển sang định dạng thẻ trước khi bấm phân tích.', 'error');
      els.aiText.focus();
      return;
    }
    try {
      var exam = window.CustomBuilder.parseTaggedText(text);
      applyParsedExam(exam, { sourceLabel: 'văn bản AI' });
    } catch (err) {
      showParseFeedback('Không phân tích được văn bản: ' + escapeHtml(err && err.message ? err.message : String(err)), 'error');
    }
  }

  // ---------------------------------------------------------------------------
  // Xuất bản
  // ---------------------------------------------------------------------------
  function buildCurrentExam() {
    var title = els.titleInput.value.trim() || 'Đề tự tạo';
    state.exam.title = title;
    return { title: title, questions: state.exam.questions };
  }

  function handlePublish() {
    if (state.saving) return;

    if (!state.exam || !state.exam.questions || !state.exam.questions.length) {
      showToast('Hãy tải file .docx hoặc dán văn bản để có câu hỏi trước khi xuất bản.', 'error');
      els.sourceStep.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    var info = getCompleteness();
    if (!info.ready) {
      state.publishAttempted = true;
      updateCompletenessUI();
      updatePublishAlert(info, true);
      if (info.missing.length) {
        showToast('Còn thiếu đáp án ở ' + info.missing.length + ' câu. Đã khoanh đỏ các câu cần bổ sung.', 'error');
      } else {
        showToast('Còn ' + info.structural.length + ' câu lỗi cấu trúc cần sửa trong file.', 'error');
      }
      return;
    }

    state.publishAttempted = false;
    els.publishAlert.innerHTML = '';
    syncMissingHighlights(info);

    if (!state.configured) {
      setPublishMessage('⚙️ <strong>Chưa cấu hình Supabase.</strong> Đề đã đủ đáp án và sẵn sàng xuất bản, nhưng trang chưa thể lưu link. Quản trị viên hãy điền <code>url</code> và <code>anonKey</code> trong <code>supabase-client.js</code> (hoặc <code>window.AZOTA_SUPABASE_CONFIG</code>) rồi tải lại trang. Xem hướng dẫn trong <a href="HUONG-DAN-SUPABASE.md" target="_blank" rel="noopener">HUONG-DAN-SUPABASE.md</a>.', 'warn');
      els.publishAlert.scrollIntoView({ behavior: 'smooth', block: 'center' });
      showToast('Chưa cấu hình Supabase nên chưa thể lấy link. Đề vẫn đủ đáp án và sẵn sàng.', 'error');
      return;
    }

    if (!state.user) {
      setPublishMessage('🔐 Bạn cần <strong>đăng nhập bằng Google</strong> trước khi xuất bản đề. Bấm nút đăng nhập ở góc trên bên phải.', 'warn');
      var loginBtn = els.auth.querySelector('[data-auth-action="login"]');
      if (loginBtn) {
        loginBtn.scrollIntoView({ behavior: 'smooth', block: 'center' });
        try { loginBtn.focus(); } catch (e) { /* bỏ qua */ }
      }
      showToast('Hãy đăng nhập bằng Google để lưu đề và lấy link chia sẻ.', 'error');
      return;
    }

    var examPayload = buildCurrentExam();
    var timeValue = els.timeInput.value.trim();
    state.saving = true;
    updatePublishButton();
    setPublishMessage('⏳ Đang lưu đề lên Supabase...', 'info');

    var request = state.editingId
      ? window.AzotaSupabase.updateExam(state.editingId, examPayload, { timeLimit: timeValue || null })
      : window.AzotaSupabase.saveExam(examPayload, { timeLimit: timeValue || null });

    request.then(function (saved) {
      state.saving = false;
      state.editingId = saved && saved.id ? saved.id : state.editingId;
      var shareUrl = window.AzotaSupabase.getShareUrl(state.editingId, 'de.html');
      state.published = { id: state.editingId, url: shareUrl };
      setPublishMessage('', 'info');
      updateCompletenessUI();
      renderPublishResult();
      showToast('Đã xuất bản đề. Link chia sẻ đã sẵn sàng!', 'success');
      if (state.user) loadMyExams();
      setTimeout(function () {
        var result = document.getElementById('builder-publish-result');
        if (result) result.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 50);
    }).catch(function (err) {
      state.saving = false;
      updateCompletenessUI();
      setPublishMessage('❌ <strong>Xuất bản thất bại:</strong> ' + escapeHtml(err && err.message ? err.message : String(err)), 'error');
      els.publishAlert.scrollIntoView({ behavior: 'smooth', block: 'center' });
      showToast('Xuất bản thất bại. Xem chi tiết thông báo phía trên.', 'error');
    });
  }

  function renderPublishResult() {
    if (!state.published) {
      els.publishResult.innerHTML = '';
      return;
    }
    var url = state.published.url;
    els.publishResult.innerHTML =
      '<div class="builder-result" id="builder-publish-result">' +
        '<h3>✅ Đề đã được xuất bản!</h3>' +
        '<p>Chia sẻ link dưới đây để học sinh làm bài. Link có dạng <code>de.html?id=...</code>.</p>' +
        '<div class="builder-link-row">' +
          '<input id="share-url-input" class="builder-link-input" type="text" readonly value="' + escapeHtml(url) + '" aria-label="Link đề đã xuất bản" />' +
          '<button type="button" class="btn btn-primary" id="copy-share-btn">📋 Copy Link</button>' +
          '<a class="btn btn-outline" id="open-share-link" href="' + escapeHtml(url) + '" target="_blank" rel="noopener">▶ Mở làm thử</a>' +
        '</div>' +
        '<div class="builder-result-meta">Mã đề: <code>' + escapeHtml(state.published.id) + '</code> · ' +
          '<button type="button" class="builder-link-btn" id="goto-mine-btn">Xem trong “Đề của tôi”</button>' +
        '</div>' +
      '</div>';

    var copyBtn = document.getElementById('copy-share-btn');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        copyText(url).then(function (ok) {
          if (ok) {
            copyBtn.textContent = '✓ Đã copy';
            setTimeout(function () { copyBtn.textContent = '📋 Copy Link'; }, 1600);
            showToast('Đã copy link đề.', 'success');
          } else {
            var input = document.getElementById('share-url-input');
            if (input) { input.focus(); input.select(); }
            showToast('Không tự copy được. Link đã được chọn, hãy bấm Ctrl+C.', 'error');
          }
        });
      });
    }

    var gotoMine = document.getElementById('goto-mine-btn');
    if (gotoMine) {
      gotoMine.addEventListener('click', function () {
        els.mineStep.scrollIntoView({ behavior: 'smooth', block: 'start' });
        if (state.configured && state.user) loadMyExams();
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Đăng nhập / Đề của tôi
  // ---------------------------------------------------------------------------
  function renderAuth() {
    if (!els.auth) return;
    if (!state.configured) {
      els.auth.innerHTML = '<button type="button" class="btn btn-outline btn-sm" data-auth-action="login" title="Cần cấu hình Supabase trước">🔐 Đăng nhập Google</button>';
      return;
    }
    if (!state.user) {
      els.auth.innerHTML = '<button type="button" class="btn btn-outline btn-sm" data-auth-action="login">🔐 Đăng nhập Google</button>';
      return;
    }
    var meta = state.user.user_metadata || {};
    var name = meta.full_name || meta.name || state.user.email || 'Tài khoản Google';
    var avatar = meta.avatar_url || meta.picture || '';
    var avatarHtml = avatar
      ? '<img class="builder-avatar" src="' + escapeHtml(avatar) + '" alt="" referrerpolicy="no-referrer" ' +
        'onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'inline-flex\';" />' +
        '<span class="builder-avatar builder-avatar-fallback" style="display:none">' + escapeHtml(initials(name)) + '</span>'
      : '<span class="builder-avatar builder-avatar-fallback">' + escapeHtml(initials(name)) + '</span>';
    els.auth.innerHTML =
      '<div class="builder-user">' +
        avatarHtml +
        '<span class="builder-user-name" title="' + escapeHtml(name) + '">' + escapeHtml(name) + '</span>' +
        '<button type="button" class="btn btn-outline btn-sm" data-auth-action="logout">Đăng xuất</button>' +
      '</div>';
  }

  function renderMineBody() {
    if (!els.mineBody) return;

    if (!state.configured) {
      els.mineBody.innerHTML =
        '<div class="builder-alert is-warn">⚙️ <span><strong>Chưa cấu hình Supabase.</strong> Bạn vẫn có thể tải <code>.docx</code> và nhập đáp án ở mục 1–2. ' +
        'Sau khi quản trị viên điền <code>url</code> + <code>anonKey</code> trong <code>supabase-client.js</code>, đăng nhập Google và danh sách đề sẽ hoạt động. ' +
        'Xem <a href="HUONG-DAN-SUPABASE.md" target="_blank" rel="noopener">HUONG-DAN-SUPABASE.md</a>.</span></div>';
      return;
    }

    if (!state.user) {
      els.mineBody.innerHTML =
        (state.authError ? '<div class="builder-alert is-error"><span>' + escapeHtml(state.authError) + '</span></div>' : '') +
        '<div class="builder-empty">' +
          '<p>Đăng nhập bằng Google để lưu đề và quản lý các link đã chia sẻ.</p>' +
          '<button type="button" class="btn btn-primary" data-mine-action="login">🔐 Đăng nhập bằng Google</button>' +
        '</div>';
      return;
    }

    if (state.examsLoading) {
      els.mineBody.innerHTML = '<div class="builder-empty">Đang tải danh sách đề...</div>';
      return;
    }

    if (state.examsError) {
      els.mineBody.innerHTML =
        '<div class="builder-alert is-error"><span>' + escapeHtml(state.examsError) + '</span></div>' +
        '<div style="margin-top:10px"><button type="button" class="btn btn-outline btn-sm" data-mine-action="retry">↻ Thử lại</button></div>';
      return;
    }

    if (!state.exams.length) {
      els.mineBody.innerHTML = '<div class="builder-empty">Bạn chưa có đề nào. Hãy tải file .docx ở mục 1 để tạo đề đầu tiên.</div>';
      return;
    }

    els.mineBody.innerHTML = '<div class="builder-exam-list">' + state.exams.map(function (exam) {
      var metaParts = [exam.questionCount + ' câu'];
      if (exam.timeLimit) metaParts.push(exam.timeLimit + ' phút');
      if (exam.updatedAt) metaParts.push('Cập nhật ' + formatDate(exam.updatedAt));
      return '<div class="builder-exam-row">' +
        '<div class="builder-exam-info">' +
          '<div class="builder-exam-title">' + escapeHtml(exam.title || 'Đề tự tạo') +
            (state.editingId === exam.id ? ' <span class="builder-chip">Đang sửa</span>' : '') +
          '</div>' +
          '<div class="builder-exam-meta">' + escapeHtml(metaParts.join(' · ')) + '</div>' +
        '</div>' +
        '<div class="builder-exam-actions">' +
          '<button type="button" class="btn btn-soft btn-sm" data-mine-action="copy" data-exam-id="' + escapeHtml(exam.id) + '">📋 Copy link</button>' +
          '<button type="button" class="btn btn-outline btn-sm" data-mine-action="edit" data-exam-id="' + escapeHtml(exam.id) + '">✏️ Sửa</button>' +
          '<button type="button" class="btn btn-outline btn-sm builder-btn-danger" data-mine-action="delete" data-exam-id="' + escapeHtml(exam.id) + '">🗑 Xóa</button>' +
        '</div>' +
      '</div>';
    }).join('') + '</div>';
  }

  function loadMyExams() {
    if (!state.configured || !state.user) {
      state.examsLoading = false;
      renderMineBody();
      return;
    }
    var userId = state.user.id;
    state.examsLoading = true;
    state.examsError = '';
    renderMineBody();
    window.AzotaSupabase.listMyExams().then(function (exams) {
      if (!state.user || state.user.id !== userId) return;
      state.exams = Array.isArray(exams) ? exams : [];
      state.examsLoading = false;
      renderMineBody();
    }).catch(function (err) {
      if (!state.user || state.user.id !== userId) return;
      state.exams = [];
      state.examsLoading = false;
      state.examsError = err && err.message ? err.message : 'Không tải được danh sách đề.';
      renderMineBody();
    });
  }

  function applySession(session) {
    var user = session && session.user ? session.user : null;
    var nextId = user ? user.id : '';
    var prevId = state.user ? state.user.id : '';
    state.user = user;
    if (user) state.authError = '';
    renderAuth();
    if (nextId !== prevId) {
      if (state.editingId || state.published) {
        state.editingId = '';
        state.published = null;
        if (els.publishResult) els.publishResult.innerHTML = '';
        updatePublishButton();
      }
      if (user) {
        loadMyExams();
      } else {
        state.exams = [];
        state.examsError = '';
        state.examsLoading = false;
        renderMineBody();
      }
    }
  }

  function initAuthSession() {
    if (!state.configured || !window.AzotaSupabase) return;
    window.AzotaSupabase.getSession().then(function (session) {
      applySession(session);
    }).catch(function (err) {
      state.authError = err && err.message ? err.message : 'Không đọc được phiên đăng nhập.';
      state.user = null;
      renderAuth();
      renderMineBody();
    });

    try {
      state.authUnsub = window.AzotaSupabase.onAuthStateChange(function (event, session) {
        applySession(session);
      });
    } catch (err) {
      if (!state.authError) {
        state.authError = err && err.message ? err.message : 'Không theo dõi được trạng thái đăng nhập.';
        renderMineBody();
      }
    }
  }

  function handleLogin() {
    state.authError = '';
    renderMineBody();
    if (!state.configured) {
      var msg = 'Chưa cấu hình Supabase. Hãy điền url và anonKey trong supabase-client.js (hoặc window.AZOTA_SUPABASE_CONFIG) rồi tải lại trang.';
      state.authError = msg;
      renderMineBody();
      showToast(msg, 'error');
      return;
    }
    if (!window.AzotaSupabase) {
      showToast('Không tải được supabase-client.js.', 'error');
      return;
    }
    window.AzotaSupabase.signInWithGoogle().catch(function (err) {
      state.authError = err && err.message ? err.message : 'Không bắt đầu được đăng nhập Google.';
      renderMineBody();
      showToast(state.authError, 'error');
    });
  }

  function handleLogout() {
    if (!window.AzotaSupabase) return;
    window.AzotaSupabase.signOut().then(function () {
      state.user = null;
      state.exams = [];
      state.examsError = '';
      state.examsLoading = false;
      state.authError = '';
      renderAuth();
      renderMineBody();
      showToast('Đã đăng xuất.', 'success');
    }).catch(function (err) {
      state.authError = err && err.message ? err.message : 'Không đăng xuất được.';
      renderMineBody();
      showToast(state.authError, 'error');
    });
  }

  function findExam(id) {
    return state.exams.filter(function (exam) { return exam.id === id; })[0] || null;
  }

  function handleCopyExam(id) {
    if (!window.AzotaSupabase) return;
    var exam = findExam(id);
    var url = window.AzotaSupabase.getShareUrl(id, 'de.html');
    copyText(url).then(function (ok) {
      if (ok) showToast('Đã copy link' + (exam && exam.title ? ': ' + exam.title : '.'), 'success');
      else showToast('Không tự copy được link. Hãy mở đề và copy từ ô link.', 'error');
    });
  }

  function handleEditExam(id) {
    if (!window.AzotaSupabase) return;
    showToast('Đang tải đề để sửa...', 'info');
    window.AzotaSupabase.loadExam(id).then(function (loaded) {
      if (!loaded) {
        showToast('Không tìm thấy đề hoặc bạn không có quyền sửa.', 'error');
        return;
      }
      if (!Array.isArray(loaded.questions) || !loaded.questions.length) {
        showToast('Đề này không có câu hỏi hợp lệ để sửa.', 'error');
        return;
      }
      applyParsedExam({
        title: loaded.title,
        questions: loaded.questions,
        issues: []
      }, {
        editingId: loaded.id,
        timeLimit: loaded.timeLimit || '',
        sourceLabel: 'đề đã lưu'
      });
      showToast('Đang sửa đề “' + (loaded.title || 'Đề tự tạo') + '”.', 'info');
    }).catch(function (err) {
      showToast('Không tải được đề: ' + (err && err.message ? err.message : String(err)), 'error');
    });
  }

  function handleDeleteExam(id) {
    if (!window.AzotaSupabase) return;
    var exam = findExam(id);
    var title = exam && exam.title ? exam.title : 'đề này';
    if (!window.confirm('Xóa đề “' + title + '”? Link đã chia sẻ sẽ không mở được nữa.')) return;

    window.AzotaSupabase.deleteExam(id).then(function () {
      showToast('Đã xóa đề.', 'success');
      if (state.editingId === id) {
        state.editingId = '';
        state.published = null;
        els.publishResult.innerHTML = '';
        updateCompletenessUI();
        showToast('Đã xóa đề khỏi danh sách. Nội dung vẫn được giữ trong trình soạn để bạn có thể xuất bản lại nếu muốn.', 'info');
      }
      loadMyExams();
    }).catch(function (err) {
      showToast('Không xóa được đề: ' + (err && err.message ? err.message : String(err)), 'error');
    });
  }

  // ---------------------------------------------------------------------------
  // Reset / sự kiện
  // ---------------------------------------------------------------------------
  function resetBuilder() {
    if (state.exam && state.exam.questions && state.exam.questions.length) {
      if (!window.confirm('Xóa nội dung đang soạn và bắt đầu đề mới?')) return;
    }
    state.exam = null;
    state.editingId = '';
    state.published = null;
    state.publishAttempted = false;
    state.saving = false;
    state.sourceName = '';
    state.aiSeq += 1;
    state.aiLoading = false;
    state.aiTextLoading = false;
    state.docxRawText = '';
    state.docxFileName = '';
    els.previewStep.classList.add('de-hidden');
    els.bottombar.classList.add('de-hidden');
    document.body.classList.remove('has-builder-bar');
    els.previewList.innerHTML = '';
    els.publishResult.innerHTML = '';
    els.publishAlert.innerHTML = '';
    els.parseFeedback.innerHTML = '';
    els.parseIssuesWrap.classList.add('de-hidden');
    els.parseIssuesList.innerHTML = '';
    els.docxFileMeta.textContent = '';
    els.docxParseStatus.textContent = '';
    els.titleInput.value = '';
    els.timeInput.value = '';
    els.aiText.value = '';
    setAiStatus(els.aiParseStatus, '', '');
    setAiStatus(els.aiTextAiStatus, '', '');
    updateAiButtons();
    els.statusText.textContent = 'Chưa có câu hỏi';
    els.bottombarStatus.textContent = 'Chưa có câu hỏi';
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast('Đã bắt đầu đề mới.', 'info');
  }

  function bindEvents() {
    els.tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        var target = tab.getAttribute('data-tab');
        state.activeTab = target;
        els.tabs.forEach(function (t) {
          var active = t === tab;
          t.classList.toggle('active', active);
          t.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        els.panelDocx.classList.toggle('de-hidden', target !== 'docx');
        els.panelAi.classList.toggle('de-hidden', target !== 'ai');
      });
    });

    els.docxInput.addEventListener('change', function () {
      var file = els.docxInput.files && els.docxInput.files[0];
      els.docxInput.value = '';
      if (file) handleFile(file);
    });

    ['dragenter', 'dragover'].forEach(function (evt) {
      els.docxDropzone.addEventListener(evt, function (e) {
        e.preventDefault();
        e.stopPropagation();
        els.docxDropzone.classList.add('is-dragover');
      });
    });
    ['dragleave', 'dragend'].forEach(function (evt) {
      els.docxDropzone.addEventListener(evt, function (e) {
        e.preventDefault();
        e.stopPropagation();
        els.docxDropzone.classList.remove('is-dragover');
      });
    });
    els.docxDropzone.addEventListener('drop', function (e) {
      e.preventDefault();
      e.stopPropagation();
      els.docxDropzone.classList.remove('is-dragover');
      var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleFile(file);
    });
    els.docxDropzone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        els.docxInput.click();
      }
    });

    els.parseAiBtn.addEventListener('click', handleAiParse);
    if (els.aiRetryBtn) {
      els.aiRetryBtn.addEventListener('click', function () {
        if (!state.docxRawText.trim()) {
          setAiStatus(els.aiParseStatus, 'Hãy tải file .docx trước khi dùng AI.', 'error');
          return;
        }
        runAiParse(state.docxRawText, { source: 'docx', fileName: state.docxFileName });
      });
    }
    if (els.aiAutoToggle) {
      els.aiAutoToggle.addEventListener('change', function () {
        state.aiAuto = !!els.aiAutoToggle.checked;
        if (state.aiAuto && state.docxRawText.trim() && !state.aiLoading && !state.exam) {
          runAiParse(state.docxRawText, { source: 'docx', fileName: state.docxFileName, auto: true });
        }
      });
    }
    if (els.aiTextAiBtn) {
      els.aiTextAiBtn.addEventListener('click', function () {
        runAiParse(els.aiText.value, { source: 'ai-text' });
      });
    }
    els.copyPromptBtn.addEventListener('click', function () {
      if (!window.CustomBuilder) return;
      copyText(window.CustomBuilder.getPromptTemplate()).then(function (ok) {
        showToast(ok ? 'Đã sao chép prompt mẫu. Hãy dán vào AI cùng nội dung đề.' : 'Không copy được prompt.', ok ? 'success' : 'error');
      });
    });

    els.previewList.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-action]');
      if (!btn || !state.exam) return;
      var index = Number(btn.getAttribute('data-q'));
      var q = state.exam.questions[index];
      if (!q) return;
      var action = btn.getAttribute('data-action');

      if (action === 'mcq') {
        q.correct = btn.getAttribute('data-key');
        var card = btn.closest('.builder-q');
        if (card) {
          card.querySelectorAll('[data-action="mcq"]').forEach(function (b) {
            var selected = b.getAttribute('data-key') === q.correct;
            b.classList.toggle('is-selected', selected);
            b.setAttribute('aria-pressed', selected ? 'true' : 'false');
          });
        }
        afterQuestionEdited(index);
      } else if (action === 'tf') {
        var key = btn.getAttribute('data-key');
        var val = btn.getAttribute('data-val') === 'true';
        var stmt = (q.statements || []).filter(function (s) { return s.key === key; })[0];
        if (stmt) stmt.correct = val;
        var tfCard = btn.closest('.builder-q');
        var row = tfCard && tfCard.querySelector('[data-tf-row="' + key + '"]');
        if (row) {
          row.classList.remove('is-unset');
          row.classList.add('is-answered');
          row.querySelectorAll('[data-action="tf"]').forEach(function (b) {
            var bVal = b.getAttribute('data-val') === 'true';
            var active = bVal === val;
            b.classList.toggle('is-true', active && bVal === true);
            b.classList.toggle('is-false', active && bVal === false);
            b.setAttribute('aria-pressed', active ? 'true' : 'false');
          });
        }
        afterQuestionEdited(index);
      }
    });

    els.previewList.addEventListener('input', function (e) {
      var input = e.target.closest('[data-action="short"]');
      if (!input || !state.exam) return;
      var index = Number(input.getAttribute('data-q'));
      var q = state.exam.questions[index];
      if (!q) return;
      q.correct = input.value;
      input.classList.remove('is-missing');
      afterQuestionEdited(index);
    });

    els.titleInput.addEventListener('input', function () {
      if (state.exam) state.exam.title = els.titleInput.value;
    });

    els.publishBtn.addEventListener('click', handlePublish);
    els.resetBtn.addEventListener('click', resetBuilder);
    els.refreshExamsBtn.addEventListener('click', function () {
      if (!state.configured) {
        showToast('Chưa cấu hình Supabase nên chưa tải được danh sách đề.', 'error');
        return;
      }
      if (!state.user) {
        showToast('Hãy đăng nhập bằng Google để tải danh sách đề.', 'error');
        return;
      }
      loadMyExams();
    });

    els.auth.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-auth-action]');
      if (!btn) return;
      if (btn.getAttribute('data-auth-action') === 'login') handleLogin();
      else if (btn.getAttribute('data-auth-action') === 'logout') handleLogout();
    });

    els.mineBody.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-mine-action]');
      if (!btn) return;
      var action = btn.getAttribute('data-mine-action');
      if (action === 'login') { handleLogin(); return; }
      if (action === 'retry') { loadMyExams(); return; }
      var id = btn.getAttribute('data-exam-id');
      if (!id) return;
      if (action === 'copy') handleCopyExam(id);
      else if (action === 'edit') handleEditExam(id);
      else if (action === 'delete') handleDeleteExam(id);
    });
  }

  function renderConfigBanner() {
    if (!els.configBanner) return;
    var messages = [];
    var type = 'warn';
    if (!window.AzotaSupabase) {
      type = 'error';
      messages.push('Không tải được <code>supabase-client.js</code>. Các chức năng đăng nhập và xuất bản link sẽ không hoạt động.');
    }
    if (!window.CustomBuilder) {
      type = 'error';
      messages.push('Không tải được <code>custom-builder.js</code>. Không thể đọc file .docx hoặc phân tích văn bản.');
    }
    if (!state.configured && window.AzotaSupabase) {
      messages.push('⚙️ <strong>Chế độ chạy thử:</strong> chưa cấu hình Supabase. Bạn vẫn có thể tải .docx và nhập đáp án; đăng nhập và xuất bản link sẽ hoạt động sau khi điền <code>url</code> + <code>anonKey</code> trong <code>supabase-client.js</code> (xem <a href="HUONG-DAN-SUPABASE.md" target="_blank" rel="noopener">HUONG-DAN-SUPABASE.md</a>).');
    }
    if (!messages.length) {
      els.configBanner.classList.add('de-hidden');
      return;
    }
    els.configBanner.className = 'builder-alert is-' + type;
    els.configBanner.innerHTML = '<span>' + messages.join('<br>') + '</span>';
    els.configBanner.classList.remove('de-hidden');
  }

  function init() {
    els = {
      auth: $('builder-auth'),
      configBanner: $('builder-config-banner'),
      sourceStep: $('builder-source-step'),
      previewStep: $('builder-preview-step'),
      mineStep: $('builder-mine-step'),
      tabs: Array.prototype.slice.call(document.querySelectorAll('.builder-tab')),
      panelDocx: $('panel-docx'),
      panelAi: $('panel-ai'),
      docxDropzone: $('docx-dropzone'),
      docxInput: $('docx-file-input'),
      docxFileMeta: $('docx-file-meta'),
      docxParseStatus: $('docx-parse-status'),
      aiRetryBtn: $('ai-retry-btn'),
      aiAutoToggle: $('ai-auto-toggle'),
      aiParseStatus: $('ai-parse-status'),
      aiText: $('ai-text-input'),
      parseAiBtn: $('parse-ai-btn'),
      aiTextAiBtn: $('parse-ai-text-ai-btn'),
      aiTextAiStatus: $('ai-text-parse-status'),
      copyPromptBtn: $('copy-prompt-btn'),
      parseFeedback: $('parse-feedback'),
      parseIssuesWrap: $('parse-issues-wrap'),
      parseIssuesSummary: $('parse-issues-summary'),
      parseIssuesList: $('parse-issues-list'),
      titleInput: $('exam-title-input'),
      timeInput: $('exam-time-input'),
      statusText: $('builder-status-text'),
      statusSub: $('builder-status-sub'),
      progressFill: $('builder-progress-fill'),
      typeChips: $('builder-type-chips'),
      publishAlert: $('publish-alert'),
      publishResult: $('publish-result'),
      previewList: $('builder-preview-list'),
      resetBtn: $('reset-builder-btn'),
      refreshExamsBtn: $('refresh-exams-btn'),
      mineBody: $('builder-mine-body'),
      bottombar: $('builder-bottombar'),
      bottombarStatus: $('builder-bottombar-status'),
      publishBtn: $('publish-btn'),
      toast: $('builder-toast')
    };

    state.configured = !!(window.AzotaSupabase && typeof window.AzotaSupabase.isConfigured === 'function' && window.AzotaSupabase.isConfigured());

    renderConfigBanner();
    renderAuth();
    renderMineBody();
    bindEvents();
    updatePublishButton();
    updateAiButtons();

    if (!window.mammoth || typeof window.mammoth.convertToHtml !== 'function') {
      setDocxStatus('Không tải được Mammoth.js từ CDN — cần kết nối mạng để đọc file .docx.');
    }

    if (state.configured) initAuthSession();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
