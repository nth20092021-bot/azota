/* Azotôm — Supabase client cho tính năng Tạo đề & Chia sẻ link
 * ---------------------------------------------------------------------------
 * Yêu cầu tải trước (CDN, không build step):
 *   <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
 *   <script src="custom-builder.js?v=..."></script>
 *   <script src="supabase-client.js?v=..."></script>
 *
 * Cấu hình: điền url + anonKey (anon public key) vào DEFAULT_CONFIG bên dưới,
 * hoặc định nghĩa window.AZOTA_SUPABASE_CONFIG = { url, anonKey, redirectTo }
 * TRƯỚC khi gọi các hàm (rất tiện khi chạy thử local).
 * TUYỆT ĐỐI không đặt service_role key trong file public.
 *
 * API chính (window.AzotaSupabase):
 *   configure(partial) / isConfigured() / getClient()
 *   getSession() / getUser() / onAuthStateChange(cb)
 *   signInWithGoogle(opts) / signOut()
 *   saveExam(exam, opts) / updateExam(id, exam, opts) / deleteExam(id)
 *   loadExam(id) / listMyExams() / getShareUrl(id, page)
 *   saveSubmission(examId, data) / listSubmissions(examId)
 *   parseExamWithAI(text, opts) — gọi Edge Function parse-exam (Gemini)
 *
 * Quy ước dữ liệu trả về: camelCase (timeLimit, createdAt, questionCount...).
 * Payload gửi lên DB dùng đúng tên cột snake_case trong supabase-setup.sql.
 */
