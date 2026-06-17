const STORAGE_KEY = "comidas-compartidas-v2";

const defaults = {
  people: [
    { id: crypto.randomUUID(), name: "Miguel", group: "Nuestra pareja", locked: true },
    { id: crypto.randomUUID(), name: "Silvia", group: "Nuestra pareja", locked: true },
    { id: crypto.randomUUID(), name: "Miguel amigo", group: "Otra pareja", locked: true },
    { id: crypto.randomUUID(), name: "Sonia", group: "Otra pareja", locked: true }
  ],
  expenses: [],
  compensations: []
};

let state = loadState();
let editingExpenseId = null;

const els = {
  amount: document.querySelector("#amountInput"),
  payer: document.querySelector("#payerSelect"),
  type: document.querySelector("#typeSelect"),
  title: document.querySelector("#titleInput"),
  date: document.querySelector("#dateInput"),
  participants: document.querySelector("#participantsList"),
  form: document.querySelector("#expenseForm"),
  formTitle: document.querySelector("#formTitle"),
  submitExpense: document.querySelector("#submitExpenseBtn"),
  allPeople: document.querySelector("#allPeopleBtn"),
  resetForm: document.querySelector("#resetFormBtn"),
  totalSpent: document.querySelector("#totalSpent"),
  nextPayer: document.querySelector("#nextPayer"),
  settlements: document.querySelector("#settlementsList"),
  groupBalances: document.querySelector("#groupBalances"),
  personBalances: document.querySelector("#personBalances"),
  history: document.querySelector("#historyList"),
  people: document.querySelector("#peopleList"),
  personForm: document.querySelector("#personForm"),
  personName: document.querySelector("#personNameInput"),
  personGroup: document.querySelector("#personGroupInput"),
  compensationForm: document.querySelector("#compensationForm"),
  compFrom: document.querySelector("#compFromSelect"),
  compTo: document.querySelector("#compToSelect"),
  compAmount: document.querySelector("#compAmountInput"),
  compDate: document.querySelector("#compDateInput"),
  compNote: document.querySelector("#compNoteInput"),
  exportBtn: document.querySelector("#exportBtn"),
  copyHistory: document.querySelector("#copyHistoryBtn"),
  clearData: document.querySelector("#clearDataBtn"),
  toast: document.querySelector("#toast")
};

