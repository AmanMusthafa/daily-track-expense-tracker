const ICON_SRC = {
  Food: "/static/img/categories/food.png",
  Travel: "/static/img/categories/travel.png",
  Bills: "/static/img/categories/bills.png",
  Shopping: "/static/img/categories/shopping.png",
  Other: "/static/img/categories/other.png"
};
const catIcon = c => `<img src="${ICON_SRC[c] || ICON_SRC.Other}" alt="${c}">`;
const COLOR = { Food: "#f4b46b", Travel: "#2bb3d9", Bills: "#d6c21f", Shopping: "#8b6cf0", Other: "#c0563b" };
const HINT = {
  Food: "e.g. Lunch at office",
  Travel: "e.g. Uber to station",
  Bills: "e.g. Electricity bill",
  Shopping: "e.g. Running shoes",
  Other: "e.g. Gift or haircut"
};
const $ = s => document.querySelector(s);
const inr = n => "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const esc = s => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = s => new Date(s).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };

async function api(url, method = "GET", body) {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const data = r.status === 204 ? null : await r.json();
  if (!r.ok) throw data || {};
  return data;
}

const BUDGET_WARN_PERCENT = 80;
const BUDGET_LIMIT_PERCENT = 100;

const charts = {}, items = new Map(), hiddenCats = new Set();
const mobileMq = window.matchMedia("(max-width: 600px)");
let cats = [], summary = null, currentRange = "1m", currentType = "bar", editing = null, chosen = null, lastBudgetPercent = null, timer;
const fmtShort = (iso, withYear) => new Date(iso + "T00:00").toLocaleDateString("en-IN", withYear ? { day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "short" });

const TOAST_ICON = { success: "✓", warning: "⚠", error: "✕" };
function toast(message, type = "success") {
  const el = document.createElement("div");
  el.className = `toast ${type}`;
  el.innerHTML = `<span class="toast-ico" aria-hidden="true">${TOAST_ICON[type] || "✓"}</span><span>${esc(String(message))}</span>`;
  $("#toasts").appendChild(el);
  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => {
    el.classList.remove("show");
    setTimeout(() => el.remove(), 240);
  }, 3500);
}

let confirmResolver = null, confirmPrevFocus = null;
function closeConfirm(result) {
  if (!confirmResolver) return;
  const resolve = confirmResolver;
  confirmResolver = null;
  $("#confirmSheet").hidden = true;
  confirmPrevFocus?.focus?.();
  confirmPrevFocus = null;
  resolve(result);
}
function confirmDialog({ title, message, confirmText = "Confirm", danger = false }) {
  if (confirmResolver) closeConfirm(false);
  confirmPrevFocus = document.activeElement;
  $("#confirmTitle").textContent = title;
  $("#confirmMsg").textContent = message;
  $("#confirmOk").textContent = confirmText;
  $("#confirmOk").className = danger ? "btn danger" : "btn primary";
  $("#confirmSheet").hidden = false;
  $("#confirmCancel").focus();
  return new Promise(resolve => { confirmResolver = resolve; });
}

const row = (e, actions) => `<li class="tx">
  <span class="ico" style="background:${COLOR[e.category]}33">${catIcon(e.category)}</span>
  <div class="meta"><b>${esc(e.title)}</b><small>${e.category} · ${fmt(e.spent_at)}</small></div>
  <strong>−${inr(e.amount)}</strong>
  ${actions ? `<span class="acts"><button data-edit="${e.id}" aria-label="Edit">✎</button><button data-del="${e.id}" aria-label="Delete">🗑</button></span>` : ""}</li>`;

/* ---------- Overview ---------- */
function checkBudgetAlerts(s) {
  if (!s.budget) {
    // After initial load, treat unset budget as 0% so setting an already-exceeded budget alerts.
    lastBudgetPercent = 0;
    return;
  }
  const newPercent = s.month_total / s.budget * 100;
  if (lastBudgetPercent !== null) {
    if (lastBudgetPercent < BUDGET_LIMIT_PERCENT && newPercent >= BUDGET_LIMIT_PERCENT) {
      openBudgetAlert(s);
    } else if (lastBudgetPercent < BUDGET_WARN_PERCENT && newPercent >= BUDGET_WARN_PERCENT && newPercent < BUDGET_LIMIT_PERCENT) {
      toast(`You've used ${Math.round(newPercent)}% of your monthly budget`, "warning");
    }
  }
  lastBudgetPercent = newPercent;
}

