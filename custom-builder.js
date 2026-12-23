/* Azotôm — Custom quiz builder core (dùng cho tao-de.html / de.html)
 * ---------------------------------------------------------------------------
 * Module độc lập, không phụ thuộc framework:
 *   1. getPromptTemplate()       — Prompt chuẩn để người dùng gửi kèm file cho AI (BYO-AI).
 *   2. parseTaggedText(text)     — Đọc văn bản thẻ [CAU]/[DUNGSAI]/[TLN]... thành schema quiz-app.js.
 *   3. parseDocxHtml(html)       — Đọc HTML do Mammoth.js chuyển từ .docx thành schema quiz-app.js.
 *   4. parseDocxArrayBuffer(buf, mammoth) — Ghép Mammoth.js + parseDocxHtml (chạy trong browser).
 *   5. validateQuestion(q) / getValidQuestions(exam) / toSubject(exam, opts) / toExamPayload(exam, opts).
 *
 * Schema câu hỏi khớp 100% với quiz-app.js:
 *   - mcq:          { id, origNum, type, section, prompt, options:[{key:'A'..'D', text}], correct:'A'..'D' }
 *   - true_false:   { id, origNum, type, section, prompt, statements:[{key:'a'.., text, correct:true|false}] }
 *   - short_answer: { id, origNum, type, section, prompt, correct:'...' }
 *   (tùy chọn: image, passage, note)
 */
