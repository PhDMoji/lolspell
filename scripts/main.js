const DDRAGON_VER = "14.24.1";
const SPELLS = {
  Flash: { name: "Saut éclair", cd: 300, icon: "SummonerFlash.png" },
  Teleport: { name: "Téléportation", cd: 300, icon: "SummonerTeleport.png" },
  TeleportPlus: { name: "TP quête", cd: 390, icon: "SummonerTeleport.png" },
  Smite: { name: "Châtiment", cd: 90, icon: "SummonerSmite.png" },
  Ignite: { name: "Embrasement", cd: 180, icon: "SummonerDot.png" },
  Heal: { name: "Soin", cd: 240, icon: "SummonerHeal.png" },
  Barrier: { name: "Barrière", cd: 180, icon: "SummonerBarrier.png" },
  Exhaust: { name: "Fatigue", cd: 210, icon: "SummonerExhaust.png" },
  Cleanse: { name: "Purge", cd: 210, icon: "SummonerBoost.png" },
  Ghost: { name: "Fantôme", cd: 240, icon: "SummonerHaste.png" }
};

const ROLES = [
  { id: "TOP", label: "TOP", defaultSpells: ["Flash", "Teleport"] },
  { id: "JGL", label: "JGL", defaultSpells: ["Flash", "Smite"] },
  { id: "MID", label: "MID", defaultSpells: ["Flash", "Ignite"] },
  { id: "ADC", label: "ADC", defaultSpells: ["Flash", "Heal"] },
  { id: "SUP", label: "SUP", defaultSpells: ["Flash", "Exhaust"] }
];

const BOOTS_OTHER = [
  { id: "none", label: "Bottines", haste: 0 },
  { id: "ionian", label: "Lucidité +10", haste: 10 }
];
const BOOTS_MID = [
  ...BOOTS_OTHER,
  { id: "crimson", label: "Crimson +20", haste: 20 }
];

const state = {
  locked: false,
  sound: true,
  topTpEvo: false,
  otherTpEvo: false,
  undoStack: [],
  roles: {}
};

for (const r of ROLES) {
  const slots = r.defaultSpells.map((key, idx) => ({
    id: `${r.id}-${idx}`,
    key,
    fixed: false,
    endAt: 0,
    duration: 0,
    alerted30: false,
    ready: false
  }));
  if (r.id === "TOP") {
    slots.push({
      id: "TOP-bonus",
      key: "TeleportPlus",
      fixed: true,
      endAt: 0,
      duration: 0,
      alerted30: false,
      ready: false
    });
  }
  state.roles[r.id] = {
    bootIdx: 0,
    cosmic: false,
    slots
  };
}

let audioCtx = null;
function ensureAudio() {
  if (!state.sound) return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) audioCtx = new Ctx();
  if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
  return audioCtx;
}

function playTone(freq, dur, delay = 0, type = "sine", gainVal = 0.12) {
  const ctx = ensureAudio();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  osc.connect(gain).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + dur + 0.03);
}

function playWarn30() {
  playTone(740, 0.11, 0, "triangle", 0.12);
  playTone(740, 0.11, 0.18, "triangle", 0.12);
}

function playReady0() {
  playTone(587.33, 0.14, 0, "sine", 0.14);
  playTone(880, 0.24, 0.14, "sine", 0.14);
}

let toastTimer = null;
function toast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 1800);
}

function snapshot() {
  state.undoStack.push(JSON.stringify({
    topTpEvo: state.topTpEvo,
    otherTpEvo: state.otherTpEvo,
    roles: state.roles
  }));
  if (state.undoStack.length > 25) state.undoStack.shift();
}

function undo() {
  const raw = state.undoStack.pop();
  if (!raw) return toast("Rien à annuler");
  const prev = JSON.parse(raw);
  state.topTpEvo = prev.topTpEvo;
  state.otherTpEvo = prev.otherTpEvo;
  state.roles = prev.roles;
  syncToolbar();
  renderAll();
  toast("Action annulée");
}

function getBootsList(roleId) {
  return roleId === "MID" ? BOOTS_MID : BOOTS_OTHER;
}