async function loadOverview() {
  try {
    const [s, list] = await Promise.all([api("/api/summary?range=" + currentRange), api("/api/expenses")]);
    summary = s;
    list.forEach(e => items.set(e.id, e));
    $("#monthTotal").textContent = inr(s.month_total);
    $("#monthName").textContent = new Date().toLocaleDateString("en-IN", { month: "long", year: "numeric" });
    $("#allTotal").textContent = inr(s.total);
    const diffYear = s.period_start.slice(0, 4) !== s.period_end.slice(0, 4);
    $("#periodLabel").textContent = `Showing ${fmtShort(s.period_start, diffYear)} – ${fmtShort(s.period_end, diffYear)}`;
    $("#latest").innerHTML = list.slice(0, 3).map(e => row(e, false)).join("") || '<li class="empty">No expenses yet. Tap + to add your first one.</li>';
    renderCatCards(s.by_category);
    drawTrend(s.chart);
    drawBudget(s);
    checkBudgetAlerts(s);
  } catch {
    toast("Could not load overview data.", "error");
  }
}

function renderCatCards(list) {
  $("#catCards").innerHTML = list.map(c => {
    const label = c.category === "Other" ? "Others" : c.category;
    const isHidden = hiddenCats.has(c.category);
    const txns = c.count + " " + (c.count === 1 ? "txn" : "txns");
    return `<button class="cat-card${c.total === 0 ? " zero" : ""}${isHidden ? " off" : ""}" type="button" data-cat="${c.category}" aria-pressed="${!isHidden}">
      <span class="cat-top">
        <span class="dot" style="background:${COLOR[c.category]}"></span>
        <span class="cat-ico">${catIcon(c.category)}</span>
        <span class="cat-name">${label}</span>
      </span>
      <strong class="cat-amt">${inr(c.total)}</strong>
      <small class="muted">${txns} · ${c.percent}%</small>
    </button>`;
  }).join("");
}

function renderTrendTooltip(chartData, context) {
  const el = $("#trendTooltip");
  const tooltip = context.tooltip;
  if (!tooltip || tooltip.opacity === 0 || !tooltip.dataPoints?.length) {
    el.classList.remove("show");
    return;
  }
  const idx = tooltip.dataPoints[0].dataIndex;
  const title = chartData.tooltip_labels?.[idx] || chartData.labels[idx] || "";
  const isBar = currentType === "bar";
  const shownCats = isBar ? cats.filter(c => !hiddenCats.has(c)) : cats;
  const rows = shownCats.map(c => {
    const name = c === "Other" ? "Others" : c;
    const val = chartData.series[c]?.[idx] ?? 0;
    const muted = !isBar && hiddenCats.has(c) ? " tt-muted" : "";
    return `<div class="tt-row${muted}"><span class="tt-name"><span class="tt-dot" style="background:${COLOR[c]}"></span>${name}</span><span class="tt-val">${inr(val)}</span></div>`;
  }).join("");
  const totalVal = chartData.total?.[idx] ?? 0;
  const totalDot = isBar ? "" : '<span class="tt-dot tt-dot-total"></span>';
  el.innerHTML = `<div class="tt-title">${esc(title)}</div>${rows}<div class="tt-sep"></div><div class="tt-row tt-total"><span class="tt-name">${totalDot}Total</span><span class="tt-val">${inr(totalVal)}</span></div>`;

  const boxW = context.chart.width;
  const boxH = context.chart.height;
  const ttW = el.offsetWidth;
  const ttH = el.offsetHeight;
  let left = tooltip.caretX + 16;
  if (left + ttW > boxW - 4) left = tooltip.caretX - ttW - 16;
  left = Math.max(4, Math.min(left, boxW - ttW - 4));
  const top = Math.max(4, Math.min(tooltip.caretY - ttH / 2, boxH - ttH - 4));
  el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  el.classList.add("show");
}

