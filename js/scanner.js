/* ============================================================
   scanner.js — leitura de código de barras via câmera/webcam
   Usa html5-qrcode (suporta QR e barras 1D: CODE_128, EAN, etc.)
   Expõe Scanner.mount(container, onScan) e Scanner.stop()
   ============================================================ */
(function () {
  const { el, toast, beep, normalizeId } = window.U;

  let session = null;
  let mounted = null;
  let cameraBlocked = false;

  function supported() {
    return typeof Html5Qrcode !== 'undefined' &&
      navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function';
  }

  function mount(container, onScan) {
    container.innerHTML = '';
    const mountState = { valid: true };
    mounted = mountState;
    const isCurrent = () => mountState.valid && container.isConnected && !!window.Auth && !!Auth.current();
    const deliver = async code => {
      if (!isCurrent()) return;
      try { await onScan(code, isCurrent); }
      catch (error) { console.error('Falha ao processar leitura:', error); if (isCurrent()) toast('Não foi possível processar a leitura. Tente novamente.', 'error', 6000); }
    };
    const manualWrap = el('div', { class: 'scan-manual' });
    const input = el('input', { type: 'text', placeholder: 'Digite ou bipe o ID do pacote', autocomplete: 'off' });
    const addBtn = el('button', { class: 'btn btn-primary', text: 'OK' });
    const submitManual = () => {
      const value = normalizeId(input.value);
      deliver(value);
      if (value) { input.value = ''; input.focus(); }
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
      if (cameraBlocked) { toast('Não foi possível liberar a câmera. Feche a aba antes de tentar novamente.', 'error', 6000); return; }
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
      const cancel = () => { active.cancelled = true; finish(active); };
      closeBtn.addEventListener('click', cancel);
      overlay.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); cancel(); } });
      const handleDecoded = async decoded => {
        if (active.ending || active.decoded) return;
        active.decoded = true;
        const code = normalizeId(decoded);
        feedback.textContent = 'Leitura: ' + code;
        beep(true);
        await Promise.resolve();
        const closed = await finish(active);
        if (closed && !active.cancelled && isCurrent()) await deliver(code);
      };
      try {
        active.instance = new Html5Qrcode('reader', { verbose: false });
        active.startPromise = active.instance.start(
          { facingMode: 'environment' },
          { fps: 12, qrbox: (width, height) => ({ width: Math.floor(width * 0.88), height: Math.floor(Math.min(width * 0.4, height * 0.8)) }), aspectRatio: 1.4, formatsToSupport: undefined },
          handleDecoded,
          () => {}
        ).then(() => { active.running = true; });
        await active.startPromise;
      } catch (error) {
        if (!active.cancelled && isCurrent()) {
          console.error(error);
          toast('Não foi possível acessar a câmera: ' + (error.message || error), 'error', 4500);
        }
        await finish(active);
      }
    });

    return { input, focusManual: () => input.focus() };
  }

  async function stop() {
    if (mounted) mounted.valid = false;
    const active = session;
    if (!active) return;
    active.cancelled = true;
    const closing = finish(active);
    return active.running ? closing : undefined;
  }

  function finish(active) {
    if (active.stopPromise) return active.stopPromise;
    active.ending = true;
    active.overlay.style.visibility = 'hidden';
    active.overlay.setAttribute('aria-hidden', 'true');
    if (!active.running) document.body.appendChild(active.overlay);
    document.documentElement.style.overflow = active.htmlOverflow;
    document.body.style.overflow = active.bodyOverflow;
    if (active.toggleBtn.isConnected) active.toggleBtn.focus();
    active.stopPromise = (async () => {
      let started = true;
      try { if (active.startPromise) await active.startPromise; } catch (_) { started = false; }
      let closed = started;
      if (!started) {
        for (const video of active.overlay.querySelectorAll('video')) {
          if (video.srcObject && typeof video.srcObject.getTracks === 'function') {
            for (const track of video.srcObject.getTracks()) {
              try { track.stop(); } catch (error) { console.error('Falha ao liberar faixa da câmera:', error); }
            }
          }
        }
      }
      if (active.instance && active.running) {
        const tracks = Array.from(active.overlay.querySelectorAll('video')).flatMap(video =>
          video.srcObject && typeof video.srcObject.getTracks === 'function' ? video.srcObject.getTracks() : []);
        try { await active.instance.stop(); } catch (error) {
          console.error('Falha ao encerrar a câmera:', error);
          closed = tracks.length > 0;
          for (const track of tracks) {
            try { track.stop(); } catch (trackError) { closed = false; console.error('Falha ao liberar faixa da câmera:', trackError); }
          }
          if (!closed) {
            cameraBlocked = true;
            toast('Não foi possível liberar a câmera. Feche a aba antes de tentar novamente.', 'error', 6000);
          }
        }
      }
      if (active.instance) {
        try { await active.instance.clear(); } catch (error) { console.error('Falha ao limpar o leitor:', error); }
      }
      active.overlay.remove();
      if (session === active) session = null;
      return closed;
    })();
    return active.stopPromise;
  }

  window.Scanner = { mount, stop, supported };
})();