els.date.value = new Date().toISOString().slice(0, 10);
els.compDate.value = new Date().toISOString().slice(0, 10);

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : structuredClone(defaults);
    return {
      ...structuredClone(defaults),
      ...parsed,
      people: parsed.people || structuredClone(defaults.people),
      expenses: parsed.expenses || [],
      compensations: parsed.compensations || []
    };
  } catch {
    return structuredClone(defaults);
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function euro(value) {
  return new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR" }).format(value);
}

function parseAmount(value) {
  const normalized = value.trim().replace(/\./g, "").replace(",", ".");
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : NaN;
}

function personName(id) {
  return state.people.find(person => person.id === id)?.name || "Persona borrada";
}

function calculateBalances() {
  const balances = Object.fromEntries(state.people.map(person => [person.id, 0]));

  for (const expense of state.expenses) {
    const participants = expense.participants.filter(id => balances[id] !== undefined);
    if (!participants.length || balances[expense.payerId] === undefined) continue;

    const share = expense.amount / participants.length;
    for (const id of participants) balances[id] -= share;
    balances[expense.payerId] += expense.amount;
  }

  for (const compensation of state.compensations) {
    if (balances[compensation.fromId] === undefined || balances[compensation.toId] === undefined) continue;
    balances[compensation.fromId] += compensation.amount;
    balances[compensation.toId] -= compensation.amount;
  }

  for (const id of Object.keys(balances)) {
    balances[id] = Math.round(balances[id] * 100) / 100;
  }

  return balances;
}

function calculatePersonStats() {
  const stats = Object.fromEntries(state.people.map(person => [person.id, {
    coveredOthers: 0,
    received: 0,
    ownShare: 0,
    paid: 0
  }]));

  for (const expense of state.expenses) {
    const participants = expense.participants.filter(id => stats[id] !== undefined);
    if (!participants.length || stats[expense.payerId] === undefined) continue;

    const share = expense.amount / participants.length;
    const payerParticipated = participants.includes(expense.payerId);
    stats[expense.payerId].paid += expense.amount;
    stats[expense.payerId].coveredOthers += expense.amount - (payerParticipated ? share : 0);

    for (const id of participants) {
      stats[id].ownShare += share;
      if (id !== expense.payerId) stats[id].received += share;
    }
  }

  for (const stat of Object.values(stats)) {
    stat.coveredOthers = Math.round(stat.coveredOthers * 100) / 100;
    stat.received = Math.round(stat.received * 100) / 100;
    stat.ownShare = Math.round(stat.ownShare * 100) / 100;
    stat.paid = Math.round(stat.paid * 100) / 100;
  }

  return stats;
}

function calculateSettlements(balances) {
  const creditors = Object.entries(balances)
    .filter(([, amount]) => amount > 0.009)
    .map(([id, amount]) => ({ id, amount }))
    .sort((a, b) => b.amount - a.amount);
  const debtors = Object.entries(balances)
    .filter(([, amount]) => amount < -0.009)
    .map(([id, amount]) => ({ id, amount: -amount }))
    .sort((a, b) => b.amount - a.amount);

  const settlements = [];
  let debtorIndex = 0;
  let creditorIndex = 0;

  while (debtors[debtorIndex] && creditors[creditorIndex]) {
    const amount = Math.min(debtors[debtorIndex].amount, creditors[creditorIndex].amount);
    settlements.push({
      from: debtors[debtorIndex].id,
      to: creditors[creditorIndex].id,
      amount: Math.round(amount * 100) / 100
    });

    debtors[debtorIndex].amount -= amount;
    creditors[creditorIndex].amount -= amount;
    if (debtors[debtorIndex].amount < 0.01) debtorIndex += 1;
    if (creditors[creditorIndex].amount < 0.01) creditorIndex += 1;
  }

  return settlements;
}

function renderPeopleControls() {
  const currentPayer = els.payer.value;
  const currentCompFrom = els.compFrom.value;
  const currentCompTo = els.compTo.value;
  const options = state.people
    .map(person => `<option value="${person.id}">${escapeHtml(person.name)}</option>`)
    .join("");

  els.payer.innerHTML = state.people
    .map(person => `<option value="${person.id}">${escapeHtml(person.name)}</option>`)
    .join("");
  if (state.people.some(person => person.id === currentPayer)) els.payer.value = currentPayer;

  els.compFrom.innerHTML = options;
  els.compTo.innerHTML = options;
  if (state.people.some(person => person.id === currentCompFrom)) els.compFrom.value = currentCompFrom;
  if (state.people.some(person => person.id === currentCompTo)) els.compTo.value = currentCompTo;
  if (els.compFrom.value === els.compTo.value && state.people.length > 1) {
    els.compTo.value = state.people.find(person => person.id !== els.compFrom.value).id;
  }

  const selected = new Set(
    [...els.participants.querySelectorAll("input:checked")].map(input => input.value)
  );
  if (!selected.size) selected.add(els.payer.value);

  els.participants.innerHTML = state.people.map(person => `
    <label class="chip">
      <input type="checkbox" value="${person.id}" ${selected.has(person.id) ? "checked" : ""}>
      <span>${escapeHtml(person.name)}</span>
    </label>
  `).join("");
  ensurePayerIsParticipant();
}

function renderBalances() {
  const balances = calculateBalances();
  const stats = calculatePersonStats();
  const settlements = calculateSettlements(balances);
  const total = state.expenses.reduce((sum, expense) => sum + expense.amount, 0);
  els.totalSpent.textContent = euro(total);

  const next = Object.entries(balances).sort((a, b) => a[1] - b[1])[0];
  els.nextPayer.textContent = next && next[1] < -0.01 ? personName(next[0]) : "Todo cuadrado";

  els.settlements.innerHTML = settlements.length
    ? settlements.map(item => `
      <div class="settlement">
        <div>
          <strong>${escapeHtml(personName(item.from))}</strong>
          <span>compensa a ${escapeHtml(personName(item.to))}</span>
        </div>
        <strong>${euro(item.amount)}</strong>
      </div>
    `).join("")
    : `<div class="empty">No hay deudas pendientes.</div>`;

  const groups = {};
  for (const person of state.people) {
    groups[person.group] = (groups[person.group] || 0) + (balances[person.id] || 0);
  }
  els.groupBalances.innerHTML = Object.entries(groups).map(([group, amount]) => {
    const className = amount >= -0.009 ? "amount-good" : "amount-bad";
    return `
      <div class="group-row">
        <div>
          <strong>${escapeHtml(group)}</strong>
          <div class="history-meta">Resumen del grupo</div>
        </div>
        <strong class="${className}">${euro(Math.round(amount * 100) / 100)}</strong>
      </div>
    `;
  }).join("");

  els.personBalances.innerHTML = state.people.map(person => {
    const amount = balances[person.id] || 0;
    const stat = stats[person.id] || { coveredOthers: 0, received: 0 };
    const className = amount >= -0.009 ? "amount-good" : "amount-bad";
    const label = amount > 0.009 ? "Debe cobrar" : amount < -0.009 ? "Debe compensar" : "Equilibrado";
    return `
      <div class="balance-row">
        <div>
          <strong>${escapeHtml(person.name)}</strong>
          <div class="history-meta">${escapeHtml(person.group)} · ${label}</div>
          <div class="history-meta">Pagó por otros ${euro(stat.coveredOthers)} · Recibió ${euro(stat.received)}</div>
        </div>
        <strong class="${className}">${euro(amount)}</strong>
      </div>
    `;
  }).join("");
}

function renderHistory() {
  const movements = [
    ...state.expenses.map(expense => ({ ...expense, movementType: "expense" })),
    ...state.compensations.map(compensation => ({ ...compensation, movementType: "compensation" }))
  ];
  const sorted = movements.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  els.history.innerHTML = sorted.length
    ? sorted.map(movement => movement.movementType === "expense" ? `
      <article class="history-item">
        <div>
          <strong>${escapeHtml(movement.title || movement.type)}</strong>
          <div class="history-meta">
            ${formatDate(movement.date)} · Pagó ${escapeHtml(personName(movement.payerId))} · ${movement.participants.length} personas
          </div>
          <div class="history-meta">Comparten: ${movement.participants.map(id => escapeHtml(personName(id))).join(", ")}</div>
        </div>
        <div class="row-actions">
          <strong>${euro(movement.amount)}</strong>
          <button class="small-icon-button edit" type="button" data-edit-expense="${movement.id}" aria-label="Modificar gasto">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
          </button>
          <button class="small-icon-button" type="button" data-delete-expense="${movement.id}" aria-label="Borrar gasto">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 15h10l1-15"/></svg>
          </button>
        </div>
      </article>
    ` : `
      <article class="history-item">
        <div>
          <strong>Compensación</strong>
          <div class="history-meta">
            ${formatDate(movement.date)} · ${escapeHtml(personName(movement.fromId))} compensó a ${escapeHtml(personName(movement.toId))}
          </div>
          <div class="history-meta">${escapeHtml(movement.note || "Sin nota")}</div>
        </div>
        <div class="row-actions">
          <strong>${euro(movement.amount)}</strong>
          <button class="small-icon-button" type="button" data-delete-compensation="${movement.id}" aria-label="Borrar compensación">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 15h10l1-15"/></svg>
          </button>
        </div>
      </article>
    `).join("")
    : `<div class="empty">Todavía no hay gastos.</div>`;
}

function renderPeopleList() {
  els.people.innerHTML = state.people.map(person => `
    <div class="person-row">
      <div>
        <strong>${escapeHtml(person.name)}</strong>
        <div class="history-meta">${escapeHtml(person.group)}</div>
      </div>
      <div class="row-actions">
        ${person.locked ? "" : `
          <button class="small-icon-button" type="button" data-delete-person="${person.id}" aria-label="Borrar persona">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M6 6l1 15h10l1-15"/></svg>
          </button>
        `}
      </div>
    </div>
  `).join("");
}

function renderAll() {
  renderPeopleControls();
  renderBalances();
  renderHistory();
  renderPeopleList();
}

function resetExpenseForm() {
  editingExpenseId = null;
  els.formTitle.textContent = "Nuevo gasto";
  els.submitExpense.querySelector("span").textContent = "Guardar gasto";
  els.amount.value = "";
  els.title.value = "";
  els.type.value = "Comida";
  els.date.value = new Date().toISOString().slice(0, 10);
  els.participants.querySelectorAll("input").forEach(input => {
    input.checked = input.value === els.payer.value;
  });
  els.amount.focus();
}

function resetCompensationForm() {
  els.compAmount.value = "";
  els.compNote.value = "";
  els.compDate.value = new Date().toISOString().slice(0, 10);
}

function fillExpenseForm(expense) {
  editingExpenseId = expense.id;
  els.formTitle.textContent = "Modificar gasto";
  els.submitExpense.querySelector("span").textContent = "Guardar cambios";
  els.amount.value = String(expense.amount).replace(".", ",");
  els.payer.value = expense.payerId;
  els.type.value = expense.type;
  els.title.value = expense.title || "";
  els.date.value = expense.date;
  els.participants.querySelectorAll("input").forEach(input => {
    input.checked = expense.participants.includes(input.value);
  });
  ensurePayerIsParticipant();
  els.form.scrollIntoView({ behavior: "smooth", block: "start" });
  els.amount.focus();
}

function ensurePayerIsParticipant() {
  const payerInput = [...els.participants.querySelectorAll("input")]
    .find(input => input.value === els.payer.value);
  if (payerInput) payerInput.checked = true;
}

function buildExportText() {
  const balances = calculateBalances();
  const stats = calculatePersonStats();
  const settlements = calculateSettlements(balances);
  const lines = [
    "Comidas compartidas",
    `Total registrado: ${euro(state.expenses.reduce((sum, expense) => sum + expense.amount, 0))}`,
    "",
    "Deudas:"
  ];

  if (settlements.length) {
    for (const item of settlements) {
      lines.push(`${personName(item.from)} compensa a ${personName(item.to)}: ${euro(item.amount)}`);
    }
  } else {
    lines.push("No hay deudas pendientes.");
  }

  lines.push("", "Saldos por persona:");
  for (const person of state.people) {
    const amount = balances[person.id] || 0;
    const stat = stats[person.id] || { coveredOthers: 0, received: 0 };
    lines.push(`${person.name}: ${euro(amount)} · pagó por otros ${euro(stat.coveredOthers)} · recibió ${euro(stat.received)}`);
  }

  lines.push("", "Historial:");
  const movements = [
    ...state.expenses.map(expense => ({ ...expense, movementType: "expense" })),
    ...state.compensations.map(compensation => ({ ...compensation, movementType: "compensation" }))
  ].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  if (movements.length) {
    for (const movement of movements) {
      if (movement.movementType === "expense") {
        lines.push(`${formatDate(movement.date)} · ${movement.title || movement.type} · ${euro(movement.amount)} · pagó ${personName(movement.payerId)} · comparten ${movement.participants.map(personName).join(", ")}`);
      } else {
        lines.push(`${formatDate(movement.date)} · Compensación · ${personName(movement.fromId)} compensó a ${personName(movement.toId)} · ${euro(movement.amount)}`);
      }
    }
  } else {
    lines.push("Sin gastos registrados.");
  }

  return lines.join("\n");
}

async function shareExport() {
  const text = buildExportText();
  if (navigator.share) {
    await navigator.share({ title: "Comidas compartidas", text });
    return;
  }

  await navigator.clipboard.writeText(text);
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank");
}

function formatDate(value) {
  return new Date(`${value}T12:00:00`).toLocaleDateString("es-ES", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit"
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"
  })[char]);
}

