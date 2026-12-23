/* Azotôm — Trang làm bài từ link chia sẻ (de.html?id=...)
 * Phụ thuộc: supabase CDN, custom-builder.js, supabase-client.js,
 *            quiz-app.js, theme.js, styles.css, tao-de.css
 */
(function () {
  'use strict';

  function escapeHtml(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function $(id) {
    return document.getElementById(id);
  }

  var stateWrap = $('de-state');
  var quizContent = $('de-quiz-content');
  var bottombar = $('de-bottombar');
  var partTitle = $('part-title');
  var modalTitle = $('de-modal-title');

  function setTitle(text) {
    if (partTitle) partTitle.textContent = text;
  }

  function showLoading() {
    if (!stateWrap) return;
    stateWrap.classList.remove('de-hidden');
    stateWrap.innerHTML =
      '<div class="de-state-card">' +
        '<div class="de-spinner" aria-hidden="true"></div>' +
        '<h1>Đang tải đề...</h1>' +
        '<p>Vui lòng chờ trong giây lát.</p>' +
      '</div>';
  }

  function showError(title, messageHtml, options) {
    options = options || {};
    if (!stateWrap) return;
    if (quizContent) quizContent.classList.add('de-hidden');
    if (bottombar) bottombar.classList.add('de-hidden');
    stateWrap.classList.remove('de-hidden');
    stateWrap.innerHTML =
      '<div class="de-state-card">' +
        '<div class="de-state-icon is-error" aria-hidden="true">!</div>' +
        '<h1>' + escapeHtml(title) + '</h1>' +
        '<p>' + messageHtml + '</p>' +
        '<div class="de-state-actions">' +
          '<a class="btn btn-primary" href="index.html">Về trang chủ</a>' +
          (options.retry ? '<button type="button" class="btn btn-outline" id="de-retry-btn">↻ Thử lại</button>' : '') +
          (options.create ? '<a class="btn btn-outline" href="tao-de.html">✍️ Tạo đề của tôi</a>' : '') +
        '</div>' +
      '</div>';
    setTitle('Không tải được đề');
    if (options.retry) {
      var retry = $('de-retry-btn');
      if (retry) retry.addEventListener('click', function () { window.location.reload(); });
    }
  }

  function startLoadedExam(exam, refId, fileRef) {
    var CB = window.CustomBuilder;
    if (!exam) {
      showError(
        'Không tìm thấy đề',
        'Link có thể đã bị xóa hoặc không tồn tại. Hãy kiểm tra lại link hoặc liên hệ người tạo đề.',
        { create: true }
      );
      return;
    }

    var questions = Array.isArray(exam.questions) ? exam.questions : [];
    if (!questions.length) {
      showError(
        'Đề chưa có câu hỏi',
        'Đề này chưa có câu hỏi hợp lệ để làm bài.',
        { create: true }
      );
      return;
    }

    var subject;
    try {
      subject = CB.toSubject(exam, {
        id: exam.id || refId,
        subjectKey: 'custom',
        title: exam.title,
        name: 'Đề tự tạo',
        shortLabel: 'Đề tự tạo',
        badge: 'ĐT',
        homeUrl: 'index.html',
        dataRevision: exam.updatedAt || 1,
        keepQuestionOrder: true,
        file: fileRef
      });
    } catch (err) {
      showError(
        'Đề bị lỗi dữ liệu',
        escapeHtml(err && err.message ? err.message : 'Không thể chuyển đề sang dạng làm bài.'),
        { create: true }
      );
      return;
    }

    var examTitle = exam.title || 'Đề tự tạo';
    if (subject.parts && subject.parts['1']) {
      subject.parts['1'].navLabel = examTitle;
    }

    window.QUIZ_SUBJECTS = window.QUIZ_SUBJECTS || {};
    window.QUIZ_SUBJECTS.custom = subject;

    document.title = examTitle + ' — Azotôm';
    if (modalTitle) modalTitle.textContent = 'Danh sách câu hỏi · ' + examTitle;

    if (stateWrap) stateWrap.classList.add('de-hidden');
    if (quizContent) quizContent.classList.remove('de-hidden');
    if (bottombar) bottombar.classList.remove('de-hidden');

    try {
      if (typeof window.initQuizPage !== 'function') {
        throw new Error('Không tải được quiz-app.js.');
      }
      window.initQuizPage(1, 'custom');
    } catch (err) {
      showError(
        'Không khởi tạo được bài làm',
        escapeHtml(err && err.message ? err.message : String(err)),
        { retry: true }
      );
    }
  }

  function boot() {
    showLoading();

    var CB = window.CustomBuilder;
    var hash = window.location.hash || '';
    if (hash.indexOf('#d=') === 0) {
      if (!CB || typeof CB.decodeSharePayload !== 'function') {
        showError('Thiếu thư viện cần thiết', 'Không tải được <code>custom-builder.js</code>. Hãy tải lại trang.', { retry: true });
        return;
      }
      CB.decodeSharePayload(hash.slice(3)).then(function (exam) {
        startLoadedExam(exam, 'shared', 'de.html' + hash);
      }).catch(function (err) {
        showError(
          'Link đề không hợp lệ',
          escapeHtml(err && err.message ? err.message : 'Không đọc được dữ liệu từ link chia sẻ.'),
          { create: true }
        );
      });
      return;
    }

    var params = new URLSearchParams(window.location.search);
    var id = (params.get('id') || '').trim();
    if (!id) {
      showError(
        'Thiếu mã đề',
        'Link cần có dữ liệu đề hợp lệ. Hãy kiểm tra lại link bạn được chia sẻ hoặc liên hệ người tạo đề.',
        { create: true }
      );
      return;
    }

    var SB = window.AzotaSupabase;
    if (!SB || !CB) {
      showError(
        'Thiếu thư viện cần thiết',
        'Không tải được <code>custom-builder.js</code> hoặc <code>supabase-client.js</code>. Hãy tải lại trang.',
        { retry: true }
      );
      return;
    }

    if (!SB.isUuid(id)) {
      showError(
        'Link đề không hợp lệ',
        'Mã đề trong link không đúng định dạng. Hãy nhờ người tạo đề gửi lại link mới.',
        { create: true }
      );
      return;
    }

    if (!SB.isConfigured()) {
      showError(
        'Chưa cấu hình Supabase',
        'Trang làm bài cần kết nối Supabase để tải đề.',
        { create: true }
      );
      return;
    }

    SB.loadExam(id).then(function (exam) {
      startLoadedExam(exam, id, 'de.html?id=' + encodeURIComponent(id));
    }).catch(function (err) {
      showError(
        'Không tải được đề',
        escapeHtml(err && err.message ? err.message : 'Đã có lỗi khi kết nối máy chủ.') + ' Hãy thử lại sau.',
        { retry: true }
      );
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
