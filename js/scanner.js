/* ============================================================
   scanner.js — leitura de código de barras via câmera/webcam
   Usa html5-qrcode (suporta QR e barras 1D: CODE_128, EAN, etc.)
   Expõe Scanner.mount(container, onScan) e Scanner.stop()
   ============================================================ */
(function () {
  const { el, toast, beep, normalizeId } = window.U;

  let instance = null;
  let running = false;
  let lastCode = '';
  let lastTime = 0;

  function supported() {
    return typeof Html5Qrcode !== 'undefined' &&
      navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';
  }

  // Monta a UI do scanner dentro de `container`.
  // onScan(code) é chamado a cada leitura válida (com debounce anti-duplicata).
  function mount(container, onScan) {
    container.innerHTML = '';

    // Entrada manual (sempre disponível — funciona com leitor USB também)
    const manualWrap = el('div', { class: 'scan-manual' });
    const input = el('input', { type: 'text', placeholder: 'Digite ou bipe o ID do pacote', autocomplete: 'off' });
    const addBtn = el('button', { class: 'btn btn-primary', text: 'OK' });
    const submitManual = () => {
      const v = normalizeId(input.value);
      if (v) { onScan(v); input.value = ''; input.focus(); }
    };
    addBtn.addEventListener('click', submitManual);
    input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); submitManual(); } });
    manualWrap.appendChild(input);
    manualWrap.appendChild(addBtn);

    const camWrap = el('div');
    const reader = el('div', { id: 'reader' });
    const box = el('div', { class: 'scanner-box' }, [reader]);
    const toggleBtn = el('button', { class: 'btn btn-ghost btn-block', style: 'margin-top:.6rem', text: '📷 Ligar câmera' });

    camWrap.appendChild(box);
    camWrap.appendChild(toggleBtn);

    container.appendChild(manualWrap);
    container.appendChild(camWrap);
    setTimeout(() => input.focus(), 100);

    const handleDecoded = (decoded) => {
      const code = normalizeId(decoded);
      const t = Date.now();
      if (code === lastCode && (t - lastTime) < 1500) return; // anti-duplicata
      lastCode = code; lastTime = t;
      beep(true);
      onScan(code);
    };

    toggleBtn.addEventListener('click', async () => {
      if (running) { await stop(); toggleBtn.textContent = '📷 Ligar câmera'; return; }
      if (!supported()) {
        toast('Câmera não suportada neste navegador. Use a entrada manual ou um leitor USB.', 'warn', 4500);
        return;
      }
      try {
        instance = new Html5Qrcode('reader', { verbose: false });
        const config = {
          fps: 12,
          qrbox: { width: 260, height: 160 },
          aspectRatio: 1.4,
          formatsToSupport: undefined // todos
        };
        await instance.start(
          { facingMode: 'environment' },
          config,
          handleDecoded,
          () => {} // erros por frame: ignorar
        );
        running = true;
        toggleBtn.textContent = '⏹ Desligar câmera';
      } catch (e) {
        console.error(e);
        toast('Não foi possível acessar a câmera: ' + (e.message || e), 'error', 4500);
        running = false;
      }
    });

    return { input, focusManual: () => input.focus() };
  }

  async function stop() {
    if (instance && running) {
      try { await instance.stop(); } catch (e) { /* noop */ }
      try { await instance.clear(); } catch (e) { /* noop */ }
    }
    running = false;
    instance = null;
    lastCode = ''; lastTime = 0;
  }

  window.Scanner = { mount, stop, supported };
})();