function showToast(message) {
  els.toast.textContent = message;
  els.toast.classList.add("is-visible");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => els.toast.classList.remove("is-visible"), 2200);
}

els.form.addEventListener("submit", event => {
  event.preventDefault();
  const amount = parseAmount(els.amount.value);
  const participants = [...els.participants.querySelectorAll("input:checked")].map(input => input.value);

  if (!amount || amount <= 0) {
    showToast("Revisa el importe.");
    return;
  }
  if (!participants.length) {
    showToast("Elige al menos una persona.");
    return;
  }

  const expenseData = {
    id: editingExpenseId || crypto.randomUUID(),
    amount,
    payerId: els.payer.value,
    type: els.type.value,
    title: els.title.value.trim(),
    date: els.date.value,
    participants,
    createdAt: state.expenses.find(expense => expense.id === editingExpenseId)?.createdAt || new Date().toISOString(),
    updatedAt: editingExpenseId ? new Date().toISOString() : undefined
  };

  const wasEditing = Boolean(editingExpenseId);

  if (wasEditing) {
    state.expenses = state.expenses.map(expense => expense.id === editingExpenseId ? expenseData : expense);
  } else {
    state.expenses.push(expenseData);
  }

  saveState();
  renderBalances();
  renderHistory();
  resetExpenseForm();
  showToast(wasEditing ? "Gasto actualizado." : "Gasto guardado.");
});