function getSpellCooldown(roleId, spellKey) {
  const spec = SPELLS[spellKey] || SPELLS.Flash;
  if (spellKey === "TeleportPlus") return spec.cd;

  let base = spec.cd;
  if (spellKey === "Teleport") {
    if (roleId === "TOP" && state.topTpEvo) base = 210;
    else if (roleId !== "TOP" && state.otherTpEvo) base = 240;
  }

  const rState = state.roles[roleId];
  const boots = getBootsList(roleId);
  const bootHaste = (boots[rState.bootIdx] && boots[rState.bootIdx].haste) || 0;
  const cosmicHaste = rState.cosmic ? 18 : 0;
  const totalHaste = bootHaste + cosmicHaste;

  return Math.round(base * (100 / (100 + totalHaste)));
}

function formatSec(sec) {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m > 0 ? `${m}:${String(r).padStart(2, "0")}` : `${r}s`;
}

function iconUrl(spellKey) {
  const spec = SPELLS[spellKey];
  if (!spec) return "";
  return `https://ddragon.leagueoflegends.com/cdn/${DDRAGON_VER}/img/spell/${spec.icon}`;
}

function initOceanFx() {
  const fx = document.getElementById("oceanFx");
  if (!fx || fx.childElementCount > 0) return;
  for (let i = 0; i < 12; i++) {
    const b = document.createElement("div");
    b.className = "bubble";
    const size = 8 + ((i * 7) % 18);
    b.style.width = `${size}px`;
    b.style.height = `${size}px`;
    b.style.left = `${(i * 9 + 3) % 96}%`;
    b.style.animationDuration = `${8 + (i % 7) * 2.2}s`;
    b.style.animationDelay = `${-(i * 1.7)}s`;
    fx.appendChild(b);
  }
  const octoSpots = [
    { left: "6%", top: "24%", size: 22 },
    { left: "92%", top: "68%", size: 26 }
  ];
  for (const spot of octoSpots) {
    const o = document.createElement("div");
    o.className = "mini-octo-float";
    o.textContent = "🐙";
    o.style.left = spot.left;
    o.style.top = spot.top;
    o.style.fontSize = `${spot.size}px`;
    fx.appendChild(o);
  }
}

let pickerTarget = null;
function openPicker(roleId, slotIdx) {
  if (state.locked) return;
  pickerTarget = { roleId, slotIdx };
  const backdrop = document.getElementById("pickerBackdrop");
  const grid = document.getElementById("pickerGrid");
  const title = document.getElementById("pickerTitle");
  title.textContent = `Choisir un sort · ${roleId}`;
  grid.innerHTML = "";

  for (const [key, spec] of Object.entries(SPELLS)) {
    if (key === "TeleportPlus") continue;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pick-item";
    const cd = getSpellCooldown(roleId, key);
    btn.innerHTML = `<span>${spec.name}</span><small>${cd}s (base ${spec.cd}s)</small>`;
    btn.addEventListener("click", () => {
      snapshot();
      const slot = state.roles[roleId].slots[slotIdx];
      slot.key = key;
      slot.endAt = 0;
      slot.ready = false;
      slot.alerted30 = false;
      closePicker();
      renderAll();
    });
    grid.appendChild(btn);
  }
  backdrop.classList.add("open");
}

function closePicker() {
  pickerTarget = null;
  document.getElementById("pickerBackdrop")?.classList.remove("open");
}

function startSlot(roleId, slotIdx) {
  const rState = state.roles[roleId];
  const slot = rState.slots[slotIdx];
  const cd = getSpellCooldown(roleId, slot.key);
  snapshot();
  slot.duration = cd;
  slot.endAt = Date.now() + cd * 1000;
  slot.alerted30 = false;
  slot.ready = false;
  ensureAudio();
  renderAll();
}

function cancelSlot(roleId, slotIdx) {
  const slot = state.roles[roleId].slots[slotIdx];
  if (!slot.endAt && !slot.ready) return;
  snapshot();
  slot.endAt = 0;
  slot.ready = false;
  slot.alerted30 = false;
  renderAll();
}

