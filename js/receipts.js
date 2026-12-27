/* ============================================================
   receipts.js — comprovantes
   - Insucesso: layout térmico (58/80mm) + imagem PNG (WhatsApp)
   - Devolução: layout A4 + exportação PDF (jsPDF)
   ============================================================ */
(function () {
  const { el, escapeHtml, fmtDate, fmtDateTime, toast } = window.U;

  function instante(valor) {
    const data = valor && typeof valor.toDate === 'function' ? valor.toDate() : valor ? new Date(valor) : null;
    return data && !Number.isNaN(data.getTime()) ? data.getTime() : 0;
  }

  function agruparComprovantes(documentos) {
    const grupos = new Map();
    documentos.slice().sort((a, b) => instante(a.emitido_em) - instante(b.emitido_em) || String(a.id).localeCompare(String(b.id))).forEach(doc => {
      const novo = doc.tipo === 'insucesso_registro' && doc.sessao_id;
      const chave = novo ? JSON.stringify([doc.sessao_id, doc.operador || '', doc.motorista || '']) : JSON.stringify(['legado', doc.id]);
      if (!grupos.has(chave)) grupos.set(chave, { id: novo ? doc.sessao_id : doc.id, sessao_id: novo ? doc.sessao_id : null, motorista: doc.motorista || 'Não informado', operador: doc.operador_nome || doc.operador || 'Não informado', dataHora: doc.emitido_em || null, pacotes: [], legado: !novo });
      const grupo = grupos.get(chave);
      if (instante(doc.emitido_em) && (!instante(grupo.dataHora) || instante(doc.emitido_em) < instante(grupo.dataHora))) grupo.dataHora = doc.emitido_em;
      const pacotes = Array.isArray(doc.pacotes) ? doc.pacotes : doc.id_pacote ? [doc.id_pacote] : [];
      pacotes.forEach(p => grupo.pacotes.push(typeof p === 'object' && p !== null ? { id: p.id || p.id_pacote || '', motivo_real: p.motivo_real || '', transportadora: p.transportadora || doc.transportadora || '' } : { id: String(p), motivo_real: doc.motivo_real || '', transportadora: doc.transportadora || '' }));
    });
    return [...grupos.values()].sort((a, b) => instante(b.dataHora) - instante(a.dataHora) || String(a.id).localeCompare(String(b.id)));
  }

  function abrirComprovante(grupo) {
    U.modal({ title: 'Comprovante de Insucesso', body: comprovanteInsucesso(grupo), actions: [{ label: 'Fechar', class: 'btn-ghost' }] });
  }

  // ---------------- Comprovante de INSUCESSO ----------------
  // data: { pacotes:[{id, motivo_real}], motorista, operador, dataHora }
  function comprovanteInsucesso(data) {
    const dh = fmtDateTime(data.dataHora);
    const linhasHtml = data.pacotes.map(p =>
      `<div class="r-item"><span class="r-id">${escapeHtml(p.id)}</span></div>${p.transportadora ? `<div>Transportadora: ${escapeHtml(p.transportadora)}</div>` : ''}`).join('');

    const html = `
      <div class="thermal" id="print-area">
        <div class="t-center t-bold t-lg">INVENTÁRIO LOG</div>
        <div class="t-center">Comprovante de Insucesso</div>
        <div class="t-sep"></div>
        <div><b>Data/Hora:</b> ${dh}</div>
        <div><b>Motorista:</b> ${escapeHtml(data.motorista || '—')}</div>
        <div><b>Operador:</b> ${escapeHtml(data.operador || '—')}</div>
        <div class="t-sep"></div>
        <div class="t-bold">Pacotes devolvidos (${data.pacotes.length}):</div>
        ${linhasHtml}
        <div class="t-sep"></div>
        <div class="t-center t-small">Documento gerado pelo Inventário LOG</div>
      </div>`;

    const wrap = el('div', { class: 'receipt-preview' });
    wrap.innerHTML = thermalStyle() + html;

    const actions = el('div', { class: 'btn-row', style: 'margin-top:1rem' });
    const btnPrint = el('button', { class: 'btn btn-primary', text: '🖨 Imprimir (térmica)' });
    const btnPng = el('button', { class: 'btn btn-ok', text: 'Baixar PNG' });
    const btnShare = el('button', { class: 'btn btn-primary', text: 'Compartilhar via WhatsApp' });
    const btnCopiar = el('button', { class: 'btn btn-ghost', text: 'Copiar imagem' });
    const linkWeb = el('a', { class: 'btn btn-ghost', href: 'https://web.whatsapp.com/', target: '_blank', rel: 'noopener noreferrer', text: 'Abrir WhatsApp Web' });
    const instrucao = el('p', { class: 'muted small', text: 'Para usar o WhatsApp Web: copie a imagem, abra o site, escolha uma conversa e cole com Ctrl+V. Se não puder copiar, baixe o PNG e anexe manualmente.' });
    const avisoCopia = el('p', { class: 'muted small', text: 'Preparando imagem para cópia...' });
    avisoCopia.setAttribute('role', 'status');
    btnCopiar.disabled = true;
    const aviso = el('p', { class: 'muted small', text: 'Preparando imagem para compartilhamento...' });
    aviso.setAttribute('role', 'status');
    btnShare.disabled = true;
    const filename = `comprovante_insucesso_${Date.now()}.png`;
    let blob = null, arquivo = null, preparacao = null, compartilhando = false, baixando = false, copiando = false;

    function preparar() {
      if (blob) return Promise.resolve(blob);
      if (preparacao) return preparacao;
      btnShare.disabled = true;
      aviso.textContent = 'Preparando imagem para compartilhamento...';
      preparacao = gerarPng(wrap.querySelector('#print-area')).then(resultado => {
        blob = resultado;
        try {
          if (typeof File !== 'undefined' && typeof navigator.share === 'function' && typeof navigator.canShare === 'function') {
            const candidato = new File([blob], filename, { type: 'image/png' });
            if (navigator.canShare({ files: [candidato] })) arquivo = candidato;
          }
        } catch (e) { arquivo = null; }
        let copiaDisponivel = false;
        try {
          copiaDisponivel = typeof ClipboardItem !== 'undefined' && !!navigator.clipboard && typeof navigator.clipboard.write === 'function' && (typeof ClipboardItem.supports !== 'function' || ClipboardItem.supports('image/png'));
        } catch (e) { copiaDisponivel = false; }
        btnCopiar.disabled = !copiaDisponivel;
        avisoCopia.textContent = copiaDisponivel ? 'Imagem pronta para copiar.' : 'Cópia de imagem indisponível neste navegador; baixe o PNG para anexar manualmente.';
        btnShare.textContent = 'Compartilhar via WhatsApp';
        btnShare.disabled = !arquivo;
        aviso.textContent = arquivo
          ? 'O compartilhamento nativo permite escolher o WhatsApp, quando disponível.'
          : 'Compartilhamento de imagem indisponível neste navegador. Baixe o PNG e anexe-o manualmente no WhatsApp.';
        return blob;
      }).catch(erro => {
        btnShare.textContent = 'Tentar preparar PNG novamente';
        btnShare.disabled = false;
        aviso.textContent = 'Não foi possível preparar a imagem. Tente novamente ou use Baixar PNG.';
        avisoCopia.textContent = 'Imagem indisponível para cópia. Tente preparar novamente.';
        throw erro;
      }).finally(() => { preparacao = null; });
      return preparacao;
    }

    btnPrint.addEventListener('click', () => printElement(wrap.querySelector('#print-area')));
    btnPng.addEventListener('click', async () => {
      if (baixando) return;
      baixando = true; btnPng.disabled = true;
      try {
        const imagem = await preparar();
        baixarPng(imagem, filename);
      } catch (e) { toast('Não foi possível gerar o PNG. Tente novamente.', 'error'); }
      finally { baixando = false; btnPng.disabled = false; }
    });
    btnShare.addEventListener('click', async () => {
      if (compartilhando || btnShare.disabled) return;
      if (!blob) { preparar().catch(() => {}); return; }
      if (!arquivo) return;
      compartilhando = true; btnShare.disabled = true;
      try {
        await navigator.share({ files: [arquivo], title: 'Comprovante de Insucesso' });
      } catch (e) {
        if (!e || e.name !== 'AbortError') {
          aviso.textContent = 'Não foi possível compartilhar. Tente novamente ou baixe o PNG para anexar manualmente.';
          toast('Não foi possível compartilhar a imagem.', 'error');
        }
      } finally { compartilhando = false; btnShare.disabled = false; }
    });
    btnCopiar.addEventListener('click', async () => {
      if (copiando || btnCopiar.disabled || !blob) return;
      copiando = true; btnCopiar.disabled = true;
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        avisoCopia.textContent = 'Imagem copiada. Abra o WhatsApp Web, escolha uma conversa e cole com Ctrl+V.';
        toast('Imagem copiada. Cole na conversa do WhatsApp Web.', 'ok');
      } catch (e) {
        avisoCopia.textContent = 'Não foi possível copiar a imagem. Tente novamente ou baixe o PNG para anexar manualmente.';
        toast('Não foi possível copiar a imagem. Baixe o PNG para anexar manualmente.', 'error');
      } finally { copiando = false; btnCopiar.disabled = false; }
    });
    actions.appendChild(btnPrint);
    actions.appendChild(btnShare);
    actions.appendChild(btnCopiar);
    actions.appendChild(linkWeb);
    actions.appendChild(btnPng);

    const container = el('div');
    container.appendChild(wrap);
    container.appendChild(actions);
    container.appendChild(aviso);
    container.appendChild(instrucao);
    container.appendChild(avisoCopia);
    preparar().catch(() => {});
    return container;
  }

  function thermalStyle() {
    return `<style>
      .thermal { width: 280px; margin: 0 auto; background:#fff; color:#000;
        font-family: ui-monospace, "Courier New", monospace; font-size: 14px; padding: 10px 12px; border:1px solid #ddd; }
      .thermal .t-center { text-align:center; }
      .thermal .t-bold { font-weight:800; }
      .thermal .t-lg { font-size: 18px; }
      .thermal .t-small { font-size: 11px; }
      .thermal .t-sep { border-top: 1px dashed #000; margin: 6px 0; }
      .thermal .r-item { padding: 2px 0; border-bottom: 1px dotted #bbb; }
      .thermal .r-id { font-weight:700; }
    </style>`;
  }

  function printElement(node) {
    const w = window.open('', '_blank', 'width=360,height=640');
    if (!w) { toast('Bloqueado pelo navegador. Permita pop-ups para imprimir.', 'warn'); return; }
    w.document.write(`<html><head><title>Comprovante</title>${thermalStyle()}
      <style>@media print{@page{margin:4mm;}} body{margin:0;}</style></head>
      <body>${node.outerHTML}</body></html>`);
    w.document.close();
    w.focus();
    setTimeout(() => { w.print(); }, 350);
  }

  function gerarPng(node) {
    return new Promise((resolve, reject) => {
      const lines = [];
      node.querySelectorAll('div').forEach(d => {
        const text = d.textContent.trim();
        if (!text && !d.classList.contains('t-sep')) return;
        lines.push({ text, sep: d.classList.contains('t-sep'), bold: d.classList.contains('t-bold') || d.classList.contains('t-lg'), big: d.classList.contains('t-lg'), center: d.classList.contains('t-center') });
      });
      const W = 600, pad = 40, lh = 40;
      const H = pad * 2 + lines.length * lh;
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#000';
      let y = pad + lh / 2;
      lines.forEach(l => {
        if (l.sep) {
          ctx.setLineDash([6, 6]); ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(W - pad, y); ctx.stroke(); ctx.setLineDash([]);
        } else {
          ctx.font = `${l.bold ? '700' : '400'} ${l.big ? 30 : 22}px "Courier New", monospace`;
          ctx.textAlign = l.center ? 'center' : 'left';
          ctx.fillText(l.text, l.center ? W / 2 : pad, y + 6);
        }
        y += lh;
      });
      cv.toBlob(blob => blob ? resolve(blob) : reject(new Error('Falha ao gerar PNG.')), 'image/png');
    });
  }

  function baixarPng(blob, filename) {
    const url = URL.createObjectURL(blob);
    try {
      const a = el('a', { href: url, download: filename });
      document.body.appendChild(a); a.click(); a.remove();
      toast('PNG baixado.', 'ok');
    } finally { URL.revokeObjectURL(url); }
  }

  // ---------------- Comprovante de DEVOLUÇÃO (A4 + PDF) ----------------
  // data: { devolucaoId, dataHora, pacotes:[pacote...], operador }
  function comprovanteDevolucao(data) {
    const rows = data.pacotes.map(p => `
      <tr>
        <td>${escapeHtml(p.id)}</td>
        <td>${fmtDate(p.data_rota)}</td>
        <td>${escapeHtml(p.motivo_sistematico || '—')}</td>
        <td>${escapeHtml(p.motivo_real || '—')}</td>
        <td>${escapeHtml(p.transportadora || '—')}</td>
      </tr>`).join('');

    const logoUrl = new URL('assets/logo-devolucao.png', location.href).href;
    const html = `
      <div class="a4" id="print-area">
        <div class="a4-head">
          <img class="a4-logo" src="${logoUrl}" alt="LOG" />
          <div>
            <div class="a4-title">LOG Inventário</div>
            <div class="a4-sub">Comprovante de Devolução</div>
          </div>
        </div>
        <div class="a4-meta">
          <div><b>Devolução:</b> ${escapeHtml(data.devolucaoNome || data.devolucaoId)}</div>
          <div><b>Data/Hora:</b> ${fmtDateTime(data.dataHora || new Date())}</div>
          <div><b>Operador:</b> ${escapeHtml(data.operador || '—')}</div>
          <div><b>Total de pacotes:</b> ${data.pacotes.length}</div>
        </div>
        <table class="a4-table">
          <colgroup><col style="width:27%"><col style="width:14%"><col style="width:19%"><col style="width:20%"><col style="width:20%"></colgroup>
          <thead><tr><th>ID Pacote</th><th>Data Rota</th><th>Motivo Sist.</th><th>Motivo Real</th><th>Transp.</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
        <div class="a4-sign">
          <div><span class="a4-line"></span>Responsável LOG</div>
          <div><span class="a4-line"></span>Recebedor Centro Logístico</div>
        </div>
      </div>`;

    const wrap = el('div', { class: 'receipt-preview' });
    wrap.innerHTML = a4Style() + html;

    const actions = el('div', { class: 'btn-row', style: 'margin-top:1rem' });
    const btnPrint = el('button', { class: 'btn btn-primary', text: '🖨 Imprimir (A4)' });
    const btnPdf = el('button', { class: 'btn btn-accent', text: '📄 Exportar PDF' });
    btnPrint.addEventListener('click', () => printA4(wrap.querySelector('#print-area')));
    btnPdf.addEventListener('click', () => exportPdf(data));
    actions.appendChild(btnPrint);
    actions.appendChild(btnPdf);

    const container = el('div');
    container.appendChild(wrap);
    container.appendChild(actions);
    return container;
  }

  function a4Style() {
    return `<style>
      .a4 { box-sizing:border-box; background:#fff; color:#000; width:100%; max-width:760px; margin:0 auto; padding:clamp(12px,3vw,28px) clamp(12px,4vw,32px); border:1px solid #ddd; font-family: Arial, Helvetica, sans-serif; overflow-wrap:anywhere; }
      .a4 * { box-sizing:border-box; }
      .a4-head { display:flex; align-items:center; justify-content:center; gap:12px; border-bottom:2px solid #1d3557; padding-bottom:12px; margin-bottom:14px; }
      .a4-logo { height:48px; width:auto; max-width:40%; object-fit:contain; }
      .a4-title { font-size:20px; font-weight:800; color:#000; line-height:1.15; }
      .a4-sub { color:#5a5a5a; font-size:13px; margin-top:2px; }
      .a4-meta { display:grid; grid-template-columns:1fr 1fr; gap:4px 20px; font-size:13px; margin-bottom:14px; }
      .a4-table { width:100%; table-layout:fixed; border-collapse:collapse; font-size:12px; }
      .a4-table th, .a4-table td { border-bottom:1px solid #c8c8c8; padding:5px 4px; text-align:left; vertical-align:top; overflow-wrap:anywhere; word-break:break-word; }
      .a4-table th { background:#eef2f8; color:#000; text-transform:none; letter-spacing:0; font-weight:700; font-size:12px; white-space:normal; }
      .a4-table td { color:#000; background:#fff; }
      .a4-sign { display:flex; justify-content:space-between; margin-top:44px; font-size:12px; text-align:center; gap:24px; }
      .a4-sign > div { flex:1; }
      .a4-line { display:block; border-top:1px solid #000; margin:0 auto 4px; width:90%; }
      @media (max-width:520px) {
        .a4-logo { height:38px; }
        .a4-title { font-size:16px; }
        .a4-sub { font-size:11px; }
        .a4-meta { grid-template-columns:1fr; font-size:12px; }
        .a4-table { font-size:10px; }
        .a4-table th, .a4-table td { padding:4px 2px; }
        .a4-sign { margin-top:32px; font-size:10px; gap:12px; }
      }
    </style>`;
  }

  function printA4(node) {
    const w = window.open('', '_blank', 'width=800,height=900');
    if (!w) { toast('Bloqueado pelo navegador. Permita pop-ups para imprimir.', 'warn'); return; }
    w.document.write(`<html><head><base href="${location.href}"><title>Comprovante de Devolução</title>${a4Style()}
      <style>@media print{@page{size:A4; margin:12mm;}} body{margin:0;}</style></head>
      <body>${node.outerHTML}</body></html>`);
    w.document.close(); w.focus();
    setTimeout(() => w.print(), 350);
  }

  async function exportPdf(data) {
    const jsPDFns = window.jspdf;
    if (!jsPDFns || !jsPDFns.jsPDF) { toast('jsPDF não carregou (sem internet?).', 'error'); return; }
    const logo = new Image();
    try {
      await new Promise((resolve, reject) => {
        logo.onload = resolve;
        logo.onerror = reject;
        logo.src = 'assets/logo-devolucao.png';
      });
    } catch (error) {
      toast('Não foi possível carregar a marca para o PDF.', 'error');
      return;
    }
    const doc = new jsPDFns.jsPDF({ unit: 'pt', format: 'a4' });
    const M = 40; let y = M;
    const logoHeight = 34;
    const logoWidth = logoHeight * logo.naturalWidth / logo.naturalHeight;
    doc.setFont('helvetica', 'bold'); doc.setFontSize(16);
    const title = 'LOG Inventário';
    const groupWidth = logoWidth + 12 + doc.getTextWidth(title);
    const groupX = (doc.internal.pageSize.getWidth() - groupWidth) / 2;
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = Math.round(256 * logo.naturalHeight / logo.naturalWidth);
    canvas.getContext('2d').drawImage(logo, 0, 0, canvas.width, canvas.height);
    doc.addImage(canvas.toDataURL('image/png'), 'PNG', groupX, y, logoWidth, logoHeight);
    doc.setTextColor(0);
    doc.text(title, groupX + logoWidth + 12, y + 13);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(90);
    doc.text('Comprovante de Devolução', groupX + logoWidth + 12, y + 28);
    doc.setTextColor(0); y += 54;
    doc.setDrawColor(29, 53, 87); doc.setLineWidth(1.3); doc.line(M, y, 555, y); y += 18;

    doc.setFontSize(10);
    const meta = [
      `Devolução: ${data.devolucaoNome || data.devolucaoId}`,
      `Data/Hora: ${fmtDateTime(data.dataHora || new Date())}`,
      `Operador: ${data.operador || '—'}`,
      `Total de pacotes: ${data.pacotes.length}`
    ];
    meta.forEach((m, i) => doc.text(m, M + (i % 2) * 270, y + Math.floor(i / 2) * 15));
    y += 15 * Math.ceil(meta.length / 2) + 12;

    const headers = ['ID Pacote', 'Data Rota', 'Motivo Sist.', 'Motivo Real', 'Transp.'];
    const colX = [M, M + 150, M + 225, M + 330, M + 440];
    const colW = [150, 75, 105, 110, 115];
    doc.setFillColor(238, 242, 248); doc.rect(M, y - 11, 515, 18, 'F');
    doc.setFont('helvetica', 'bold');
    headers.forEach((h, i) => doc.text(h, colX[i] + 3, y + 1));
    doc.setFont('helvetica', 'normal'); y += 18;

    data.pacotes.forEach(p => {
      const cells = [p.id, fmtDate(p.data_rota), p.motivo_sistematico || '—', p.motivo_real || '—', p.transportadora || '—'];
      let maxLines = 1;
      const wrapped = cells.map((c, i) => {
        const lines = doc.splitTextToSize(String(c), colW[i] - 6);
        maxLines = Math.max(maxLines, lines.length);
        return lines;
      });
      const rowH = maxLines * 11 + 4;
      if (y + rowH > doc.internal.pageSize.getHeight() - M) { doc.addPage(); y = M; }
      wrapped.forEach((lines, i) => doc.text(lines, colX[i] + 3, y));
      doc.setDrawColor(200); doc.line(M, y + rowH - 10, 555, y + rowH - 10);
      y += rowH;
    });

    if (y + 54 > doc.internal.pageSize.getHeight() - M) { doc.addPage(); y = M; }
    y += 40;
    doc.text('_____________________________', M, y);
    doc.text('_____________________________', M + 280, y);
    doc.text('Responsável LOG', M + 40, y + 14);
    doc.text('Recebedor Centro Logístico', M + 300, y + 14);

    doc.save(`comprovante_devolucao_${data.devolucaoId}.pdf`);
    toast('PDF gerado.', 'ok');
  }

  window.Receipts = { comprovanteInsucesso, comprovanteDevolucao, agruparComprovantes, abrirComprovante, instante };
})();
