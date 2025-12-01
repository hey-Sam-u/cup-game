// game.js - main logic (ES module)
// Configurable constants at top
const CONFIG = {
  spinSeconds: 6, // spin duration in seconds (5-6s range allowed)
  betIncrement: 5, // each + adds $5
  twistEveryRounds: 6, // every 6th round forces highest-bet
  randomOverridePct: 0.1, // 10% chance to ignore bias and choose random
  storageKey: "cupGame_state_v1",
};

// DOM refs
const cupsRow = document.getElementById("cupsRow");
const spinBtn = document.getElementById("spinBtn");
const nextRoundBtn = document.getElementById("nextRoundBtn");
const spinTimer = document.getElementById("spinTimer");
const timerFill = document.getElementById("timerFill");
const timerText = document.getElementById("timerText");
const betArea = document.getElementById("betArea");
const betsRow = document.getElementById("betsRow");
const predictBtn = document.getElementById("predictBtn");
const roundLabel = document.getElementById("roundLabel");
const balanceLabel = document.getElementById("balanceLabel");
const modalRoot = document.getElementById("modalRoot");
const notificationRoot = document.getElementById("notificationRoot");
const nextBtn = document.getElementById("nextRoundBtn");

// Game state
let state = {
  roundNumber: 1,
  bets: [0, 0, 0], // bet totals per cup
  totalBalance: 0, // just display, doesn't pay out in this demo
  isSpinning: false,
  currentBallIndex: 0, // 0..2: where ball is currently
  ballTargetDuringSpin: 0, // used to animate toward predicted destination
};

// load from localStorage if present
function loadState() {
  try {
    const raw = localStorage.getItem(CONFIG.storageKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      Object.assign(state, parsed);
    }
  } catch (e) {
    console.warn("Failed load state", e);
  }
}
function saveState() {
  localStorage.setItem(
    CONFIG.storageKey,
    JSON.stringify({
      roundNumber: state.roundNumber,
      bets: state.bets,
      totalBalance: state.totalBalance,
      currentBallIndex: state.currentBallIndex,
    })
  );
}

// Utility: create cup DOMs
function createCups() {
  cupsRow.innerHTML = "";
  for (let i = 0; i < 3; i++) {
    const cup = document.createElement("div");
    cup.className = "cup";
    cup.dataset.index = i;
    const img = document.createElement("img");
    img.className = "cup-img";
    img.src = `../cup${i + 1}.png`;
    img.alt = `Cup ${i + 1}`;
    cup.appendChild(img);
    cupsRow.appendChild(cup);
  }
  // add ball element (separate so we can move it using left offsets)
  const ball = document.createElement("div");
  ball.className = "ball";
  ball.id = "ball";
  cupsRow.appendChild(ball);
}

// Build bet controls
function buildBetUI() {
  betsRow.innerHTML = "";
  for (let i = 0; i < 3; i++) {
    const card = document.createElement("div");
    card.className = "bet-card";
    card.innerHTML = `
        <div>Cup ${i + 1}</div>
        <div class="bet-amt" id="betAmt${i}">$${state.bets[i]}</div>
        <button class="bet-btn" data-index="${i}" aria-label="Add $${
      CONFIG.betIncrement
    } to Cup ${i + 1}">+ $${CONFIG.betIncrement}</button>
      `;
    betsRow.appendChild(card);
  }
  // attach listeners
  betsRow.querySelectorAll(".bet-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      const idx = Number(e.currentTarget.dataset.index);
      state.bets[idx] += CONFIG.betIncrement;
      updateBetDisplays();
      predictBtn.disabled = !state.bets.some((b) => b > 0);
      saveState();
      showToast(`Added $${CONFIG.betIncrement} to Cup ${idx + 1}`);
    });
  });
}
// Update bet numbers
function updateBetDisplays() {
  for (let i = 0; i < 3; i++) {
    const el = document.getElementById(`betAmt${i}`);
    if (el) el.textContent = `$${state.bets[i]}`;
  }
  balanceLabel.textContent = `$${state.totalBalance}`;
}

// Show toast (custom)
function showToast(msg, timeout = 1800) {
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = msg;
  notificationRoot.appendChild(t);
  setTimeout(() => {
    t.style.opacity = "0";
    setTimeout(() => t.remove(), 260);
  }, timeout);
}