function subtract15(roleId, slotIdx) {
  const slot = state.roles[roleId].slots[slotIdx];
  if (!slot.endAt) return;
  snapshot();
  slot.endAt = Math.max(Date.now(), slot.endAt - 15000);
  tick();
}

function renderAll() {
  const container = document.getElementById("roles");
  if (!container) return;
  container.classList.toggle("locked", state.locked);
  container.innerHTML = "";

  for (const role of ROLES) {
    const rState = state.roles[role.id];
    const boots = getBootsList(role.id);
    const boot = boots[rState.bootIdx] || boots[0];

    const col = document.createElement("section");
    col.className = "role";

    const head = document.createElement("div");
    head.className = "rolehead";

    const tag = document.createElement("span");
    tag.className = `tag ${role.id}`;
    tag.textContent = role.label;

    const actions = document.createElement("div");
    actions.className = "role-actions";

    const bootBtn = document.createElement("button");
    bootBtn.type = "button";
    bootBtn.className = `chip ${rState.bootIdx > 0 ? "active" : ""}`;
    bootBtn.textContent = boot.label;
    bootBtn.addEventListener("click", () => {
      snapshot();
      rState.bootIdx = (rState.bootIdx + 1) % boots.length;
      renderAll();
    });

    const cosmicBtn = document.createElement("button");
    cosmicBtn.type = "button";
    cosmicBtn.className = `chip ${rState.cosmic ? "active" : ""}`;
    cosmicBtn.textContent = "Savoir +18";
    cosmicBtn.addEventListener("click", () => {
      snapshot();
      rState.cosmic = !rState.cosmic;
      renderAll();
    });

    actions.append(bootBtn, cosmicBtn);
    head.append(tag, actions);
    col.appendChild(head);

    rState.slots.forEach((slot, idx) => {
      const spec = SPELLS[slot.key] || SPELLS.Flash;
      const card = document.createElement("article");
      card.className = `spell ${slot.fixed ? "bonus" : ""}`;
      card.dataset.role = role.id;
      card.dataset.slot = String(idx);

      const slotBadge = document.createElement("span");
      slotBadge.className = "slotnum";
      slotBadge.textContent = slot.fixed ? "TP+" : `S${idx + 1}`;

      const main = document.createElement("div");
      main.className = "spell-main";

      const iconBox = document.createElement("div");
      iconBox.className = "icon-box";
      const img = document.createElement("img");
      img.src = iconUrl(slot.key);
      img.alt = spec.name;
      img.onerror = () => {
        img.remove();
        iconBox.textContent = slot.fixed ? "TP+" : spec.name.slice(0, 2).toUpperCase();
      };
      iconBox.appendChild(img);

      const info = document.createElement("div");
      info.className = "spellinfo";
      const timer = document.createElement("div");
      timer.className = "timer";
      timer.textContent = `${getSpellCooldown(role.id, slot.key)}s`;

      const sname = document.createElement("div");
      sname.className = "spellname";
      sname.textContent = spec.name;

      info.append(timer, sname);
      main.append(iconBox, info);

      let pressTimer = null;
      let longPressed = false;

      main.addEventListener("pointerdown", () => {
        longPressed = false;
        if (slot.endAt || slot.ready) {
          pressTimer = setTimeout(() => {
            longPressed = true;
            cancelSlot(role.id, idx);
            toast(`${spec.name} annulé`);
          }, 550);
        }
      });

      const clearPress = () => {
        clearTimeout(pressTimer);
        pressTimer = null;
      };
      main.addEventListener("pointerup", clearPress);
      main.addEventListener("pointerleave", clearPress);
      main.addEventListener("pointercancel", clearPress);

      main.addEventListener("click", () => {
        if (longPressed) return;
        if (slot.endAt) return;
        startSlot(role.id, idx);
      });

      const runBar = document.createElement("div");
      runBar.className = "running-bar";

      const minusBtn = document.createElement("button");
      minusBtn.type = "button";
      minusBtn.className = "bar-btn";
      minusBtn.textContent = "−15 s";
      minusBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        subtract15(role.id, idx);
      });

      const cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "bar-btn";
      cancelBtn.textContent = "✕";
      cancelBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        cancelSlot(role.id, idx);
      });

      runBar.append(minusBtn, cancelBtn);

      const prepBar = document.createElement("div");
      prepBar.className = "prep-bar";
      if (!slot.fixed) {
        const changeBtn = document.createElement("button");
        changeBtn.type = "button";
        changeBtn.className = "prep-btn";
        changeBtn.textContent = "Changer le sort";
        changeBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          openPicker(role.id, idx);
        });
        prepBar.appendChild(changeBtn);
      }

      card.append(slotBadge, main, runBar, prepBar);
      col.appendChild(card);
    });

    container.appendChild(col);
  }

  tick();
}

