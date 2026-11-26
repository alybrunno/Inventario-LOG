/* ============================================================
   router.js — navegação SPA simples por hash
   ============================================================ */
(function () {
  const { $, $$, toast } = window.U;

  const routes = {}; // name -> { render(container), title }

  function register(name, def) { routes[name] = def; }

  async function navigate(name) {
    if (!routes[name]) name = 'dashboard';
    // Para o scanner ao trocar de tela (libera a câmera)
    if (window.Scanner) { try { await Scanner.stop(); } catch (e) {} }

    const content = document.getElementById('content');
    content.innerHTML = '<div class="empty"><span class="spinner" style="border-top-color:#1d3557;border-color:#ccc;border-top-color:#1d3557"></span></div>';

    // marca link ativo
    $$('.nav-link').forEach(l => l.classList.toggle('active', l.getAttribute('data-route') === name));
    // fecha sidebar no mobile
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebar-backdrop').classList.remove('open');

    if (location.hash !== '#' + name) {
      history.replaceState(null, '', '#' + name);
    }

    try {
      await routes[name].render(content);
    } catch (e) {
      console.error(e);
      content.innerHTML = `<div class="card"><h3>Erro ao carregar</h3><p class="muted">${(e.message || e)}</p></div>`;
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

  window.Router = { register, navigate, start };
})();
