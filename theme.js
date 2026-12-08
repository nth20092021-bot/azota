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

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindThemeButton);
  } else {
    bindThemeButton();
  }
})();
