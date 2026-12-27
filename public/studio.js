// Loaded after the chat client. A fragment keeps invitation secrets out of HTTP URLs.
const party = $("party"),
  studio = $("studio"),
  root = document.documentElement;
let invited =
  location.hash.match(/^#join=([a-f0-9-]{36}\.[a-f0-9-]{36})$/i)?.[1] ||
  sessionStorage.guestLink;
if (invited) {
  sessionStorage.guestLink = invited;
  history.replaceState(null, "", location.pathname + location.search);
}
let ownerLink = sessionStorage.ownerLink,
  refreshing = false,
  lastParty = "",
  lastHost = "",
  noticeTimer;
function notify(text) {
  $("toast").textContent = text;
  $("toast").hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => ($("toast").hidden = true), 4000);
}
document
  .querySelectorAll("[data-close]")
  .forEach((b) => (b.onclick = () => b.closest("dialog").close()));
function control(parent, text, fn) {
  const b = el(parent, text, "button");
  b.type = "button";
  b.onclick = async () => {
    if (b.disabled) return;
    b.disabled = true;
    try {
      await fn();
    } catch (e) {
      $("groupNotice").textContent = e.message;
    } finally {
      b.disabled = false;
    }
  };
  return b;
}
function group(action, link, dish_id) {
  return api("group", { action, link, dish_id });
}
function titleGroup() {
  $("invite").classList.toggle("active", Boolean(invited || ownerLink));
  $("invite").querySelector("span").textContent = invited
    ? "Shared cart"
    : ownerLink
      ? "Group live"
      : "Group order";
}
function syncCart(c) {
  if (JSON.stringify(window.currentCart?.items) !== JSON.stringify(c.items)) {
    cart(c);
    document
      .querySelectorAll("#feed .approve")
      .forEach((b) => (b.disabled = true));
    notify("Cart updated. Review the new total before confirming.");
  }
}
function forgetGuest() {
  delete sessionStorage.guestLink;
  invited = null;
  party.close();
  titleGroup();
}
function forgetOwner() {
  delete sessionStorage.ownerLink;
  ownerLink = null;
  titleGroup();
}
async function refreshGroup(force = false) {
  if (refreshing || busy || document.hidden) return;
  const link = invited || ownerLink;
  if (!link || (!party.open && invited)) return;
  refreshing = true;
  try {
    const data = await group("view", link);
    if (link !== (invited || ownerLink)) return;
    if (!invited && !busy) {
      const snapshot = JSON.stringify(data.items);
      if (lastHost !== snapshot) {
        lastHost = snapshot;
        const c = await api("view_cart", {});
        if (!busy && ownerLink === link) syncCart(c);
      }
    }
    if (party.open && (force || lastParty !== JSON.stringify(data)))
      renderGroup(data);
  } catch (e) {
    if (/expired or closed/.test(e.message)) {
      if (ownerLink === link) forgetOwner();
      $("shared").replaceChildren();
      $("options").replaceChildren();
      if (!invited) $("shareTools").replaceChildren();
    }
    if (party.open) $("groupNotice").textContent = e.message;
  } finally {
    refreshing = false;
  }
}
function renderGroup(data) {
  lastParty = JSON.stringify(data);
  $("groupInfo").textContent =
    data.restaurant +
    " · " +
    data.city +
    " · ₹" +
    data.remaining +
    " left. Only the host can place the order.";
  const list = $("shared"),
    menu = $("options");
  list.replaceChildren();
  menu.replaceChildren();
  el(list, "Shared cart · ₹" + data.total, "h3");
  for (const d of data.items)
    el(list, d.quantity + " × " + d.name + " · ₹" + d.quantity * d.price);
  if (!invited) {
    control(list, "Review in chat", () => {
      party.close();
      return send("preview");
    });
    return;
  }
  el(menu, "Add a dish", "h3");
  el(
    menu,
    "Your profile and the host’s limits apply to new dishes. Existing items may contain allergens.",
    "small",
  );
  control(menu, "Edit my dietary profile", () => {
    party.close();
    openForm("profile");
  });
  if (!data.menu.length)
    el(menu, "No matching dishes fit the remaining budget.");
  for (const d of data.menu) {
    const line = el(menu, "", "div", "row option");
    const info = el(line, d.name + " · ₹" + d.price, "div");
    el(
      info,
      d.veg_type + " · " + (d.allergens.join(", ") || "No listed allergens"),
      "small",
    );
    const add = control(line, "+ Add", async () => {
      const link = invited;
      const result = await group("add", link, d.id);
      if (link !== invited) return;
      renderGroup(result);
      cue("cart");
      $("groupNotice").textContent =
        d.name + " added. New total ₹" + result.total;
    });
    add.setAttribute("aria-label", "Add " + d.name);
  }
}
async function showGroup() {
  if ($("basket").classList.contains("open")) drawer(false);
  if (!party.open) party.showModal();
  titleGroup();
  lastParty = "";
  for (const id of ["shared", "options", "shareTools", "groupNotice"])
    $(id).replaceChildren();
  const tools = $("shareTools");
  $("groupHeading").textContent = invited ? "Join the table" : "Group order";
  $("groupInfo").textContent = "Loading your cart…";
  try {
    await connect();
    if (invited) {
      control(tools, "Leave group", forgetGuest);
    } else if (!ownerLink) {
      const c = await api("view_cart", {});
      if (!c.items.length) {
        $("groupInfo").textContent =
          "Start with a dish in your cart. Friends can then add food from the same restaurant.";
        control(tools, "Pick a meal", () => {
          party.close();
          $("fresh").click();
        });
        return;
      }
      $("groupInfo").textContent =
        "Invite friends to add dishes from " +
        c.restaurant +
        ". Anyone with the link can see and add items for one hour. You review the final total.";
      control(tools, "Create invite link", async () => {
        const opened = await group("open");
        sessionStorage.ownerLink = ownerLink = opened.link;
        document
          .querySelectorAll(".approve")
          .forEach((b) => (b.disabled = true));
        await showGroup();
      });
      return;
    } else {
      const url = location.origin + location.pathname + "#join=" + ownerLink;
      const field = el(tools, "", "input");
      field.readOnly = true;
      field.value = url;
      field.setAttribute("aria-label", "Group invite link");
      field.onclick = () => field.select();
      control(tools, "Copy link", async () => {
        field.select();
        try {
          await navigator.clipboard.writeText(url);
          $("groupNotice").textContent =
            "Link copied. Send it to your friends.";
        } catch {
          $("groupNotice").textContent = "Select and copy the link above.";
        }
      });
      if (navigator.share)
        control(tools, "Share", () =>
          navigator.share({ title: "Join my Twiggy order", url }),
        );
      control(tools, "Close link", async () => {
        await group("close");
        forgetOwner();
        party.close();
        notify("Link closed. Your cart is saved.");
      });
    }
    await refreshGroup(true);
  } catch (e) {
    $("groupNotice").textContent = e.message;
  }
}
$("invite").onclick = $("cartShare").onclick = showGroup;
titleGroup();
if (invited) showGroup();
setInterval(() => {
  if (invited || ownerLink) refreshGroup();
}, 5000);