function drawTrend(chart) {
  charts.trend?.destroy();
  $("#trendTooltip").classList.remove("show");

  const isBar = currentType === "bar";
  const unit = currentRange === "1m" ? "day" : currentRange === "3m" ? "week" : "month";
  $("#chartCap").textContent = isBar
    ? `Each bar is one ${unit}. Click a card to show or hide a category.`
    : "Dashed line is the total. Click a card to show or hide its line.";

  const datasets = isBar
    ? cats.map(c => ({
        label: c === "Other" ? "Others" : c,
        data: chart.series[c] || [],
        backgroundColor: COLOR[c],
        borderRadius: 2,
        maxBarThickness: 28,
        barPercentage: 0.78,
        categoryPercentage: 0.84,
        hidden: hiddenCats.has(c)
      }))
    : [
        ...cats.map(c => {
          const vals = chart.series[c] || [];
          return {
            label: c === "Other" ? "Others" : c,
            data: vals,
            borderColor: COLOR[c],
            backgroundColor: COLOR[c],
            borderWidth: 2.2,
            tension: 0,
            // Show markers only on buckets with spending above zero.
            pointRadius: vals.map(v => (v > 0 ? 3.5 : 0)),
            pointHoverRadius: 5,
            pointHoverBorderWidth: 2,
            pointHoverBorderColor: "#fff",
            hidden: hiddenCats.has(c)
          };
        }),
        {
          label: "Total",
          data: chart.total || [],
          borderColor: "#14171a",
          backgroundColor: "#14171a",
          borderWidth: 3,
          borderDash: [6, 4],
          tension: 0,
          pointRadius: (chart.total || []).map(v => (v > 0 ? 3.5 : 0)),
          pointHoverRadius: 5,
          pointHoverBorderWidth: 2,
          pointHoverBorderColor: "#fff"
        }
      ];

  const isMobile = mobileMq.matches;
  const step = isMobile
    ? Math.max(1, Math.ceil((chart.labels.length - 1) / 3))
    : Math.ceil(chart.labels.length / 7);
  const last = chart.labels.length - 1;
  charts.trend = new Chart($("#trend"), {
    type: isBar ? "bar" : "line",
    data: { labels: chart.labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      events: ["mousemove", "mouseout", "click", "touchstart", "touchmove"],
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          enabled: false,
          mode: "index",
          intersect: false,
          external: ctx => renderTrendTooltip(chart, ctx)
        }
      },
      scales: {
        x: {
          stacked: isBar,
          grid: { display: false },
          ticks: {
            autoSkip: false,
            maxTicksLimit: isMobile ? 4 : 7,
            maxRotation: 0,
            font: { size: 11 },
            callback: (_, i) => {
              if (i === last) return chart.labels[i];
              if (i % step !== 0 || i >= last - step / 2) return "";
              return chart.labels[i];
            }
          }
        },
        y: { stacked: isBar, beginAtZero: true, border: { display: false }, ticks: { callback: v => inr(v) } }
      }
    }
  });
}

mobileMq.addEventListener("change", () => { if (summary) drawTrend(summary.chart); });

document.addEventListener("touchstart", e => {
  if (!charts.trend || e.target === $("#trend")) return;
  charts.trend.setActiveElements([]);
  charts.trend.tooltip.setActiveElements([], { x: 0, y: 0 });
  charts.trend.update();
  $("#trendTooltip").classList.remove("show");
}, { passive: true });

function drawBudget(s) {
  const b = s.budget, p = b ? s.month_total / b * 100 : 0;
  const bar = $("#bar");
  bar.style.width = Math.min(p, 100) + "%";
  bar.className = !b ? "" : p >= 100 ? "budget-over" : p >= 80 ? "budget-high" : p >= 50 ? "budget-mid" : "budget-low";
  $("#bText").textContent = b ? `${Math.round(p)}% of ${inr(b)}` : "No monthly budget set";
  $("#bLeft").textContent = b ? (p >= 100 ? `${inr(s.month_total - b)} over` : `${inr(b - s.month_total)} left`) : "";
  const w = $("#warn");
  w.hidden = !b || p < 80;
  w.className = "warn" + (p >= 100 ? " over" : "");
  w.textContent = p >= 100 ? "Budget exceeded. You have spent more than your monthly limit." : `You have used ${Math.round(p)}% of your monthly budget.`;
}