function tick() {
  const now = Date.now();
  for (const role of ROLES) {
    const rState = state.roles[role.id];
    rState.slots.forEach((slot, idx) => {
      const card = document.querySelector(`.spell[data-role="${role.id}"][data-slot="${idx}"]`);
      if (!card) return;
      const timerEl = card.querySelector(".timer");

      if (slot.endAt > 0) {
        const rem = (slot.endAt - now) / 1000;
        if (rem <= 0) {
          slot.endAt = 0;
          slot.ready = true;
          slot.alerted30 = false;
          card.classList.remove("running");
          card.classList.add("ready", "flash-ready");
          timerEl.textContent = "PRÊT";
          playReady0();
          setTimeout(() => card.classList.remove("flash-ready"), 1000);
        } else {
          if (rem <= 30 && !slot.alerted30) {
            slot.alerted30 = true;
            playWarn30();
          }
          card.classList.add("running");
          card.classList.remove("ready");
          timerEl.textContent = formatSec(rem);
        }
      } else if (slot.ready) {
        card.classList.remove("running");
        card.classList.add("ready");
        timerEl.textContent = "PRÊT";
      } else {
        card.classList.remove("running", "ready");
        timerEl.textContent = `${getSpellCooldown(role.id, slot.key)}s`;
      }
    });
  }
}

function syncToolbar() {
  const lockBtn = document.getElementById("lockBtn");
  const soundBtn = document.getElementById("soundBtn");
  const topBtn = document.getElementById("topTpEvoBtn");
  const otherBtn = document.getElementById("otherTpEvoBtn");

  if (lockBtn) {
    lockBtn.textContent = state.locked ? "🔒 Verrouillé" : "🔓 Mode prépa";
    lockBtn.classList.toggle("active", state.locked);
  }
  if (soundBtn) {
    soundBtn.textContent = state.sound ? "🔊 Son : ON" : "🔇 Son : OFF";
    soundBtn.classList.toggle("active", !state.sound);
  }
  if (topBtn) {
    topBtn.classList.toggle("active", state.topTpEvo);
    topBtn.textContent = state.topTpEvo ? "🐙 TP TOP : 210s (actif)" : "🐙 TP TOP : 300s → 210s";
  }
  if (otherBtn) {
    otherBtn.classList.toggle("active", state.otherTpEvo);
    otherBtn.textContent = state.otherTpEvo ? "🐙 TP JGL/MID/ADC/SUP : 240s (actif)" : "🐙 TP JGL/MID/ADC/SUP : 300s → 240s";
  }
}

function bindEvents() {
  document.getElementById("lockBtn")?.addEventListener("click", () => {
    state.locked = !state.locked;
    syncToolbar();
    renderAll();
  });

  document.getElementById("soundBtn")?.addEventListener("click", () => {
    state.sound = !state.sound;
    syncToolbar();
    if (state.sound) ensureAudio();
  });

  document.getElementById("undo")?.addEventListener("click", undo);

  document.getElementById("topTpEvoBtn")?.addEventListener("click", () => {
    snapshot();
    state.topTpEvo = !state.topTpEvo;
    syncToolbar();
    renderAll();
  });

  document.getElementById("otherTpEvoBtn")?.addEventListener("click", () => {
    snapshot();
    state.otherTpEvo = !state.otherTpEvo;
    syncToolbar();
    renderAll();
  });

  document.getElementById("pickerClose")?.addEventListener("click", closePicker);
  document.getElementById("pickerBackdrop")?.addEventListener("click", (e) => {
    if (e.target.id === "pickerBackdrop") closePicker();
  });
}