// Short, original percussion effects. No recordings or background music.
let ctx;
const AudioEngine = window.AudioContext || window.webkitAudioContext;
function cue(type) {
  if (!AudioEngine || localStorage.fx !== "yes") return;
  try {
    ctx ??= new AudioEngine();
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    const t = ctx.currentTime;
    const notes =
      type === "cart"
        ? [
            [745, 0.075, 0.35],
            [1520, 0.025, 0.21],
            [2381, 0.008, 0.15],
          ]
        : type === "placed"
          ? [
              [1350, 0.046, 0.52],
              [2305, 0.022, 0.34],
              [3521, 0.01, 0.46],
              [4907, 0.006, 0.23],
            ]
          : [
              [193, 0.082, 0.11],
              [311, 0.041, 0.07],
              [558, 0.018, 0.04],
            ];
    for (const [hz, volume, decay] of notes) {
      const osc = ctx.createOscillator(),
        g = ctx.createGain();
      osc.frequency.setValueAtTime(hz * (type === "tap" ? 1.22 : 1), t);
      osc.frequency.exponentialRampToValueAtTime(hz, t + 0.026);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(volume, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      osc.connect(g).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + decay + 0.01);
    }
  } catch {}
}
function soundSettings() {
  const enabled = localStorage.fx === "yes";
  $("fx").textContent = enabled ? "Sound on" : "Sound off";
  $("fx").setAttribute("aria-pressed", String(enabled));
  $("chimes").checked = enabled;
  const talk = localStorage.talk === "yes";
  $("talk").checked = talk;
  $("sound").setAttribute("aria-pressed", String(talk));
  $("sound")
    .querySelector("path")
    .setAttribute(
      "d",
      "M3 9h4l5-4v14l-5-4H3Z " +
        (talk ? "M16 8q4 4 0 8M19 5q7 7 0 14" : "M16 9l6 6m0-6-6 6"),
    );
  if (!talk) window.speechSynthesis?.cancel();
  $("language").textContent =
    localStorage.lang === "hi" ? "Hinglish" : "English";
  $("locale").value = localStorage.lang === "hi" ? "hi" : "en";
  $("prompt").placeholder =
    localStorage.lang === "hi"
      ? "Kya khana hai?"
      : "Tell Genie what you’d like…";
}
function toggle(key) {
  localStorage[key] = localStorage[key] === "yes" ? "no" : "yes";
  soundSettings();
  if (key === "fx") cue("cart");
}
$("talk").disabled = !window.speechSynthesis;
$("sound").hidden = !window.speechSynthesis;
$("fx").disabled = $("chimes").disabled = !AudioEngine;
$("chimes").onchange = $("fx").onclick = () => toggle("fx");
$("talk").onchange = $("sound").onclick = () => toggle("talk");
document.addEventListener(
  "click",
  (e) => {
    if (e.target.closest("button:not(#fx)")) cue("tap");
  },
  true,
);
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let listening, draft;
// A separate opt-in soundscape. No audio resource or context until a gesture.
const ambience = $("ambience");
ambience.checked = false;
ambience.disabled = !AudioEngine;
let stall;
function stallLoop() {
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(1, rate * 24, rate);
  const samples = buffer.getChannelData(0);
  let low = 0,
    air = 0;
  for (let i = 0; i < samples.length; i++) {
    const noise = Math.random() * 2 - 1;
    low += 0.04 * (noise - low);
    air += 0.48 * (noise - air);
    samples[i] =
      (low + air * 0.19) * (0.8 + 0.14 * Math.sin(((i / rate) * Math.PI) / 4));
  }
  // Scattered drops on the awning, then pairs of glasses touching.
  function ring(time, frequency, decay, level) {
    const start = Math.floor(time * rate);
    for (let i = 0; i < rate * decay * 6; i++) {
      const t = i / rate;
      samples[(start + i) % samples.length] +=
        level * Math.sin(2 * Math.PI * frequency * t) * Math.exp(-t / decay);
    }
  }
  for (let i = 0; i < 920; i++)
    ring(
      Math.random() * 24,
      550 + Math.random() * 2400,
      0.012,
      Math.random() * 0.3,
    );
  for (const time of [3, 3.16, 12.6, 19.8, 20.06]) {
    const hz = 1510 + 160 * Math.random();
    ring(time, hz, 0.083, 0.38);
    ring(time, hz * 2.56, 0.035, 0.19);
  }
  const source = ctx.createBufferSource(),
    volume = ctx.createGain();
  source.buffer = buffer;
  source.loop = true;
  volume.gain.value = 0;
  source.connect(volume).connect(ctx.destination);
  source.start();
  return { source, volume };
}
function mixStall() {
  if (!stall) return;
  const audible = ambience.checked && !document.hidden && !listening;
  stall.volume.gain.setTargetAtTime(
    audible ? 0.075 : 0,
    ctx.currentTime,
    audible ? 0.35 : 0.025,
  );
  if (!ambience.checked) {
    stall.source.stop(ctx.currentTime + 0.2);
    stall = null;
  }
}
ambience.onchange = async () => {
  try {
    if (ambience.checked) {
      ctx ??= new AudioEngine();
      await ctx.resume();
      if (ambience.checked) stall ??= stallLoop();
    }
    mixStall();
  } catch {
    ambience.checked = false;
    mixStall();
    $("voiceStatus").textContent = "Ambience unavailable in this browser.";
  }
};
document.addEventListener("visibilitychange", mixStall);

