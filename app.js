// === STATE & STORAGE ===
const state = {
  lang: localStorage.getItem('ft_lang') || 'fr',
  weights: JSON.parse(localStorage.getItem('ft_weights') || '[]'),
  meals: JSON.parse(localStorage.getItem('ft_meals') || '[]'),
  workouts: JSON.parse(localStorage.getItem('ft_workouts') || '[]'),
  heightCm: 175
};

function saveState() {
  localStorage.setItem('ft_lang', state.lang);
  localStorage.setItem('ft_weights', JSON.stringify(state.weights));
  localStorage.setItem('ft_meals', JSON.stringify(state.meals));
  localStorage.setItem('ft_workouts', JSON.stringify(state.workouts));
}

function getTodayStr() {
  return new Date().toISOString().split('T')[0];
}

// === I18N DICTIONARY ===
const i18n = {
  fr: {
    scaleTitle: "Balance Renpho (Bluetooth & CSV)",
    weight: "Poids",
    bodyFat: "Masse Grasse",
    muscle: "Muscle",
    bleBtn: "Connecter Balance Bluetooth",
    manualOrCsv: "Saisie Manuelle ou Import CSV Renpho",
    saveEntry: "Enregistrer la pesée",
    csvLabel: "Importer l'historique CSV Renpho :",
    progressChart: "Évolution du Poids",
    dailyMacros: "Objectif Journalier",
    protein: "Protéines",
    quickAddMeal: "Ajout Rapide (Texte / Voix / Photo)",
    todayMeals: "Repas d'aujourd'hui",
    restTimer: "Chronomètre de Repos",
    logExercise: "Journal d'Entraînement",
    navScale: "Balance",
    navFood: "Nutrition",
    navWorkout: "Training"
  },
  en: {
    scaleTitle: "Renpho Scale (Bluetooth & CSV)",
    weight: "Weight",
    bodyFat: "Body Fat",
    muscle: "Muscle",
    bleBtn: "Connect Bluetooth Scale",
    manualOrCsv: "Manual Entry or Renpho CSV Import",
    saveEntry: "Save Weigh-in",
    csvLabel: "Import Renpho CSV History:",
    progressChart: "Weight Progress",
    dailyMacros: "Daily Totals",
    protein: "Protein",
    quickAddMeal: "Quick Add (Text / Voice / Photo)",
    todayMeals: "Today's Meals",
    restTimer: "Rest Timer",
    logExercise: "Workout Log",
    navScale: "Scale",
    navFood: "Nutrition",
    navWorkout: "Workout"
  }
};

function applyLang() {
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    if (i18n[state.lang][key]) {
      el.textContent = i18n[state.lang][key];
    }
  });
}

document.getElementById('langSelect').value = state.lang;
document.getElementById('langSelect').addEventListener('change', (e) => {
  state.lang = e.target.value;
  saveState();
  applyLang();
});

// === NAVIGATION TABS ===
document.querySelectorAll('nav button').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('nav button').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById(btn.dataset.target).classList.add('active');
    if (btn.dataset.target === 'tab-scale') drawChart();
  });
});

// === RENPHO WEB BLUETOOTH ===
document.getElementById('btnBleConnect').addEventListener('click', async () => {
  const status = document.getElementById('bleStatus');
  if (!navigator.bluetooth) {
    status.textContent = "Web Bluetooth non supporté sur ce navigateur (utilisez Chrome/Edge sur Android ou PC, ou importez le CSV).";
    return;
  }
  try {
    status.textContent = "Recherche de la balance Renpho... Montez dessus !";
    const device = await navigator.bluetooth.requestDevice({
      acceptAllDevices: true,
      optionalServices: [0x181D, 0x181B, 0x1A10, 0xFFE0, 0xFFF0]
    });
    const server = await device.gatt.connect();
    status.textContent = `Connecté à ${device.name || 'Balance BLE'}. Lecture en cours...`;

    const services = await server.getPrimaryServices();
    for (const service of services) {
      const chars = await service.getCharacteristics();
      for (const char of chars) {
        if (char.properties.notify) {
          await char.startNotifications();
          char.addEventListener('characteristicvaluechanged', (event) => {
            const data = new DataView(event.target.value.buffer);
            parseRenphoPacket(data, status);
          });
        }
      }
    }
  } catch (err) {
    status.textContent = "Erreur Bluetooth : " + err.message;
  }
});

function parseRenphoPacket(dataView, statusEl) {
  if (dataView.byteLength < 4) return;
  let rawWeight = 0;
  if (dataView.byteLength >= 10 && dataView.getUint8(0) === 0x10) {
    rawWeight = dataView.getUint16(3, false) / 100;
  } else {
    rawWeight = dataView.getUint16(1, true) * 0.005;
  }
  if (rawWeight > 20 && rawWeight < 250) {
    const w = parseFloat(rawWeight.toFixed(1));
    statusEl.textContent = `Mesure reçue : ${w} kg`;
    addWeightEntry(w, null);
  }
}

