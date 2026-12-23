# SaaS Video Style Guide (Azotôm)

Tổng hợp trực tiếp từ 4 video mẫu trong `refercences`:
1. `1f350466-...mp4` — Screen-recording GitHub Dark với zoom & pan theo con trỏ chuột.
2. `4dcef3e1-...mp4` — Tech/SaaS explainer nền tối (9:16), khung trình duyệt macOS + terminal + card workflow + thanh tiến trình từng chương ở đầu.
3. `c3ec2ac9-...mp4` — SaaS Motion Graphics nền sáng chấm bi (Remotion-style), card đổ bóng nổi, sơ đồ node nối dây, timeline & con trỏ chuột tương tác.
4. `e980e682-...mp4` — Tương đồng phong cách explainer chuyển cảnh nhanh kết hợp UI card.

---

## 1. Bảng màu nền & Giao diện (Color Palette)

Có 2 hệ màu chủ đạo tùy theo bối cảnh cảnh quay (có thể dùng Dark Mode cho màn hình code/terminal/demo ban đêm và Light Dot-Grid cho sơ đồ/SaaS sạch):

### Hệ A — Dark SaaS & Terminal (ưu tiên cho demo GitHub / Code / Explainer)
| Vai trò | Mã màu (Hex) | Ghi chú sử dụng |
|---|---|---|
| Nền chính (Canvas) | `#0D1117` → `#12141A` | Nền tối sâu, đôi khi có radial glow rất nhẹ ở góc/tâm |
| Bề mặt Card / Khung | `#161B22` / `#1C2128` | Nền khung trình duyệt, terminal, thẻ so sánh |
| Viền khung (Border) | `#30363D` (hoặc `rgba(255,255,255,0.10)`) | Viền mảnh `1px` tách lớp card với nền |
| Chữ chính | `#F0F6FC` / `#FFFFFF` | Tiêu đề lớn, số liệu nổi bật |
| Chữ phụ / mô tả | `#8B949E` | Nhãn chương, metadata, phụ đề nhỏ |
| Nhấn chính (Amber/Gold) | `#F59E0B` / `#FBBF24` | Số liệu gây sốc, từ khóa chính, viền nhấn |
| Nhấn thành công (Green) | `#22C55E` / `#10B981` | Trạng thái pass/đạt, badge `✓` |
| Nhấn lỗi / cảnh báo (Red) | `#EF4444` / `#F87171` | Trạng thái sai/chặn, dấu `✕` |
| Nhấn liên kết / Info (Blue) | `#3B82F6` / `#58A6FF` | Highlight dòng chọn, badge pill |

### Hệ B — Light Dot-Grid SaaS (ưu tiên cho sơ đồ, UI card, giới thiệu tính năng)
| Vai trò | Mã màu (Hex) | Ghi chú sử dụng |
|---|---|---|
| Nền chính (Canvas) | `#F8FAFC` / `#FFFFFF` | Kết hợp lưới chấm bi mờ (`#CBD5E1`, kích thước `1.5px`, bước `20–24px`) |
| Bề mặt Card | `#FFFFFF` | Nền trắng tinh khiết nổi trên nền dot-grid |
| Viền khung | `#E2E8F0` / `rgba(37,99,235,0.22)` | Viền mảnh `1–1.5px`, đổi sang viền màu khi card active |
| Chữ chính | `#0F172A` | Đen xám đậm, độ tương phản cao |
| Chữ phụ | `#64748B` | Nhãn phụ, chú thích node |
| Nhấn chính (SaaS Blue) | `#2563EB` / `#3B82F6` | Nút CTA, viền focus, glow nhẹ |
| Nhấn phụ (Cam / Tím / Lá) | `#F97316` · `#7C3AED` · `#10B981` | Phân nhóm node/badge (`SFX`, `Remotion`, `Apache 2.0`) |

---

## 2. Font chữ & Phân cấp (Typography)

