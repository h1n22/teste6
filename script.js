/* Sistema de Estacionamento — Versão completa (corrigido) */

(() => {
  const LS_VEHICLES = 'parking_v2_vehicles';
  const LS_HISTORY = 'parking_v2_history';
  const LS_THEME = 'parking_v2_theme';

  // Estado
  let vehicles = []; // {id, vehicleName, plate, spot, hourlyRate, entryISO, billingMode}
  let history = [];  // {id, vehicleName, plate, spot, hourlyRate, entryISO, exitISO, hours, price, billingMode}

  // DOM (vamos buscar após DOMContentLoaded)
  let vehicleForm, vehicleTableBody, historyTableBody, emptyVehicles, emptyHistory,
      searchInput, exportHistoryBtn, clearHistoryBtn, modal, modalBody, modalConfirm,
      modalCancel, toastContainer, themeToggle;

  let pendingExitId = null;
  let tickInterval = null;

  // Utils
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  function saveAll() {
    localStorage.setItem(LS_VEHICLES, JSON.stringify(vehicles));
    localStorage.setItem(LS_HISTORY, JSON.stringify(history));
  }

  function loadAll() {
    vehicles = JSON.parse(localStorage.getItem(LS_VEHICLES) || '[]');
    history = JSON.parse(localStorage.getItem(LS_HISTORY) || '[]');
  }

  function showToast(msg, type = 'success', ms = 3000) {
    if (!toastContainer) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    toastContainer.appendChild(el);
    setTimeout(() => {
      el.style.transform = 'translateY(8px)';
      el.style.opacity = '0';
      setTimeout(()=> el.remove(), 300);
    }, ms);
  }

  function formatDate(iso) {
    return new Date(iso).toLocaleString();
  }

  function msToHours(ms) {
    return ms / (1000 * 60 * 60);
  }

  function formatDuration(ms) {
    const totalSeconds = Math.floor(ms / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return `${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}:${String(seconds).padStart(2,'0')}`;
  }

  function calcPriceFromModes(hoursDecimal, rate, mode) {
    if (mode === 'hour_round_up') {
      // se ficou menos que 1 segundo, cobramos 1 hora (edge)
      const hoursRounded = Math.ceil(hoursDecimal === 0 ? 1/3600 : hoursDecimal);
      return { hoursCharge: hoursRounded, price: Math.round(hoursRounded * rate * 100) / 100 };
    } else { // per_minute
      const price = Math.round(hoursDecimal * rate * 100) / 100;
      return { hoursCharge: hoursDecimal, price };
    }
  }

  function cleanPlate(p) {
    return String(p || '').replace(/[\s-]/g, '').toUpperCase();
  }

  function plateDuplicate(plate) {
    const p = cleanPlate(plate);
    return vehicles.some(v => cleanPlate(v.plate) === p);
  }

  // Rendering
  function renderVehicles(filter = '') {
    if (!vehicleTableBody) return;
    vehicleTableBody.innerHTML = '';
    const q = String(filter || '').trim().toLowerCase();
    const list = vehicles.filter(v => {
      if (!q) return true;
      return (v.vehicleName || '').toLowerCase().includes(q) ||
             (v.plate || '').toLowerCase().includes(q) ||
             ((v.spot || '').toLowerCase().includes(q));
    });

    if (emptyVehicles) emptyVehicles.style.display = list.length === 0 ? 'block' : 'none';

    list.forEach(v => {
      const tr = document.createElement('tr');

      const tdName = document.createElement('td'); tdName.textContent = v.vehicleName;
      const tdPlate = document.createElement('td'); tdPlate.textContent = v.plate;
      const tdSpot = document.createElement('td'); tdSpot.textContent = v.spot || '-';
      const tdEntry = document.createElement('td'); tdEntry.textContent = formatDate(v.entryISO);
      const tdTime = document.createElement('td'); tdTime.dataset.id = v.id; tdTime.textContent = computeTimeLabel(v);
      const tdActions = document.createElement('td');

      const btnExit = document.createElement('button');
      btnExit.className = 'btn primary';
      btnExit.textContent = 'Registrar Saída';
      btnExit.addEventListener('click', () => openExitModal(v.id));

      tdActions.appendChild(btnExit);

      tr.appendChild(tdName);
      tr.appendChild(tdPlate);
      tr.appendChild(tdSpot);
      tr.appendChild(tdEntry);
      tr.appendChild(tdTime);
      tr.appendChild(tdActions);

      vehicleTableBody.appendChild(tr);
    });
  }

  function renderHistory() {
    if (!historyTableBody) return;
    historyTableBody.innerHTML = '';
    if (emptyHistory) emptyHistory.style.display = history.length === 0 ? 'block' : 'none';

    history.slice().reverse().forEach(rec => {
      const tr = document.createElement('tr');

      const tdName = document.createElement('td'); tdName.textContent = rec.vehicleName;
      const tdPlate = document.createElement('td'); tdPlate.textContent = rec.plate;
      const tdSpot = document.createElement('td'); tdSpot.textContent = rec.spot || '-';
      const tdHours = document.createElement('td'); tdHours.textContent = rec.hours.toFixed(2);
      const tdPrice = document.createElement('td'); tdPrice.textContent = `R$ ${rec.price.toFixed(2)}`;
      const tdEntry = document.createElement('td'); tdEntry.textContent = formatDate(rec.entryISO);
      const tdExit = document.createElement('td'); tdExit.textContent = formatDate(rec.exitISO);

      tr.appendChild(tdName);
      tr.appendChild(tdPlate);
      tr.appendChild(tdSpot);
      tr.appendChild(tdHours);
      tr.appendChild(tdPrice);
      tr.appendChild(tdEntry);
      tr.appendChild(tdExit);

      historyTableBody.appendChild(tr);
    });
  }

  function tick() {
    const now = Date.now();
    document.querySelectorAll('#vehicleTable tbody td[data-id]').forEach(td => {
      const id = td.dataset.id;
      const v = vehicles.find(x=>x.id===id);
      if (!v) return;
      td.textContent = computeTimeLabel(v, now);
    });
  }

  function computeTimeLabel(v, now = Date.now()) {
    const entry = new Date(v.entryISO).getTime();
    const diff = now - entry;
    return `${formatDuration(diff)} (${msToHours(diff).toFixed(2)} h)`;
  }

  // EVENTS (attach after DOM ready)
  function attachEvents() {
    if (!vehicleForm) return;

    vehicleForm.addEventListener('submit', e => {
      e.preventDefault();
      const name = vehicleForm.vehicleName.value.trim();
      const plate = (vehicleForm.plate.value || '').trim().toUpperCase();
      const spot = (vehicleForm.spot.value || '').trim();
      const hourlyRate = Number(vehicleForm.hourlyRate.value);
      const billingModeEl = vehicleForm.querySelector('input[name="billingMode"]:checked');
      const billingMode = billingModeEl ? billingModeEl.value : 'per_minute';

      if (!name || !plate || !hourlyRate || Number.isNaN(hourlyRate)) {
        showToast('Preencha todos os campos obrigatórios corretamente.', 'warn');
        return;
      }
      if (plateDuplicate(plate)) {
        showToast('Já existe um veículo com essa placa estacionado.', 'error');
        return;
      }

      const v = {
        id: uid(),
        vehicleName: name,
        plate,
        spot,
        hourlyRate: Math.max(0, hourlyRate),
        entryISO: new Date().toISOString(),
        billingMode
      };
      vehicles.push(v);
      saveAll();
      renderVehicles(searchInput ? searchInput.value : '');
      vehicleForm.reset();
      showToast('Veículo registrado com sucesso.', 'success');
    });

    if (searchInput) {
      searchInput.addEventListener('input', ()=> renderVehicles(searchInput.value));
    }

    if (exportHistoryBtn) {
      exportHistoryBtn.addEventListener('click', ()=> {
        if (history.length === 0) {
          showToast('Histórico vazio — nada para exportar.', 'warn'); return;
        }
        const header = ['Veículo','Placa','Vaga','Horas','Valor (R$)','Entrada','Saída'];
        const rows = history.map(h => [
          `"${h.vehicleName.replace(/"/g,'""')}"`,
          `"${h.plate}"`,
          `"${(h.spot||'').replace(/"/g,'""')}"`,
          h.hours.toFixed(2),
          h.price.toFixed(2),
          `"${formatDate(h.entryISO)}"`,
          `"${formatDate(h.exitISO)}"`
        ]);
        const csv = [header.join(','), ...rows.map(r=>r.join(','))].join('\n');
        const blob = new Blob([csv], {type:'text/csv;charset=utf-8;'});
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a'); a.href = url;
        a.download = `historico_estacionamento_${new Date().toISOString().slice(0,10)}.csv`;
        document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
        showToast('Histórico exportado (CSV).', 'info');
      });
    }

    if (clearHistoryBtn) {
      clearHistoryBtn.addEventListener('click', ()=> {
        openConfirm({
          title: 'Limpar Histórico',
          message: 'Tem certeza que quer apagar todo o histórico? Esta ação NÃO pode ser desfeita.',
          onConfirm() {
            history = []; saveAll(); renderHistory();
            showToast('Histórico limpo.', 'success');
          }
        });
      });
    }

    if (modalConfirm) {
      modalConfirm.addEventListener('click', ()=> {
        if (!pendingExitId) return closeModal();

        // Abrimos a janela IMEDIATAMENTE no clique para evitar bloqueio de popup
        const receiptWindow = window.open('', '_blank', 'noopener,noreferrer');

        const idx = vehicles.findIndex(v => v.id === pendingExitId);
        if (idx === -1) { 
          // se falhar em localizar o veículo, fecha modal e fecha janela criada (se houver)
          if (receiptWindow && !receiptWindow.closed) receiptWindow.close();
          closeModal(); 
          return; 
        }

        const v = vehicles[idx];
        const exitISO = new Date().toISOString();
        const diffMs = new Date(exitISO).getTime() - new Date(v.entryISO).getTime();
        const hoursDecimal = msToHours(diffMs);
        const calc = calcPriceFromModes(hoursDecimal, v.hourlyRate, v.billingMode);

        const rec = {
          id: uid(),
          vehicleName: v.vehicleName,
          plate: v.plate,
          spot: v.spot,
          hourlyRate: v.hourlyRate,
          entryISO: v.entryISO,
          exitISO,
          hours: (calc.hoursCharge === undefined ? hoursDecimal : calc.hoursCharge),
          price: calc.price,
          billingMode: v.billingMode
        };

        history.push(rec);
        vehicles.splice(idx,1);
        saveAll();
        renderVehicles(searchInput ? searchInput.value : '');
        renderHistory();

        // Gerar comprovante na janela já aberta (se disponível), ou em nova aba se não foi possível
        openReceiptWindow(rec, receiptWindow);
        showToast('Saída registrada e comprovante aberto.', 'success', 3500);
        closeModal();
      });
    }

    if (modalCancel) {
      modalCancel.addEventListener('click', closeModal);
    }

    if (themeToggle) {
      themeToggle.addEventListener('change', ()=>{
        const set = themeToggle.checked ? 'dark' : 'light';
        localStorage.setItem(LS_THEME, set);
        applyTheme();
      });
    }
  } // end attachEvents

  // Modal helpers
  function openExitModal(id) {
    const v = vehicles.find(x=>x.id===id);
    if (!v) return;
    pendingExitId = id;
    const now = Date.now();
    const entry = new Date(v.entryISO).getTime();
    const diffMs = now - entry;
    const hoursDecimal = msToHours(diffMs);
    const calc = calcPriceFromModes(hoursDecimal, v.hourlyRate, v.billingMode);

    if (modal && modalBody) {
      modal.setAttribute('aria-hidden', 'false');
      modalBody.innerHTML = `
        <p><strong>Veículo:</strong> ${v.vehicleName}</p>
        <p><strong>Placa:</strong> ${v.plate}</p>
        <p><strong>Vaga:</strong> ${v.spot||'-'}</p>
        <p><strong>Entrada:</strong> ${formatDate(v.entryISO)}</p>
        <p><strong>Tempo decorrido:</strong> ${formatDuration(diffMs)} (${hoursDecimal.toFixed(4)} h)</p>
        <p><strong>Modo cobrança:</strong> ${v.billingMode === 'hour_round_up' ? 'Hora cheia (arredonda p/ cima)' : 'Por minuto'}</p>
        <p style="margin-top:8px;font-size:1.05rem"><strong>Total a pagar:</strong> R$ ${calc.price.toFixed(2)}</p>
        <small class="hint">Ao confirmar, será registrado no histórico e você poderá gerar o comprovante (imprimir/PDF).</small>
      `;
    }
  }

  function closeModal() {
    pendingExitId = null;
    if (modal) modal.setAttribute('aria-hidden','true');
    if (modalBody) modalBody.innerHTML = '';
  }

  function openConfirm({title='Confirmar', message='', onConfirm=()=>{}}) {
    if (!modal || !modalBody || !modalConfirm || !modalCancel) {
      // fallback to native confirm
      if (confirm(message)) onConfirm();
      return;
    }
    modal.setAttribute('aria-hidden','false');
    modalBody.innerHTML = `<p><strong>${title}</strong></p><p>${message}</p>`;
    function handlerConfirm() { try{ onConfirm(); }catch(e){console.error(e);} cleanup(); }
    function handlerCancel() { cleanup(); }
    function cleanup() {
      modalConfirm.removeEventListener('click', handlerConfirm);
      modalCancel.removeEventListener('click', handlerCancel);
      closeModal();
    }
    modalConfirm.addEventListener('click', handlerConfirm);
    modalCancel.addEventListener('click', handlerCancel);
  }

  // Comprovante print — agora aceita referência de janela já aberta (winRef)
  function openReceiptWindow(record, winRef = null) {
    const html = `
      <!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Comprovante - ${record.plate}</title>
          <style>
            body{font-family:Arial,Helvetica,sans-serif;padding:24px;color:#111}
            h1{font-size:20px;margin-bottom:6px}
            .meta{margin:10px 0}
            table{width:100%;border-collapse:collapse;margin-top:12px}
            td,th{padding:8px;border:1px solid #ddd}
            .total{font-weight:700;font-size:18px}
            .right{text-align:right}
            @media print{button#printBtn{display:none}}
            .small{font-size:12px;color:#666;margin-top:10px}
          </style>
        </head>
        <body>
          <h1>Comprovante de Saída</h1>
          <div class="meta"><strong>Veículo:</strong> ${record.vehicleName}</div>
          <div class="meta"><strong>Placa:</strong> ${record.plate} &nbsp;&nbsp; <strong>Vaga:</strong> ${record.spot||'-'}</div>
          <table>
            <tr><th>Entrada</th><th>Saída</th><th>Tempo (h)</th><th>Valor (R$)</th></tr>
            <tr>
              <td>${formatDate(record.entryISO)}</td>
              <td>${formatDate(record.exitISO)}</td>
              <td class="right">${record.hours.toFixed(2)}</td>
              <td class="right">R$ ${record.price.toFixed(2)}</td>
            </tr>
          </table>
          <p class="small">Modo de cobrança: ${record.billingMode === 'hour_round_up' ? 'Hora cheia (arredonda p/ cima)' : 'Por minuto'}</p>
          <div style="margin-top:18px;">
            <button id="printBtn" onclick="window.print()">Imprimir / Salvar como PDF</button>
          </div>
        </body>
      </html>
    `;

    let w = winRef;
    try {
      if (!w || w.closed) {
        w = window.open('', '_blank', 'noopener,noreferrer');
      }
    } catch (err) {
      w = null;
    }

    if (!w) {
      showToast('Bloqueador de popups impediu abrir o comprovante. Permita popups e tente novamente.', 'error', 6000);
      return;
    }

    // Escreve o HTML na janela (essa chamada é segura porque a janela foi aberta diretamente no clique)
    try {
      w.document.open();
      w.document.write(html);
      w.document.close();
      // opcional: focar a janela
      try { w.focus(); } catch(e){}
    } catch(e) {
      // fallback: tenta criar blob e abrir como URL se document.write falhar
      try {
        const blob = new Blob([html], { type: "text/html" });
        const url = URL.createObjectURL(blob);
        const newW = window.open(url, '_blank', 'noopener,noreferrer');
        setTimeout(()=> URL.revokeObjectURL(url), 2000);
        if (!newW) showToast('Não foi possível abrir o comprovante. Permita popups.', 'error', 6000);
      } catch(err) {
        showToast('Erro ao gerar comprovante.', 'error', 4000);
      }
    }
  }

  // Timers
  function startTick() {
    if (tickInterval) clearInterval(tickInterval);
    tickInterval = setInterval(tick, 1000);
  }

  // Theme
  function applyTheme() {
    const t = localStorage.getItem(LS_THEME) || 'light';
    if (t === 'dark') {
      document.documentElement.style.setProperty('--card', '#0b1220');
      document.documentElement.style.setProperty('--bg', '#070812');
      document.documentElement.style.setProperty('--text', '#e6eef8');
      document.documentElement.style.setProperty('--muted', '#9aa4b2');
      if (themeToggle) themeToggle.checked = true;
    } else {
      document.documentElement.style.removeProperty('--card');
      document.documentElement.style.removeProperty('--bg');
      document.documentElement.style.removeProperty('--text');
      document.documentElement.style.removeProperty('--muted');
      if (themeToggle) themeToggle.checked = false;
    }
  }

  // bootstrap after DOM ready
  document.addEventListener('DOMContentLoaded', () => {
    // bind DOM elements
    vehicleForm = document.getElementById('vehicleForm');
    vehicleTableBody = document.querySelector('#vehicleTable tbody');
    historyTableBody = document.querySelector('#historyTable tbody');
    emptyVehicles = document.getElementById('emptyVehicles');
    emptyHistory = document.getElementById('emptyHistory');
    searchInput = document.getElementById('searchInput');
    exportHistoryBtn = document.getElementById('exportHistoryBtn');
    clearHistoryBtn = document.getElementById('clearHistoryBtn');
    modal = document.getElementById('modal');
    modalBody = document.getElementById('modalBody');
    modalConfirm = document.getElementById('modalConfirm');
    modalCancel = document.getElementById('modalCancel');
    toastContainer = document.getElementById('toastContainer');
    themeToggle = document.getElementById('themeToggle');

    loadAll();
    renderVehicles();
    renderHistory();
    attachEvents();
    startTick();
    applyTheme();
    showToast('Sistema carregado.', 'info', 1000);

    // expose for debug
    window._parkingV2 = {
      get vehicles(){return vehicles},
      get history(){return history},
      saveAll
    };
  });

})();
/* apagar daqui*/
function openReceiptWindow(record, winRef = null) {
  const html = `
    <!doctype html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>Comprovante - ${record.plate}</title>
        <style>
          body{font-family:Arial,Helvetica,sans-serif;padding:24px;color:#111}
          h1{font-size:20px;margin-bottom:6px}
          .meta{margin:10px 0}
          table{width:100%;border-collapse:collapse;margin-top:12px}
          td,th{padding:8px;border:1px solid #ddd}
          .right{text-align:right}
          @media print{button#printBtn{display:none}}
          .small{font-size:12px;color:#666;margin-top:10px}
        </style>
      </head>
      <body>
        <h1>Comprovante de Saída</h1>
        <div class="meta"><strong>Veículo:</strong> ${record.vehicleName}</div>
        <div class="meta"><strong>Placa:</strong> ${record.plate} — <strong>Vaga:</strong> ${record.spot || '-'}</div>

        <table>
          <tr><th>Entrada</th><th>Saída</th><th>Tempo (h)</th><th>Valor (R$)</th></tr>
          <tr>
            <td>${formatDate(record.entryISO)}</td>
            <td>${formatDate(record.exitISO)}</td>
            <td class="right">${record.hours.toFixed(2)}</td>
            <td class="right">R$ ${record.price.toFixed(2)}</td>
          </tr>
        </table>

        <p class="small">Modo de cobrança: ${
          record.billingMode === "hour_round_up"
            ? "Hora cheia (arredonda p/ cima)"
            : "Por minuto"
        }</p>

        <button id="printBtn" onclick="window.print()">Imprimir / Salvar PDF</button>
      </body>
    </html>
  `;

  // 🔥 ABERTURA SEM "noreferrer" (o Edge/Chrome não bloqueia)
  let w = window.open("", "_blank");

  if (!w) {
    showToast("Permita popups para abrir o comprovante.", "error", 5000);
    return;
  }

  // AGORA O document.write FUNCIONA SEM BLOQUEIO
  w.document.open();
  w.document.write(html);
  w.document.close();

  try { w.focus(); } catch {}
}