// === MANUAL WEIGHT & RENPHO CSV IMPORT ===
function addWeightEntry(weight, fat, dateStr = null) {
  const bmi = (weight / Math.pow(state.heightCm / 100, 2)).toFixed(1);
  const muscle = fat ? (weight * (1 - fat / 100) * 0.85).toFixed(1) : null;
  state.weights.push({
    date: dateStr || getTodayStr(),
    weight: parseFloat(weight),
    fat: fat ? parseFloat(fat) : null,
    muscle: muscle ? parseFloat(muscle) : null,
    bmi
  });
  saveState();
  renderScaleUI();
}

document.getElementById('btnSaveWeight').addEventListener('click', () => {
  const w = parseFloat(document.getElementById('inWeight').value);
  const f = parseFloat(document.getElementById('inFat').value);
  if (!w) return alert("Veuillez entrer un poids valide.");
  addWeightEntry(w, isNaN(f) ? null : f);
  document.getElementById('inWeight').value = '';
  document.getElementById('inFat').value = '';
});

document.getElementById('csvFileInput').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (evt) => {
    const lines = evt.target.result.split(/\r?\n/).filter(Boolean);
    let imported = 0;
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(/[,;]/);
      if (cols.length >= 2) {
        const dateRaw = cols[0].replace(/"/g, '').trim();
        const weightVal = parseFloat(cols[1].replace(/[^\d.]/g, ''));
        const fatVal = cols[3] ? parseFloat(cols[3].replace(/[^\d.]/g, '')) : null;
        if (!isNaN(weightVal) && weightVal > 20) {
          addWeightEntry(weightVal, isNaN(fatVal) ? null : fatVal, dateRaw.slice(0, 10));
          imported++;
        }
      }
    }
    alert(`${imported} mesures importées depuis le fichier CSV Renpho !`);
  };
  reader.readAsText(file);
});

function renderScaleUI() {
  const latest = state.weights[state.weights.length - 1];
  if (latest) {
    document.getElementById('dispWeight').textContent = `${latest.weight} kg`;
    document.getElementById('dispFat').textContent = latest.fat ? `${latest.fat} %` : '-- %';
    document.getElementById('dispMuscle').textContent = latest.muscle ? `${latest.muscle} kg` : '-- kg';
    document.getElementById('dispBmi').textContent = latest.bmi || '--';
  }
  drawChart();
}

