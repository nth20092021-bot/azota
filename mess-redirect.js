(function () {
  var ua = navigator.userAgent || '';
  var isMessenger = /FBAN|FBAV|FB_IAB|FB4A|FBIOS|Messenger/i.test(ua);
  var isZalo = /Zalo/i.test(ua);
  var forcePreview = /[?&]preview_mess=1\b/i.test(window.location.search);
  if (!isMessenger && !isZalo && !forcePreview) return;

  try {
    if (sessionStorage.getItem('mess_skip_redirect') === '1' && !forcePreview) return;
  } catch (e) {}

  var currentUrl = window.location.href;
  var isAndroid = /Android/i.test(ua);
  var isIOS = /iPhone|iPad|iPod/i.test(ua);

  function buildChromeIntentUrl(url) {
    var noScheme = url.replace(/^https?:\/\//i, '');
    return (
      'intent://' +
      noScheme +
      '#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=' +
      encodeURIComponent(url) +
      ';end'
    );
  }

  function buildIosChromeUrl(url) {
    if (/^https:\/\//i.test(url)) {
      return url.replace(/^https:\/\//i, 'googlechromes://');
    }
    return url.replace(/^http:\/\//i, 'googlechrome://');
  }

  // Tự động thử mở bằng Google Chrome 1 lần mỗi phiên trên Android & iOS (Messenger / Zalo)
  if ((isAndroid || isIOS) && !forcePreview) {
    var tried = false;
    try {
      tried = sessionStorage.getItem('mess_tried_intent') === '1';
      if (!tried) sessionStorage.setItem('mess_tried_intent', '1');
    } catch (e) {}
    if (!tried) {
      try {
        window.location.replace(isAndroid ? buildChromeIntentUrl(currentUrl) : buildIosChromeUrl(currentUrl));
      } catch (e) {}
    }
  }

  function showOpenInBrowserBanner() {
    if (document.getElementById('mess-redirect-overlay')) return;
    var overlay = document.createElement('div');
    overlay.id = 'mess-redirect-overlay';
    overlay.style.cssText = [
      'position:fixed',
      'inset:0',
      'z-index:9999',
      'background:rgba(15,23,42,0.72)',
      'backdrop-filter:blur(4px)',
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'padding:18px',
      'font-family:"Inter","Segoe UI",system-ui,sans-serif'
    ].join(';');

    var appName = isZalo ? 'Zalo' : 'Messenger';
    var hintText = isIOS
      ? 'Bạn đang mở trong ' + appName + '. Nếu nút dưới không tự mở Chrome, hãy bấm biểu tượng <strong>⋯</strong> ở góc màn hình rồi chọn <strong>Mở bằng trình duyệt (Safari / Chrome)</strong>.'
      : 'Bạn đang mở trong trình duyệt của ' + appName + '. Bấm nút bên dưới để chuyển sang <strong>Google Chrome</strong> giúp thao tác mượt và lưu tiến độ đầy đủ.';

    overlay.innerHTML =
      '<div style="background:#fff;border-radius:16px;max-width:400px;width:100%;padding:22px 20px;box-shadow:0 20px 45px rgba(0,0,0,0.28);text-align:center;color:#0f172a;">' +
        '<div style="width:48px;height:48px;border-radius:12px;background:#eff6ff;color:#1d4ed8;display:inline-flex;align-items:center;justify-content:center;font-size:22px;font-weight:800;margin-bottom:10px;">G</div>' +
        '<h3 style="margin:0 0 8px;font-size:18px;font-weight:800;">Mở bằng Google / Chrome</h3>' +
        '<p style="margin:0 0 16px;font-size:13.5px;line-height:1.55;color:#475569;">' + hintText + '</p>' +
        '<button type="button" id="mess-open-chrome-btn" style="width:100%;padding:12px 16px;border:none;border-radius:11px;background:#1d4ed8;color:#fff;font-size:15px;font-weight:700;cursor:pointer;margin-bottom:9px;">Mở bằng Google Chrome</button>' +
        '<button type="button" id="mess-continue-here-btn" style="width:100%;padding:10px 14px;border:1px solid #cbd5e1;border-radius:11px;background:#f8fafc;color:#334155;font-size:13.5px;font-weight:600;cursor:pointer;">Tiếp tục làm bài tại đây</button>' +
      '</div>';

    document.body.appendChild(overlay);

    document.getElementById('mess-open-chrome-btn').addEventListener('click', function () {
      if (isAndroid) {
        window.location.href = buildChromeIntentUrl(currentUrl);
      } else if (isIOS) {
        window.location.href = buildIosChromeUrl(currentUrl);
      } else {
        window.open(currentUrl, '_blank', 'noopener');
      }
    });

    document.getElementById('mess-continue-here-btn').addEventListener('click', function () {
      try {
        sessionStorage.setItem('mess_skip_redirect', '1');
      } catch (e) {}
      overlay.remove();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', showOpenInBrowserBanner);
  } else {
    showOpenInBrowserBanner();
  }
})();
