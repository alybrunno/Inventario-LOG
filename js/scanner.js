/* ============================================================
   scanner.js — leitura de código de barras via câmera/webcam
   Usa html5-qrcode (suporta QR e barras 1D: CODE_128, EAN, etc.)
   Expõe Scanner.mount(container, onScan) e Scanner.stop()
   ============================================================ */
(function () {
  const { el, toast, beep, normalizeId } = window.U;

  let session = null;
  let lastCode = '';
  let lastTime = 0;

  function supported() {
    return typeof Html5Qrcode !== 'undefined' &&
      navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';
  }

  function mount(container, onScan) {
    container.innerHTML = '';
    const manualWrap = el('div', { class: 'scan-manual' });
    const input = el('input', { type: 'text', placeholder: 'Digite ou bipe o ID do pacote', autocomplete: 'off' });
    const addBtn = el('button', { class: 'btn btn-primary', text: 'OK' });
    const submitManual = () => {
      const value = normalizeId(input.value);
      if (value) { onScan(value); input.value = ''; input.focus(); }
    };
    addBtn.addEventListener('click', submitManual);
    input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); submitManual(); } });
    manualWrap.appendChild(input);
    manualWrap.appendChild(addBtn);

    const toggleBtn = el('button', { class: 'btn btn-ghost btn-block', style: 'margin-top:.6rem', text: '📷 Ligar câmera' });
    toggleBtn.type = 'button';
    container.appendChild(manualWrap);
    container.appendChild(toggleBtn);
    setTimeout(() => input.focus(), 100);

    toggleBtn.addEventListener('click', async () => {
      if (session) return;
      if (!supported()) {
        toast('Câmera não suportada neste navegador. Use a entrada manual ou um leitor USB.', 'warn', 4500);
        return;
      }
      const overlay = el('div', { class: 'camera-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Leitor de câmera' });
      const reader = el('div', { id: 'reader', class: 'camera-reader' });
      const closeBtn = el('button', { class: 'camera-close', type: 'button', 'aria-label': 'Fechar câmera', text: '✕ Fechar' });
      const feedback = el('div', { class: 'camera-feedback', role: 'status', 'aria-live': 'polite', text: 'Aponte a câmera para o código do pacote' });
      overlay.appendChild(reader);
      overlay.appendChild(closeBtn);
      overlay.appendChild(feedback);
      document.getElementById('modal-root').appendChild(overlay);
      const active = { overlay, toggleBtn, instance: null, running: false, ending: false, stopPromise: null, htmlOverflow: document.documentElement.style.overflow, bodyOverflow: document.body.style.overflow };
      session = active;
      document.documentElement.style.overflow = 'hidden';
      document.body.style.overflow = 'hidden';
      closeBtn.focus();
      closeBtn.addEventListener('click', () => stop());
      overlay.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); stop(); } });
      const handleDecoded = decoded => {
        if (active.ending) return;
        const code = normalizeId(decoded);
        const time = Date.now();
        if (code === lastCode && (time - lastTime) < 1500) return;
        lastCode = code; lastTime = time;
        feedback.textContent = 'Leitura: ' + code;
        beep(true);
        onScan(code);
      };
      try {
        active.instance = new Html5Qrcode('reader', { verbose: false });
        active.startPromise = active.instance.start(
          { facingMode: 'environment' },
          { fps: 12, qrbox: { width: 260, height: 160 }, aspectRatio: 1.4, formatsToSupport: undefined },
          handleDecoded,
          () => {}
        ).then(() => { active.running = true; });
        await active.startPromise;
      } catch (error) {
        if (!active.ending) {
          console.error(error);
          toast('Não foi possível acessar a câmera: ' + (error.message || error), 'error', 4500);
        }
        await stop();
      }
    });

    return { input, focusManual: () => input.focus() };
  }

  async function stop() {
    const active = session;
    if (!active) return;
    if (active.stopPromise) return active.running ? active.stopPromise : undefined;
    active.ending = true;
    active.overlay.style.visibility = 'hidden';
    active.overlay.setAttribute('aria-hidden', 'true');
    if (!active.running) document.body.appendChild(active.overlay);
    document.documentElement.style.overflow = active.htmlOverflow;
    document.body.style.overflow = active.bodyOverflow;
    if (active.toggleBtn.isConnected) active.toggleBtn.focus();
    active.stopPromise = (async () => {
      try { if (active.startPromise) await active.startPromise; } catch (_) {}
      if (active.instance && active.running) {
        try { await active.instance.stop(); } catch (_) {}
      }
      if (active.instance) {
        try { await active.instance.clear(); } catch (_) {}
      }
      active.overlay.remove();
      if (session === active) session = null;
      lastCode = ''; lastTime = 0;
    })();
    return active.running ? active.stopPromise : undefined;
  }

  window.Scanner = { mount, stop, supported };
})();