els.compensationForm.addEventListener("submit", event => {
  event.preventDefault();
  const amount = parseAmount(els.compAmount.value);

  if (!amount || amount <= 0) {
    showToast("Revisa el importe.");
    return;
  }
  if (els.compFrom.value === els.compTo.value) {
    showToast("Elige dos personas distintas.");
    return;
  }

  state.compensations.push({
    id: crypto.randomUUID(),
    fromId: els.compFrom.value,
    toId: els.compTo.value,
    amount,
    date: els.compDate.value,
    note: els.compNote.value.trim(),
    createdAt: new Date().toISOString()
  });

  saveState();
  renderBalances();
  renderHistory();
  resetCompensationForm();
  showToast("Compensación guardada.");
});

els.allPeople.addEventListener("click", () => {
  els.participants.querySelectorAll("input").forEach(input => input.checked = true);
});

els.resetForm.addEventListener("click", resetExpenseForm);

els.payer.addEventListener("change", ensurePayerIsParticipant);
els.compFrom.addEventListener("change", () => {
  if (els.compFrom.value === els.compTo.value && state.people.length > 1) {
    els.compTo.value = state.people.find(person => person.id !== els.compFrom.value).id;
  }
});

els.personForm.addEventListener("submit", event => {
  event.preventDefault();
  const name = els.personName.value.trim();
  if (!name) {
    showToast("Escribe un nombre.");
    return;
  }

  state.people.push({
    id: crypto.randomUUID(),
    name,
    group: els.personGroup.value,
    locked: false
  });
  saveState();
  els.personName.value = "";
  renderAll();
  showToast("Persona añadida.");
});