/* ---------- Transactions (filter + search) ---------- */
async function loadList() {
  try {
    const p = new URLSearchParams({ search: $("#q").value, category: $("#cat").value, start: $("#from").value, end: $("#to").value });
    [...p.keys()].forEach(k => { if (!p.get(k)) p.delete(k); });
    const list = await api("/api/expenses?" + p);
    list.forEach(e => items.set(e.id, e));
    $("#txList").innerHTML = list.map(e => row(e, true)).join("") || '<li class="empty">No expenses match these filters.</li>';
    $("#count").textContent = list.length + (list.length === 1 ? " expense" : " expenses");
  } catch {
    toast("Could not load transactions.", "error");
  }
}
const refresh = () => Promise.all([loadOverview(), loadList()]);

/* ---------- Add / edit sheet & radial FAB ---------- */
const FAB_ANGLES = [205, 170, 135, 100, 65];
function buildFabRing() {
  const n = cats.length;
  $("#fabRing").innerHTML = cats.map((c, i) => {
    const deg = n === 5 ? FAB_ANGLES[i] : 205 - (i * 140 / Math.max(n - 1, 1));
    const rad = deg * Math.PI / 180;
    const ux = Math.cos(rad).toFixed(4);
    const uy = (-Math.sin(rad)).toFixed(4);
    const label = c === "Other" ? "Others" : c;
    const tip = deg >= 160 ? "left" : "top";
    return `<button class="fab-cat" type="button" tabindex="-1" data-cat="${c}" data-label="${label}" data-tip="${tip}" aria-label="Add ${label} expense" style="--i:${i};--ux:${ux};--uy:${uy};--cat-color:${COLOR[c]}">${catIcon(c)}</button>`;
  }).join("");
}
function setMenuOpen(open) {
  $("#fabWrap").classList.toggle("open", open);
  $("#fab").setAttribute("aria-expanded", String(open));
  $("#fabRing").setAttribute("aria-hidden", String(!open));
  $("#fabRing").querySelectorAll("button").forEach(b => { b.tabIndex = open ? 0 : -1; });
  $("#fabBackdrop").hidden = !open;
}
let sheetPrevFocus = null, budgetPrevFocus = null, alertPrevFocus = null;
const focusables = root => [...root.querySelectorAll('button:not([hidden]):not(:disabled), input:not([hidden]):not(:disabled), select:not([hidden]):not(:disabled), [tabindex]:not([tabindex="-1"])')].filter(el => el.offsetParent !== null);

function showStep(form) {
  $("#pick").hidden = form; $("#form").hidden = !form;
  $("#sheetTitle").textContent = form ? (editing ? "Edit expense" : "Add " + chosen.toLowerCase() + " expense") : "Choose a category";
  if (form) {
    $("#chosen").innerHTML = `${catIcon(chosen)}<span>${chosen === "Other" ? "Others" : chosen} (change)</span>`;
    $("#title").placeholder = HINT[chosen] || "e.g. Expense title";
  }
}
function openSheet(exp, cat = null) {
  setMenuOpen(false);
  sheetPrevFocus = document.activeElement;
  editing = exp || null; chosen = exp ? exp.category : cat;
  $("#err").textContent = ""; $("#sheet").hidden = false;
  const now = nowLocal();
  $("#when").max = now;
  if (exp) { $("#title").value = exp.title; $("#amount").value = exp.amount; $("#when").value = exp.spent_at.slice(0, 10); }
  else { $("#form").reset(); $("#when").value = now; }   // defaults to today, still editable
  showStep(!!chosen);
  setTimeout(() => (chosen ? $("#title") : $("#pick button") || $("#close"))?.focus(), 20);
}
const closeSheet = () => {
  if ($("#sheet").hidden) return;
  $("#sheet").hidden = true;
  sheetPrevFocus?.focus?.();
  sheetPrevFocus = null;
};
const closeBudgetSheet = () => {
  if ($("#budgetSheet").hidden) return;
  $("#budgetSheet").hidden = true;
  budgetPrevFocus?.focus?.();
  budgetPrevFocus = null;
};
function openBudgetAlert(s) {
  alertPrevFocus = document.activeElement;
  const over = s.month_total - s.budget;
  $("#alertMsg").textContent = over > 0
    ? `You've spent ${inr(over)} more than your ${inr(s.budget)} monthly budget.`
    : `You've reached your ${inr(s.budget)} monthly budget.`;
  $("#alertSheet").hidden = false;
  $("#alertOk").focus();
}
const closeBudgetAlert = (restore = true) => {
  if ($("#alertSheet").hidden) return;
  $("#alertSheet").hidden = true;
  if (restore) alertPrevFocus?.focus?.();
  alertPrevFocus = null;
};