function stopVoice() {
  if (listening) {
    const old = listening;
    listening = null;
    mixStall();
    old.abort();
    $("mic").setAttribute("aria-pressed", "false");
    $("voiceStatus").textContent = "";
  }
}
window.stopVoice = stopVoice;
function chooseLanguage(lang) {
  stopVoice();
  localStorage.lang = lang;
  soundSettings();
}
$("language").onclick = () =>
  chooseLanguage(localStorage.lang === "hi" ? "en" : "hi");
$("locale").onchange = () => chooseLanguage($("locale").value);
soundSettings();
$("mic").onclick = () => {
  const status = $("voiceStatus");
  if (!Recognition) {
    status.textContent =
      "Speech recognition isn’t available here. Try Chrome or use keyboard dictation.";
    return;
  }
  if (listening) {
    listening.stop();
    return;
  }
  window.speechSynthesis?.cancel();
  const r = (listening = new Recognition());
  mixStall();
  draft = $("prompt").value.trim();
  r.lang = localStorage.lang === "hi" ? "hi-IN" : "en-IN";
  r.interimResults = true;
  r.continuous = false;
  r.maxAlternatives = 1;
  let heard = false;
  r.onstart = () => {
    if (listening !== r) return;
    $("mic").setAttribute("aria-pressed", "true");
    status.textContent =
      r.lang === "hi-IN" ? "Boliyé… Tap to stop." : "Listening… Tap to stop.";
  };
  r.onresult = (e) => {
    if (listening !== r) return;
    const transcript = Array.from(e.results, (x) => x[0].transcript)
      .join(" ")
      .trim();
    heard = !!transcript;
    $("prompt").value = [draft, transcript]
      .filter(Boolean)
      .join(" ")
      .slice(0, 500);
  };
  r.onerror = (e) => {
    if (listening !== r) return;
    status.textContent =
      {
        "not-allowed": "Allow microphone access in browser settings.",
        "audio-capture": "No microphone found.",
        "no-speech": "I didn’t catch that. Tap the mic to retry.",
        network: "Voice connection failed. Try again or type.",
      }[e.error] || "Voice input stopped. Check the transcript.";
  };
  r.onend = () => {
    if (listening !== r) return;
    listening = null;
    mixStall();
    $("mic").setAttribute("aria-pressed", "false");
    if (status.textContent.includes("Tap to stop"))
      status.textContent = heard
        ? "Check your words, then tap send."
        : "Try again or type a message.";
    $("prompt").focus();
  };
  try {
    r.start();
  } catch {
    listening = null;
    mixStall();
    status.textContent = "Voice unavailable. Try typing instead.";
  }
};
$("prompt").addEventListener("input", () => {
  stopVoice();
  $("voiceStatus").textContent = "";
});
window.addEventListener("genie-reply", ({ detail: { text, kind } }) => {
  $("voiceStatus").textContent = "";
  if (kind === "placed") {
    cue("placed");
    forgetOwner();
  }
  if (kind === "preview") cue("cart");
  if (kind === "cleared") forgetOwner();
  if (localStorage.talk !== "yes" || !window.speechSynthesis) return;
  const speech = new SpeechSynthesisUtterance(
    text.replaceAll("₹", " rupees ").replaceAll("×", " times "),
  );
  speech.lang = localStorage.lang === "hi" ? "hi-IN" : "en-IN";
  const voice = speechSynthesis.getVoices().find((v) => v.lang === speech.lang);
  if (voice) speech.voice = voice;
  speech.rate = 0.97;
  speech.onerror = (e) => {
    if (!["canceled", "interrupted"].includes(e.error))
      notify("Read aloud is unavailable for this voice.");
  };
  speechSynthesis.cancel();
  speechSynthesis.speak(speech);
});