- **Font tiêu đề & UI (Sans-serif hiện đại):** `Inter`, `Plus Jakarta Sans` hoặc `SF Pro Display` (fallback `system-ui, sans-serif`).
  - Tiêu đề cảnh / Hero hook: `700–800` (Bold/ExtraBold), tracking hơi chặt (`-0.02em` đến `-0.03em`), kích thước lớn `52–76px` (trên canvas `1080×1920`).
  - Thân bài / nội dung card: `500–600` (Medium/SemiBold), `24–32px`, `line-height: 1.35–1.45`.
- **Font số liệu & Code (Monospace):** `JetBrains Mono` hoặc `Fira Code`.
  - Dùng cho số đếm sao (`308.555`, `13,8k`), dòng lệnh terminal (`$ git ...`), đường dẫn file (`docs/plans/...`), tên pill/nhãn chương (`01 / CON SỐ GÂY SỐC`).
  - Luôn bật `font-variant-numeric: tabular-nums` cho số nhảy tăng dần để không bị rung ngang.
- **Phụ đề (Captions):** Sans-serif `600–700`, đặt trong pill bo tròn nền tối bán trong suốt (`rgba(15,23,42,0.86)`, viền `1px rgba(255,255,255,0.14)`), chữ trắng, mỗi lần hiện 1 cụm ngắn (4–8 từ).

---

## 3. Khung trình duyệt & Thẻ UI (Browser Frame & Cards)

- **Khung trình duyệt / Terminal (macOS Window):**
  - **Bo góc:** `14px–18px` (`border-radius: 16px` chuẩn cho card lớn; `10px–12px` cho card/badge con).
  - **Thanh tiêu đề (Top bar):** Cao `34–40px`, gồm 3 chấm tròn bên trái (`#FF5F56` đỏ, `#FFBD2E` vàng, `#27C93F` xanh lá, đường kính `10–12px`, cách nhau `6–8px`) + thanh địa chỉ dạng pill căn giữa (`github.com/...` hoặc `githot.io.vn`).
  - **Đổ bóng (Shadow):**
    - Trên nền tối: `0 24px 60px rgba(0, 0, 0, 0.55), 0 0 0 1px rgba(255, 255, 255, 0.08)` (tùy chọn thêm viền sáng nhẹ `0 0 32px rgba(59,130,246,0.15)` khi focus).
    - Trên nền sáng: `0 20px 50px -12px rgba(15, 23, 42, 0.14), 0 0 0 1px rgba(15, 23, 42, 0.06)`.
- **Thanh tiến trình chương (Header Progress Bar — mẫu 9:16):**
  - Đặt cố định ở mép trên: dòng tiêu đề nhỏ uppercase (`AI MỖI NGÀY · REPO HOT`), dưới là dãy gạch ngang chia theo số phân đoạn (đoạn hiện tại sáng màu nhấn `#F59E0B`, đoạn chưa tới mờ `rgba(255,255,255,0.18)`).

---

## 4. Thông số chuyển động (Motion, Spring & Easing)

Phong cách chuyển động kiểu **Remotion / SaaS snappy**: dứt khoát, đàn hồi nhẹ ở cuối, không lờ đờ.

- **Spring chuẩn cho Card / Node / Pop-in (nảy nhẹ & khóa vị trí):**
  - `mass: 1`, `stiffness: 180–220`, `damping: 18–22` (tạo overshoot rất nhẹ ~3–5% rồi đứng yên gọn).
  - Thời lượng hiệu dụng: `12–18 frames` ở `30fps` (`0.4s–0.6s`).
- **Spring cứng cho Badge / Pill / Con trỏ click:**
  - `mass: 0.8`, `stiffness: 260–300`, `damping: 22–26` (gần như không nảy, snap cực nhanh `0.25s–0.35s`).
- **Cubic-bezier (dùng cho Zoom, Pan, Slide chuyển cảnh):**
  - Snap Out (vào cảnh): `cubic-bezier(0.16, 1, 0.3, 1)` — nhanh ở đầu, hãm cực êm ở cuối (`0.45s–0.65s`).
  - Smooth Pan / Camera Move: `cubic-bezier(0.22, 1, 0.36, 1)` (`0.6s–0.9s`).
  - Exit (rời cảnh): `cubic-bezier(0.7, 0, 0.84, 0)` (`0.22s–0.3s`).