(function (global) {
  'use strict';

  const VERSION = '1.0.0';

  const DEFAULT_SECTIONS = {
    mcq: 'PHẦN I. TRẮC NGHIỆM NHIỀU LỰA CHỌN',
    true_false: 'PHẦN II. TRẮC NGHIỆM ĐÚNG – SAI',
    short_answer: 'PHẦN III. TRẢ LỜI NGẮN'
  };

  const SUP_MAP = {
    '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
    '+': '⁺', '-': '⁻', '−': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
    'n': 'ⁿ', 'i': 'ⁱ', 'x': 'ˣ'
  };

  // ---------------------------------------------------------------------------
  // Tiện ích chuỗi
  // ---------------------------------------------------------------------------
  function squish(str) {
    return String(str == null ? '' : str).replace(/\s+/g, ' ').trim();
  }

  function foldVN(str) {
    return String(str == null ? '' : str)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D');
  }

  function normToken(str) {
    return foldVN(str).toUpperCase().replace(/[^A-Z0-9]/g, '');
  }

  function keyForIndex(idx) {
    const letters = 'abcdefghijklmnopqrstuvwxyz';
    return letters[idx] || String(idx + 1);
  }

  // ---------------------------------------------------------------------------
  // Bảng ánh xạ thẻ
  // ---------------------------------------------------------------------------
  const BLOCK_TAGS = {
    CAU: 'mcq', CAUHOI: 'mcq', MCQ: 'mcq', TN: 'mcq', TRACNGHIEM: 'mcq',
    DUNGSAI: 'true_false', DS: 'true_false', TF: 'true_false', TRUEFALSE: 'true_false',
    TLN: 'short_answer', TRAHOINGAN: 'short_answer', NGAN: 'short_answer',
    SA: 'short_answer', SHORT: 'short_answer', SHORTANSWER: 'short_answer'
  };

  const META_TAGS = {
    TIEUDE: 'title', TITLE: 'title',
    GHICHU: 'note', NOTE: 'note', GIAITHICH: 'note', LOIGIAI: 'note'
  };

  const ANSWER_TAGS = {
    DAPAN: 1, DA: 1, DAPANDE: 1, DAPANNGAN: 1, ANSWER: 1
  };

  const TF_TRUE_TAGS = { D: 1, DUNG: 1, TRUE: 1, T: 1 };
  const TF_FALSE_TAGS = { S: 1, SAI: 1, FALSE: 1, F: 1 };

  /**
   * Đọc thẻ ở đầu dòng: [CAU] ..., [*B] ..., [DUNGSAI] ..., [DAPAN] ...
   * Trả về null nếu dòng không mở đầu bằng thẻ.
   */
  function readLineTag(line) {
    let s = String(line || '').trim();
    if (!s) return null;
    // Bỏ cặp markdown bao quanh cả dòng: **...** / __...__ / `...`
    const mdWrap = s.match(/^(\*\*|__|`+)([\s\S]*)\1$/);
    if (mdWrap) s = mdWrap[2].trim();
    // Bỏ markdown mở đầu ngay trước thẻ: **[CAU] ...**
    const mdLead = s.match(/^(?:\*\*|__|`+)\s*(\[[\s\S]*)$/);
    if (mdLead) s = mdLead[1].trim();
    const m = s.match(/^\[([^\[\]]+)\]\s*(?:\*\*|__|`+)?\s*:?\s*([\s\S]*)$/);
    if (!m) return null;
    let inside = m[1].trim();
    let star = false;
    if (inside.startsWith('*') || inside.endsWith('*')) {
      star = true;
      inside = inside.replace(/^\*+/, '').replace(/\*+$/, '').trim();
    }
    const token = normToken(inside);
    if (!token) return null;
    return { token, base: token.replace(/\d+$/, ''), star, rest: m[2].trim() };
  }

  /**
   * Chuỗi kiểu "a) Đ, b) S, c) Đ, d) S" / "Đ S Đ S" -> [true, false, true, false].
   * Trả về [] nếu không có token Đúng/Sai nào.
   */
  function truthWordToBool(word) {
    const tok = foldVN(word).toUpperCase();
    if (tok === 'DUNG' || tok === 'D' || tok === 'TRUE' || tok === 'T') return true;
    if (tok === 'SAI' || tok === 'S' || tok === 'FALSE' || tok === 'F') return false;
    return null;
  }

  function parseTruthSequence(text) {
    const src = String(text == null ? '' : text);
    const out = [];
    // Ưu tiên dạng có nhãn: "a) Đúng | b) Sai | c) Đ | d) S"
    const pairRe = /(?:^|[\s,;|])([a-dA-D])\s*[).:]\s*(Đúng|Sai|True|False|Đ|S)(?![A-Za-zÀ-ỹ])/giu;
    let m;
    while ((m = pairRe.exec(src))) {
      const val = truthWordToBool(m[2]);
      if (val !== null) out.push(val);
    }
    if (out.length) return out;
    // Dạng chuỗi token: "Đ S Đ S" / "Đúng, Sai, Đúng, Sai"
    // (chuẩn hóa hoa toàn bộ để chữ "d)" "b)" không bị nhầm thành Đúng/Sai)
    const upper = foldVN(src).toUpperCase();
    const re = /(DUNG|SAI|TRUE|FALSE|D|S|T|F)(?![A-Z).])/g;
    while ((m = re.exec(upper))) {
      const val = truthWordToBool(m[1]);
      if (val !== null) out.push(val);
    }
    return out;
  }

  function splitShortAnswer(val) {
    const t = squish(val);
    const m = t.match(/^([^()]{1,40}?)\s*\((.+)\)\s*$/u);
    if (m && squish(m[1])) {
      return { correct: squish(m[1]), note: squish(m[2]) };
    }
    return { correct: t, note: '' };
  }

  function splitTrailingAnswer(text) {
    const m = String(text || '').match(/^(.*?)\s*(?:Đáp\s*án(?:\s*đúng)?|ĐA)\s*[:：]\s*(.+)$/iu);
    if (!m) return { text, answer: '' };
    return { text: m[1].trim(), answer: m[2].trim() };
  }

  // ---------------------------------------------------------------------------
  // Kiểm tra & chuẩn hóa câu hỏi theo đúng schema quiz-app.js
  // ---------------------------------------------------------------------------
  function validateQuestion(q) {
    const errs = [];
    if (!q || !q.type) {
      errs.push('Câu hỏi thiếu loại (type).');
      return errs;
    }
    const prompt = squish(q.prompt || '');
    if (q.type === 'mcq') {
      if (!prompt && !q.image) errs.push('Câu trắc nghiệm thiếu nội dung câu hỏi.');
      const opts = Array.isArray(q.options) ? q.options : [];
      ['A', 'B', 'C', 'D'].forEach((k) => {
        const o = opts.find((x) => x && x.key === k);
        if (!o) errs.push(`Câu trắc nghiệm thiếu lựa chọn [${k}].`);
        else if (!squish(o.text)) errs.push(`Lựa chọn [${k}] đang trống.`);
      });
      if (opts.length !== 4) errs.push(`Câu trắc nghiệm phải có đúng 4 lựa chọn A–D (hiện có ${opts.length}).`);
      if (!['A', 'B', 'C', 'D'].includes(q.correct)) {
        errs.push('Chưa xác định được đáp án đúng (cần đánh dấu * đúng một lựa chọn).');
      }
    } else if (q.type === 'true_false') {
      const sts = Array.isArray(q.statements) ? q.statements : [];
      if (!sts.length) errs.push('Câu Đúng/Sai chưa có mệnh đề nào ([D]/[S]).');
      sts.forEach((s, i) => {
        if (!squish(s && s.text)) errs.push(`Mệnh đề ${i + 1} đang trống.`);
        if (typeof (s && s.correct) !== 'boolean') errs.push(`Mệnh đề ${i + 1} chưa rõ Đúng hay Sai.`);
      });
      const seen = new Set();
      sts.forEach((s) => {
        if (s && seen.has(s.key)) errs.push(`Mệnh đề bị trùng khóa "${s.key}".`);
        if (s) seen.add(s.key);
      });
    } else if (q.type === 'short_answer') {
      if (!prompt && !q.image) errs.push('Câu trả lời ngắn thiếu nội dung câu hỏi.');
      if (!squish(q.correct)) errs.push('Câu trả lời ngắn chưa có đáp án ([DAPAN]).');
    } else {
      errs.push(`Loại câu không hỗ trợ: ${q.type}`);
    }
    return errs;
  }

  function sanitizeQuestion(q, index) {
    const out = {
      id: String(q.id || ('q' + (index + 1))),
      origNum: q.origNum || (index + 1),
      type: q.type,
      section: q.section || DEFAULT_SECTIONS[q.type] || '',
      prompt: squish(q.prompt || '')
    };
    if (q.type === 'mcq') {
      out.options = ['A', 'B', 'C', 'D'].map((k) => {
        const o = (q.options || []).find((x) => x && x.key === k);
        return { key: k, text: squish(o ? o.text : '') };
      });
      out.correct = q.correct;
    } else if (q.type === 'true_false') {
      out.statements = (q.statements || []).map((s, i) => ({
        key: s.key || keyForIndex(i),
        text: squish(s.text || ''),
        correct: s.correct
      }));
    } else if (q.type === 'short_answer') {
      out.correct = String(q.correct == null ? '' : q.correct).trim();
    }
    if (q.image) out.image = q.image;
    if (q.passage) out.passage = q.passage;
    if (q.note) out.note = squish(q.note);
    return out;
  }

  function countByType(questions) {
    const stats = { total: 0, mcq: 0, true_false: 0, short_answer: 0 };
    (questions || []).forEach((q) => {
      stats.total += 1;
      if (stats[q.type] !== undefined) stats[q.type] += 1;
    });
    return stats;
  }

  function getValidQuestions(examOrList) {
    const list = Array.isArray(examOrList) ? examOrList : (examOrList && examOrList.questions) || [];
    return list.filter((q) => q && !q._hasError && validateQuestion(q).length === 0);
  }

  // Gắn cờ lỗi (không enumerable) cho câu hỏi có issue mức error để preview không xuất bản nhầm.
  function markQuestionErrorFlags(questions, issues) {
    const badIdx = new Set();
    (issues || []).forEach((i) => {
      if (i && i.level === 'error' && typeof i.block === 'number') badIdx.add(i.block);
    });
    (questions || []).forEach((q, idx) => {
      if (!q) return;
      if (badIdx.has(idx) || validateQuestion(q).length > 0) {
        try {
          Object.defineProperty(q, '_hasError', { value: true, enumerable: false, configurable: true, writable: true });
        } catch (e) {
          q._hasError = true;
        }
      }
    });
  }

  function createEmptyQuestion(type, options) {
    options = options || {};
    const section = options.section || DEFAULT_SECTIONS[type] || '';
    const base = { id: '', origNum: options.origNum || 1, type, section, prompt: '' };
    if (type === 'mcq') {
      base.options = ['A', 'B', 'C', 'D'].map((k) => ({ key: k, text: '' }));
      base.correct = '';
    } else if (type === 'true_false') {
      base.statements = ['a', 'b', 'c', 'd'].map((k) => ({ key: k, text: '', correct: null }));
    } else if (type === 'short_answer') {
      base.correct = '';
    }
    return base;
  }

  function buildResult(title, questions, issues, extra) {
    markQuestionErrorFlags(questions, issues);
    const errors = issues.filter((i) => i.level === 'error');
    const stats = countByType(questions);
    const validStats = countByType(getValidQuestions(questions));
    return Object.assign({
      ok: questions.length > 0 && errors.length === 0,
      title: squish(title) || 'Đề tự tạo',
      questions,
      issues,
      stats,
      validStats,
      errorCount: errors.length,
      warningCount: issues.filter((i) => i.level === 'warning').length
    }, extra || {});
  }

  // ---------------------------------------------------------------------------
  // Prompt chuẩn cho AI (BYO-AI)
  // ---------------------------------------------------------------------------
  function getPromptTemplate() {
    return [
      'Chuyển toàn bộ câu hỏi trong tài liệu dưới đây sang định dạng thẻ RAW bên dưới.',
      '',
      'QUY TẮC BẮT BUỘC:',
      '1. Giữ nguyên chữ, số liệu, đơn vị và thứ tự câu. Không bịa thêm câu.',
      '2. Mỗi thẻ nằm trên 1 dòng riêng. Không ghi "Câu 1:", "Câu 2:" sau thẻ.',
      '3. CÁCH ĐỌC ĐÁNH DẤU ĐÁP ÁN TRONG FILE GỐC VÀ CHUYỂN THÀNH DẤU *:',
      '   - Kiểm tra kỹ mọi kiểu đánh dấu trên CẢ chữ cái đầu ("A.", "B.", "C.", "D.", "a)", "b)") LẪN toàn bộ nội dung phương án:',
      '     + Gạch chân (underline, kể cả chỉ gạch chân mỗi chữ "A."), in đậm (bold), in nghiêng (italic).',
      '     + Chữ màu khác (đỏ, xanh...), bôi màu nền (highlight vàng/xanh...), dấu * hoặc ✓.',
      '     + Dòng "Đáp án:" dưới câu, bảng đáp án ở cuối đề, hoặc câu ghi chú chung (ví dụ: "Các phương án A và B là đúng và được in nghiêng").',
      '   - Nếu file là .docx và bạn có công cụ đọc code/Python, hãy kiểm tra trực tiếp định dạng trong file (word/document.xml hoặc python-docx: w:u, w:b, w:i, w:color, w:highlight) thay vì chỉ đọc bản text trơn làm mất dấu gạch chân.',
      '   - Hễ phương án nào có 1 trong các dấu hiệu trên -> BẮT BUỘC chuyển ngay thành dấu * đặt trước chữ cái đáp án trong RAW (ví dụ: A. có gạch chân -> [*A] Nội dung...).',
      '4. GIỮ NGUYÊN ĐÁP ÁN GỐC (KHÔNG TỰ Ý SỬA):',
      '   - Chuyển đúng theo đáp án đã đánh dấu trong file gốc.',
      '   - Trắc nghiệm có dấu hiệu đáp án -> đặt dấu * trước chữ cái đúng ([*A], [*B], [*C], [*D]). Chỉ khi hoàn toàn không thấy dấu hiệu nào mới bỏ dấu *.',
      '   - Đúng/Sai có dấu hiệu đáp án -> dùng [D] (Đúng) hoặc [S] (Sai). Chưa rõ -> dùng [M] cho mỗi ý.',
      '   - Trả lời ngắn có đáp án -> ghi sau [DAPAN]. Chưa rõ -> để trống sau [DAPAN].',
      '5. KIỂM TRA LẠI & GỢI Ý SỬA (KHÔNG TỰ Ý ĐỔI ĐÁP ÁN TRONG RAW):',
      '   - Sau khi chuyển xong, hãy đọc lại kiến thức từng câu. Nếu phát hiện đáp án trong file gốc có vẻ sai hoặc mâu thuẫn, TUYỆT ĐỐI KHÔNG tự ý sửa trong phần RAW; hãy liệt kê ngắn gọn BÊN DƯỚI khung mã nguồn (ví dụ: "Gợi ý sửa: Câu 5 file chọn A nhưng đúng phải là C") để tôi tự quyết định.',
      '6. ĐỀ CÓ HÌNH ẢNH / SƠ ĐỒ / BIỂU ĐỒ:',
      '   - Nếu câu hỏi có hình ảnh, bảng biểu hoặc hình vẽ không đọc được thành chữ, hãy chèn thẻ [thieu anh] vào đúng vị trí đó trong nội dung câu hỏi (ví dụ: [CAU] Quan sát hình sau: [thieu anh] Nhận định nào đúng?).',
      '7. Nếu đề có tiêu đề, ghi dòng đầu là: [TIEUDE] Tên đề',
      '8. ĐẦU RA RAW CÓ NÚT SAO CHÉP: Đặt toàn bộ các dòng thẻ vào ĐÚNG 1 khung mã nguồn (```text ... ```) để tôi bấm sao chép nhanh. Không viết chữ thừa bên trong khung mã nguồn.',
      '',
      'MẪU 3 DẠNG CÂU:',
      '',
      '1) Trắc nghiệm (4 phương án A, B, C, D):',
      '[CAU] Nội dung câu hỏi',
      '[A] Phương án A',
      '[*B] Phương án đúng (bỏ dấu * nếu chưa rõ đáp án)',
      '[C] Phương án C',
      '[D] Phương án D',
      '',
      '2) Đúng / Sai (giữ đủ các ý theo thứ tự a, b, c, d; bỏ "a)", "b)" ở đầu ý):',
      '[DUNGSAI] Nội dung câu hỏi',
      '[D] Ý đúng',
      '[S] Ý sai',
      '[D] Ý đúng',
      '[S] Ý sai',
      '(Nếu chưa rõ Đúng hay Sai thì ghi [M] thay cho [D]/[S])',
      '',
      '3) Trả lời ngắn:',
      '[TLN] Nội dung câu hỏi',
      '[DAPAN] Đáp án ngắn (để trống nếu chưa rõ)',
      '',
      'VÍ DỤ:',
      '[TIEUDE] Đề kiểm tra 15 phút - Hóa học',
      '[CAU] Chất nào thuộc loại ester?',
      '[A] CH3COOH',
      '[*B] CH3COOC2H5',
      '[C] C2H5OH',
      '[D] CH3CHO',
      '',
      '[CAU] Quan sát thí nghiệm sau: [thieu anh] Hiện tượng thu được là gì?',
      '[A] Có kết tủa trắng',
      '[B] Sủi bọt khí',
      '[C] Dung dịch chuyển xanh',
      '[D] Không có hiện tượng',
      '',
      '[DUNGSAI] Xét các phát biểu về nước:',
      '[D] Nước tinh khiết sôi ở 100°C ở áp suất chuẩn.',
      '[S] Công thức của nước là H2O2.',
      '[M] Ý c chưa rõ đáp án.',
      '[M] Ý d chưa rõ đáp án.',
      '',
      '[TLN] Ong đực có bao nhiêu NST nếu 2n = 32?',
      '[DAPAN] 16',
      '',
      'Hãy bắt đầu chuyển tài liệu sau:'
    ].join('\n');
  }

  // ---------------------------------------------------------------------------
  // Parser 1: văn bản thẻ (kết quả của AI)
  // ---------------------------------------------------------------------------
  function newRawBlock(type, line) {
    return {
      type,
      line,
      promptParts: [],
      options: {},
      lastOption: null,
      statements: [],
      answerParts: [],
      note: '',
      explicitCorrect: '',
      answerSequence: null,
      lastField: 'prompt'
    };
  }

  function appendBlockText(block, text) {
    const t = squish(text);
    if (!t) return;
    if (block.lastField === 'option' && block.lastOption) {
      const o = block.options[block.lastOption];
      if (o) o.text = squish(o.text + ' ' + t);
    } else if (block.lastField === 'statement' && block.statements.length) {
      const s = block.statements[block.statements.length - 1];
      s.text = squish(s.text + ' ' + t);
    } else if (block.lastField === 'answer') {
      block.answerParts.push(t);
    } else if (block.lastField === 'note') {
      block.note = squish(block.note + ' ' + t);
    } else {
      block.promptParts.push(t);
    }
  }

  function finalizeTaggedBlock(b, ctx) {
    const line = b.line;
    const issues = ctx.issues;
    let q = null;
    if (b.type === 'mcq') {
      const options = ['A', 'B', 'C', 'D'].map((k) => {
        const o = b.options[k];
        return { key: k, text: o ? squish(o.text) : '', star: !!(o && o.star) };
      });
      const starred = options.filter((o) => o.star).map((o) => o.key);
      if (starred.length > 1) {
        issues.push({ level: 'error', message: `Có nhiều hơn một đáp án được đánh dấu * (${starred.join(', ')}).`, line, block: ctx.index });
      }
      let correct = '';
      if (b.explicitCorrect && ['A', 'B', 'C', 'D'].includes(b.explicitCorrect)) {
        correct = b.explicitCorrect;
        if (starred.length === 1 && starred[0] !== correct) {
          issues.push({ level: 'warning', message: `[DAPAN] là ${correct} nhưng dấu * ở ${starred[0]}; ưu tiên [DAPAN].`, line, block: ctx.index });
        }
      } else if (starred.length === 1) {
        correct = starred[0];
      } else if (starred.length > 1) {
        correct = starred[0];
      }
      q = {
        id: '', origNum: 0, type: 'mcq', section: ctx.sections.mcq,
        prompt: squish(b.promptParts.join(' ')),
        options: options.map((o) => ({ key: o.key, text: o.text })),
        correct
      };
    } else if (b.type === 'true_false') {
      const stmts = b.statements.map((s, idx) => {
        let correct = s.correct;
        if (typeof correct !== 'boolean' && Array.isArray(b.answerSequence) && typeof b.answerSequence[idx] === 'boolean') {
          correct = b.answerSequence[idx];
        }
        return { key: keyForIndex(idx), text: squish(s.text), correct: typeof correct === 'boolean' ? correct : null };
      });
      if (Array.isArray(b.answerSequence) && stmts.length && b.answerSequence.length !== stmts.length) {
        issues.push({ level: 'warning', message: `[DAPAN] có ${b.answerSequence.length} giá trị nhưng câu có ${stmts.length} mệnh đề.`, line, block: ctx.index });
      }
      q = {
        id: '', origNum: 0, type: 'true_false', section: ctx.sections.true_false,
        prompt: squish(b.promptParts.join(' ')),
        statements: stmts
      };
    } else {
      q = {
        id: '', origNum: 0, type: 'short_answer', section: ctx.sections.short_answer,
        prompt: squish(b.promptParts.join(' ')),
        correct: squish(b.answerParts.join(' '))
      };
    }
    if (b.note) q.note = squish(b.note);
    return q;
  }

  function extractTaggedFenceLines(rawText) {
    const rawLines = String(rawText || '')
      .replace(/\r\n?/g, '\n')
      .replace(/[\u200B-\u200D\uFEFF]/g, '')
      .split('\n');
    const blocks = [];
    let inFence = false;
    let cur = [];
    for (let i = 0; i < rawLines.length; i += 1) {
      const t = rawLines[i].trim();
      if (/^(```|~~~)/.test(t)) {
        if (!inFence) {
          inFence = true;
          cur = [];
        } else {
          inFence = false;
          blocks.push(cur);
          cur = [];
        }
        continue;
      }
      if (inFence) cur.push(rawLines[i]);
    }
    const tagged = blocks.filter((b) => b.some((ln) => {
      const tag = readLineTag(ln);
      return tag && (BLOCK_TAGS[tag.base] || META_TAGS[tag.base] === 'title');
    }));
    if (tagged.length) {
      return tagged.reduce((acc, b) => acc.concat(b), []);
    }
    return rawLines;
  }

  function parseTaggedText(rawText, options) {
    options = options || {};
    const idPrefix = options.idPrefix || 'q';
    const sections = Object.assign({}, DEFAULT_SECTIONS, options.sections || {});
    const lines = extractTaggedFenceLines(rawText);

    const blocks = [];
    const issues = [];
    const preamble = [];
    let title = options.title || '';
    let cur = null;

    for (let i = 0; i < lines.length; i += 1) {
      const lineNo = i + 1;
      let line = lines[i].trim();
      if (!line) continue;
      if (/^(```|~~~)/.test(line)) continue;
      line = line.replace(/^#{1,6}\s+/, '');
      line = line.replace(/^(\*\*|__)([\s\S]*?)\1$/, '$2').trim();

      const tag = readLineTag(line);
      if (!tag) {
        if (cur) appendBlockText(cur, line);
        else preamble.push(line);
        continue;
      }

      const t = tag.token;
      const base = tag.base;

      if (META_TAGS[base] === 'title') {
        title = squish(tag.rest).replace(/^["“]|["”]$/g, '');
        continue;
      }

      if (BLOCK_TAGS[base]) {
        if (cur) blocks.push(cur);
        cur = newRawBlock(BLOCK_TAGS[base], lineNo);
        if (tag.rest) cur.promptParts.push(squish(tag.rest));
        continue;
      }

      if (!cur) {
        issues.push({ level: 'error', message: `Thẻ [${t}] xuất hiện trước khi có câu hỏi.`, line: lineNo, block: null });
        preamble.push(line);
        continue;
      }

      if (META_TAGS[base] === 'note') {
        cur.note = squish(cur.note + ' ' + tag.rest);
        cur.lastField = 'note';
        continue;
      }

      if (ANSWER_TAGS[t]) {
        if (cur.type === 'short_answer') {
          cur.answerParts.push(tag.rest);
          cur.lastField = 'answer';
        } else if (cur.type === 'mcq') {
          const val = squish(tag.rest).replace(/^[*✓✔]\s*/u, '');
          const letterM = val.match(/^([A-D])(?![A-Za-zÀ-ỹ])/u);
          if (letterM) {
            cur.explicitCorrect = letterM[1];
          } else {
            const foundKey = ['A', 'B', 'C', 'D'].find((k) => (
              cur.options[k] && squish(cur.options[k].text).toLowerCase() === val.toLowerCase()
            ));
            if (foundKey) cur.explicitCorrect = foundKey;
            else issues.push({ level: 'warning', message: `Không đọc được [DAPAN] "${tag.rest}" cho câu trắc nghiệm.`, line: lineNo, block: null });
          }
        } else if (cur.type === 'true_false') {
          const seq = parseTruthSequence(tag.rest);
          if (seq.length) cur.answerSequence = seq;
          else issues.push({ level: 'warning', message: `Không đọc được [DAPAN] "${tag.rest}" cho câu Đúng/Sai.`, line: lineNo, block: null });
        }
        continue;
      }

      if (cur.type === 'mcq' && /^[A-D]$/.test(t)) {
        if (cur.options[t]) {
          issues.push({ level: 'error', message: `Lựa chọn [${t}] bị lặp lại.`, line: lineNo, block: null });
        }
        let optText = tag.rest;
        let star = tag.star;
        if (/\s*[*✓✔]\s*$/u.test(optText)) {
          star = true;
          optText = optText.replace(/\s*[*✓✔]\s*$/u, '').trim();
        }
        cur.options[t] = { key: t, text: squish(optText), star };
        cur.lastField = 'option';
        cur.lastOption = t;
        continue;
      }

      if (cur.type === 'true_false' && (TF_TRUE_TAGS[t] || TF_FALSE_TAGS[t])) {
        cur.statements.push({ text: squish(tag.rest), correct: !!TF_TRUE_TAGS[t] });
        cur.lastField = 'statement';
        continue;
      }

      // Cho phép mệnh đề Đúng/Sai chưa rõ đáp án: [M]/[Y]/[CHUARO] (không dùng [D] vì trùng Đúng)
      if (cur.type === 'true_false' && (t === 'M' || t === 'Y' || t === 'CHUARO' || t === 'A' || t === 'B' || t === 'C')) {
        cur.statements.push({ text: squish(tag.rest), correct: null });
        cur.lastField = 'statement';
        continue;
      }

      // Thẻ không nhận diện được (ví dụ [Fe]) coi như nội dung bình thường
      appendBlockText(cur, line);
    }
    if (cur) blocks.push(cur);

    const counters = { mcq: 0, true_false: 0, short_answer: 0 };
    const questions = [];
    const ctx = { idPrefix, sections, issues, index: 0 };

    blocks.forEach((b, bi) => {
      const hasContent = b.promptParts.length || b.statements.length || b.answerParts.length
        || Object.keys(b.options).length || b.note;
      if (!hasContent) {
        issues.push({ level: 'warning', message: `Bỏ qua thẻ rỗng ở dòng ${b.line}.`, line: b.line, block: null });
        return;
      }
      ctx.index = questions.length;
      const q = finalizeTaggedBlock(b, ctx);
      q.id = idPrefix + (bi + 1);
      q.origNum = counters[q.type] + 1;
      counters[q.type] += 1;
      const problems = validateQuestion(q);
      problems.forEach((msg) => {
        issues.push({ level: 'error', message: msg, line: b.line, block: ctx.index });
      });
      questions.push(q);
    });

    let finalTitle = title;
    if (!finalTitle) {
      const first = preamble.map(squish).find((x) => x);
      if (first) finalTitle = first.replace(/^["“]|["”]$/g, '').slice(0, 150);
    }
    return buildResult(finalTitle, questions, issues, { source: 'tags' });
  }

  // ---------------------------------------------------------------------------
  // Parser 2: .docx (HTML do Mammoth.js chuyển) — bước 1: HTML -> dòng có đánh dấu
  // ---------------------------------------------------------------------------
  function decodeEntities(s) {
    const named = {
      amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
      rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—',
      hellip: '…', middot: '·', times: '×', divide: '÷', deg: '°',
      sup2: '²', sup3: '³', alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ',
      pi: 'π', mu: 'μ', rarr: '→', larr: '←', harr: '↔', le: '≤', ge: '≥',
      ne: '≠', plusmn: '±', frac12: '½', copy: '©', reg: '®', trade: '™'
    };
    return String(s || '').replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, code) => {
      if (code[0] === '#') {
        const n = code[1] === 'x' || code[1] === 'X'
          ? parseInt(code.slice(2), 16)
          : parseInt(code.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : m;
      }
      return named[code] !== undefined ? named[code] : m;
    });
  }

  function popToTag(stack, tag) {
    for (let i = stack.length - 1; i > 0; i -= 1) {
      if (stack[i].tag === tag) {
        stack.length = i;
        return;
      }
    }
  }

  /**
   * Chuyển HTML của Mammoth thành [{ text, marks:[{start,end,underline,bold}], hasImage }].
   * Tự viết tokenizer nhỏ để chạy được cả trong browser lẫn Node (không cần DOMParser).
   */
  function htmlToDocLines(html) {
    const src = String(html || '');
    const BLOCK = new Set(['P', 'DIV', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TABLE', 'UL', 'OL', 'BLOCKQUOTE', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'PRE', 'HR', 'FIGURE', 'FIGCAPTION']);
    const VOID = new Set(['BR', 'IMG', 'HR', 'INPUT', 'META', 'LINK', 'COL', 'AREA', 'BASE', 'EMBED', 'SOURCE', 'TRACK', 'WBR']);
    const lines = [];
    let chars = [];
    let imageCount = 0;
    let rowCells = 0;
    let pendingImage = false;
    const stack = [{ tag: '#root', u: false, b: false, sup: 0 }];
    const top = () => stack[stack.length - 1];

    const pushChars = (text, fmt) => {
      for (const ch of text) chars.push({ ch, u: fmt.u, b: fmt.b, sup: fmt.sup });
    };

    const flush = () => {
      if (!chars.length) return;
      let out = '';
      const flags = [];
      let prevSpace = true;
      for (const c of chars) {
        if (/\s/.test(c.ch)) {
          if (prevSpace) continue;
          out += ' ';
          flags.push({ u: c.u, b: c.b });
          prevSpace = true;
        } else {
          let ch = c.ch;
          if (c.sup > 0) {
            ch = SUP_MAP[ch] || ch;
          }
          out += ch;
          flags.push({ u: c.u, b: c.b });
          prevSpace = false;
        }
      }
      chars = [];
      while (out.endsWith(' ')) {
        out = out.slice(0, -1);
        flags.pop();
      }
      if (!out) return;
      const marks = [];
      let i = 0;
      while (i < out.length) {
        const f = flags[i];
        let j = i + 1;
        while (j < out.length && flags[j].u === f.u && flags[j].b === f.b) j += 1;
        if (f.u || f.b) marks.push({ start: i, end: j, underline: !!f.u, bold: !!f.b });
        i = j;
      }
      lines.push({ text: out, marks, hasImage: pendingImage });
      pendingImage = false;
    };

    const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+)/g;
    let m;
    while ((m = re.exec(src))) {
      if (m[4] !== undefined) {
        pushChars(decodeEntities(m[4]), top());
        continue;
      }
      if (!m[2]) continue;
      const closing = m[1] === '/';
      const tag = m[2].toUpperCase();
      const attrs = m[3] || '';

      if (tag === 'BR') {
        flush();
        continue;
      }
      if (tag === 'IMG') {
        if (!closing) {
          imageCount += 1;
          pendingImage = true;
        }
        continue;
      }
      if (closing) {
        if (tag === 'TD' || tag === 'TH') continue;
        if (tag === 'TR') {
          flush();
          rowCells = 0;
          popToTag(stack, tag);
          continue;
        }
        if (BLOCK.has(tag)) {
          flush();
          popToTag(stack, tag);
          continue;
        }
        popToTag(stack, tag);
        continue;
      }

      const selfClose = /\/\s*$/.test(attrs);
      if (tag === 'TD' || tag === 'TH') {
        if (rowCells > 0) pushChars(' | ', { u: false, b: false, sup: 0 });
        rowCells += 1;
      } else if (tag === 'TR') {
        flush();
        rowCells = 0;
      } else if (BLOCK.has(tag)) {
        flush();
      }
      if (VOID.has(tag) || selfClose) continue;

      const parent = top();
      let u = parent.u;
      let b = parent.b;
      const sup = parent.sup + (tag === 'SUP' ? 1 : 0);
      if (tag === 'U' || tag === 'INS') u = true;
      if (tag === 'STRONG' || tag === 'B') b = true;
      if (['SPAN', 'P', 'DIV', 'TD', 'TH', 'FONT'].includes(tag)) {
        const sm = attrs.match(/style\s*=\s*("([^"]*)"|'([^']*)')/i);
        const style = sm ? (sm[2] || sm[3] || '') : '';
        if (/text-decoration[^;]*underline/i.test(style) || /text-decoration-line\s*:\s*underline/i.test(style)) u = true;
        if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(style)) b = true;
      }
      stack.push({ tag, u, b, sup });
    }
    flush();
    return { lines, imageCount };
  }

  // ---------------------------------------------------------------------------
  // Bảng đáp án cuối file .docx
  // ---------------------------------------------------------------------------
  const TF_TOKEN_SRC = '(?:Đúng|Sai|True|False|Đ|S)(?![A-Za-zÀ-ỹ])';
  const TF_SEQ_SRC = '(?:^|[\\s,;|])(?:C(?:â|a)u\\s*)?(\\d+)\\s*[.:)\\-–]?\\s*((?:(?:[a-dA-D]\\s*[).]\\s*)?' + TF_TOKEN_SRC + '(?:\\s*[,;|/]?\\s*)?){2,})';
  const MCQ_PAIR_SRC = '(?:^|[\\s,;|])(?:C(?:â|a)u\\s*)?(\\d+)\\s*[.:)\\-–]?\\s*([A-D])(?![A-Za-zÀ-ỹ])';

  function truthTokensToBooleans(str) {
    const out = [];
    const re = new RegExp(TF_TOKEN_SRC, 'giu');
    let mm;
    while ((mm = re.exec(str))) {
      const tok = foldVN(mm[0]).toUpperCase();
      if (tok === 'DUNG' || tok === 'D' || tok === 'TRUE') out.push(true);
      else if (tok === 'SAI' || tok === 'S' || tok === 'FALSE') out.push(false);
    }
    return out;
  }

  /**
   * Nhận diện đáp án từ vùng "BẢNG ĐÁP ÁN":
   *   "1. A 2. B 3. C" | "Câu 1: A, Câu 2: B" | "1. Đ S Đ S" | "Câu 1: a) Đ, b) S..."
   *   short chỉ đọc khi allowShort = true (khi có tiêu đề ĐÁP ÁN rõ ràng).
   */
  function parseAnswerKeyText(text, opts) {
    opts = opts || {};
    const mcq = {};
    const tf = {};
    const short = {};
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');

    lines.forEach((rawLine) => {
      const line = squish(rawLine);
      if (!line) return;
      let structured = false;
      const tfRe = new RegExp(TF_SEQ_SRC, 'giu');
      let m;
      while ((m = tfRe.exec(line))) {
        const vals = truthTokensToBooleans(m[2]);
        if (vals.length >= 2) {
          tf[parseInt(m[1], 10)] = vals;
          structured = true;
        }
      }
      const restLine = line.replace(new RegExp(TF_SEQ_SRC, 'giu'), ' ');
      const mcqRe = new RegExp(MCQ_PAIR_SRC, 'giu');
      let mcqFound = 0;
      while ((m = mcqRe.exec(restLine))) {
        mcq[parseInt(m[1], 10)] = m[2].toUpperCase();
        mcqFound += 1;
      }
      if (mcqFound || structured) return;

      if (opts.allowShort) {
        const sm = line.match(/^(?:C(?:â|a)u\s*)?(\d+)\s*[.:)\-–]\s*(.+)$/iu);
        if (sm) {
          const val = squish(sm[2]);
          if (val && !/^[A-D]$/i.test(val)) short[parseInt(sm[1], 10)] = val;
        }
      }
    });
    return { mcq, tf, short };
  }

  /**
   * Kiểm tra một dòng có phải dòng chỉ chứa đáp án (dùng khi file không có tiêu đề ĐÁP ÁN).
   */
  function analyzeAnswerOnlyLine(line) {
    const text = squish(line);
    const mcq = {};
    const tf = {};
    let count = 0;
    let rest = text.replace(new RegExp(TF_SEQ_SRC, 'giu'), (whole, num, seq) => {
      const vals = truthTokensToBooleans(seq);
      if (vals.length >= 2) {
        tf[parseInt(num, 10)] = vals;
        count += 1;
        return ' ';
      }
      return whole;
    });
    rest = rest.replace(new RegExp(MCQ_PAIR_SRC, 'giu'), (whole, num, letter) => {
      mcq[parseInt(num, 10)] = letter.toUpperCase();
      count += 1;
      return ' ';
    });
    const residual = rest.replace(/[\s,;|/.\-–—:()]+/g, '');
    return { isAnswerOnly: count > 0 && residual.length === 0, mcq, tf, count };
  }

  // ---------------------------------------------------------------------------
  // Parser 2: .docx — bước 2: dòng có đánh dấu -> schema quiz-app.js
  // ---------------------------------------------------------------------------
  function markRatios(line, start, end) {
    const text = line.text || '';
    const from = Math.max(0, start);
    const to = Math.min(end, text.length);
    let total = 0;
    let u = 0;
    let b = 0;
    for (let p = from; p < to; p += 1) {
      if (text[p] === ' ') continue;
      total += 1;
      const marks = line.marks || [];
      for (let k = 0; k < marks.length; k += 1) {
        if (p >= marks[k].start && p < marks[k].end) {
          if (marks[k].underline) u += 1;
          if (marks[k].bold) b += 1;
          break;
        }
      }
    }
    if (!total) return { underline: 0, bold: 0 };
    return { underline: u / total, bold: b / total };
  }

  function isAnswerKeyHeading(text) {
    return /^(?:PHẦN\s*[IVX\d]+\s*[.:)]?\s*)?(?:BẢNG\s+)?(?:ĐÁP\s*ÁN|HƯỚNG\s*DẪN\s+CHẤM|ANSWER\s*KEY)(?:\s+(?:VÀ\s+THANG\s+ĐIỂM|CHI\s+TIẾT|PHẦN\s*[IVX\d]+|ĐỀ\s*(?:SỐ\s*)?\d+|TRẮC\s*NGHIỆM|ĐÚNG\s*[-–/]\s*SAI|TRẢ\s*LỜI\s*NGẮN))?\s*[:.]?\s*$/iu.test(squish(text));
  }

  function parseDocxHtml(html, options) {
    options = options || {};
    const idPrefix = options.idPrefix || 'q';
    const sections = Object.assign({}, DEFAULT_SECTIONS, options.sections || {});
    const issues = [];
    const { lines, imageCount } = htmlToDocLines(html);

    // Nếu file .docx thực chất là văn bản thẻ do AI xuất ra ([CAU]/[DUNGSAI]/[TLN]...), đọc bằng parseTaggedText.
    const taggedBlockCount = lines.reduce((acc, l) => {
      const tg = readLineTag(l.text);
      return acc + (tg && BLOCK_TAGS[tg.base] ? 1 : 0);
    }, 0);
    if (taggedBlockCount > 0) {
      const taggedRes = parseTaggedText(lines.map((l) => l.text).join('\n'), options);
      if (imageCount > 0) {
        taggedRes.issues.push({
          level: 'warning',
          message: `Đã bỏ qua ${imageCount} hình ảnh trong file .docx (bản xem trước chỉ xử lý chữ). Hãy kiểm tra lại các câu có hình/bảng.`,
          line: null,
          block: null
        });
        taggedRes.warningCount = taggedRes.issues.filter((i) => i.level === 'warning').length;
      }
      taggedRes.source = 'docx-tags';
      taggedRes.imageCount = imageCount;
      return taggedRes;
    }

    if (imageCount > 0) {
      issues.push({
        level: 'warning',
        message: `Đã bỏ qua ${imageCount} hình ảnh trong file .docx (bản xem trước chỉ xử lý chữ). Hãy kiểm tra lại các câu có hình/bảng.`,
        line: null,
        block: null
      });
    }

    // Tách vùng bảng đáp án (nếu có)
    let keyStart = -1;
    for (let i = 0; i < lines.length; i += 1) {
      const t = squish(lines[i].text);
      if (t && isAnswerKeyHeading(t) && !/\?/.test(t)) {
        keyStart = i;
        break;
      }
    }

    let bodyLines = lines;
    let keyText = '';
    let allowShort = false;
    if (keyStart >= 0) {
      bodyLines = lines.slice(0, keyStart);
      keyText = lines.slice(keyStart + 1).map((l) => l.text).join('\n');
      allowShort = true;
    } else {
      // Không có tiêu đề: nhặt chuỗi dòng cuối chỉ chứa cặp đáp án A/B/C/D hoặc Đ/S
      const tail = [];
      const kept = [];
      let broken = false;
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        const t = squish(lines[i].text);
        if (!broken) {
          if (!t) {
            kept.push(lines[i]);
            continue;
          }
          const a = analyzeAnswerOnlyLine(t);
          if (a.isAnswerOnly) {
            tail.unshift(lines[i]);
            continue;
          }
          broken = true;
        }
        kept.push(lines[i]);
      }
      if (tail.length) {
        bodyLines = kept.reverse();
        keyText = tail.map((l) => l.text).join('\n');
      }
    }
    const ansKey = parseAnswerKeyText(keyText, { allowShort });

    const counters = { mcq: 0, true_false: 0, short_answer: 0 };
    const questions = [];
    const preamble = [];
    let idSeq = 0;
    let current = null;
    let currentSection = '';
    let lastField = null;

    const pushIssue = (level, message, line, block) => {
      issues.push({ level, message, line: line || null, block: block === undefined ? null : block });
    };

    const appendText = (text) => {
      const t = squish(text);
      if (!t) return;
      if (lastField && lastField.type === 'option' && current.options[lastField.index]) {
        current.options[lastField.index].text = squish(current.options[lastField.index].text + ' ' + t);
      } else if (lastField && lastField.type === 'statement' && current.statements[lastField.index]) {
        current.statements[lastField.index].text = squish(current.statements[lastField.index].text + ' ' + t);
      } else if (lastField && lastField.type === 'prompt') {
        current.promptParts.push(t);
      }
      // Các trường hợp khác (sau dòng Đáp án, sau tiêu đề phần...) bỏ qua để không làm bẩn câu hỏi
    };

    const finishCurrent = () => {
      if (!current) return;
      const raw = current;
      current = null;
      lastField = null;
      const qIndex = questions.length;
      const prompt = squish(raw.promptParts.join(' '));
      const hasOptions = raw.options.length > 0;
      const hasStatements = raw.statements.length > 0;
      if (!prompt && !hasOptions && !hasStatements && !raw.inlineAnswer) return;

      let q;
      if (hasOptions) {
        const optMap = {};
        raw.options.forEach((o) => {
          if (optMap[o.key]) pushIssue('error', `Câu ${raw.num}: lựa chọn [${o.key}] bị lặp lại.`, o.line, qIndex);
          optMap[o.key] = o;
        });
        const options = ['A', 'B', 'C', 'D'].map((k) => ({ key: k, text: optMap[k] ? squish(optMap[k].text) : '' }));
        const starred = raw.options.filter((o) => o.star).map((o) => o.key);
        let underlined = raw.options.filter((o) => o.markedUnderline).map((o) => o.key);
        let bolded = raw.options.filter((o) => o.markedBold).map((o) => o.key);
        // Nếu cả 4 lựa chọn cùng in đậm / gạch chân thì đó là định dạng tài liệu, không phải tín hiệu đáp án
        if (underlined.length === 4) underlined = [];
        if (bolded.length === 4) bolded = [];
        let correct = '';
        if (starred.length > 1) {
          pushIssue('error', `Câu ${raw.num}: có nhiều đáp án đánh dấu * (${starred.join(', ')}).`, raw.line, qIndex);
        }
        if (starred.length >= 1) {
          correct = starred[0];
        } else if (raw.inlineAnswer && /^[A-D]$/i.test(raw.inlineAnswer.trim())) {
          correct = raw.inlineAnswer.trim().toUpperCase();
        } else if (ansKey.mcq[raw.num]) {
          correct = ansKey.mcq[raw.num];
        } else if (underlined.length === 1) {
          correct = underlined[0];
        } else if (underlined.length > 1) {
          pushIssue('error', `Câu ${raw.num}: nhiều lựa chọn cùng được gạch chân (${underlined.join(', ')}).`, raw.line, qIndex);
        } else if (bolded.length === 1) {
          correct = bolded[0];
        } else if (bolded.length > 1) {
          pushIssue('warning', `Câu ${raw.num}: nhiều lựa chọn in đậm, không rõ đáp án — hãy kiểm tra lại.`, raw.line, qIndex);
        }
        if (ansKey.mcq[raw.num] && correct && ansKey.mcq[raw.num] !== correct) {
          pushIssue('warning', `Câu ${raw.num}: dấu trong câu (${correct}) khác bảng đáp án (${ansKey.mcq[raw.num]}) — ưu tiên dấu trong câu.`, raw.line, qIndex);
        }
        q = {
          id: '', origNum: raw.num, type: 'mcq', section: raw.section || sections.mcq,
          prompt, options, correct
        };
      } else if (hasStatements) {
        let keySeq = null;
        if (Array.isArray(raw.answerTokens) && raw.answerTokens.length) keySeq = raw.answerTokens;
        else if (Array.isArray(raw.answerSequence) && raw.answerSequence.length) keySeq = raw.answerSequence;
        else keySeq = ansKey.tf[raw.num];
        const stmts = raw.statements.map((s, idx) => {
          let correct = s.explicit;
          if (typeof correct !== 'boolean' && Array.isArray(keySeq) && typeof keySeq[idx] === 'boolean') {
            correct = keySeq[idx];
          }
          if (typeof correct !== 'boolean' && s.markedUnderline) correct = true;
          return {
            key: keyForIndex(idx),
            text: squish(s.text),
            correct: typeof correct === 'boolean' ? correct : null
          };
        });
        if (Array.isArray(keySeq) && keySeq.length !== stmts.length) {
          pushIssue('warning', `Câu ${raw.num}: đáp án có ${keySeq.length} giá trị nhưng câu có ${stmts.length} mệnh đề.`, raw.line, qIndex);
        }
        q = {
          id: '', origNum: raw.num, type: 'true_false', section: raw.section || sections.true_false,
          prompt, statements: stmts
        };
      } else {
        const pending = squish((raw.answerParts || []).join(' '));
        const correct = squish(raw.inlineAnswer || pending || ansKey.short[raw.num] || '');
        q = {
          id: '', origNum: raw.num, type: 'short_answer', section: raw.section || sections.short_answer,
          prompt, correct
        };
        if (raw.answerNote) q.note = squish(raw.answerNote);
      }
      q.id = idPrefix + (++idSeq);
      const problems = validateQuestion(q);
      problems.forEach((msg) => {
        pushIssue('error', `Câu ${raw.num}: ${msg}`, raw.line, qIndex);
      });
      questions.push(q);
    };

    for (let li = 0; li < bodyLines.length; li += 1) {
      const L = bodyLines[li];
      const text = L.text;
      if (!squish(text)) continue;
      const lineNo = li + 1;

      // Bỏ dòng kẻ bảng / ô trống do Mammoth sinh ra: "|", "|---|---|"
      if (/^[|:\-–—\s]+$/.test(text)) continue;
      // Bỏ các dòng chỉ có một chữ cái A/B/C/D rời rạc sau khi đã có đáp án (rác từ bảng)
      if (current && current.options.length && current.inlineAnswer && /^[A-D]$/.test(text)) continue;

      const qm = text.match(/^(?:Question|Bài|C(?:â|a)u(?:\s+hỏi)?)\s*(\d+)\s*(.*)$/iu);
      if (qm) {
        finishCurrent();
        let rest = qm[2] || '';
        rest = rest.replace(/^[\s:.)\-–]+/, '');
        rest = rest.replace(/^\(?\s*ID\s*[:：]?\s*\d+\s*\)?\s*[:.)\-–]?\s*/iu, '');
        rest = rest.replace(/^[\s:.)\-–]+/, '');
        current = {
          num: parseInt(qm[1], 10),
          line: lineNo,
          promptParts: rest ? [squish(rest)] : [],
          options: [],
          statements: [],
          inlineAnswer: '',
          answerSequence: null,
          answerTokens: [],
          answerParts: [],
          awaitingAnswer: false,
          ignoreRest: false,
          answerNote: '',
          section: currentSection
        };
        lastField = { type: 'prompt' };
        continue;
      }

      const isSection = /^(?:PHẦN|PHAN)\s+(?:[IVX]+|\d+)\b/iu.test(text) && text.length < 160 && !/\?/.test(text);
      if (isSection) {
        finishCurrent();
        currentSection = squish(text);
        lastField = null;
        continue;
      }

      if (!current) {
        preamble.push(text);
        continue;
      }

      // Khối "Thí sinh chọn: / Câu làm sai:" trong file có bảng kết quả — bỏ qua tới câu kế tiếp
      if (current.ignoreRest) continue;
      if (/^(?:Thí\s*sinh\s+chọn|C(?:â|a)u\s+l(?:à|a)m\s+sai|H(?:ọ|c)\s*sinh\s+chọn|L(?:ự|u)a\s*ch(?:ọ|c)n)/iu.test(text)) {
        current.awaitingAnswer = false;
        current.ignoreRest = true;
        lastField = null;
        continue;
      }
      if (current.awaitingAnswer) {
        if (current.options.length) {
          const lm = text.match(/^([A-D])(?![A-Za-zÀ-ỹ])/u);
          if (lm && !current.inlineAnswer) current.inlineAnswer = lm[1];
        } else if (current.statements.length) {
          const seq = parseTruthSequence(text);
          if (seq.length) current.answerTokens.push(...seq);
        } else {
          current.answerParts.push(text);
        }
        continue;
      }

      // Lựa chọn A–D (chữ hoa)
      const om = text.match(/^([*✓✔]?)\s*([A-D])\s*[.):\/]\s*(.*)$/u);
      if (om && !current.statements.length) {
        let optText = om[3];
        let star = !!om[1];
        const trailing = splitTrailingAnswer(optText);
        if (trailing.answer) {
          optText = trailing.text;
          const ansLetter = trailing.answer.match(/^([A-D])(?![A-Za-zÀ-ỹ])/u);
          if (ansLetter) current.inlineAnswer = ansLetter[1];
        }
        if (/\s*[*✓✔]\s*$/u.test(optText)) {
          star = true;
          optText = optText.replace(/\s*[*✓✔]\s*$/u, '').trim();
        }
        const letterPos = text.indexOf(om[2], om[1] ? 1 : 0);
        const restStart = text.length - om[3].length;
        const letterMarks = markRatios(L, letterPos, letterPos + 1);
        const eq = markRatios(L, restStart, restStart + optText.length);
        const markedUnderline = letterMarks.underline > 0 || eq.underline >= 0.6;
        const markedBold = letterMarks.bold > 0 || eq.bold >= 0.6;
        current.options.push({ key: om[2], text: squish(optText), star, markedUnderline, markedBold, line: lineNo });
        lastField = { type: 'option', index: current.options.length - 1 };
        continue;
      }

      // Mệnh đề a)–d) (chữ thường)
      const sm = text.match(/^([*✓✔]?)\s*([a-d])\s*[.):\/]\s*(.*)$/u);
      if (sm && !current.options.length) {
        let stText = sm[3];
        let truth = null;
        const phrase = stText.match(/\s+(Đúng|Sai|True|False)\s*[.)]?\s*$/iu);
        if (phrase) {
          truth = foldVN(phrase[1]).toUpperCase() === 'DUNG' || foldVN(phrase[1]).toUpperCase() === 'TRUE';
          stText = stText.slice(0, phrase.index);
        } else {
          const sym = stText.match(/\s*(?:[-–—(:]\s*)(Đ|S)\s*[.)]?\s*$/u);
          if (sym) {
            truth = sym[1] === 'Đ';
            stText = stText.slice(0, sym.index);
          }
        }
        stText = stText.trim();
        const restStart = text.length - sm[3].length;
        const eq = markRatios(L, restStart, restStart + stText.length);
        current.statements.push({
          text: squish(stText),
          explicit: truth,
          markedUnderline: eq.underline >= 0.6,
          line: lineNo
        });
        lastField = { type: 'statement', index: current.statements.length - 1 };
        continue;
      }

      // Dòng "Đáp án (đúng): ..." ngay trong câu (có thể để trống rồi liệt kê ở các dòng sau)
      const am = text.match(/^(?:Đáp\s*án(?:\s*đúng)?|Dap\s*an(?:\s*dung)?|Answer|ĐA)\s*(?:[:：]\s*(.*))?$/iu);
      if (am) {
        const val = squish(am[1] || '');
        if (!val) {
          current.awaitingAnswer = true;
          lastField = null;
          continue;
        }
        if (current.options.length) {
          const lm = val.match(/^([A-D])(?![A-Za-zÀ-ỹ])/u);
          if (lm) current.inlineAnswer = lm[1];
        } else if (current.statements.length) {
          current.answerSequence = parseTruthSequence(val);
        } else {
          const sp = splitShortAnswer(val);
          current.inlineAnswer = sp.correct;
          current.answerNote = sp.note;
        }
        lastField = null;
        continue;
      }

      appendText(text);
    }
    finishCurrent();

    let title = options.title || '';
    if (!title) {
      const first = preamble.map(squish).find((x) => x);
      if (first) title = first.replace(/^["“]|["”]$/g, '').slice(0, 150);
    }
    return buildResult(title, questions, issues, { source: 'docx', imageCount });
  }

  function parseDocxArrayBuffer(arrayBuffer, mammothLib, options) {
    const lib = mammothLib || global.mammoth;
    if (!lib || typeof lib.convertToHtml !== 'function') {
      return Promise.reject(new Error('Chưa tải được Mammoth.js. Hãy kiểm tra kết nối mạng rồi thử lại.'));
    }
    const opts = Object.assign(
      { styleMap: ['u => u', 'sup => sup', 'sub => sub'] },
      options && options.mammothOptions ? options.mammothOptions : {}
    );
    return lib.convertToHtml({ arrayBuffer }, opts).then((result) => {
      const exam = parseDocxHtml(result.value || '', options);
      const warnings = (result.messages || []).filter((x) => x && x.type === 'warning');
      if (warnings.length) {
        exam.issues.push({
          level: 'warning',
          message: `Mammoth cảnh báo ${warnings.length} mục khi đọc .docx (ví dụ: ${String(warnings[0].message || '').slice(0, 120)}).`,
          line: null,
          block: null
        });
      }
      return exam;
    });
  }

  // ---------------------------------------------------------------------------
  // Xuất bản: exam -> payload Supabase / subject cho quiz-app.js
  // ---------------------------------------------------------------------------
  function toExamPayload(exam, options) {
    options = options || {};
    const questions = getValidQuestions(exam).map(sanitizeQuestion);
    let timeLimit = null;
    if (options.timeLimit !== undefined && options.timeLimit !== null && options.timeLimit !== '') {
      const n = Number(options.timeLimit);
      if (Number.isFinite(n) && n > 0) timeLimit = Math.round(n);
    }
    return {
      title: squish((exam && exam.title) || options.title || 'Đề tự tạo'),
      time_limit: timeLimit,
      questions
    };
  }

  /**
   * Tạo object subject đúng chuẩn window.QUIZ_SUBJECTS[key] để de.html gán vào rồi gọi
   * window.initQuizPage(1, key).
   * options: { id, subjectKey='custom', title, storagePrefix, examCode, name, shortLabel,
   *            badge, homeUrl, dataRevision, keepQuestionOrder, noShuffle }
   */
  function toSubject(exam, options) {
    options = options || {};
    const id = options.id || '';
    const subjectKey = options.subjectKey || 'custom';
    const title = squish((exam && exam.title) || options.title || 'Đề tự tạo');
    const questions = getValidQuestions(exam).map(sanitizeQuestion);
    if (!questions.length) {
      throw new Error('Đề chưa có câu hỏi hợp lệ để xuất bản.');
    }
    const stats = countByType(questions);
    const storagePrefix = options.storagePrefix || ('azota_custom_' + (id || 'draft') + '_part_');
    return {
      key: subjectKey,
      name: options.name || 'Đề tự tạo',
      shortLabel: options.shortLabel || 'Đề tự tạo',
      badge: options.badge || 'ĐT',
      examTitle: title,
      examCode: options.examCode || id || 'custom',
      totalQuestions: stats.total,
      totalMcq: stats.mcq,
      totalTrueFalse: stats.true_false,
      totalShortAnswer: stats.short_answer,
      totalParts: 1,
      storagePrefix,
      homeUrl: options.homeUrl || 'tao-de.html',
      dataRevision: options.dataRevision !== undefined ? options.dataRevision : 1,
      keepQuestionOrder: !!options.keepQuestionOrder,
      noShuffle: !!options.noShuffle,
      parts: {
        '1': {
          partNumber: 1,
          cardTitle: title,
          tagLabel: 'Đề tự tạo',
          navLabel: 'Đề tự tạo',
          title,
          subtitle: `${stats.mcq} Nhiều lựa chọn · ${stats.true_false} Đúng - Sai · ${stats.short_answer} Trả lời ngắn`,
          fullWidth: true,
          file: options.file || ('de.html' + (id ? '?id=' + encodeURIComponent(id) : '')),
          questions
        }
      }
    };
  }

  function bytesToBase64Url(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function base64UrlToBytes(str) {
    let clean = String(str || '').trim();
    if (clean.indexOf('%') !== -1) {
      try { clean = decodeURIComponent(clean); } catch (e) { /* bỏ qua */ }
    }
    clean = clean.split('&')[0].split('#')[0].replace(/\s+/g, '');
    const b64 = clean.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/=]/g, '');
    if (!b64 || b64.length % 4 === 1) {
      throw new Error('Link đề bị cắt ngắn hoặc thiếu ký tự (có thể bị giới hạn độ dài khi sao chép/gửi qua ứng dụng chat).');
    }
    const pad = b64.length % 4 ? '='.repeat(4 - (b64.length % 4)) : '';
    const bin = atob(b64 + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function compressBytes(u8) {
    if (typeof CompressionStream === 'undefined') return { mode: 'b', bytes: u8 };
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    writer.write(u8);
    writer.close();
    const buf = await new Response(cs.readable).arrayBuffer();
    return { mode: 'z', bytes: new Uint8Array(buf) };
  }

  async function decompressBytes(u8) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Trình duyệt không hỗ trợ giải nén link này.');
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(u8);
    writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(buf);
  }

  function compactSharePayload(exam, options) {
    options = options || {};
    const payload = toExamPayload(exam, options);
    const q = payload.questions.map((item) => {
      const extra = {};
      if (item.image) extra.i = item.image;
      if (item.passage) extra.p = item.passage;
      if (item.note) extra.n = item.note;
      const hasExtra = Object.keys(extra).length > 0;
      if (item.type === 'mcq') {
        const arr = ['m', item.prompt, item.options.map((o) => o.text), item.correct];
        if (hasExtra) arr.push(extra);
        return arr;
      }
      if (item.type === 'true_false') {
        const arr = ['tf', item.prompt, item.statements.map((s) => [s.text, !!s.correct])];
        if (hasExtra) arr.push(extra);
        return arr;
      }
      const arr = ['sa', item.prompt, item.correct];
      if (hasExtra) arr.push(extra);
      return arr;
    });
    const out = { t: payload.title, q };
    if (payload.time_limit) out.l = payload.time_limit;
    return out;
  }

  function expandSharePayload(raw) {
    if (!raw || !Array.isArray(raw.q) || !raw.q.length) {
      throw new Error('Dữ liệu link đề không hợp lệ.');
    }
    const questions = raw.q.map((item, idx) => {
      const kind = item[0];
      let q;
      let extra;
      if (kind === 'm') {
        const opts = Array.isArray(item[2]) ? item[2] : [];
        q = {
          type: 'mcq',
          prompt: item[1] || '',
          options: ['A', 'B', 'C', 'D'].map((k, i) => ({ key: k, text: opts[i] || '' })),
          correct: item[3] || ''
        };
        extra = item[4];
      } else if (kind === 'tf') {
        const sts = Array.isArray(item[2]) ? item[2] : [];
        q = {
          type: 'true_false',
          prompt: item[1] || '',
          statements: sts.map((s, i) => ({ key: keyForIndex(i), text: s[0] || '', correct: !!s[1] }))
        };
        extra = item[3];
      } else {
        q = {
          type: 'short_answer',
          prompt: item[1] || '',
          correct: item[2] || ''
        };
        extra = item[3];
      }
      if (extra && typeof extra === 'object') {
        if (extra.i) q.image = extra.i;
        if (extra.p) q.passage = extra.p;
        if (extra.n) q.note = extra.n;
      }
      return sanitizeQuestion(q, idx);
    });
    return {
      id: 'shared',
      title: squish(raw.t || 'Đề tự tạo'),
      timeLimit: raw.l ? Number(raw.l) : null,
      questions
    };
  }

  async function encodeSharePayload(exam, options) {
    const compact = compactSharePayload(exam, options);
    const json = JSON.stringify(compact);
    const bytes = new TextEncoder().encode(json);
    const res = await compressBytes(bytes);
    return res.mode + '.' + bytesToBase64Url(res.bytes);
  }

  async function decodeSharePayload(token) {
    const rawStr = String(token || '').trim();
    const dot = rawStr.indexOf('.');
    if (dot === -1) throw new Error('Mã link đề không đúng định dạng.');
    const mode = rawStr.slice(0, dot);
    const body = rawStr.slice(dot + 1);
    const bytes = base64UrlToBytes(body);
    const plain = mode === 'z' ? await decompressBytes(bytes) : bytes;
    const json = new TextDecoder().decode(plain);
    return expandSharePayload(JSON.parse(json));
  }

  const api = {
    VERSION,
    DEFAULT_SECTIONS,
    getPromptTemplate,
    parseTaggedText,
    parseDocxHtml,
    parseDocxArrayBuffer,
    htmlToDocLines,
    parseAnswerKeyText,
    parseTruthSequence,
    validateQuestion,
    sanitizeQuestion,
    countByType,
    getValidQuestions,
    createEmptyQuestion,
    toExamPayload,
    toSubject,
    encodeSharePayload,
    decodeSharePayload
  };

  global.CustomBuilder = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