$("#fab").onclick = () => setMenuOpen(!$("#fabWrap").classList.contains("open"));
$("#fabBackdrop").onclick = () => setMenuOpen(false);
$("#fabRing").onclick = e => {
  const b = e.target.closest("[data-cat]");
  if (b) { setMenuOpen(false); openSheet(null, b.dataset.cat); }
};
$("#close").onclick = closeSheet;
$("#sheet").onclick = e => { if (e.target.id === "sheet") closeSheet(); };
document.onkeydown = e => {
  const openModal = ["#confirmSheet", "#alertSheet", "#budgetSheet", "#sheet"].map($).find(el => el && !el.hidden);
  if (e.key === "Tab" && openModal) {
    const list = focusables(openModal);
    if (!list.length) return;
    const idx = list.indexOf(document.activeElement);
    if (e.shiftKey) {
      if (idx <= 0) { e.preventDefault(); list[list.length - 1].focus(); }
    } else if (idx === -1 || idx === list.length - 1) {
      e.preventDefault();
      list[0].focus();
    }
    return;
  }
  if (e.key === "Escape") {
    setMenuOpen(false);
    if (confirmResolver) closeConfirm(false);
    else if (!$("#alertSheet").hidden) closeBudgetAlert();
    else if (!$("#budgetSheet").hidden) closeBudgetSheet();
    else closeSheet();
  }
};
$("#chosen").onclick = () => showStep(false);
$("#pick").onclick = e => {
  const b = e.target.closest("[data-cat]");
  if (b) { chosen = b.dataset.cat; showStep(true); $("#title").focus(); }
};
$("#form").onsubmit = async e => {
  e.preventDefault();
  const wasEditing = !!editing;
  const body = { title: $("#title").value, amount: $("#amount").value, category: chosen, spent_at: $("#when").value };
  try {
    if (editing) await api("/api/expenses/" + editing.id, "PUT", body); else await api("/api/expenses", "POST", body);
    closeSheet();
    toast(wasEditing ? "Expense updated" : "Expense added", "success");
    await refresh();
  } catch (x) {
    if (x?.errors) $("#err").textContent = Object.values(x.errors)[0];
    else toast("Could not save expense. Please try again.", "error");
  }
};