(function (global) {
  'use strict';

  const VERSION = '1.0.2';
  const AI_FUNCTION_NAME = 'parse-exam';
  const AI_TEXT_LIMIT = 30000;

  const DEFAULT_CONFIG = {
    url: 'https://wdluhwljoltgdyuggkbm.supabase.co',
    anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndkbHVod2xqb2x0Z2R5dWdna2JtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc4NTcyMDksImV4cCI6MjExMzQzMzIwOX0.7hmxrcK5vLnUMi8n8n8IiPcBMIY2-YNNAhE4L7K_teU',
    // Để trống: tự động dùng tao-de.html cùng thư mục với trang hiện tại.
    // Có thể đặt 'http://localhost:5500/tao-de.html' khi chạy thử local.
    redirectTo: '',
    examsTable: 'custom_exams',
    submissionsTable: 'submissions'
  };

  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  let runtimeConfig = null;
  let client = null;

  function normalizeConfig(raw) {
    const merged = Object.assign({}, DEFAULT_CONFIG, raw || {});
    return {
      url: String(merged.url || '').trim().replace(/\/+$/, ''),
      anonKey: String(merged.anonKey || '').trim(),
      redirectTo: String(merged.redirectTo || '').trim(),
      examsTable: String(merged.examsTable || 'custom_exams').trim(),
      submissionsTable: String(merged.submissionsTable || 'submissions').trim()
    };
  }

  function readConfig() {
    if (runtimeConfig) return runtimeConfig;
    const override = (global.AZOTA_SUPABASE_CONFIG && typeof global.AZOTA_SUPABASE_CONFIG === 'object')
      ? global.AZOTA_SUPABASE_CONFIG
      : {};
    runtimeConfig = normalizeConfig(override);
    return runtimeConfig;
  }

  function isPlaceholderUrl(url) {
    return !/^https?:\/\//i.test(url) || /YOUR-PROJECT-REF/i.test(url);
  }

  function isPlaceholderKey(key) {
    return !key || /YOUR-SUPABASE/i.test(key);
  }

  function isConfigured() {
    const cfg = readConfig();
    return !isPlaceholderUrl(cfg.url) && !isPlaceholderKey(cfg.anonKey);
  }

  function configure(partial) {
    runtimeConfig = normalizeConfig(Object.assign({}, readConfig(), partial || {}));
    client = null;
    return getPublicConfig();
  }

  function getPublicConfig() {
    const cfg = readConfig();
    return {
      url: cfg.url,
      redirectTo: cfg.redirectTo,
      configured: isConfigured(),
      examsTable: cfg.examsTable,
      submissionsTable: cfg.submissionsTable
    };
  }

  function getClient() {
    if (client) return client;
    const cfg = readConfig();
    if (!isConfigured()) {
      throw new Error('Chưa cấu hình Supabase: hãy điền url và anonKey trong supabase-client.js (hoặc window.AZOTA_SUPABASE_CONFIG).');
    }
    const factory = global.supabase && global.supabase.createClient;
    if (typeof factory !== 'function') {
      throw new Error('Chưa tải Supabase JS (CDN). Hãy thêm <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script> trước supabase-client.js.');
    }
    client = factory(cfg.url, cfg.anonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    });
    return client;
  }

  // ---------------------------------------------------------------------------
  // Lỗi thân thiện
  // ---------------------------------------------------------------------------
  function toFriendlyError(error, fallback) {
    const code = (error && error.code) || '';
    const msg = (error && error.message) || '';
    let text = msg || fallback || 'Đã có lỗi xảy ra.';
    if (code === 'PGRST116' || /0 rows|no rows/i.test(msg)) {
      text = 'Không tìm thấy đề hoặc bạn không có quyền truy cập.';
    } else if (code === '42501' || /row-level security/i.test(msg)) {
      text = 'Bạn không có quyền thực hiện thao tác này. Hãy kiểm tra đã đăng nhập đúng tài khoản chưa.';
    } else if (code === '22P02') {
      text = 'Mã đề không hợp lệ.';
    } else if (code === '23503') {
      text = 'Đề không tồn tại hoặc đã bị xóa.';
    } else if (code === '23502' || code === '23514' || code === '22001') {
      text = 'Dữ liệu không hợp lệ: ' + msg;
    }
    const err = new Error(text);
    err.code = code;
    err.cause = error || null;
    return err;
  }

  function isUuid(id) {
    return UUID_RE.test(String(id || '').trim());
  }

  function cleanText(value, maxLen) {
    const s = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    return maxLen ? s.slice(0, maxLen) : s;
  }

  function defaultRedirectTo() {
    try {
      const base = global.location && global.location.href ? global.location.href : '';
      if (!base) return '';
      return new URL('tao-de.html', base).href;
    } catch (e) {
      return '';
    }
  }

  // ---------------------------------------------------------------------------
  // Xác thực (Google OAuth qua Supabase Auth)
  // ---------------------------------------------------------------------------
  async function getSession() {
    const c = getClient();
    const { data, error } = await c.auth.getSession();
    if (error) throw toFriendlyError(error, 'Không đọc được phiên đăng nhập.');
    return (data && data.session) || null;
  }

  async function getUser() {
    const session = await getSession();
    return session && session.user ? session.user : null;
  }

  async function requireUser() {
    const user = await getUser();
    if (!user) throw new Error('Bạn cần đăng nhập bằng Google trước.');
    return user;
  }

  async function signInWithGoogle(options) {
    options = options || {};
    const cfg = readConfig();
    const c = getClient();
    const redirectTo = options.redirectTo || cfg.redirectTo || defaultRedirectTo();
    const payload = {
      provider: 'google',
      options: {
        redirectTo,
        queryParams: { prompt: 'select_account' }
      }
    };
    const { data, error } = await c.auth.signInWithOAuth(payload);
    if (error) throw toFriendlyError(error, 'Không bắt đầu được đăng nhập Google.');
    return data;
  }

  async function signOut() {
    const c = getClient();
    const { error } = await c.auth.signOut();
    if (error) throw toFriendlyError(error, 'Không đăng xuất được.');
    return true;
  }

  function onAuthStateChange(callback) {
    if (typeof callback !== 'function') throw new Error('onAuthStateChange cần một hàm callback.');
    const c = getClient();
    const { data } = c.auth.onAuthStateChange((event, session) => {
      try {
        callback(event, session || null);
      } catch (err) {
        if (global.console && global.console.error) global.console.error('[AzotaSupabase] auth callback error', err);
      }
    });
    return function unsubscribe() {
      try {
        if (data && data.subscription && typeof data.subscription.unsubscribe === 'function') {
          data.subscription.unsubscribe();
        }
      } catch (e) { /* bỏ qua */ }
    };
  }

  // ---------------------------------------------------------------------------
  // Đề tự tạo (custom_exams)
  // ---------------------------------------------------------------------------
  function buildExamPayload(exam, options) {
    options = options || {};
    let payload;
    const cb = global.CustomBuilder;
    if (exam && Array.isArray(exam.questions) && cb && typeof cb.toExamPayload === 'function') {
      payload = cb.toExamPayload(exam, options);
    } else {
      const qs = Array.isArray(exam && exam.questions) ? exam.questions : [];
      let timeLimit = null;
      const rawTime = options.timeLimit !== undefined ? options.timeLimit : (exam && (exam.timeLimit !== undefined ? exam.timeLimit : exam.time_limit));
      if (rawTime !== null && rawTime !== undefined && rawTime !== '') {
        const n = Number(rawTime);
        if (Number.isFinite(n) && n > 0) timeLimit = Math.round(n);
      }
      payload = {
        title: cleanText((exam && exam.title) || options.title || 'Đề tự tạo', 200),
        time_limit: timeLimit,
        questions: qs
      };
    }
    payload.title = cleanText(payload.title || 'Đề tự tạo', 200) || 'Đề tự tạo';
    if (!payload.title) payload.title = 'Đề tự tạo';
    if (!Array.isArray(payload.questions) || payload.questions.length === 0) {
      throw new Error('Đề chưa có câu hỏi hợp lệ để lưu. Hãy kiểm tra phần xem trước.');
    }
    if (payload.time_limit !== null && payload.time_limit !== undefined) {
      const t = Number(payload.time_limit);
      payload.time_limit = Number.isFinite(t) && t > 0 ? Math.round(t) : null;
    } else {
      payload.time_limit = null;
    }
    return payload;
  }

  function mapExamRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      creatorId: row.creator_id,
      title: row.title,
      timeLimit: row.time_limit,
      questions: Array.isArray(row.questions) ? row.questions : [],
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  async function saveExam(exam, options) {
    const c = getClient();
    const cfg = readConfig();
    await requireUser();
    const payload = buildExamPayload(exam, options);
    const { data, error } = await c
      .from(cfg.examsTable)
      .insert(payload)
      .select()
      .single();
    if (error) throw toFriendlyError(error, 'Không lưu được đề.');
    return mapExamRow(data);
  }

  async function updateExam(id, exam, options) {
    if (!isUuid(id)) throw new Error('Mã đề không hợp lệ.');
    const c = getClient();
    const cfg = readConfig();
    await requireUser();
    const payload = buildExamPayload(exam, options);
    const { data, error } = await c
      .from(cfg.examsTable)
      .update(payload)
      .eq('id', id)
      .select()
      .single();
    if (error) throw toFriendlyError(error, 'Không cập nhật được đề.');
    return mapExamRow(data);
  }

  async function deleteExam(id) {
    if (!isUuid(id)) throw new Error('Mã đề không hợp lệ.');
    const c = getClient();
    const cfg = readConfig();
    await requireUser();
    const { data, error } = await c
      .from(cfg.examsTable)
      .delete()
      .eq('id', id)
      .select('id');
    if (error) throw toFriendlyError(error, 'Không xóa được đề.');
    if (!data || !data.length) throw new Error('Không tìm thấy đề hoặc bạn không có quyền xóa.');
    return true;
  }

  async function loadExam(id) {
    if (!isUuid(id)) return null;
    const c = getClient();
    const cfg = readConfig();
    const { data, error } = await c
      .from(cfg.examsTable)
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) {
      if (error.code === '22P02' || error.code === 'PGRST116') return null;
      throw toFriendlyError(error, 'Không tải được đề.');
    }
    return mapExamRow(data);
  }

  async function listMyExams() {
    const c = getClient();
    const cfg = readConfig();
    const user = await requireUser();
    const { data, error } = await c
      .from(cfg.examsTable)
      .select('id,title,time_limit,created_at,updated_at,questions')
      .eq('creator_id', user.id)
      .order('created_at', { ascending: false });
    if (error) throw toFriendlyError(error, 'Không tải được danh sách đề.');
    return (data || []).map((row) => ({
      id: row.id,
      title: row.title,
      timeLimit: row.time_limit,
      questionCount: Array.isArray(row.questions) ? row.questions.length : 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    }));
  }

  function getShareUrl(id, page) {
    const target = page || 'de.html';
    try {
      const base = (global.location && global.location.href)
        ? global.location.href
        : 'https://nth20092021-bot.github.io/azota/';
      const url = new URL(target, base);
      url.searchParams.set('id', id);
      return url.href;
    } catch (e) {
      return target + '?id=' + encodeURIComponent(id);
    }
  }

  // ---------------------------------------------------------------------------
  // Tách đề bằng AI (Supabase Edge Function parse-exam → Gemini)
  // ---------------------------------------------------------------------------
  async function readFunctionError(error) {
    const context = error && error.context;
    const status = context && typeof context.status === 'number' ? context.status : 0;
    let detail = '';
    try {
      if (context) {
        const clone = typeof context.clone === 'function' ? context.clone() : context;
        if (clone && typeof clone.json === 'function') {
          const payload = await clone.json();
          if (payload && typeof payload === 'object') {
            detail = cleanText(payload.error || payload.message || '', 600);
          }
        } else if (clone && typeof clone.text === 'function') {
          detail = cleanText(await clone.text(), 600);
        }
      }
    } catch (e) { /* bỏ qua, dùng thông báo mặc định */ }

    if (status === 401) return 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Hãy đăng nhập lại bằng Google rồi thử lại.';
    if (status === 403) return 'Tài khoản của bạn không có quyền dùng AI tách đề.';
    if (status === 404) {
      return 'Chưa triển khai Edge Function “' + AI_FUNCTION_NAME + '” trên Supabase. Quản trị viên hãy deploy function rồi thử lại (xem HUONG-DAN-SUPABASE.md).';
    }
    if (status === 413) return detail || ('Văn bản vượt giới hạn ' + AI_TEXT_LIMIT + ' ký tự. Hãy chia nhỏ đề rồi thử lại.');
    if (status === 422) return detail || 'AI không tìm thấy câu hỏi nào trong văn bản. Hãy kiểm tra lại nội dung.';
    if (status === 429) return 'Hạn mức gọi AI đã hết. Hãy thử lại sau hoặc kiểm tra quota API key Gemini.';
    if (status >= 500) {
      return detail || 'AI đang bận hoặc chưa được cấu hình đúng. Hãy thử lại sau ít phút.';
    }
    if (detail) return detail;

    const name = error && error.name ? String(error.name) : '';
    const message = error && error.message ? String(error.message) : '';
    if (name === 'FunctionsFetchError' || /failed to send|fetch|network/i.test(message)) {
      return 'Không kết nối được tới Supabase. Hãy kiểm tra mạng rồi thử lại.';
    }
    return message || 'Không gọi được AI tách đề.';
  }

  async function parseExamWithAI(text, options) {
    options = options || {};
    const raw = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
    const trimmed = raw.trim();
    if (!trimmed) throw new Error('Chưa có văn bản để AI tách đề.');
    if (trimmed.length > AI_TEXT_LIMIT) {
      throw new Error(
        'Văn bản dài ' + trimmed.length.toLocaleString('vi-VN') + ' ký tự, vượt giới hạn ' +
        AI_TEXT_LIMIT.toLocaleString('vi-VN') + ' ký tự mỗi lần dùng AI. ' +
        'Hãy chia nhỏ đề hoặc dùng cách đọc .docx thường.'
      );
    }

    const c = getClient();
    await requireUser();

    const functionName = options.functionName || AI_FUNCTION_NAME;
    let result;
    try {
      result = await c.functions.invoke(functionName, {
        body: { text: trimmed, source: options.source || 'docx' }
      });
    } catch (thrown) {
      const message = thrown && thrown.message ? String(thrown.message) : '';
      throw new Error(/failed to send|fetch|network/i.test(message)
        ? 'Không kết nối được tới Supabase. Hãy kiểm tra mạng rồi thử lại.'
        : (message || 'Không gọi được AI tách đề.'));
    }

    const data = result && result.data;
    const error = result && result.error;
    if (error) throw new Error(await readFunctionError(error));

    if (!data || data.ok !== true) {
      const message = data && (data.error || data.message)
        ? cleanText(data.error || data.message, 600)
        : 'AI không trả về kết quả hợp lệ.';
      throw new Error(message);
    }

    const questions = Array.isArray(data.questions) ? data.questions : [];
    if (!questions.length) {
      throw new Error('AI không tìm thấy câu hỏi nào trong văn bản. Hãy kiểm tra lại nội dung hoặc dùng cách đọc .docx thường.');
    }

    return {
      ok: true,
      title: cleanText(data.title, 200) || 'Đề tự tạo',
      questions,
      stats: data.stats || null,
      model: data.model || ''
    };
  }

  // ---------------------------------------------------------------------------
  // Bài nộp (submissions)
  // ---------------------------------------------------------------------------
  function mapSubmissionRow(row) {
    if (!row) return null;
    return {
      id: row.id,
      examId: row.exam_id,
      studentName: row.student_name,
      studentClass: row.student_class,
      answers: row.answers,
      score: row.score,
      correctCount: row.correct_count,
      totalCount: row.total_count,
      submittedAt: row.submitted_at
    };
  }

  async function saveSubmission(examId, submission) {
    if (!isUuid(examId)) throw new Error('Mã đề không hợp lệ.');
    const c = getClient();
    const cfg = readConfig();
    const sub = submission || {};
    const rawScore = sub.score;
    const rawCorrect = sub.correctCount !== undefined ? sub.correctCount : sub.correct_count;
    const rawTotal = sub.totalCount !== undefined ? sub.totalCount : sub.total_count;
    const payload = {
      exam_id: examId,
      student_name: cleanText(sub.studentName !== undefined ? sub.studentName : sub.student_name, 100),
      student_class: cleanText(sub.studentClass !== undefined ? sub.studentClass : sub.student_class, 50),
      answers: sub.answers === undefined ? null : sub.answers,
      score: (typeof rawScore === 'number' && Number.isFinite(rawScore)) ? rawScore : null,
      correct_count: (typeof rawCorrect === 'number' && Number.isFinite(rawCorrect)) ? Math.round(rawCorrect) : null,
      total_count: (typeof rawTotal === 'number' && Number.isFinite(rawTotal)) ? Math.round(rawTotal) : null
    };
    const { data, error } = await c
      .from(cfg.submissionsTable)
      .insert(payload)
      .select()
      .single();
    if (error) throw toFriendlyError(error, 'Không lưu được bài làm.');
    return mapSubmissionRow(data);
  }

  async function listSubmissions(examId) {
    if (!isUuid(examId)) throw new Error('Mã đề không hợp lệ.');
    const c = getClient();
    const cfg = readConfig();
    const { data, error } = await c
      .from(cfg.submissionsTable)
      .select('*')
      .eq('exam_id', examId)
      .order('submitted_at', { ascending: false });
    if (error) throw toFriendlyError(error, 'Không tải được danh sách bài nộp.');
    return (data || []).map(mapSubmissionRow);
  }

  const api = {
    VERSION,
    DEFAULT_CONFIG,
    configure,
    getPublicConfig,
    isConfigured,
    getClient,
    getSession,
    getUser,
    signInWithGoogle,
    signOut,
    onAuthStateChange,
    buildExamPayload,
    saveExam,
    updateExam,
    deleteExam,
    loadExam,
    listMyExams,
    getShareUrl,
    saveSubmission,
    listSubmissions,
    parseExamWithAI,
    AI_TEXT_LIMIT,
    isUuid
  };

  global.AzotaSupabase = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