// create modal (simple)
function showModal(title, htmlContent, buttons = []) {
  const wrap = document.createElement("div");
  wrap.className = "modal-backdrop";
  const modal = document.createElement("div");
  modal.className = "modal";
  modal.innerHTML = `<h3>${title}</h3><div>${htmlContent}</div>`;
  const row = document.createElement("div");
  row.className = "row";
  buttons.forEach((b) => {
    const btn = document.createElement("button");
    btn.className = "btn";
    btn.textContent = b.label;
    btn.addEventListener("click", () => {
      if (b.onClick) b.onClick();
      wrap.remove();
    });
    row.appendChild(btn);
  });
  modal.appendChild(row);
  wrap.appendChild(modal);
  modalRoot.appendChild(wrap);
}

// Visual helpers for ball movement
function placeBallAtIndex(index) {
  const ball = document.getElementById("ball");
  const cup = cupsRow.querySelector(`.cup[data-index="${index}"]`);
  if (!ball || !cup) return;
  const cupRect = cup.getBoundingClientRect();
  const parentRect = cupsRow.getBoundingClientRect();
  // center under cup
  const left =
    cupRect.left - parentRect.left + cupRect.width / 2 - ball.offsetWidth / 2;
  ball.style.transform = `translateX(${left}px) translateY(0)`;
  state.currentBallIndex = index;
  saveState();
}

// Animate ball moving across cups (called during spin)
function animateBallTo(index, duration = 400) {
  const ball = document.getElementById("ball");
  const cup = cupsRow.querySelector(`.cup[data-index="${index}"]`);
  if (!ball || !cup) return;
  const cupRect = cup.getBoundingClientRect();
  const parentRect = cupsRow.getBoundingClientRect();
  const left =
    cupRect.left - parentRect.left + cupRect.width / 2 - ball.offsetWidth / 2;
  ball.style.transition = `transform ${duration}ms cubic-bezier(.2,.9,.2,1)`;
  ball.style.transform = `translateX(${left}px) translateY(0)`;
  // clear transition after done so immediate moves during reveal work
  setTimeout(() => (ball.style.transition = ""), duration + 40);
}

// Cup spin animation
function animateCupsSpin(duration = CONFIG.spinSeconds * 1000) {
  // quick rotation + subtle translate for each cup
  const cups = cupsRow.querySelectorAll(".cup");
  cups.forEach((cup, idx) => {
    cup.style.transition = `transform ${duration}ms cubic-bezier(.18,.9,.2,1)`;
    const spinDeg = 720 + idx * 30;
    cup.style.transform = `rotate(${spinDeg}deg) translateY(-8px)`;
  });
  // reset after finish
  setTimeout(() => {
    cups.forEach((cup) => {
      cup.style.transition = "transform .35s";
      cup.style.transform = "rotate(0deg) translateY(0)";
    });
  }, duration + 60);
}

// Timer UI
let timerRAF = null;
function runTimer(seconds) {
  spinTimer.style.display = "flex";
  spinTimer.setAttribute("aria-hidden", "false");
  const start = performance.now();
  function frame(now) {
    const elapsed = (now - start) / 1000;
    const pct = Math.min(1, elapsed / seconds);
    timerFill.style.width = `${pct * 100}%`;
    timerText.textContent = `${Math.ceil(Math.max(0, seconds - elapsed))}s`;
    if (pct < 1) {
      timerRAF = requestAnimationFrame(frame);
    } else {
      spinTimer.style.display = "none";
      spinTimer.setAttribute("aria-hidden", "true");
    }
  }
  timerRAF = requestAnimationFrame(frame);
}
function stopTimer() {
  if (timerRAF) cancelAnimationFrame(timerRAF);
  spinTimer.style.display = "none";
}

// Determine ball target according to twist rules
function decideBallTarget() {
  // random override
  if (Math.random() < CONFIG.randomOverridePct) {
    return Math.floor(Math.random() * 3);
  }
  const round = state.roundNumber;
  const bets = state.bets.slice(); // copy
  // if no bets at all - choose random
  if (bets.every((b) => b === 0)) return Math.floor(Math.random() * 3);
  const maxIndex = bets.indexOf(Math.max(...bets));
  const minIndex = bets.indexOf(Math.min(...bets));
  if (round % CONFIG.twistEveryRounds === 0) {
    // force ball to highest bet
    return maxIndex;
  } else {
    // bias to lowest-bet (house moves away from popular bets)
    return minIndex;
  }
}