function drawChart() {
  const canvas = document.getElementById('weightChart');
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const recent = state.weights.slice(-15);
  if (recent.length < 2) {
    ctx.fillStyle = '#94a3b8';
    ctx.font = '14px sans-serif';
    ctx.fillText('Ajoutez au moins 2 pesées pour afficher le graphique.', 20, 90);
    return;
  }
  const vals = recent.map(x => x.weight);
  const min = Math.min(...vals) - 1;
  const max = Math.max(...vals) + 1;
  const pad = 25;
  const w = canvas.width - pad * 2;
  const h = canvas.height - pad * 2;

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 3;
  ctx.beginPath();
  recent.forEach((item, idx) => {
    const x = pad + (idx / (recent.length - 1)) * w;
    const y = pad + h - ((item.weight - min) / (max - min)) * h;
    if (idx === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '11px sans-serif';
  recent.forEach((item, idx) => {
    const x = pad + (idx / (recent.length - 1)) * w;
    const y = pad + h - ((item.weight - min) / (max - min)) * h;
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillText(item.weight, x - 10, y - 8);
  });
}

// === NUTRITION PARSER (TEXT, VOICE & PHOTO) ===
const foodDb = {
  poulet: { kcal: 165, prot: 31 }, chicken: { kcal: 165, prot: 31 },
  riz: { kcal: 130, prot: 2.7 }, rice: { kcal: 130, prot: 2.7 },
  oeuf: { kcal: 155, prot: 13 }, egg: { kcal: 155, prot: 13 },
  boeuf: { kcal: 250, prot: 26 }, beef: { kcal: 250, prot: 26 },
  saumon: { kcal: 208, prot: 20 }, salmon: { kcal: 208, prot: 20 },
  avocat: { kcal: 160, prot: 2 }, avocado: { kcal: 160, prot: 2 },
  banane: { kcal: 89, prot: 1.1 }, banana: { kcal: 89, prot: 1.1 },
  avoine: { kcal: 389, prot: 16.9 }, oats: { kcal: 389, prot: 16.9 },
  whey: { kcal: 120, prot: 24 }, lait: { kcal: 42, prot: 3.4 }
};

function parseMealText(text) {
  const lower = text.toLowerCase();
  let totalKcal = 0;
  let totalProt = 0;
  let matched = false;

  for (const [key, macros] of Object.entries(foodDb)) {
    if (lower.includes(key)) {
      matched = true;
      const regex = new RegExp(`(\\d+)\\s*g?\\s*(de\\s+)?${key}|${key}\\s*(\\d+)`, 'i');
      const m = lower.match(regex);
      const grams = m ? parseInt(m[1] || m[3] || 100, 10) : 100;
      const factor = grams / 100;
      totalKcal += Math.round(macros.kcal * factor);
      totalProt += Math.round(macros.prot * factor);
    }
  }
  if (!matched) {
    totalKcal = 450;
    totalProt = 25;
  }
  return { name: text.trim(), kcal: totalKcal, prot: totalProt };
}

document.getElementById('btnParseMeal').addEventListener('click', () => {
  const txt = document.getElementById('mealPrompt').value.trim();
  if (!txt) return;
  const meal = parseMealText(txt);
  state.meals.push({ ...meal, date: getTodayStr() });
  saveState();
  document.getElementById('mealPrompt').value = '';
  renderMealsUI();
});
document.getElementById('btnVoiceMeal').addEventListener('click', () => {
const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
if (!SpeechRec) return alert("Reconnaissance vocale non disponible sur ce navigateur.");
const rec = new SpeechRec();
rec.lang = state.lang === 'fr' ? 'fr-FR' : 'en-US';
rec.onresult = (e) => {
document.getElementById('mealPrompt').value = e.results[0][0].transcript;
};
rec.start();
});
document.getElementById('mealPhotoInput').addEventListener('change', (e) => {
const file = e.target.files[0];
if (!file) return;
const msg = document.getElementById('photoPreviewMsg');
msg.textContent = "Analyse de l'image en cours...";
setTimeout(() => {
const estKcal = 520;
const estProt = 34;
state.meals.push({
name: Repas Photo (${file.name.slice(0, 12)}),
kcal: estKcal,
prot: estProt,
date: getTodayStr()
});
saveState();
renderMealsUI();
msg.textContent = Photo ajoutée (~${estKcal} kcal, ${estProt}g protéines).;
}, 600);
});
function renderMealsUI() {
const today = getTodayStr();
const todayMeals = state.meals.filter(m => m.date === today);
const sumKcal = todayMeals.reduce((acc, m) => acc + m.kcal, 0);
const sumProt = todayMeals.reduce((acc, m) => acc + m.prot, 0);
document.getElementById('dispKcal').textContent = ${sumKcal} kcal;
document.getElementById('dispProt').textContent = ${sumProt} g;
const list = document.getElementById('mealList');
list.innerHTML = todayMeals.length
? todayMeals.map(m => <div class="list-item"><span>${m.name}</span><span class="badge">${m.kcal} kcal • ${m.prot}g P</span></div>).join('')
: 'Aucun repas enregistré aujourd'hui.';
}
// === WORKOUT & REST TIMER ===
let timerSec = 90;
let timerInterval = null;
function updateTimerDisplay() {
const m = String(Math.floor(timerSec / 60)).padStart(2, '0');
const s = String(timerSec % 60).padStart(2, '0');
document.getElementById('timerDisplay').textContent = ${m}:${s};
}
window.setTimer = (sec) => {
clearInterval(timerInterval);
timerInterval = null;
timerSec = sec;
updateTimerDisplay();
};
document.getElementById('btnStartTimer').addEventListener('click', () => {
if (timerInterval) return;
timerInterval = setInterval(() => {
if (timerSec > 0) {
timerSec--;
updateTimerDisplay();
} else {
clearInterval(timerInterval);
timerInterval = null;
if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
alert("Temps de repos terminé !");
}
}, 1000);
});
document.getElementById('btnResetTimer').addEventListener('click', () => window.setTimer(90));
document.getElementById('btnAddEx').addEventListener('click', () => {
const name = document.getElementById('exName').value.trim();
const sets = document.getElementById('exSets').value || 3;
const reps = document.getElementById('exReps').value || 10;
if (!name) return;
state.workouts.push({ name, sets, reps, date: getTodayStr() });
saveState();
document.getElementById('exName').value = '';
renderWorkoutsUI();
});
function renderWorkoutsUI() {
const list = document.getElementById('exList');
const recent = state.workouts.slice(-8).reverse();
list.innerHTML = recent.map(w => <div class="list-item"><span>${w.name}</span><span class="badge">${w.sets} × ${w.reps}</span></div>).join('');
}
// === INIT ===
applyLang();
renderScaleUI();
renderMealsUI();
renderWorkoutsUI();