- **Stagger (xuất hiện lần lượt):** Các hàng trong bảng / danh sách / node cách nhau `3–5 frames` (`0.1s–0.15s`), dịch chuyển `translateY(16px → 0)` kèm `opacity: 0 → 1`.
- **Con trỏ chuột (Cursor):** Di chuyển theo đường cong nhẹ (`cubic-bezier(0.25, 1, 0.5, 1)`), khi bấm nút có hiệu ứng thu nhỏ `scale(1 → 0.85 → 1)` trong `150ms` + vòng ripple lan nhẹ hoặc đổi màu nút ngay lập tức.
- **Số đếm (Counter):** Tăng nhanh từ `0` hoặc mốc thấp lên giá trị đích theo hàm ease-out (`1 - (1 - t)^3`) trong `0.8s–1.2s`.

---

## 5. Kiểu Zoom (Camera & Focus)

- **Cursor-Anchored Zoom (Zoom bám con trỏ — đặc trưng mẫu 1 & 2):**
  - Toàn cảnh bắt đầu ở `1.0x` (thấy cả khung trình duyệt).
  - Khi cần đọc/bấm chi tiết: zoom mượt lên `1.6x–2.4x` với `transform-origin` bám sát vị trí con trỏ hoặc vùng đang nói (`0.5s–0.7s`, `cubic-bezier(0.16, 1, 0.3, 1)`).
  - Kết hợp **pan ngang/dọc mượt** khi con trỏ rê qua từng dòng/cột (giữ vùng đọc luôn nằm trong 60% giữa khung hình), tránh giật cục.
- **Focus Punch-in (Zoom nhấn số liệu/nút CTA):**
  - Nhấn nhẹ từ `0.94x → 1.0x` hoặc `1.0x → 1.12x` đúng nhịp beat/giọng đọc, kết hợp làm mờ nhẹ hậu cảnh (`blur(4px–8px)` + giảm độ sáng nền) để mắt tập trung tuyệt đối vào phần tử chính.
- **Pull-back Reveal:** Ở cuối cụm giải thích, thu camera về `1.0x` (hoặc `0.92x`) để lộ toàn bộ bức tranh tổng thể / sơ đồ hoàn chỉnh.

---

## 6. Chuyển cảnh kiểu SaaS (Transitions)

- **Slide + Scale Push (chuyển phân đoạn nhanh):** Scene cũ trượt nhẹ sang trái/lên trên kèm thu nhỏ `1.0 → 0.96` và mờ dần; Scene mới trượt vào từ đối diện (`0.35s–0.45s`), có thể thêm motion blur nhẹ theo phương chuyển động.
- **3D Perspective Tilt (Nghiêng khung trình duyệt):** Khung trình duyệt vào cảnh với góc nghiêng rất nhẹ (`rotateX(4deg)` / `rotateY(-4deg)`, `perspective: 1200px`) rồi phẳng dần về `0deg` khi zoom vào đọc nội dung.
- **Sequential Flow Reveal (Mở khóa sơ đồ node):** Vẽ/hiện từng node theo chuỗi `A → B → C` bằng đường nối nét đứt hoặc nét liền chạy dần (`stroke-dashoffset`), tạo cảm giác hệ thống đang vận hành theo thời gian thực.
- **Typing → Instant UI Morph:** Gõ chữ vào thanh tìm kiếm / ô chat (`40–60ms/ký tự`) → nhấn nút → khung kết quả/hướng dẫn bung ra ngay tại chỗ bằng spring scale (`0.92 → 1.0`).
- **Nhịp cắt (Pacing):** Mỗi cảnh giữ trên màn hình `2.5s–4.5s`, chuyển cảnh khớp nhịp giọng đọc / beat nhạc để giữ nhịp nhanh, gọn, không có khoảng chết.