// Main spin logic
async function startSpin() {
  if (state.isSpinning) return;
  state.isSpinning = true;
  spinBtn.disabled = true;
  predictBtn.disabled = true;
  betArea.setAttribute("aria-hidden", "true");
  // run cup spin animation + timer
  animateCupsSpin();
  runTimer(CONFIG.spinSeconds);

  // during spin, animate ball moving visibly across cups
  const changeInterval = 450; // ms between visible moves
  let elapsed = 0;
  const total = CONFIG.spinSeconds * 1000;
  // select target per rules but show visible movement toward it gradually
  const target = decideBallTarget();
  state.ballTargetDuringSpin = target;

  // create a small loop moving ball among cups to show motion
  const seq = [0, 1, 2, 1]; // simple path to loop through
  let seqIdx = seq.indexOf(state.currentBallIndex);
  if (seqIdx < 0) seqIdx = 0;
  const spinLoop = setInterval(() => {
    seqIdx = (seqIdx + 1) % seq.length;
    animateBallTo(seq[seqIdx], changeInterval - 50);
    elapsed += changeInterval;
    if (elapsed >= total) {
      clearInterval(spinLoop);
    }
  }, changeInterval);

  // wait for spinSeconds
  await new Promise((resolve) =>
    setTimeout(resolve, CONFIG.spinSeconds * 1000 + 40)
  );
  stopTimer();

  // after spin ends, animate final move to decided target (visible)
  animateBallTo(state.ballTargetDuringSpin, 420);

  // end spin
  state.isSpinning = false;
  spinBtn.disabled = false;
  // betting enabled now
  betArea.setAttribute("aria-hidden", "false");
  predictBtn.disabled = !state.bets.some((b) => b > 0);
  // update UI state
  saveState();
}

// Reveal (predict)
function revealResult() {
  // show animation: lift cup that contains the ball
  const target = state.ballTargetDuringSpin; // final decided location
  const cups = cupsRow.querySelectorAll(".cup");
  cups.forEach((cup, idx) => {
    if (Number(cup.dataset.index) === target) {
      cup.style.transform = "translateY(-28px) rotate(-6deg) scale(1.03)";
      cup.style.transition = "transform .5s cubic-bezier(.2,.9,.2,1)";
      // create reveal bounce for ball
      const ball = document.getElementById("ball");
      ball.style.transition = "transform .45s cubic-bezier(.34,1.2,.54,1)";
      ball.style.transform += " translateY(-26px)";
      // after a moment, show modal with results
      setTimeout(() => {
        // revert cup and ball subtle
        cup.style.transform = "translateY(0) rotate(0deg)";
        ball.style.transform = ball.style.transform.replace(
          " translateY(-26px)",
          ""
        );
      }, 1200);
    }
  });

  // Compose result text
  const betOnWinning = state.bets[target];
  const otherBets = state.bets
    .map((b, i) => `Cup ${i + 1}: $${b}`)
    .join("<br>");
  // show modal result
  showModal(
    "Round Result",
    `
      <div style="margin-top:8px">
        <strong>Ball was under Cup ${target + 1}</strong><br>
        <div style="margin-top:8px">Bet on that cup: <strong>$${betOnWinning}</strong></div>
        <div style="margin-top:10px; color: #b8d0e8">${otherBets}</div>
      </div>
    `,
    [
      { label: "Next Round", onClick: () => nextRound() },
      { label: "Close", onClick: () => {} },
    ]
  );

  // after reveal, disable predict and show nextRoundBtn
  predictBtn.disabled = true;
  nextBtn.hidden = false;
  // optionally update balance (demo: subtract total bets)
  const totalPlaced = state.bets.reduce((s, a) => s + a, 0);
  state.totalBalance -= totalPlaced;
  saveState();
  updateBetDisplays();
}

// Next round: reset bets (or keep them? requirement says bets persist per round; we'll clear)
function nextRound() {
  state.roundNumber += 1;
  state.bets = [0, 0, 0];
  nextBtn.hidden = true;
  predictBtn.disabled = true;
  roundLabel.textContent = `Round ${state.roundNumber}`;
  updateBetDisplays();
  saveState();
  showToast(`Round ${state.roundNumber} — spin when ready`);
}

// Initial render
function init() {
  loadState();
  createCups();
  buildBetUI();
  updateBetDisplays();
  roundLabel.textContent = `Round ${state.roundNumber}`;
  // place ball where state says or at random if missing
  if (typeof state.currentBallIndex === "number") {
    // wait layout for measurements
    setTimeout(() => placeBallAtIndex(state.currentBallIndex || 0), 40);
  } else {
    state.currentBallIndex = 0;
    setTimeout(() => placeBallAtIndex(0), 40);
  }

  // wire up buttons
  spinBtn.addEventListener("click", () => {
    startSpin().catch((e) => console.error(e));
  });
  predictBtn.addEventListener("click", () => {
    revealResult();
  });
  nextBtn.addEventListener("click", () => nextRound());

  // keyboard accessibility for predict (Enter)
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !predictBtn.disabled) {
      revealResult();
    }
  });
}

// on DOM ready
document.addEventListener("DOMContentLoaded", init);