// Midnight Chai is the only presentation, including for old bookmarks.
localStorage.removeItem("look");
const cleanURL = new URL(location.href);
if (cleanURL.searchParams.has("look")) {
  cleanURL.searchParams.delete("look");
  history.replaceState(null, "", cleanURL);
}
$("settingsButton").onclick = () => studio.showModal();

// Coordinates are in the 1536 × 1024 print. Match the centered object-fit crop.
const canvas = $("monsoon"),
  brush = canvas.getContext("2d");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const hint = el($("motion").parentElement, "", "small", "motionHint");
$("motion").parentElement.after(hint);
let frame = 0,
  lastDraw = 0,
  ambient,
  visible = true;
const tau = Math.PI * 2;
const drops = Array.from({ length: 420 }, (_, i) => ({
  x: Math.random() * 1660,
  y: Math.random() * 1120,
  speed: 440 + Math.random() * 280 + (i % 3) * 275,
  length: 8 + Math.random() * 15 + (i % 3) * 9,
}));
const puddles = Array.from({ length: 62 }, (_, i) => ({
  x: Math.random() * 1536,
  y: 917 + Math.random() * 104,
  phase: Math.random(),
  speed: 0.65 + (i % 7) * 0.09,
}));
function resizeScene() {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h || !brush) return;
  const ratio = Math.min(1.65, window.devicePixelRatio || 1);
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  const scale = Math.max(canvas.width / 1536, canvas.height / 1024);
  brush.setTransform(
    scale,
    0,
    0,
    scale,
    (canvas.width - 1536 * scale) / 2,
    (canvas.height - 1024 * scale) / 2,
  );
}
function glow(x, y, r, strength) {
  const g = brush.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, "#fff6ae");
  g.addColorStop(0.24, "#ffb738a0");
  g.addColorStop(1, "#ff730000");
  brush.globalAlpha = strength;
  brush.fillStyle = g;
  brush.fillRect(x - r, y - r, r * 2, r * 2);
}
function lamplight(t) {
  brush.globalCompositeOperation = "lighter";
  for (const [x, y, phase] of [
    [405, 437, 2],
    [551, 421, 0],
    [969, 445, 4],
    [64, 291, 1],
    [1457, 373, 5],
  ]) {
    const pulse =
      0.46 +
      0.12 * Math.sin(3.2 * t + phase) +
      0.07 * Math.sin(7.13 * t + phase * 3) +
      0.04 * Math.sin(15 * t + phase);
    glow(x, y, 115, pulse);
    glow(x, y, 45, pulse * 0.75);
  }
  glow(740, 608, 65, 0.22 + 0.07 * Math.sin(5 * t));
  brush.globalCompositeOperation = "source-over";
}
function steam(t, x, y, height, phase) {
  // Each ribbon widens and drifts as it rises. Feather the edge with overlapping strokes.
  for (let strand = 0; strand < 2; strand++) {
    const clock = t * 0.94 + phase + strand * 2.3;
    const gradient = brush.createLinearGradient(x, y, x, y - height);
    gradient.addColorStop(0, "#fff4c088");
    gradient.addColorStop(0.38, "#fff8dfb0");
    gradient.addColorStop(1, "#ffe7bc00");
    brush.strokeStyle = gradient;
    brush.lineCap = "round";
    brush.beginPath();
    for (let i = 0; i <= 46; i++) {
      const u = i / 46;
      const drift =
        Math.sin(u * 9 - clock * 2.2) * (3 + u * 14) +
        u * 12 * Math.sin(clock) +
        strand * 5;
      brush.lineTo(x + drift, y - u * height);
    }
    for (const [width, opacity] of [
      [18, 0.08],
      [10, 0.14],
      [4, 0.24],
    ]) {
      brush.lineWidth = width;
      brush.globalAlpha = opacity * (0.78 + 0.2 * Math.sin(clock));
      brush.stroke();
    }
  }
}
function rain(t) {
  brush.strokeStyle = "#d0e4ff";
  for (let layer = 0; layer < 3; layer++) {
    brush.lineWidth = [0.85, 1.15, 1.65][layer];
    brush.globalAlpha = [0.29, 0.36, 0.24][layer];
    brush.beginPath();
    for (let i = layer; i < drops.length; i += 3) {
      const d = drops[i],
        y = ((t * d.speed + d.y) % 1120) - 52;
      const x = d.x - y * 0.072 + Math.sin(t * 0.75) * 6;
      // Keep the shaded interior dry. Only a few near drops cross the awning.
      if (x > 165 && x < 1175 && y > 190 && y < 905 && (layer !== 2 || i % 5))
        continue;
      brush.moveTo(x, y);
      brush.lineTo(x - 0.072 * d.length, y + d.length);
    }
    brush.stroke();
  }
  brush.lineWidth = 1.55;
  for (const p of puddles) {
    const u = (t * p.speed + p.phase) % 1;
    brush.globalAlpha = 0.56 * (1 - u) ** 2;
    brush.strokeStyle = p.x > 540 && p.x < 950 ? "#ffdc87" : "#c9dcff";
    brush.beginPath();
    brush.ellipse(p.x, p.y, 2 + u * 26, 0.55 + u * 4, 0, 0, tau);
    brush.stroke();
  }
  brush.globalAlpha = 1;
}
// Rig the print at the cuff. Cache the wall and shirt exposed by the lift.
const print = canvas.previousElementSibling;
let rig;
function preparePour() {
  const arm = new Path2D(
    "M587 474 Q587 468 595 457 C605 433 621 429 644 409 Q659 389 674 391 Q692 388 692 402 L704 399 Q712 414 709 431 L703 436 L683 436 Q678 443 675 436 L665 436 Q662 435 661 428 L655 428 Q643 438 634 461 Q631 481 612 494 Q591 486 587 474Z",
  );
  const plate = document.createElement("canvas");
  plate.width = 160;
  plate.height = 185;
  const b = plate.getContext("2d");
  b.translate(-578, -385);
  b.save();
  b.clip(
    new Path2D(
      "M588 467 L600 437 L668 385 L713 389 L716 445 L657 446 L637 456 L632 465 L610 482Z",
    ),
  );
  b.drawImage(print, 715, 396, 29, 60, 585, 385, 135, 98);
  b.restore();
  // Sample beside the baked-in stream, keeping the shirt seam in place.
  for (let y = 428; y < 570; y++) {
    const x =
      y < 483 ? 705 + 15 * Math.sqrt((y - 428) / 55) : 720 + (y - 483) * 0.092;
    b.drawImage(print, Math.round(x + 6), y, 6, 1, x - 6, y, 12, 1);
  }
  return { arm, plate };
}
function pour(t) {
  if (!print.naturalWidth || !window.Path2D) return;
  rig ??= preparePour();
  const angle = -0.073 * (1 - Math.cos(t * 1.28));
  brush.save();
  brush.drawImage(rig.plate, 578, 385);
  brush.save();
  brush.translate(612, 478);
  brush.rotate(angle);
  brush.translate(-612, -478);
  brush.clip(rig.arm);
  brush.drawImage(print, 580, 385, 140, 115, 580, 385, 140, 115);
  brush.restore();
  // Rotate the lip around the same pivot. Gravity accelerates the falling tea.
  const x = 612 + 93 * Math.cos(angle) + 47 * Math.sin(angle);
  const y = 478 + 93 * Math.sin(angle) - 47 * Math.cos(angle);
  const end = 729 + Math.sin(4 * t);
  brush.lineCap = "round";
  for (const [width, color, offset] of [
    [5.6, "#c36322", 0],
    [4.7, "#ffa339", 0],
    [1.3, "#ffe5a5", -1],
  ]) {
    brush.beginPath();
    brush.moveTo(x + offset, y);
    brush.quadraticCurveTo((x + end) / 2 + offset, y + 9, end + offset, 571);
    brush.lineWidth = width;
    brush.strokeStyle = color;
    if (offset) {
      brush.setLineDash([12, 14, 3, 24]);
      brush.lineDashOffset = -t * 212;
    }
    brush.stroke();
  }
  brush.fillStyle = "#ffe5aa";
  for (let i = 0; i < 6; i++) {
    const u = (t * 2.8 + i / 6) % 1;
    brush.globalAlpha = 1 - u;
    brush.beginPath();
    brush.arc(
      end + (i % 2 ? 1 : -1) * u * (7 + i),
      571 - 24 * u * (1 - u),
      1.35,
      0,
      tau,
    );
    brush.fill();
  }
  brush.restore();
}
function animateScene(now) {
  frame = requestAnimationFrame(animateScene);
  if (now - lastDraw < 32) return;
  lastDraw = now;
  const t = now / 1000;
  brush.clearRect(0, 0, 1536, 1024);
  pour(t);
  lamplight(t);
  steam(t, 468, 537, 121, 0);
  steam(t, 733, 592, 88, 3);
  steam(t, 962, 562, 102, 1.6);
  rain(t);
}
function syncMotion() {
  cancelAnimationFrame(frame);
  ambient?.revert();
  brush?.clearRect(0, 0, 1536, 1024);
  const enabled = !reduced.matches && localStorage.motion !== "off";
  root.dataset.motion = enabled ? "on" : "off";
  $("motion").checked = enabled;
  $("motion").disabled = reduced.matches;
  hint.textContent = reduced.matches
    ? "Your device has reduced motion enabled."
    : "";
  hint.hidden = !reduced.matches;
  if (!enabled || !visible || document.hidden) return;
  if (brush && canvas.clientWidth) {
    resizeScene();
    frame = requestAnimationFrame(animateScene);
  }
  if (window.gsap)
    ambient = gsap.context(() =>
      gsap.fromTo(
        "#choices svg",
        { y: 0 },
        {
          y: -3,
          duration: 2.2,
          stagger: 0.25,
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
        },
      ),
    );
}
$("motion").onchange = () => {
  localStorage.motion = $("motion").checked ? "on" : "off";
  syncMotion();
};
reduced.addEventListener?.("change", syncMotion);
document.addEventListener("visibilitychange", syncMotion);
if (window.ResizeObserver) new ResizeObserver(syncMotion).observe(canvas);
else window.addEventListener("resize", syncMotion);
if (window.IntersectionObserver)
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    syncMotion();
  }).observe(canvas);
syncMotion();
