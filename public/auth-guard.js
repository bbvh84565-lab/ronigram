(function () {
  const html = document.documentElement;
  const path = location.pathname;

  // Тема
  const savedTheme = localStorage.getItem('ronigram_theme') || 'dark';
  html.dataset.theme = savedTheme;

  const heroPages = ['/', '/login', '/login.html', '/register', '/register.html', '/start', '/start.html', '/phone', '/phone.html', '/verify', '/verify.html', '/forgot', '/forgot.html'];

  function ensureThemeBtn() {
    if (heroPages.includes(path)) return;
    if (document.getElementById('themeToggleBtn')) return;
    const b = document.createElement('button');
    b.id = 'themeToggleBtn';
    b.title = 'Переключить тему';
    b.textContent = (html.dataset.theme === 'dark') ? '☀️' : '🌙';
    b.onclick = function () {
      const next = (html.dataset.theme === 'dark') ? 'light' : 'dark';
      html.dataset.theme = next;
      localStorage.setItem('ronigram_theme', next);
      b.textContent = (next === 'dark') ? '☀️' : '🌙';
    };
    document.body.appendChild(b);
  }
  if (document.body) ensureThemeBtn();
  else document.addEventListener('DOMContentLoaded', ensureThemeBtn);

  // Если на странице входа и логин уже есть — проверим и перекинем в /chats
  const me = localStorage.getItem('ronigram_login') || '';
  if (heroPages.includes(path)) {
    if (me && (path === '/' || path === '/login' || path === '/login.html')) {
      fetch('/api/me?login=' + encodeURIComponent(me))
        .then(r => r.json())
        .then(d => {
          if (d && d.ok && !d.deleted) location.href = '/chats';
        })
        .catch(() => {});
    }
    return;
  }

  if (!me) { location.href = '/'; return; }

  let missingCount = 0;
  let kicked = false;

  async function check() {
    if (kicked) return;
    try {
      const r = await fetch('/api/me?login=' + encodeURIComponent(me));
      let d = {};
      try { d = await r.json(); } catch(e) {}
      if (r.status === 403 && d.deleted) {
        kicked = true;
        localStorage.removeItem('ronigram_login');
        localStorage.removeItem('ronigram_sid');
        alert('Ваш аккаунт удалён администратором. Вы можете зарегистрироваться заново.');
        location.href = '/register?deleted=1&login=' + encodeURIComponent(me);
        return;
      }
      if (r.status === 404 && d.missing) {
        missingCount++;
        if (missingCount >= 2) {
          kicked = true;
          localStorage.removeItem('ronigram_login');
          localStorage.removeItem('ronigram_sid');
          location.href = '/';
        }
        return;
      }
      // успешная проверка — сбрасываем счётчик
      missingCount = 0;
      if (d && d.ok && (d.frozen || d.spamFrozen) && !document.getElementById('frozenBanner')) {
        const b = document.createElement('div');
        b.id = 'frozenBanner';
        b.style.cssText = 'position:fixed;top:0;left:0;right:0;background:linear-gradient(90deg,#ff3b6b,#b25cff);color:#fff;padding:10px;text-align:center;font-weight:700;z-index:99999;font-size:13px';
        b.textContent = d.spamFrozen ? '🚫 Аккаунт заморожен за спам. Только чтение. Напишите в Spamroni.' : '🚫 Аккаунт заморожен администратором. Только чтение.';
        document.body.appendChild(b);
      }
    } catch (e) {
      // Сеть/Render спит — не выкидываем
    }
  }
  check();
  setInterval(check, 8000);
})();