initOceanFx();
bindEvents();
syncToolbar();
renderAll();
setInterval(tick, 250);

window.addEventListener("DOMContentLoaded", () => {
const toolbar = document.querySelector(".toolbar");
const lockBtn = document.getElementById("lockBtn");
const soundBtn = document.getElementById("soundBtn");
if (toolbar && lockBtn && soundBtn) {
const rightGroup = document.createElement("div");
rightGroup.style.cssText = "margin-left:auto;display:flex;gap:8px;align-items:center;flex-shrink:0;";
rightGroup.append(lockBtn, soundBtn);
toolbar.appendChild(rightGroup);
}
});

/* === PATCH JGL TP QUEST === */
window.addEventListener("DOMContentLoaded", () => {
const TARGET_SECONDS = 390;

const getTpSrc = () => {
const roles = document.querySelectorAll("#roles > *");
const topCol = roles[0];
if (!topCol) return "";
const imgs = Array.from(topCol.querySelectorAll("img"));
const tpImg = imgs.find((i) => /tp|teleport/i.test((i.alt || "") + (i.src || ""))) || imgs[1] || imgs[0];
return tpImg ? tpImg.src : "";
};

const getJglS2Container = () => {
const roles = document.querySelectorAll("#roles > *");
const jglCol = roles[1];
if (!jglCol) return null;
const s2Label = Array.from(jglCol.querySelectorAll("*")).find(
  (el) => (el.childNodes[0]?.textContent || "").trim() === "S2"
);
return s2Label ? s2Label.parentElement : null;
};

const syncJglTpQuestVisual = () => {
const jglS2 = getJglS2Container();
if (!jglS2) return;

const tpSrc = getTpSrc();
const img = jglS2.querySelector("img");
if (img && tpSrc && img.src !== tpSrc) {
  img.src = tpSrc;
  img.alt = "TP quête";
}

jglS2.querySelectorAll("button, span, div").forEach((node) => {
  if (node.children.length === 0) {
    const txt = node.textContent.trim();
    if (/châtiment|smite/i.test(txt)) node.textContent = "TP quête";
    if (/^90s$/i.test(txt)) node.textContent = `${TARGET_SECONDS}s`;
  }
});
};

// Recale les timers actifs qui démarrent à ~90s sur JGL S2
const patchTimersTo390 = () => {
const jglS2 = getJglS2Container();
if (!jglS2) return;
const now = Date.now();

const walk = (obj, depth = 0) => {
  if (!obj || typeof obj !== "object" || depth > 4) return;
  for (const k of Object.keys(obj)) {
    const v = obj[k];
    if (typeof v === "number" && v > now && v - now <= 95000 && v - now >= 80000) {
      obj[k] = now + TARGET_SECONDS * 1000;
    } else if (typeof v === "number" && v <= 95 && v >= 80 && /end|expire|cd|rem|timer|time/i.test(k)) {
      obj[k] = TARGET_SECONDS;
    }
  }
};

// Fallback DOM : si un texte affiche 1:30 ou 90s juste après clic sur JGL S2
jglS2.querySelectorAll("span, div, strong").forEach((el) => {
  if (el.children.length === 0) {
    const t = el.textContent.trim();
    if (t === "1:30" || t === "01:30" || t === "90s") {
      el.textContent = "6:30";
    }
  }
});
walk(window.__LOLSPELL_STATE__);
};

document.addEventListener("click", (e) => {
const jglS2 = getJglS2Container();
if (!jglS2 || !jglS2.contains(e.target)) return;
if (e.target.closest("#pickerBackdrop, .picker")) return;

syncJglTpQuestVisual();
setTimeout(() => {
  syncJglTpQuestVisual();
  patchTimersTo390();
}, 60);
setTimeout(patchTimersTo390, 350);
}, true);

syncJglTpQuestVisual();
const rolesRoot = document.getElementById("roles");
if (rolesRoot) {
new MutationObserver(syncJglTpQuestVisual).observe(rolesRoot, { childList: true, subtree: true });
}
});
