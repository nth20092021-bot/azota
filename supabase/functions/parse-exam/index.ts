/* Azotôm — Edge Function: tách đề bằng AI (Gemini)
 * ---------------------------------------------------------------------------
 * Nhận POST { text } từ tao-de.html, gọi Gemini để chuyển văn bản .docx thô
 * thành schema câu hỏi của custom-builder.js / quiz-app.js.
 *
 * Bảo mật:
 *   - API key CHỈ đọc từ Deno.env.get("GEMINI_API_KEY"), không bao giờ trả về client.
 *   - Bắt buộc Authorization: Bearer <Supabase access token> và xác thực bằng
 *     Supabase Auth trước khi gọi Gemini (chỉ tài khoản đã đăng nhập mới dùng được).
 *   - Giới hạn 30.000 ký tự mỗi lần gọi để bảo vệ quota.
 *
 * Triển khai (xem HUONG-DAN-SUPABASE.md):
 *   supabase secrets set GEMINI_API_KEY="..."
 *   supabase functions deploy parse-exam
 */
import { createClient } from "npm:@supabase/supabase-js@2";

const GEMINI_MODEL = "gemini-2.5-flash";
const GEMINI_URL =
  `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
const MAX_INPUT_CHARS = 30000;

const ALLOWED_ORIGINS = new Set([
  "https://nth20092021-bot.github.io",
  "http://localhost:5500",
  "http://127.0.0.1:5500",
]);
const FALLBACK_ORIGIN = "https://nth20092021-bot.github.io";

const SECTION_DEFAULTS: Record<string, string> = {
  mcq: "PHẦN I. TRẮC NGHIỆM NHIỀU LỰA CHỌN",
  true_false: "PHẦN II. TRẮC NGHIỆM ĐÚNG – SAI",
  short_answer: "PHẦN III. TRẢ LỜI NGẮN",
};

const SYSTEM_PROMPT = `Bạn là công cụ trích xuất đề thi từ văn bản Word đã chuyển thành plain text.
Nhiệm vụ: chuyển TOÀN BỘ câu hỏi trong văn bản thành JSON đúng schema được cấu hình.

QUY TẮC BẮT BUỘC:
- Giữ nguyên nội dung tiếng Việt, ký hiệu hóa học, công thức dạng text; không viết lại, không tóm tắt, không thêm câu hỏi mới.
- Chỉ tạo các câu thực sự có trong văn bản, đúng thứ tự xuất hiện.
- Nhận diện loại câu:
  * "mcq": câu có 4 phương án A, B, C, D. options phải đủ 4 khóa A-D; nếu văn bản thiếu phương án, để text rỗng ("").
    correctOption CHỈ điền khi văn bản thể hiện rõ đáp án (dấu *, dòng "Đáp án: A", bảng đáp án ở cuối đề, chú thích rõ ràng); nếu không rõ để "NONE".
  * "true_false": câu có các mệnh đề a, b, c, d (có thể 2-4 mệnh đề) và yêu cầu xác định Đúng/Sai.
    statements giữ khóa a, b, c, d; correct = "true" / "false" chỉ khi văn bản ghi rõ Đ/S; nếu không rõ để "unknown".
  * "short_answer": câu hỏi trả lời ngắn (điền số/từ/cụm từ). correctText chỉ điền khi có "Đáp án", "ĐS" hoặc bảng đáp án; nếu không rõ để "".
