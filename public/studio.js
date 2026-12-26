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
    await ready;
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
function stopVoice() {
  if (listening) {
    const old = listening;
    listening = null;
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

// The same ordering UI has five presentation modes. Keep chat and cart mounted.
const looks = [
  ["kitchen", "Home kitchen", "Fraunces", "What are you", "craving?"],
  ["chai", "Midnight chai", "Playfair", "Still", "hungry?"],
  ["canteen", "Canteen", "Baloo", "Kya khana", "hai?"],
  ["press", "Sunday press", "Bitter", "What’s on", "the menu?"],
  ["pixel", "Tiffin club", "Space", "Pick your", "next bite."],
];
const reduce = matchMedia("(prefers-reduced-motion: reduce)");
let tween, anim, frameTimer;
const running = () =>
  !reduce.matches && localStorage.motion !== "off" && !document.hidden;
function starAnimation() {
  // A small original Lottie composition, played as a single accent on entry.
  const key = (t, s) => ({
    t,
    s: [s, s, 100],
    i: { x: [0.5], y: [1] },
    o: { x: [0.4], y: [0] },
  });
  return {
    v: "5.9.0",
    fr: 30,
    ip: 0,
    op: 84,
    w: 80,
    h: 80,
    layers: [
      {
        ty: 4,
        ind: 1,
        ip: 0,
        op: 84,
        st: 0,
        sr: 1,
        ks: {
          o: { a: 0, k: 94 },
          r: { a: 0, k: 32 },
          p: { a: 0, k: [40, 40, 0] },
          a: { a: 0, k: [0, 0, 0] },
          s: { a: 1, k: [key(0, 1), key(27, 105), key(69, 14), key(83, 1)] },
        },
        shapes: [
          {
            ty: "sr",
            sy: 1,
            pt: { a: 0, k: 4 },
            p: { a: 0, k: [0, 0] },
            r: { a: 0, k: 0 },
            or: { a: 0, k: 33 },
            ir: { a: 0, k: 8 },
            os: { a: 0, k: 0 },
            is: { a: 0, k: 0 },
            d: 1,
          },
          {
            ty: "fl",
            c: { a: 0, k: [1, 0.94, 0.56, 1] },
            o: { a: 0, k: 100 },
            r: 1,
          },
        ],
      },
    ],
  };
}
function breathe() {
  tween?.revert();
  anim?.destroy();
  clearInterval(frameTimer);
  root.dataset.motion = running() ? "on" : "off";
  $("motion").checked = running();
  $("motion").disabled = reduce.matches;
  const ascii = $("ascii");
  ascii.textContent = "(  ~  )";
  if (!running()) return;
  if (window.gsap) {
    tween = gsap.context(() => {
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
      );
      gsap.fromTo(
        "h1 em",
        { opacity: 0.86 },
        {
          opacity: 1,
          duration: 3.3,
          repeat: -1,
          yoyo: true,
          ease: "sine.inOut",
        },
      );
    });
  }
  if (window.lottie)
    anim = lottie.loadAnimation({
      container: $("glints"),
      renderer: "svg",
      loop: false,
      autoplay: true,
      animationData: starAnimation(),
    });
  if (root.dataset.look === "pixel") {
    const frames = ["(  ~  )", "( ~ ~ )", "( ~~~ )", "( ~ ~ )"];
    let i = 0;
    frameTimer = setInterval(
      () => (ascii.textContent = frames[i++ % frames.length]),
      400,
    );
  }
}
function paint(key) {
  const [id, , font, title, accent] =
    looks.find((a) => a[0] === key) || looks[0];
  localStorage.look = root.dataset.look = id;
  const image = document.querySelector(".kitchen img");
  image.src = id === "chai" ? "/chai.jpg" : "/kitchen.jpg";
  image.alt =
    id === "chai"
      ? "Chai stall at night in the rain"
      : "A cook stirs curry at dusk";
  const h = document.querySelector("h1");
  h.replaceChildren(
    title,
    document.createElement("br"),
    el(document.createDocumentFragment(), accent, "em"),
  );
  for (const b of $("styles").children)
    b.setAttribute("aria-pressed", String(b.dataset.id === id));
  breathe();
}
el(document.querySelector(".showpiece"), "", "pre").id = "ascii";
for (const [id, name, font] of looks) {
  const b = el($("styles"), "", "button");
  b.dataset.id = id;
  el(b, name, "span").style.fontFamily = font;
  el(b, font, "small");
  b.onclick = () => {
    studio.close();
    const url = new URL(location.href);
    url.searchParams.set("look", id);
    history.replaceState(null, "", url);
    if (document.startViewTransition && running())
      document.startViewTransition(() => paint(id));
    else paint(id);
  };
}
$("looks").onclick = () => studio.showModal();
$("motion").onchange = () => {
  localStorage.motion = $("motion").checked ? "on" : "off";
  breathe();
};
reduce.addEventListener?.("change", breathe);
document.addEventListener("visibilitychange", breathe);
paint(new URLSearchParams(location.search).get("look") || localStorage.look);
