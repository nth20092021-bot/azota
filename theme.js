(function () {
  var THEME_KEY = 'azota_theme_v1';

  function getSavedTheme() {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
    } catch (e) {
      return 'light';
    }
  }

  function applyTheme(theme) {
    var val = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', val);
    return val;
  }

  var currentTheme = applyTheme(getSavedTheme());

  var SUN_SVG =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="4"></circle>' +
    '<path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path>' +
    '</svg>';

  var MOON_SVG =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>' +
    '</svg>';

  function renderButton(btn) {
    if (!btn) return;
    var isDark = currentTheme === 'dark';
    btn.classList.toggle('is-dark', isDark);
    btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
    btn.title = isDark ? 'Đang ở chế độ Tối — bấm để chuyển sang Sáng' : 'Đang ở chế độ Sáng — bấm để chuyển sang Tối';
    btn.innerHTML = (isDark ? SUN_SVG : MOON_SVG) +
      '<span class="theme-label">' + (isDark ? 'Sáng' : 'Tối') + '</span>';
  }

  function bindThemeButton() {
    var btn = document.getElementById('theme-toggle-btn');
    if (!btn) return;
    renderButton(btn);
    btn.addEventListener('click', function () {
      currentTheme = applyTheme(currentTheme === 'dark' ? 'light' : 'dark');
      try {
        localStorage.setItem(THEME_KEY, currentTheme);
      } catch (e) {}
      renderButton(btn);
    });
  }

  function initMobileScrollIndicator() {
    if (!document.body || document.getElementById('mobile-scroll-track')) return;
    var track = document.createElement('div');
    track.id = 'mobile-scroll-track';
    track.className = 'mobile-scroll-track';
    track.setAttribute('aria-hidden', 'true');
    var thumb = document.createElement('div');
    thumb.className = 'mobile-scroll-thumb';
    track.appendChild(thumb);
    document.body.appendChild(track);

    var idleTimer = null;
    var rafPending = false;

    function updateIndicator() {
      rafPending = false;
      if (window.innerWidth > 820) {
        track.style.display = 'none';
        return;
      }
      var doc = document.documentElement;
      var body = document.body;
      var scrollH = Math.max(doc ? doc.scrollHeight : 0, body ? body.scrollHeight : 0);
      var viewH = window.innerHeight || (doc ? doc.clientHeight : 0);
      var maxScroll = scrollH - viewH;
      if (maxScroll <= 14) {
        track.style.display = 'none';
        return;
      }

      var topbar = document.querySelector('.topbar') || document.querySelector('.hub-header');
      var bottombar = document.querySelector('.bottombar');
      var topPad = topbar ? Math.max(10, Math.round(topbar.getBoundingClientRect().bottom) + 6) : 10;
      var bottomPad = bottombar ? Math.max(10, Math.round(bottombar.getBoundingClientRect().height) + 6) : 10;
      if (topPad + bottomPad + 40 >= viewH) {
        topPad = 8;
        bottomPad = 8;
      }
      track.style.top = topPad + 'px';
      track.style.bottom = bottomPad + 'px';
      track.style.display = 'block';

      var trackH = track.clientHeight || Math.max(40, viewH - topPad - bottomPad);
      var ratio = Math.min(1, Math.max(0.08, viewH / scrollH));
      var thumbH = Math.max(26, Math.min(trackH * 0.85, Math.round(trackH * ratio)));
      var scrollY = window.scrollY || window.pageYOffset || (doc ? doc.scrollTop : 0) || 0;
      var progress = Math.min(1, Math.max(0, scrollY / maxScroll));
      var thumbTop = Math.round(progress * (trackH - thumbH));

      thumb.style.height = thumbH + 'px';
      thumb.style.transform = 'translateY(' + thumbTop + 'px)';
    }

    function scheduleUpdate(isScrolling) {
      if (isScrolling) {
        track.classList.add('is-active');
        clearTimeout(idleTimer);
        idleTimer = setTimeout(function () {
          track.classList.remove('is-active');
        }, 900);
      }
      if (!rafPending) {
        rafPending = true;
        requestAnimationFrame(updateIndicator);
      }
    }

    window.addEventListener('scroll', function () { scheduleUpdate(true); }, { passive: true });
    window.addEventListener('resize', function () { scheduleUpdate(false); }, { passive: true });

    if (typeof ResizeObserver === 'function') {
      var ro = new ResizeObserver(function () { scheduleUpdate(false); });
      ro.observe(document.body);
    } else if (typeof MutationObserver === 'function') {
      var mo = new MutationObserver(function () { scheduleUpdate(false); });
      mo.observe(document.body, { childList: true, subtree: true });
    }
    scheduleUpdate(false);
  }

  function onDomReady() {
    bindThemeButton();
    initMobileScrollIndicator();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onDomReady);
  } else {
    onDomReady();
  }
})();