/* ---------- Page wiring ---------- */
$("#confirmClose").onclick = () => closeConfirm(false);
$("#confirmCancel").onclick = () => closeConfirm(false);
$("#confirmOk").onclick = () => closeConfirm(true);
$("#confirmSheet").onclick = e => { if (e.target.id === "confirmSheet") closeConfirm(false); };
$("#alertClose").onclick = () => closeBudgetAlert();
$("#alertOk").onclick = () => closeBudgetAlert();
$("#alertSheet").onclick = e => { if (e.target.id === "alertSheet") closeBudgetAlert(); };
$("#alertChange").onclick = () => {
  const opener = alertPrevFocus;
  closeBudgetAlert(false);
  openBudgetSheet(opener);
};
$("#txList").onclick = async e => {
  const ed = e.target.closest("[data-edit]"), del = e.target.closest("[data-del]");
  if (ed) openSheet(items.get(+ed.dataset.edit));
  if (del) {
    const exp = items.get(+del.dataset.del);
    const ok = await confirmDialog({
      title: "Delete expense?",
      message: exp ? `${exp.title}, ${inr(exp.amount)}. This can't be undone.` : "This can't be undone.",
      confirmText: "Delete",
      danger: true
    });
    if (!ok) return;
    try {
      await api("/api/expenses/" + del.dataset.del, "DELETE");
      toast("Expense deleted", "success");
      await refresh();
    } catch {
      toast("Could not delete expense. Please try again.", "error");
    }
  }
};
$("#catCards").onclick = e => {
  const card = e.target.closest("[data-cat]");
  if (!card || !charts.trend) return;
  const cat = card.dataset.cat;
  if (hiddenCats.has(cat)) hiddenCats.delete(cat); else hiddenCats.add(cat);
  const off = hiddenCats.has(cat);
  card.classList.toggle("off", off);
  card.setAttribute("aria-pressed", String(!off));
  charts.trend.setDatasetVisibility(cats.indexOf(cat), !off);
  charts.trend.update();
};
$("#chartTypes").onclick = e => {
  const btn = e.target.closest("[data-type]");
  if (!btn || btn.dataset.type === currentType || !summary) return;
  currentType = btn.dataset.type;
  document.querySelectorAll("#chartTypes .range-btn").forEach(b => b.classList.toggle("active", b === btn));
  drawTrend(summary.chart);
};
$("#ranges").onclick = e => {
  const btn = e.target.closest("[data-range]");
  if (!btn || btn.dataset.range === currentRange) return;
  currentRange = btn.dataset.range;
  document.querySelectorAll("#ranges .range-btn").forEach(b => b.classList.toggle("active", b === btn));
  loadOverview();
};
function openBudgetSheet(opener = document.activeElement) {
  budgetPrevFocus = opener;
  $("#budgetInput").value = summary?.budget || "";
  $("#budgetErr").textContent = "";
  $("#budgetSheet").hidden = false;
  $("#budgetInput").focus();
}
$("#setBudget").onclick = () => openBudgetSheet();
$("#budgetClose").onclick = closeBudgetSheet;
$("#budgetSheet").onclick = e => { if (e.target.id === "budgetSheet") closeBudgetSheet(); };
$("#budgetForm").onsubmit = async e => {
  e.preventDefault();
  try {
    await api("/api/budget", "PUT", { budget: $("#budgetInput").value });
    closeBudgetSheet();
    toast("Monthly budget updated", "success");
    await refresh();
  } catch (x) {
    if (x?.errors?.budget) $("#budgetErr").textContent = x.errors.budget;
    else toast("Could not update budget. Please try again.", "error");
  }
};
$("#exportCsv").onclick = e => {
  if (!summary || summary.total === 0) {
    e.preventDefault();
    toast("No expenses to export", "warning");
    return;
  }
  toast("Your CSV is downloading", "success");
};
document.querySelectorAll(".tab").forEach(t => t.onclick = () => {
  document.querySelectorAll(".tab").forEach(x => x.classList.toggle("active", x === t));
  document.querySelectorAll(".view").forEach(v => { v.hidden = v.id !== t.dataset.view; });
});
$("#seeAll").onclick = () => document.querySelector('[data-view="transactions"]').click();
["#q", "#cat", "#from", "#to"].forEach(s => $(s).addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(loadList, 250); }));
$("#clear").onclick = () => { ["#q", "#cat", "#from", "#to"].forEach(s => { $(s).value = ""; }); loadList(); };

(async () => {
  try {
    cats = await api("/api/categories");
    buildFabRing();
    $("#pick").innerHTML = cats.map(c => `<button class="tile" data-cat="${c}"><span>${catIcon(c)}</span>${c === "Other" ? "Others" : c}</button>`).join("");
    $("#cat").innerHTML = '<option value="">All categories</option>' + cats.map(c => `<option>${c}</option>`).join("");
    refresh();
  } catch {
    toast("Could not load categories.", "error");
  }
})();