- TUYỆT ĐỐI KHÔNG đoán bừa, KHÔNG tự giải, KHÔNG suy đoán đáp án. Nếu không rõ hoặc không có căn cứ đáp án rõ ràng trong văn bản thì bắt buộc để trống (mcq: "NONE", true_false: "unknown", short_answer: "") để người dùng tự nhập tay.
- Ghép đáp án từ bảng hoặc danh sách đáp án ở cuối đề vào đúng câu theo số câu hoặc thứ tự.
- Với câu có đoạn tư liệu / bài đọc chung, đưa toàn bộ đoạn văn vào prompt của câu hỏi liên quan và giữ nguyên nội dung.
- Bỏ các phần không phải câu hỏi: hướng dẫn chung, ma trận đề, lời cảm ơn, trang bìa...
- "title": lấy tiêu đề đề nếu có; nếu không để "Đề tự tạo".
- "section": tên phần (ví dụ "PHẦN I. TRẮC NGHIỆM") nếu có; nếu không để "".
- Chỉ trả về JSON theo schema, không thêm giải thích.`;

const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    title: {
      type: "string",
      description: "Tên đề thi lấy từ văn bản, hoặc 'Đề tự tạo' nếu không có.",
    },
    questions: {
      type: "array",
      description: "Danh sách câu hỏi theo đúng thứ tự trong đề.",
      items: {
        type: "object",
        properties: {
          type: {
            type: "string",
            enum: ["mcq", "true_false", "short_answer"],
            description: "Loại câu hỏi.",
          },
          section: {
            type: "string",
            description: "Tên phần của đề, có thể để rỗng.",
          },
          prompt: {
            type: "string",
            description: "Toàn bộ nội dung câu hỏi (gồm cả đoạn tư liệu nếu có).",
          },
          options: {
            type: "array",
            description: "Với mcq: đúng 4 phương án A-D.",
            items: {
              type: "object",
              properties: {
                key: { type: "string", enum: ["A", "B", "C", "D"] },
                text: { type: "string" },
              },
              required: ["key", "text"],
            },
            minItems: 4,
            maxItems: 4,
          },
          correctOption: {
            type: "string",
            enum: ["A", "B", "C", "D", "NONE"],
            description: "Với mcq: đáp án đúng nếu xác định chắc chắn, ngược lại để NONE.",
          },
          correctText: {
            type: "string",
            description: "Với short_answer: đáp án đúng nếu có trong văn bản, ngược lại để rỗng.",
          },
          statements: {
            type: "array",
            description: "Với true_false: các mệnh đề a, b, c, d.",
            items: {
              type: "object",
              properties: {
                key: { type: "string", enum: ["a", "b", "c", "d"] },
                text: { type: "string" },
                correct: {
                  type: "string",
                  enum: ["true", "false", "unknown"],
                  description: "Đúng/Sai nếu văn bản ghi rõ, ngược lại là unknown.",
                },
              },
              required: ["key", "text", "correct"],
            },
            minItems: 2,
            maxItems: 4,
          },
        },
        required: ["type", "prompt"],
      },
    },
  },
  required: ["title", "questions"],
};

function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") || "";
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : FALLBACK_ORIGIN;
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-region",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  req: Request,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders(req),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function fail(req: Request, status: number, error: string, code: string): Response {
  return jsonResponse({ ok: false, error, code }, status, req);
}

function clean(value: unknown): string {
  return String(value == null ? "" : value).replace(/\s+/g, " ").trim();
}

function cleanBlock(value: unknown): string {
  return String(value == null ? "" : value)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function clampText(value: unknown, max: number): string {
  return clean(value).slice(0, max);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

interface NormalizedQuestion {
  id: string;
  origNum: number;
  type: string;
  section: string;
  prompt: string;
  options?: { key: string; text: string }[];
  correct?: string;
  statements?: { key: string; text: string; correct: boolean | null }[];
}

const LETTERS = ["a", "b", "c", "d", "e", "f"];

function normalizeQuestions(payload: Record<string, unknown>): NormalizedQuestion[] {
  const rawList = asArray(payload.questions);
  const out: NormalizedQuestion[] = [];

  rawList.forEach((rawQuestion) => {
    const q = asRecord(rawQuestion);
    const type = clean(q.type);
    const prompt = cleanBlock(q.prompt);
    if (!prompt) return;
    if (type !== "mcq" && type !== "true_false" && type !== "short_answer") return;

    const section = clampText(q.section, 200) || SECTION_DEFAULTS[type];

    if (type === "mcq") {
      const rawOptions = asArray(q.options);
      const options = ["A", "B", "C", "D"].map((key) => {
        const match = rawOptions
          .map(asRecord)
          .find((opt) => clean(opt.key).toUpperCase() === key);
        return { key, text: clean(match ? match.text : "") };
      });
      let correct = clean(q.correctOption).toUpperCase();
      if (correct !== "A" && correct !== "B" && correct !== "C" && correct !== "D") {
        correct = "";
      }
      out.push({
        id: "q" + (out.length + 1),
        origNum: out.length + 1,
        type,
        section,
        prompt,
        options,
        correct,
      });
      return;
    }

    if (type === "true_false") {
      const statements = asArray(q.statements)
        .map(asRecord)
        .slice(0, 6)
        .map((stmt, index) => {
          const key = clean(stmt.key).toLowerCase() || LETTERS[index] || String(index + 1);
          const truth = clean(stmt.correct).toLowerCase();
          return {
            key,
            text: clean(stmt.text),
            correct: truth === "true" ? true : truth === "false" ? false : null,
          };
        })
        .filter((stmt) => stmt.text);
      if (!statements.length) return;
      out.push({
        id: "q" + (out.length + 1),
        origNum: out.length + 1,
        type,
        section,
        prompt,
        statements,
      });
      return;
    }

    out.push({
      id: "q" + (out.length + 1),
      origNum: out.length + 1,
      type,
      section,
      prompt,
      correct: clampText(q.correctText, 300),
    });
  });

  return out;
}

function countByType(questions: NormalizedQuestion[]) {
  const stats = { total: 0, mcq: 0, true_false: 0, short_answer: 0 };
  questions.forEach((q) => {
    stats.total += 1;
    if (q.type === "mcq") stats.mcq += 1;
    else if (q.type === "true_false") stats.true_false += 1;
    else if (q.type === "short_answer") stats.short_answer += 1;
  });
  return stats;
}

function extractJson(text: string): Record<string, unknown> {
  let raw = String(text || "").trim();
  raw = raw.replace(/^```(?:json)?\s*/i, "").replace(/```$/i, "").trim();
  if (!raw.startsWith("{")) {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start !== -1 && end > start) raw = raw.slice(start, end + 1);
  }
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("AI không trả về đối tượng JSON hợp lệ.");
  }
  return parsed as Record<string, unknown>;
}

async function authenticate(req: Request): Promise<{ ok: true } | { ok: false; response: Response }> {
  const authHeader = req.headers.get("authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return {
      ok: false,
      response: fail(req, 401, "Bạn cần đăng nhập bằng Google trước khi dùng AI tách đề.", "not_authenticated"),
    };
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  if (!supabaseUrl || !anonKey) {
    return {
      ok: false,
      response: fail(
        req,
        500,
        "Edge Function thiếu cấu hình SUPABASE_URL / SUPABASE_ANON_KEY.",
        "server_config",
      ),
    };
  }

  const supabase = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data || !data.user) {
    return {
      ok: false,
      response: fail(req, 401, "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Hãy đăng nhập lại.", "invalid_token"),
    };
  }
  return { ok: true };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders(req) });
  }
  if (req.method !== "POST") {
    return fail(req, 405, "Chỉ hỗ trợ phương thức POST.", "method_not_allowed");
  }

  const geminiKey = Deno.env.get("GEMINI_API_KEY") || "";
  if (!geminiKey) {
    return fail(
      req,
      500,
      "Edge Function chưa được cấu hình GEMINI_API_KEY. Quản trị viên hãy đặt secret rồi deploy lại.",
      "missing_gemini_key",
    );
  }

  const auth = await authenticate(req);
  if (!auth.ok) return auth.response;

  let body: Record<string, unknown>;
  try {
    body = asRecord(await req.json());
  } catch {
    return fail(req, 400, "Dữ liệu gửi lên không phải JSON hợp lệ.", "invalid_json");
  }

  const text = String(body.text == null ? "" : body.text).replace(/\r\n?/g, "\n").trim();
  if (!text) {
    return fail(req, 400, "Chưa có văn bản để AI tách đề.", "empty_text");
  }
  if (text.length > MAX_INPUT_CHARS) {
    return fail(
      req,
      413,
      `Văn bản dài ${text.length.toLocaleString("vi-VN")} ký tự, vượt giới hạn ${MAX_INPUT_CHARS.toLocaleString("vi-VN")} ký tự mỗi lần dùng AI. Hãy chia nhỏ đề hoặc dùng cách đọc thường.`,
      "text_too_long",
    );
  }

  const geminiBody = {
    systemInstruction: {
      parts: [{ text: SYSTEM_PROMPT }],
    },
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Văn bản đề cần tách (giữ nguyên nội dung):\n\n${text}`,
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 32768,
      responseMimeType: "application/json",
      responseSchema: RESPONSE_SCHEMA,
      thinkingConfig: { thinkingBudget: 0 },
    },
  };

  let geminiResponse: Response;
  try {
    geminiResponse = await fetch(GEMINI_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": geminiKey,
      },
      body: JSON.stringify(geminiBody),
    });
  } catch {
    return fail(
      req,
      502,
      "Không kết nối được tới Gemini. Hãy kiểm tra mạng rồi thử lại.",
      "gemini_network",
    );
  }

  let geminiPayload: Record<string, unknown> = {};
  try {
    geminiPayload = asRecord(await geminiResponse.json());
  } catch {
    geminiPayload = {};
  }

  if (!geminiResponse.ok) {
    const errorObj = asRecord(geminiPayload.error);
    const message = clampText(errorObj.message, 500);
    const status = geminiResponse.status;
    let friendly = "Gemini trả về lỗi khi tách đề.";
    if (status === 429) {
      friendly = "Hạn mức gọi Gemini đã hết. Hãy thử lại sau hoặc kiểm tra quota API key.";
    } else if (status === 400 || status === 403) {
      friendly = "Gemini từ chối yêu cầu. Kiểm tra GEMINI_API_KEY và quyền của key.";
    } else if (status >= 500) {
      friendly = "Gemini đang bận hoặc quá tải. Hãy thử lại sau ít phút.";
    }
    return fail(
      req,
      502,
      message ? `${friendly} (${status}: ${message})` : `${friendly} (mã ${status})`,
      "gemini_error",
    );
  }

  const candidates = asArray(geminiPayload.candidates);
  const candidate = asRecord(candidates[0]);
  const finishReason = clean(candidate.finishReason);
  const parts = asArray(asRecord(candidate.content).parts);
  const outputText = parts
    .map((part) => clean(asRecord(part).text))
    .filter(Boolean)
    .join("");

  if (finishReason === "MAX_TOKENS") {
    return fail(
      req,
      502,
      "Đề quá dài nên AI chưa tách xong. Hãy chia nhỏ văn bản (dưới 30.000 ký tự) rồi thử lại.",
      "ai_truncated",
    );
  }
  if (!outputText) {
    const blockReason = clean(asRecord(geminiPayload.promptFeedback).blockReason);
    return fail(
      req,
      502,
      blockReason
        ? `AI không xử lý được nội dung này (${blockReason}). Hãy kiểm tra lại văn bản.`
        : "AI không trả về nội dung. Hãy thử lại.",
      "empty_ai_response",
    );
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = extractJson(outputText);
  } catch {
    return fail(
      req,
      502,
      "AI trả về dữ liệu không đọc được. Hãy thử lại hoặc dùng cách đọc .docx thường.",
      "invalid_ai_json",
    );
  }

  const questions = normalizeQuestions(parsed);
  if (!questions.length) {
    return fail(
      req,
      422,
      "AI không tìm thấy câu hỏi nào trong văn bản. Hãy kiểm tra lại nội dung hoặc dùng cách đọc .docx thường.",
      "no_questions",
    );
  }

  const title = clampText(parsed.title, 200) || "Đề tự tạo";
  return jsonResponse(
    {
      ok: true,
      title,
      questions,
      stats: countByType(questions),
      model: GEMINI_MODEL,
    },
    200,
    req,
  );
});
