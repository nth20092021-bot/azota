/* Azotôm — Tạo đề & Chia sẻ link (không bắt đăng nhập Google)
 * Phụ thuộc: theme.js, styles.css, tao-de.css,
 *            mammoth.js (CDN), custom-builder.js, supabase-client.js
 */
(function () {
  'use strict';

  var LOCAL_EXAMS_KEY = 'azota_my_exams_v1';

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
    exams: [],
    exam: null,
    editingId: '',
    sourceName: '',
    parsing: false,
    saving: false,
    publishAttempted: false,
    published: null
  };

  var toastTimer = null;
  var copyPromptTimer = null;
  var pendingImgIndex = -1;
  var qImgInput = null;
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

  function foldVN(value) {
    return String(value == null ? '' : value)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D');
  }

  var MISSING_IMG_RE = /\[\s*thieu\s*anh\s*\]/i;
  var MISSING_IMG_REPLACE_RE = /\[\s*thi[eêếệềểễ]u\s*[aảáàạã]nh\s*\]/gi;

  function hasMissingImageText(text) {
    return MISSING_IMG_RE.test(foldVN(text));
  }

  function hasMissingImageTag(q) {
    if (!q || q.image) return false;
    if (hasMissingImageText(q.prompt) || hasMissingImageText(q.passage)) return true;
    if (Array.isArray(q.options) && q.options.some(function (o) { return o && hasMissingImageText(o.text); })) return true;
    if (Array.isArray(q.statements) && q.statements.some(function (s) { return s && hasMissingImageText(s.text); })) return true;
    return false;
  }

  function stripMissingImageTag(value) {
    return String(value == null ? '' : value)
      .replace(MISSING_IMG_REPLACE_RE, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function stripMissingImageFromQuestion(q) {
    if (!q) return;
    if (q.prompt) q.prompt = stripMissingImageTag(q.prompt);
    if (q.passage) q.passage = stripMissingImageTag(q.passage);
    if (Array.isArray(q.options)) {
      q.options.forEach(function (o) {
        if (o && o.text) o.text = stripMissingImageTag(o.text);
      });
    }
    if (Array.isArray(q.statements)) {
      q.statements.forEach(function (s) {
        if (s && s.text) s.text = stripMissingImageTag(s.text);
      });
    }
  }

  function formatRichText(value) {
    return escapeHtml(value)
      .replace(/X\^([A-Za-z])/g, 'X<sup>$1</sup>')
      .replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/g, '<u class="q-underline">$1</u>')
      .replace(MISSING_IMG_REPLACE_RE, '<span class="builder-missing-img-tag">⚠ Thiếu ảnh</span>');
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

  function showToast(message, type) {
    if (!els.toast) return;
    els.toast.textContent = String(message || '');
    els.toast.className = 'builder-toast show' + (type === 'error' ? ' is-error' : type === 'success' ? ' is-success' : '');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      els.toast.classList.remove('show');
    }, 2800);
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
  // Lưu danh sách đề cục bộ (localStorage) — không cần đăng nhập Google
  // ---------------------------------------------------------------------------
  function readLocalExams() {
    try {
      var raw = localStorage.getItem(LOCAL_EXAMS_KEY);
      var list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }

  function writeLocalExams(list) {
    try {
      localStorage.setItem(LOCAL_EXAMS_KEY, JSON.stringify(list));
    } catch (e) { /* bỏ qua nếu đầy bộ nhớ */ }
  }

  function upsertLocalExam(item) {
    var list = readLocalExams().filter(function (x) { return x && x.id !== item.id; });
    list.unshift(item);
    writeLocalExams(list);
    state.exams = list;
  }

  function removeLocalExam(id) {
    var list = readLocalExams().filter(function (x) { return x && x.id !== id; });
    writeLocalExams(list);
    state.exams = list;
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
      if (isAnswerComplete(q)) {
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
      els.statusText.textContent = 'Đáp án: ' + info.complete + '/' + info.total + ' (thiếu ' + info.missing.length + ')';
    } else if (info.structural.length) {
      els.statusText.textContent = 'Đáp án: ' + info.complete + '/' + info.total + ' (lỗi cấu trúc ' + info.structural.length + ')';
    } else {
      els.statusText.textContent = 'Sẵn sàng xuất bản (' + info.complete + '/' + info.total + ')';
    }

    els.statusSub.textContent = info.total
      ? info.byType.mcq.total + ' TN · ' + info.byType.true_false.total + ' Đ/S · ' + info.byType.short_answer.total + ' TLN'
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
    if (info.missing.length > 0) {
      chips.push(
        '<button type="button" class="builder-chip is-warn is-jump" data-action="jump-missing-ans" title="Nhấn để chuyển tới câu thiếu đáp án">' +
          '⚠ Thiếu đáp án: ' + info.missing.length + ' · Đi tới →' +
        '</button>'
      );
    }
    var missingImgCount = (state.exam && Array.isArray(state.exam.questions) ? state.exam.questions : []).filter(hasMissingImageTag).length;
    if (missingImgCount > 0) {
      chips.push(
        '<button type="button" class="builder-chip is-warn is-jump" data-action="jump-missing-img" title="Nhấn để chuyển tới câu thiếu ảnh">' +
          '⚠ Thiếu ảnh: ' + missingImgCount + ' · Đi tới →' +
        '</button>'
      );
    }
    els.typeChips.innerHTML = chips.join('');

    els.bottombarStatus.className = 'builder-bottombar-status ' + (info.ready ? 'is-ready' : info.missing.length ? 'is-missing' : '');
    els.bottombarStatus.textContent = els.statusText.textContent;
    els.bottombarStatus.title = info.missing.length ? 'Nhấn để chuyển tới câu thiếu đáp án' : '';

    updatePublishButton();
    if (state.publishAttempted) syncMissingHighlights(info);
    return info;
  }

  function updatePublishButton() {
    if (!els.publishBtn) return;
    els.publishBtn.disabled = state.saving || !(state.exam && state.exam.questions && state.exam.questions.length);
    els.publishBtn.textContent = state.saving
      ? 'Đang lưu...'
      : (state.editingId ? 'Lưu cập nhật' : 'Xuất bản & Lấy link');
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
      setPublishMessage('Đã đủ đáp án ' + info.total + '/' + info.total + ' câu.', 'success');
      return;
    }

    var parts = [];
    if (info.missing.length) {
      var missingLinks = info.missing.slice(0, 12).map(function (x) {
        return '<button type="button" class="builder-inline-jump" data-action="jump-q" data-q="' + x.index + '">Câu ' + (x.index + 1) + '</button>';
      }).join(', ');
      if (info.missing.length > 12) missingLinks += ' và ' + (info.missing.length - 12) + ' câu khác';
      parts.push('Thiếu đáp án ở <strong>' + info.missing.length + '</strong> câu: ' + missingLinks);
    }
    if (info.structural.length) {
      var structLinks = info.structural.slice(0, 12).map(function (x) {
        return '<button type="button" class="builder-inline-jump" data-action="jump-q" data-q="' + x.index + '">Câu ' + (x.index + 1) + '</button>';
      }).join(', ');
      if (info.structural.length > 12) structLinks += ' và ' + (info.structural.length - 12) + ' câu khác';
      parts.push('Lỗi cấu trúc ở <strong>' + info.structural.length + '</strong> câu: ' + structLinks);
    }
    setPublishMessage(parts.join('<br>'), 'error');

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
      if (q.type === 'mcq') target = card.querySelector('[data-action="mcq"]');
      else if (q.type === 'true_false') {
        var unset = (q.statements || []).filter(function (s) { return typeof s.correct !== 'boolean'; })[0];
        var key = unset ? unset.key : (q.statements && q.statements[0] && q.statements[0].key);
        if (key) target = card.querySelector('[data-action="tf"][data-key="' + key + '"][data-val="true"]');
      } else if (q.type === 'short_answer') {
        target = card.querySelector('[data-action="short"]');
      }
    }
    if (!target) target = card;
    try { target.focus({ preventScroll: true }); } catch (e) { try { target.focus(); } catch (e2) { /* bỏ qua */ } }
  }

  // ---------------------------------------------------------------------------
  // Render preview
  // ---------------------------------------------------------------------------
  var IMAGE_ICON_SVG =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>' +
      '<circle cx="8.5" cy="8.5" r="1.5"></circle>' +
      '<polyline points="21 15 16 10 5 21"></polyline>' +
    '</svg>';

  function compressImageFile(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//i.test(file.type || '')) {
        reject(new Error('Vui lòng chọn tệp hình ảnh (PNG, JPG, WebP...).'));
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        reject(new Error('Ảnh quá lớn (tối đa 10 MB).'));
        return;
      }
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('Không đọc được ảnh.')); };
      reader.onload = function () {
        var src = String(reader.result || '');
        var img = new Image();
        img.onerror = function () { resolve(src); };
        img.onload = function () {
          try {
            var maxSide = 1000;
            var w = img.naturalWidth || img.width;
            var h = img.naturalHeight || img.height;
            if (!w || !h) { resolve(src); return; }
            var scale = Math.min(1, maxSide / Math.max(w, h));
            var tw = Math.max(1, Math.round(w * scale));
            var th = Math.max(1, Math.round(h * scale));
            var canvas = document.createElement('canvas');
            canvas.width = tw;
            canvas.height = th;
            var ctx = canvas.getContext('2d');
            if (!ctx) { resolve(src); return; }
            var isPng = /image\/png/i.test(file.type || '') && file.size <= 350 * 1024;
            if (!isPng) {
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, tw, th);
            }
            ctx.drawImage(img, 0, 0, tw, th);
            var out = isPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.82);
            resolve(out && out.length < src.length * 1.15 ? out : src);
          } catch (e) {
            resolve(src);
          }
        };
        img.src = src;
      };
      reader.readAsDataURL(file);
    });
  }

  function renderQuestionImageHtml(q, index) {
    if (q && q.image) {
      return (
        '<div class="builder-q-img-wrap">' +
          '<img src="' + escapeHtml(q.image) + '" alt="Hình câu ' + (index + 1) + '" class="builder-q-img" />' +
          '<button type="button" class="builder-q-img-del" data-action="del-img" data-q="' + index + '" title="Xóa ảnh" aria-label="Xóa ảnh câu ' + (index + 1) + '">✕</button>' +
        '</div>'
      );
    }
    if (hasMissingImageTag(q)) {
      return (
        '<div class="builder-missing-img-box">' +
          '<span class="builder-missing-img-hint">Câu này đang thiếu hình ảnh</span>' +
          '<div class="builder-missing-img-actions">' +
            '<button type="button" class="btn btn-soft btn-sm" data-action="add-img" data-q="' + index + '">+ Thêm ảnh</button>' +
            '<button type="button" class="btn btn-outline btn-sm" data-action="toggle-edit-prompt" data-q="' + index + '">✎ Nhập văn bản</button>' +
            '<button type="button" class="btn btn-outline btn-sm" data-action="skip-img" data-q="' + index + '">Bỏ qua ảnh</button>' +
          '</div>' +
        '</div>'
      );
    }
    return '';
  }

  function renderPromptContentHtml(q) {
    if (q && q.prompt) return formatRichText(q.prompt);
    return '<span class="builder-q-prompt-empty">(Chưa có nội dung)</span>';
  }

  function updateCardImage(index) {
    var q = state.exam && state.exam.questions && state.exam.questions[index];
    var card = els.previewList.querySelector('.builder-q[data-q-index="' + index + '"]');
    if (!q || !card) return;
    var needsImg = hasMissingImageTag(q);
    card.classList.toggle('is-missing-img', needsImg);
    var promptEl = card.querySelector('.builder-q-prompt');
    if (promptEl) promptEl.innerHTML = renderPromptContentHtml(q);
    var slot = card.querySelector('.builder-q-img-slot');
    if (slot) slot.innerHTML = renderQuestionImageHtml(q, index);
    var imgBtn = card.querySelector('[data-action="add-img"]');
    if (imgBtn) {
      var hasImg = !!q.image;
      imgBtn.classList.toggle('has-img', hasImg);
      imgBtn.classList.toggle('is-missing-img', needsImg);
      imgBtn.title = hasImg ? 'Đổi hình ảnh' : (needsImg ? 'Thiếu ảnh — bấm để thêm' : 'Thêm hình ảnh');
      imgBtn.setAttribute('aria-label', (hasImg ? 'Đổi hình ảnh câu ' : 'Thêm hình ảnh câu ') + (index + 1));
    }
    updateCompletenessUI();
  }

  function ensureQuestionImageInput() {
    if (qImgInput) return qImgInput;
    qImgInput = document.createElement('input');
    qImgInput.type = 'file';
    qImgInput.accept = 'image/*';
    qImgInput.hidden = true;
    qImgInput.id = 'builder-q-img-input';
    document.body.appendChild(qImgInput);
    qImgInput.addEventListener('change', function () {
      var file = qImgInput.files && qImgInput.files[0];
      var idx = pendingImgIndex;
      qImgInput.value = '';
      pendingImgIndex = -1;
      if (!file || idx < 0 || !state.exam || !state.exam.questions[idx]) return;
      compressImageFile(file).then(function (dataUrl) {
        if (!state.exam || !state.exam.questions[idx]) return;
        var targetQ = state.exam.questions[idx];
        targetQ.image = dataUrl;
        if (hasMissingImageText(targetQ.prompt)) {
          targetQ.prompt = stripMissingImageTag(targetQ.prompt);
          var card = els.previewList.querySelector('.builder-q[data-q-index="' + idx + '"]');
          var textarea = card && card.querySelector('[data-action="edit-prompt"]');
          if (textarea) textarea.value = targetQ.prompt;
        }
        updateCardImage(idx);
        afterQuestionEdited(idx);
        showToast('Đã thêm ảnh cho Câu ' + (idx + 1) + '.', 'success');
      }).catch(function (err) {
        showToast(err && err.message ? err.message : 'Không thêm được ảnh.', 'error');
      });
    });
    return qImgInput;
  }

  function renderQuestionCard(q, index) {
    var type = q && q.type;
    var typeLabel = TYPE_LABELS[type] || 'Không xác định';
    var typeClass = TYPE_BADGES[type] || '';
    var complete = isAnswerComplete(q);
    var errs = structuralErrors(q);
    var hasImg = !!(q && q.image);
    var needsImg = hasMissingImageTag(q);
    var html = [];

    html.push('<article class="builder-q' + (needsImg ? ' is-missing-img' : '') + '" id="builder-q-' + index + '" data-q-index="' + index + '" tabindex="-1">');
    html.push('<div class="builder-q-head">');
    html.push('<div class="builder-q-head-left">');
    html.push('<span class="builder-q-num">Câu ' + (index + 1) + '</span>');
    html.push('<span class="builder-type-badge ' + typeClass + '">' + escapeHtml(typeLabel) + '</span>');
    html.push('</div>');
    html.push('<div class="builder-q-head-right">');
    html.push(
      '<button type="button" class="builder-q-edit-btn" data-action="toggle-edit-prompt" data-q="' + index + '" ' +
        'title="Sửa nội dung câu hỏi" aria-label="Sửa nội dung câu ' + (index + 1) + '">✎</button>'
    );
    html.push(
      '<button type="button" class="builder-q-img-btn' + (hasImg ? ' has-img' : '') + (needsImg ? ' is-missing-img' : '') + '" ' +
        'data-action="add-img" data-q="' + index + '" ' +
        'title="' + (hasImg ? 'Đổi hình ảnh' : (needsImg ? 'Thiếu ảnh — bấm để thêm' : 'Thêm hình ảnh')) + '" ' +
        'aria-label="' + (hasImg ? 'Đổi hình ảnh câu ' : 'Thêm hình ảnh câu ') + (index + 1) + '">' +
        '<span class="builder-q-img-plus" aria-hidden="true">+</span>' +
        IMAGE_ICON_SVG +
      '</button>'
    );
    html.push('<span class="builder-q-state ' + (complete ? 'ok' : 'missing') + '">' + (complete ? '✓ Đủ' : 'Thiếu') + '</span>');
    html.push('</div>');
    html.push('</div>');

    html.push('<div class="builder-q-prompt">' + renderPromptContentHtml(q) + '</div>');
    html.push(
      '<div class="builder-q-prompt-editor de-hidden">' +
        '<textarea class="builder-q-prompt-input" data-action="edit-prompt" data-q="' + index + '" rows="3" ' +
          'placeholder="Nhập hoặc sửa nội dung câu hỏi...">' + escapeHtml((q && q.prompt) || '') + '</textarea>' +
        '<div class="builder-q-prompt-editor-actions">' +
          '<button type="button" class="btn btn-primary btn-sm" data-action="done-edit-prompt" data-q="' + index + '">✓ Xong</button>' +
        '</div>' +
      '</div>'
    );
    html.push('<div class="builder-q-img-slot">' + renderQuestionImageHtml(q, index) + '</div>');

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
            '<span class="builder-opt-mark">✓</span>' +
          '</button>'
        );
      });
      html.push('</div>');
    } else if (type === 'true_false') {
      var statements = Array.isArray(q.statements) ? q.statements : [];
      if (!statements.length) {
        html.push('<div class="builder-empty">Chưa có mệnh đề.</div>');
      } else {
        html.push('<div class="builder-tf-list">');
        statements.forEach(function (stmt) {
          var isSet = typeof stmt.correct === 'boolean';
          html.push('<div class="builder-tf-row ' + (isSet ? 'is-answered' : 'is-unset') + '" data-tf-row="' + escapeHtml(stmt.key) + '">');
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
          html.push('</div></div>');
        });
        html.push('</div>');
      }
    } else if (type === 'short_answer') {
      html.push('<div class="builder-short-row">');
      html.push('<label class="builder-short-label" for="builder-short-' + index + '">Đáp án:</label>');
      html.push(
        '<input id="builder-short-' + index + '" class="builder-short-input" type="text" ' +
          'data-action="short" data-q="' + index + '" autocomplete="off" spellcheck="false" ' +
          'placeholder="Nhập đáp án..." value="' + escapeHtml(q.correct == null ? '' : q.correct) + '" />'
      );
      html.push('</div>');
    } else {
      html.push('<div class="builder-empty">Loại câu không hỗ trợ.</div>');
    }

    if (errs.length) {
      html.push('<div class="builder-q-error"><ul>');
      errs.forEach(function (msg) { html.push('<li>' + escapeHtml(msg) + '</li>'); });
      html.push('</ul></div>');
    }
    html.push('</article>');
    return html.join('');
  }

  function renderPreview() {
    var questions = state.exam && Array.isArray(state.exam.questions) ? state.exam.questions : [];
    els.previewList.innerHTML = questions.map(renderQuestionCard).join('');
  }

  function updateCardState(index) {
    var q = state.exam && state.exam.questions && state.exam.questions[index];
    var card = els.previewList.querySelector('.builder-q[data-q-index="' + index + '"]');
    if (!q || !card) return;
    var complete = isAnswerComplete(q);
    var stateEl = card.querySelector('.builder-q-state');
    if (stateEl) {
      stateEl.className = 'builder-q-state ' + (complete ? 'ok' : 'missing');
      stateEl.textContent = complete ? '✓ Đủ' : 'Thiếu';
    }
  }

  function afterQuestionEdited(index) {
    updateCardState(index);
    var info = updateCompletenessUI();
    if (state.publishAttempted) updatePublishAlert(info, false);
  }

  // ---------------------------------------------------------------------------
  // Đọc .docx & văn bản
  // ---------------------------------------------------------------------------
  function showParseFeedback(html, type) {
    if (!html) {
      els.parseFeedback.innerHTML = '';
      return;
    }
    els.parseFeedback.innerHTML = '<div class="builder-alert is-' + (type || 'info') + '"><span>' + html + '</span></div>';
  }

  function renderIssues(issues) {
    var list = Array.isArray(issues) ? issues.filter(function (i) { return i && i.message; }) : [];
    if (!list.length) {
      els.parseIssuesWrap.classList.add('de-hidden');
      els.parseIssuesList.innerHTML = '';
      return;
    }
    var errors = list.filter(function (i) { return i.level === 'error'; }).length;
    var warnings = list.length - errors;
    els.parseIssuesSummary.textContent = 'Chi tiết: ' +
      (errors ? errors + ' lỗi' : '') +
      (errors && warnings ? ', ' : '') +
      (warnings ? warnings + ' cảnh báo' : '');
    els.parseIssuesList.innerHTML = list.map(function (i) {
      var prefix = i.line ? ('Dòng ' + i.line + ': ') : '';
      return '<li class="' + (i.level === 'error' ? 'is-error' : 'is-warning') + '">' +
        escapeHtml(prefix + i.message) + '</li>';
    }).join('');
    els.parseIssuesWrap.classList.remove('de-hidden');
  }

  function setDocxStatus(text, isError) {
    if (!els.docxParseStatus) return;
    els.docxParseStatus.textContent = text || '';
    els.docxParseStatus.classList.toggle('is-error', !!isError);
  }

  function readFileBuffer(file) {
    if (file && typeof file.arrayBuffer === 'function') return file.arrayBuffer();
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(reader.error || new Error('Không đọc được file.')); };
      reader.readAsArrayBuffer(file);
    });
  }

  function cloneQuestions(questions) {
    return (questions || []).map(function (q, index) {
      var copy = JSON.parse(JSON.stringify(q));
      if (!copy.id) copy.id = 'q' + (index + 1);
      if (!copy.origNum) copy.origNum = index + 1;
      return copy;
    });
  }

  function applyParsedExam(parsed, meta) {
    meta = meta || {};
    var questions = cloneQuestions(parsed && parsed.questions);
    var title = (parsed && parsed.title) || (meta.fileName ? titleFromFile(meta.fileName) : 'Đề tự tạo');
    state.exam = { title: title, questions: questions };
    state.editingId = meta.editingId || '';
    state.published = null;
    var missingImgQuestions = state.exam.questions.filter(hasMissingImageTag);
    if (missingImgQuestions.length) {
      if (!window.confirm('Bạn có chắc chắn muốn bỏ qua ' + missingImgQuestions.length + ' câu đang bị thiếu ảnh không?')) {
        var firstMissingImgIdx = state.exam.questions.findIndex(hasMissingImageTag);
        if (firstMissingImgIdx >= 0) focusQuestion(firstMissingImgIdx, 'missing-img');
        return;
      }
      state.exam.questions.forEach(function (q, idx) {
        if (hasMissingImageTag(q)) {
          stripMissingImageFromQuestion(q);
          updateCardImage(idx);
        }
      });
    }

    state.publishAttempted = false;
    state.sourceName = meta.fileName || meta.sourceLabel || '';

    els.titleInput.value = title;
    if (meta.timeLimit !== undefined) els.timeInput.value = meta.timeLimit === null ? '' : String(meta.timeLimit);
    els.publishResult.innerHTML = '';
    els.publishAlert.innerHTML = '';
    renderIssues((parsed && parsed.issues) || []);

    if (questions.length) {
      var missingImgTotal = questions.filter(hasMissingImageTag).length;
      var msg = 'Đã nhận <strong>' + questions.length + ' câu</strong>.';
      if (missingImgTotal > 0) {
        msg = 'Đã nhận <strong>' + questions.length + ' câu</strong> (<strong>' + missingImgTotal + ' câu thiếu ảnh</strong>) ' +
          '<button type="button" class="btn btn-soft btn-sm" data-action="jump-missing-img">Đi tới câu thiếu ảnh →</button>';
      }
      showParseFeedback(msg, missingImgTotal > 0 ? 'warn' : 'success');
      els.previewStep.classList.remove('de-hidden');
      els.bottombar.classList.remove('de-hidden');
      document.body.classList.add('has-builder-bar');
      renderPreview();
      updateCompletenessUI();
      setTimeout(function () {
        els.previewStep.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } else {
      els.previewStep.classList.add('de-hidden');
      els.bottombar.classList.add('de-hidden');
      document.body.classList.remove('has-builder-bar');
      els.previewList.innerHTML = '';
      showParseFeedback('Không tìm thấy câu hỏi nào.', 'error');
    }
  }

  function handleFile(file) {
    if (!file || state.parsing) return;
    if (!/\.docx$/i.test(file.name || '')) {
      showParseFeedback('Chỉ hỗ trợ file <strong>.docx</strong>.', 'error');
      return;
    }
    if (!window.CustomBuilder || !window.mammoth || typeof window.mammoth.convertToHtml !== 'function') {
      showParseFeedback('Chưa tải được thư viện đọc .docx.', 'error');
      return;
    }

    state.parsing = true;
    els.docxDropzone.classList.add('is-busy');
    els.docxFileMeta.textContent = (file.name || '') + ' · ' + formatBytes(file.size);
    setDocxStatus('Đang đọc file...');
    showParseFeedback('', 'info');

    readFileBuffer(file)
      .then(function (buffer) {
        return window.CustomBuilder.parseDocxArrayBuffer(buffer, window.mammoth);
      })
      .then(function (exam) {
        state.parsing = false;
        els.docxDropzone.classList.remove('is-busy');
        setDocxStatus('');
        applyParsedExam(exam, { fileName: file.name || 'file .docx' });
      })
      .catch(function (err) {
        state.parsing = false;
        els.docxDropzone.classList.remove('is-busy');
        setDocxStatus('');
        showParseFeedback('Không đọc được file: ' + escapeHtml(err && err.message ? err.message : String(err)), 'error');
      });
  }

  function handleTextParse() {
    if (!window.CustomBuilder) {
      showParseFeedback('Không tải được trình đọc văn bản.', 'error');
      return;
    }
    var text = els.aiText.value.trim();
    if (!text) {
      showParseFeedback('Hãy dán văn bản hoặc chọn file .docx.', 'error');
      els.aiText.focus();
      return;
    }
    try {
      var exam = window.CustomBuilder.parseTaggedText(text);
      applyParsedExam(exam, { sourceLabel: 'văn bản' });
    } catch (err) {
      showParseFeedback('Không nhập được đề: ' + escapeHtml(err && err.message ? err.message : String(err)), 'error');
    }
  }

  // ---------------------------------------------------------------------------
  // Xuất bản (không bắt đăng nhập Google)
  // ---------------------------------------------------------------------------
  function buildCurrentExam() {
    var title = els.titleInput.value.trim() || 'Đề tự tạo';
    state.exam.title = title;
    return { title: title, questions: state.exam.questions };
  }

  function buildDirectShareUrl(examPayload, timeValue) {
    var CB = window.CustomBuilder;
    if (!CB || typeof CB.encodeSharePayload !== 'function') {
      return Promise.reject(new Error('Không tải được trình tạo link trực tiếp.'));
    }
    return CB.encodeSharePayload(examPayload, { timeLimit: timeValue || null }).then(function (token) {
      return new URL('de.html', window.location.href).href + '#d=' + token;
    });
  }

  function finishPublish(id, shareUrl, examPayload, timeValue, storedPayload) {
    state.saving = false;
    state.editingId = id;
    state.published = { id: id, url: shareUrl, isLong: shareUrl.length > 32000 };
    upsertLocalExam({
      id: id,
      title: examPayload.title,
      timeLimit: timeValue ? Number(timeValue) : null,
      questionCount: examPayload.questions.length,
      updatedAt: new Date().toISOString(),
      shareUrl: shareUrl,
      payload: storedPayload || null
    });
    setPublishMessage('', 'info');
    updateCompletenessUI();
    renderPublishResult();
    renderMineBody();
    showToast('Đã tạo link chia sẻ.', 'success');
    setTimeout(function () {
      var result = document.getElementById('builder-publish-result');
      if (result) result.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 50);
  }

  function handlePublish() {
    if (state.saving) return;

    if (!state.exam || !state.exam.questions || !state.exam.questions.length) {
      showToast('Hãy nhập đề trước khi xuất bản.', 'error');
      els.sourceStep.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    var info = getCompleteness();
    if (!info.ready) {
      state.publishAttempted = true;
      updateCompletenessUI();
      updatePublishAlert(info, true);
      showToast(info.missing.length ? ('Thiếu đáp án ' + info.missing.length + ' câu.') : ('Lỗi cấu trúc ' + info.structural.length + ' câu.'), 'error');
      return;
    }

    var missingImgQuestions = state.exam.questions.filter(hasMissingImageTag);
    if (missingImgQuestions.length) {
      if (!window.confirm('Bạn có chắc chắn muốn bỏ qua ' + missingImgQuestions.length + ' câu đang bị thiếu ảnh không?')) {
        var firstMissingImgIdx = state.exam.questions.findIndex(hasMissingImageTag);
        if (firstMissingImgIdx >= 0) focusQuestion(firstMissingImgIdx, 'missing-img');
        return;
      }
      state.exam.questions.forEach(function (q, idx) {
        if (hasMissingImageTag(q)) {
          stripMissingImageFromQuestion(q);
          updateCardImage(idx);
        }
      });
    }

    state.publishAttempted = false;
    els.publishAlert.innerHTML = '';
    syncMissingHighlights(info);

    var examPayload = buildCurrentExam();
    var timeValue = els.timeInput.value.trim();
    state.saving = true;
    updatePublishButton();
    setPublishMessage('Đang tạo link chia sẻ...', 'info');

    var isRemoteEdit = !!(state.editingId && window.AzotaSupabase && window.AzotaSupabase.isUuid(state.editingId));
    var canUseSupabase = !!(state.configured && window.AzotaSupabase);

    var remotePromise = canUseSupabase
      ? (isRemoteEdit
        ? window.AzotaSupabase.updateExam(state.editingId, examPayload, { timeLimit: timeValue || null })
        : window.AzotaSupabase.saveExam(examPayload, { timeLimit: timeValue || null }))
      : Promise.reject(new Error('local-only'));

    remotePromise.then(function (saved) {
      var savedId = saved && saved.id ? saved.id : state.editingId;
      var shareUrl = window.AzotaSupabase.getShareUrl(savedId, 'de.html');
      finishPublish(savedId, shareUrl, examPayload, timeValue, null);
    }).catch(function () {
      buildDirectShareUrl(examPayload, timeValue).then(function (directUrl) {
        var localId = (state.editingId && state.editingId.indexOf('local-') === 0)
          ? state.editingId
          : ('local-' + Date.now().toString(36));
        finishPublish(localId, directUrl, examPayload, timeValue, examPayload);
      }).catch(function (err) {
        state.saving = false;
        updateCompletenessUI();
        setPublishMessage('Xuất bản thất bại: ' + escapeHtml(err && err.message ? err.message : String(err)), 'error');
        els.publishAlert.scrollIntoView({ behavior: 'smooth', block: 'center' });
        showToast('Xuất bản thất bại.', 'error');
      });
    });
  }

  function renderPublishResult() {
    if (!state.published) {
      els.publishResult.innerHTML = '';
      return;
    }
    var url = state.published.url;
    var longNote = state.published.isLong
      ? '<p class="builder-step-desc" style="margin-top:8px;color:var(--warn);">Link hơi dài do có ảnh đính kèm; nếu gửi qua app chat bị cắt, hãy chạy <code>supabase-setup.sql</code> để rút ngắn link.</p>'
      : '';
    els.publishResult.innerHTML =
      '<div class="builder-result" id="builder-publish-result">' +
        '<h3>Đã tạo link làm bài</h3>' +
        '<div class="builder-link-row">' +
          '<input id="share-url-input" class="builder-link-input" type="text" readonly value="' + escapeHtml(url) + '" aria-label="Link đề đã xuất bản" />' +
          '<button type="button" class="btn btn-primary" id="copy-share-btn">Sao chép link</button>' +
          '<a class="btn btn-outline" id="open-share-link" href="' + escapeHtml(url) + '" target="_blank" rel="noopener">Mở làm thử</a>' +
        '</div>' +
        longNote +
      '</div>';

    var copyBtn = document.getElementById('copy-share-btn');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        copyText(url).then(function (ok) {
          if (ok) {
            copyBtn.textContent = '✓ Đã sao chép';
            setTimeout(function () { copyBtn.textContent = 'Sao chép link'; }, 1800);
          } else {
            var input = document.getElementById('share-url-input');
            if (input) { input.focus(); input.select(); }
          }
        });
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Đề của tôi (lưu cục bộ trên trình duyệt)
  // ---------------------------------------------------------------------------
  function renderMineBody() {
    if (!els.mineBody) return;
    if (!state.exams.length) {
      els.mineBody.innerHTML = '<div class="builder-empty">Chưa có đề nào.</div>';
      return;
    }

    els.mineBody.innerHTML = '<div class="builder-exam-list">' + state.exams.map(function (exam) {
      var metaParts = [(exam.questionCount || 0) + ' câu'];
      if (exam.timeLimit) metaParts.push(exam.timeLimit + ' phút');
      if (exam.updatedAt) metaParts.push(formatDate(exam.updatedAt));
      return '<div class="builder-exam-row">' +
        '<div class="builder-exam-info">' +
          '<div class="builder-exam-title">' + escapeHtml(exam.title || 'Đề tự tạo') +
            (state.editingId === exam.id ? ' <span class="builder-chip">Đang sửa</span>' : '') +
          '</div>' +
          '<div class="builder-exam-meta">' + escapeHtml(metaParts.join(' · ')) + '</div>' +
        '</div>' +
        '<div class="builder-exam-actions">' +
          '<button type="button" class="btn btn-soft btn-sm" data-mine-action="copy" data-exam-id="' + escapeHtml(exam.id) + '">Sao chép link</button>' +
          '<button type="button" class="btn btn-outline btn-sm" data-mine-action="edit" data-exam-id="' + escapeHtml(exam.id) + '">Sửa</button>' +
          '<button type="button" class="btn btn-outline btn-sm builder-btn-danger" data-mine-action="delete" data-exam-id="' + escapeHtml(exam.id) + '">Xóa</button>' +
        '</div>' +
      '</div>';
    }).join('') + '</div>';
  }

  function loadMyExams() {
    state.exams = readLocalExams();
    renderMineBody();
  }

  function handleCopyExam(id, btn) {
    var local = state.exams.filter(function (x) { return x && x.id === id; })[0];
    var url = (local && local.shareUrl) || (window.AzotaSupabase && window.AzotaSupabase.getShareUrl(id, 'de.html'));
    if (!url) return;
    copyText(url).then(function (ok) {
      if (ok && btn) {
        btn.textContent = '✓ Đã sao chép';
        setTimeout(function () { btn.textContent = 'Sao chép link'; }, 1800);
      } else if (!ok) {
        showToast('Không tự sao chép được link.', 'error');
      }
    });
  }

  function getRemoteExamId() {
    var id = (state.published && state.published.id) || state.editingId;
    return (id && window.AzotaSupabase && window.AzotaSupabase.isUuid(id)) ? id : '';
  }

  function handleShareEditLink() {
    var id = getRemoteExamId();
    if (!id) {
      showToast('Hãy xuất bản đề trước để lấy link cấp quyền sửa bài.', 'error');
      return;
    }
    var editUrl = new URL('tao-de.html', window.location.href);
    editUrl.search = '?edit=' + encodeURIComponent(id);
    editUrl.hash = '';
    copyText(editUrl.href).then(function () {
      showToast('Đã sao chép link cấp quyền sửa bài.', 'success');
      if (els.shareEditBtn) {
        var orig = els.shareEditBtn.textContent;
        els.shareEditBtn.textContent = '✓ Đã sao chép link sửa';
        setTimeout(function () {
          if (els.shareEditBtn) els.shareEditBtn.textContent = orig;
        }, 2000);
      }
    }).catch(function () {
      showToast('Không sao chép được link.', 'error');
    });
  }

  function handleEditExam(id) {
    var local = state.exams.filter(function (x) { return x && x.id === id; })[0];
    function useLocalFallback() {
      if (!local || !local.payload || !Array.isArray(local.payload.questions) || !local.payload.questions.length) {
        return false;
      }
      applyParsedExam({
        title: local.payload.title || local.title,
        questions: local.payload.questions,
        issues: []
      }, {
        editingId: local.id,
        timeLimit: local.timeLimit || '',
        sourceLabel: 'đề đã lưu'
      });
      return true;
    }
    var isRemote = !!(window.AzotaSupabase && window.AzotaSupabase.isUuid(id));
    if (!isRemote && useLocalFallback()) return;
    if (!window.AzotaSupabase) return;
    window.AzotaSupabase.loadExam(id).then(function (loaded) {
      if (!loaded || !Array.isArray(loaded.questions) || !loaded.questions.length) {
        if (!useLocalFallback()) showToast('Không tải được đề.', 'error');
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
    }).catch(function (err) {
      if (!useLocalFallback()) {
        showToast('Không tải được đề: ' + (err && err.message ? err.message : String(err)), 'error');
      }
    });
  }

  function handleDeleteExam(id) {
    if (!window.confirm('Xóa đề này khỏi danh sách?')) return;
    removeLocalExam(id);
    if (state.editingId === id) {
      state.editingId = '';
      state.published = null;
      els.publishResult.innerHTML = '';
      updateCompletenessUI();
    }
    renderMineBody();
    showToast('Đã xóa đề.', 'success');
  }

  // ---------------------------------------------------------------------------
  // Reset / sự kiện
  // ---------------------------------------------------------------------------
  function resetBuilder() {
    if (state.exam && state.exam.questions && state.exam.questions.length) {
      if (!window.confirm('Bắt đầu đề mới?')) return;
    }
    state.exam = null;
    state.editingId = '';
    state.published = null;
    var missingImgQuestions = state.exam.questions.filter(hasMissingImageTag);
    if (missingImgQuestions.length) {
      if (!window.confirm('Bạn có chắc chắn muốn bỏ qua ' + missingImgQuestions.length + ' câu đang bị thiếu ảnh không?')) {
        var firstMissingImgIdx = state.exam.questions.findIndex(hasMissingImageTag);
        if (firstMissingImgIdx >= 0) focusQuestion(firstMissingImgIdx, 'missing-img');
        return;
      }
      state.exam.questions.forEach(function (q, idx) {
        if (hasMissingImageTag(q)) {
          stripMissingImageFromQuestion(q);
          updateCardImage(idx);
        }
      });
    }

    state.publishAttempted = false;
    state.saving = false;
    state.sourceName = '';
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
    els.statusText.textContent = 'Chưa có câu hỏi';
    els.bottombarStatus.textContent = 'Chưa có câu hỏi';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function bindEvents() {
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

    els.parseAiBtn.addEventListener('click', handleTextParse);

    els.copyPromptBtn.addEventListener('click', function () {
      if (!window.CustomBuilder) return;
      copyText(window.CustomBuilder.getPromptTemplate()).then(function (ok) {
        if (ok) {
          els.copyPromptBtn.classList.add('is-copied');
          if (els.copyPromptLabel) els.copyPromptLabel.textContent = 'Đã sao chép';
          if (copyPromptTimer) clearTimeout(copyPromptTimer);
          copyPromptTimer = setTimeout(function () {
            els.copyPromptBtn.classList.remove('is-copied');
            if (els.copyPromptLabel) els.copyPromptLabel.textContent = 'Sao chép prompt';
          }, 2000);
        } else {
          showToast('Không tự sao chép được prompt.', 'error');
        }
      });
    });

    if (els.openGeminiBtn) {
      els.openGeminiBtn.addEventListener('click', function () {
        if (window.CustomBuilder && typeof window.CustomBuilder.getPromptTemplate === 'function') {
          copyText(window.CustomBuilder.getPromptTemplate());
        }
        showToast('Đã sao chép prompt — đang mở Gemini...', 'success');
        var ua = navigator.userAgent || '';
        if (/Android/i.test(ua)) {
          window.location.href = 'intent://gemini.google.com/app#Intent;scheme=https;package=com.google.android.apps.bard;S.browser_fallback_url=https%3A%2F%2Fgemini.google.com%2Fapp;end';
        } else if (/iPhone|iPad|iPod/i.test(ua)) {
          window.location.href = 'https://gemini.google.com/app';
        } else {
          window.open('https://gemini.google.com/app', '_blank', 'noopener');
        }
      });
    }

    var lastMissingImgJump = -1;
    function jumpToMissingImage() {
      if (!state.exam || !Array.isArray(state.exam.questions)) return;
      var indices = [];
      state.exam.questions.forEach(function (q, idx) {
        if (hasMissingImageTag(q)) indices.push(idx);
      });
      if (!indices.length) {
        showToast('Không còn câu nào thiếu ảnh.', 'success');
        return;
      }
      var nextIdx = indices.find(function (idx) { return idx > lastMissingImgJump; });
      if (nextIdx === undefined) nextIdx = indices[0];
      lastMissingImgJump = nextIdx;
      var card = els.previewList.querySelector('.builder-q[data-q-index="' + nextIdx + '"]');
      if (!card) return;
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      card.classList.add('is-focus-target');
      setTimeout(function () { card.classList.remove('is-focus-target'); }, 1400);
      var addBtn = card.querySelector('.builder-missing-img-box [data-action="add-img"]') || card.querySelector('[data-action="add-img"]');
      if (addBtn) {
        try { addBtn.focus({ preventScroll: true }); } catch (e) { try { addBtn.focus(); } catch (e2) {} }
      }
    }

    var lastMissingAnsJump = -1;
    function jumpToMissingAnswer() {
      var info = getCompleteness();
      if (!info.missing.length) {
        showToast('Không còn câu nào thiếu đáp án.', 'success');
        return;
      }
      var indices = info.missing.map(function (x) { return x.index; });
      var nextIdx = indices.find(function (idx) { return idx > lastMissingAnsJump; });
      if (nextIdx === undefined) nextIdx = indices[0];
      lastMissingAnsJump = nextIdx;
      focusQuestion(nextIdx, 'missing');
    }

    [els.typeChips, els.parseFeedback, els.publishAlert].forEach(function (container) {
      if (!container) return;
      container.addEventListener('click', function (e) {
        var jumpQBtn = e.target.closest('[data-action="jump-q"]');
        if (jumpQBtn) {
          var qIdx = Number(jumpQBtn.getAttribute('data-q'));
          if (!isNaN(qIdx)) focusQuestion(qIdx, 'missing');
          return;
        }
        if (e.target.closest('[data-action="jump-missing-ans"]')) {
          jumpToMissingAnswer();
          return;
        }
        if (e.target.closest('[data-action="jump-missing-img"]')) {
          jumpToMissingImage();
        }
      });
    });

    if (els.bottombarStatus) {
      els.bottombarStatus.addEventListener('click', function () {
        if (getCompleteness().missing.length) jumpToMissingAnswer();
      });
    }

    els.previewList.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-action]');
      if (!btn || !state.exam) return;
      var index = Number(btn.getAttribute('data-q'));
      var q = state.exam.questions[index];
      if (!q) return;
      var action = btn.getAttribute('data-action');

      if (action === 'add-img') {
        pendingImgIndex = index;
        ensureQuestionImageInput().click();
      } else if (action === 'skip-img') {
        if (!window.confirm('Bạn có chắc chắn muốn bỏ qua ảnh của Câu ' + (index + 1) + ' không?')) return;
        stripMissingImageFromQuestion(q);
        updateCardImage(index);
      } else if (action === 'del-img') {
        delete q.image;
        updateCardImage(index);
        afterQuestionEdited(index);
        showToast('Đã xóa ảnh khỏi Câu ' + (index + 1) + '.', 'info');
      } else if (action === 'toggle-edit-prompt' || action === 'done-edit-prompt') {
        var editCard = btn.closest('.builder-q');
        var promptView = editCard && editCard.querySelector('.builder-q-prompt');
        var editor = editCard && editCard.querySelector('.builder-q-prompt-editor');
        var textarea = editor && editor.querySelector('[data-action="edit-prompt"]');
        if (editor && promptView) {
          var opening = action === 'toggle-edit-prompt' && editor.classList.contains('de-hidden');
          editor.classList.toggle('de-hidden', !opening);
          promptView.classList.toggle('de-hidden', opening);
          if (opening && textarea) {
            textarea.value = q.prompt || '';
            textarea.focus();
            textarea.setSelectionRange(textarea.value.length, textarea.value.length);
          } else {
            updateCardImage(index);
            afterQuestionEdited(index);
          }
        }
      } else if (action === 'mcq') {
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
      var promptInput = e.target.closest('[data-action="edit-prompt"]');
      if (promptInput && state.exam) {
        var pIdx = Number(promptInput.getAttribute('data-q'));
        var pQ = state.exam.questions[pIdx];
        if (!pQ) return;
        pQ.prompt = promptInput.value;
        return;
      }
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
    els.refreshExamsBtn.addEventListener('click', loadMyExams);
    if (els.shareEditBtn) els.shareEditBtn.addEventListener('click', handleShareEditLink);

    els.mineBody.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-mine-action]');
      if (!btn) return;
      var action = btn.getAttribute('data-mine-action');
      var id = btn.getAttribute('data-exam-id');
      if (!id) return;
      if (action === 'copy') handleCopyExam(id, btn);
      else if (action === 'edit') handleEditExam(id);
      else if (action === 'delete') handleDeleteExam(id);
    });
  }

  function renderConfigBanner() {
    if (!els.configBanner) return;
    if (!window.CustomBuilder) {
      els.configBanner.className = 'builder-alert is-error';
      els.configBanner.innerHTML = '<span>Không tải được <code>custom-builder.js</code>.</span>';
      els.configBanner.classList.remove('de-hidden');
      return;
    }
    els.configBanner.classList.add('de-hidden');
  }

  function init() {
    els = {
      configBanner: $('builder-config-banner'),
      sourceStep: $('builder-source-step'),
      previewStep: $('builder-preview-step'),
      mineStep: $('builder-mine-step'),
      docxDropzone: $('docx-dropzone'),
      docxInput: $('docx-file-input'),
      docxFileMeta: $('docx-file-meta'),
      docxParseStatus: $('docx-parse-status'),
      aiText: $('ai-text-input'),
      parseAiBtn: $('parse-ai-btn'),
      copyPromptBtn: $('copy-prompt-btn'),
      copyPromptLabel: $('copy-prompt-label'),
      openGeminiBtn: $('open-gemini-btn'),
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
      shareEditBtn: $('share-edit-btn'),
      toast: $('builder-toast')
    };

    state.configured = !!(window.AzotaSupabase && typeof window.AzotaSupabase.isConfigured === 'function' && window.AzotaSupabase.isConfigured());

    renderConfigBanner();
    loadMyExams();
    bindEvents();
    updatePublishButton();

    if (!window.mammoth || typeof window.mammoth.convertToHtml !== 'function') {
      setDocxStatus('Không tải được Mammoth.js để đọc file .docx.', true);
    }

    var editParam = new URLSearchParams(window.location.search).get('edit');
    if (editParam && window.AzotaSupabase && window.AzotaSupabase.isUuid(editParam)) {
      handleEditExam(editParam);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
