/* ============================================================
   router.js — navegação SPA simples por hash
   ============================================================ */
(function () {
  const { $, $$, toast } = window.U;

  const routes = {}; // name -> { render(container), title }

  function register(name, def) { routes[name] = def; }

  let currentRoute = null;
  let previousRoute = null;
  let navigation = 0;

  async function navigate(name) {
    if (!window.Auth || !Auth.current()) return;
    const raw = String(name || 'dashboard').replace(/^#/, '');
    const parts = raw.split('?');
    name = routes[parts[0]] ? parts[0] : 'dashboard';
    const route = name === parts[0] ? raw : name;
    const params = new URLSearchParams(parts.slice(1).join('?'));
    if (currentRoute !== route) { previousRoute = currentRoute; currentRoute = route; }
    const request = ++navigation;
    document.querySelectorAll('#modal-root .modal-overlay').forEach(node => node.remove());
    // Para o scanner ao trocar de tela (libera a câmera)
    if (window.Scanner) { try { await Scanner.stop(); } catch (e) {} }

    if (request !== navigation || !Auth.current()) return;
    const content = document.getElementById('content');
    content.innerHTML = '<div class="empty"><span class="spinner" style="border-top-color:#1d3557;border-color:#ccc;border-top-color:#1d3557"></span></div>';

    // marca link ativo
    $$('.nav-link').forEach(l => l.classList.toggle('active', l.getAttribute('data-route') === name));
    // fecha sidebar no mobile
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebar-backdrop').classList.remove('open');

    if (location.hash !== '#' + route) {
      history.replaceState(null, '', '#' + route);
    }

    try {
      await routes[name].render(content, params);
    } catch (e) {
      if (request !== navigation || !Auth.current()) return;
      console.error(e);
      content.innerHTML = `<div class="card"><h3>Erro ao carregar</h3><p class="muted">${U.escapeHtml(e.message || e)}</p></div>`;
      toast('Erro: ' + (e.message || e), 'error');
    }
  }

  function start() {
    $$('.nav-link').forEach(link => {
      link.addEventListener('click', () => navigate(link.getAttribute('data-route')));
    });
    window.addEventListener('hashchange', () => navigate(location.hash.slice(1)));
    const initial = location.hash.slice(1) || 'dashboard';
    navigate(initial);
  }

  function back() {
    if (previousRoute) history.back();
    else navigate('dashboard');
  }

  window.Router = { register, navigate, start, back };
})();