document.addEventListener("click", event => {
  const tab = event.target.closest(".tab");
  if (tab) {
    document.querySelectorAll(".tab").forEach(item => item.classList.toggle("is-active", item === tab));
    document.querySelectorAll(".panel").forEach(panel => panel.classList.remove("is-active"));
    document.querySelector(`#${tab.dataset.view}View`).classList.add("is-active");
  }

  const expenseButton = event.target.closest("[data-delete-expense]");
  if (expenseButton) {
    if (editingExpenseId === expenseButton.dataset.deleteExpense) resetExpenseForm();
    state.expenses = state.expenses.filter(expense => expense.id !== expenseButton.dataset.deleteExpense);
    saveState();
    renderBalances();
    renderHistory();
    showToast("Gasto borrado.");
  }

  const compensationButton = event.target.closest("[data-delete-compensation]");
  if (compensationButton) {
    state.compensations = state.compensations.filter(compensation => compensation.id !== compensationButton.dataset.deleteCompensation);
    saveState();
    renderBalances();
    renderHistory();
    showToast("Compensación borrada.");
  }

  const editButton = event.target.closest("[data-edit-expense]");
  if (editButton) {
    const expense = state.expenses.find(item => item.id === editButton.dataset.editExpense);
    if (!expense) return;
    fillExpenseForm(expense);
    showToast("Editando gasto.");
  }

  const personButton = event.target.closest("[data-delete-person]");
  if (personButton) {
    const id = personButton.dataset.deletePerson;
    const inUse = state.expenses.some(expense => expense.payerId === id || expense.participants.includes(id))
      || state.compensations.some(compensation => compensation.fromId === id || compensation.toId === id);
    if (inUse) {
      showToast("No se puede borrar: aparece en el historial.");
      return;
    }
    state.people = state.people.filter(person => person.id !== id);
    saveState();
    renderAll();
    showToast("Persona borrada.");
  }
});

els.exportBtn.addEventListener("click", () => {
  shareExport().catch(() => showToast("No se pudo compartir."));
});

els.copyHistory.addEventListener("click", async () => {
  await navigator.clipboard.writeText(buildExportText());
  showToast("Resumen copiado.");
});

els.clearData.addEventListener("click", () => {
  const ok = confirm("¿Borrar todos los gastos y compensaciones? Las personas se mantienen.");
  if (!ok) return;
  state.expenses = [];
  state.compensations = [];
  saveState();
  renderBalances();
  renderHistory();
  showToast("Historial borrado.");
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

renderAll();
