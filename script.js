// ═══════════════════════════════════════════════════════
// ⏱️ COUNTDOWN-DATUM – hier ändern!
// ═══════════════════════════════════════════════════════
const COUNTDOWN_DATE = "2027-01-24"; // Format: JJJJ-MM-TT · Ziel ist 00:00 Uhr in Deutschland.
const URGENT_THRESHOLD = 30;        // Countdown wird in den letzten 30 Sekunden rot.

// 🔑 SECRET CODE – SHA-256 HASH
// To change the eight-digit code, replace this string with its SHA-256 hex digest.
const SECRET_HASH = "b7d13f4ed8c7b7e9490325a99f185292ce8d78514fe9550317d2fdb095aa3838";
// ═══════════════════════════════════════════════════════

const CODE_LENGTH = 8;
const SHAKE_DURATION = 500;
const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
const game = document.querySelector("#game");
const success = document.querySelector("#success");
const layout = document.querySelector("#game-layout");
const countdownFields = ["days", "hours", "minutes", "seconds"]
  .map(unit => document.querySelector(`#countdown-${unit}`));
const codeInput = document.querySelector("#code-input");
const keypad = document.querySelector("#keypad");
const keys = new Map([...keypad.querySelectorAll("button")].map(button => [button.dataset.key, button]));
const status = document.querySelector("#status");
const badge = document.querySelector("#armed-badge");
const flash = document.querySelector("#flash");
const soundToggle = document.querySelector("#sound-toggle");
const soundLabel = document.querySelector("#sound-label");
const stage = document.querySelector("#device-view");
const modelControls = document.querySelector("#model-controls");
const modelLoading = document.querySelector("#model-loading");
const fallback = document.querySelector("#fallback");
const prop = document.querySelector("#prop");
const propConsole = document.querySelector("#prop-console");
const propDisplay = document.querySelector("#prop-display");
const propCode = document.querySelector("#prop-code");
const canvas = document.querySelector("#model-canvas");

const deadline = berlinMidnight(COUNTDOWN_DATE);
let phase = "armed";
let secondsLeft = -1;
let nextTick = 0;
let urgent = false;
let clockLoop;
let shakeSince = -Infinity;
let heldKey;
const keyPulses = new Map();

function setStatus(message, tone = "neutral") {
  status.parentElement.dataset.tone = tone;
  status.textContent = message;
}

function setPhase(nextPhase) {
  phase = nextPhase;
  codeInput.readOnly = phase !== "armed";
  codeInput.setAttribute("aria-invalid", String(phase === "wrong"));
  for (const button of keys.values()) {
    button.setAttribute("aria-disabled", String(phase !== "armed"));
  }
  modelView?.drawScreen();
}

function drawCode() {
  propCode.textContent = codeInput.value.padEnd(CODE_LENGTH, "·");
  modelView?.drawScreen();
}

function showFlash(kind) {
  flash.className = "flash";
  // Flush the old animation so consecutive flashes can restart it.
  void flash.offsetWidth;
  flash.classList.add(kind);
}

function berlinMidnight(date) {
  const utcMidnight = Date.parse(`${date}T00:00:00Z`);
  if (!Number.isFinite(utcMidnight) || new Date(utcMidnight).toISOString().slice(0, 10) !== date) {
    return NaN;
  }
  // Berlin changes between standard and summer time later in the night.
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Berlin",
    timeZoneName: "longOffset",
  });
  const offset = formatter.formatToParts(utcMidnight).find(part => part.type === "timeZoneName").value;
  return Date.parse(`${date}T00:00:00${offset.slice(3)}`);
}

function updateClock() {
  const previousSeconds = secondsLeft;
  const nextSeconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  const now = performance.now();

  if (nextSeconds !== secondsLeft) {
    secondsLeft = nextSeconds;
    const values = [
      Math.floor(secondsLeft / 86400),
      Math.floor(secondsLeft / 3600) % 24,
      Math.floor(secondsLeft / 60) % 60,
      secondsLeft % 60,
    ];
    countdownFields.forEach((field, index) => {
      field.textContent = String(values[index]).padStart(2, "0");
    });
    urgent = secondsLeft > 0 && secondsLeft <= URGENT_THRESHOLD;
    layout.classList.toggle("is-urgent", urgent);
  }

  if (secondsLeft === 0) {
    window.clearInterval(clockLoop);
    layout.classList.add("is-expired");
    badge.dataset.state = "elapsed";
    badge.textContent = "TIME UP";
    if (previousSeconds > 0) {
      showFlash("is-blast");
      stopSounds();
      explosion();
    }
    return;
  }

  if (now >= nextTick) {
    tone(urgent ? 900 : 680, .045, "sine", 0, urgent ? .15 : .095);
    nextTick = now + (urgent ? 250 : 1000);
  }
}

function startClock() {
  if (!Number.isFinite(deadline)) {
    console.warn("COUNTDOWN_DATE must be a valid date in YYYY-MM-DD format.");
    return;
  }
  nextTick = performance.now() + 1000;
  clockLoop = window.setInterval(updateClock, 40);
  updateClock();
}

function defuse() {
  window.clearInterval(clockLoop);
  setPhase("defused");
  urgent = false;
  layout.classList.remove("is-urgent");
  badge.dataset.state = "defused";
  badge.textContent = "✔ DEFUSED";
  setStatus("✔ BOMB DEFUSED", "success");
  stopSounds();
  [523.25, 659.25, 783.99, 1046.5].forEach((frequency, index) => {
    tone(frequency, index === 3 ? .36 : .17, "sine", index * .145, .39);
  });

  window.setTimeout(() => {
    game.classList.add("is-leaving");
    window.setTimeout(() => {
      stopView();
      game.hidden = true;
      success.hidden = false;
      window.scrollTo({ top: 0, behavior: "instant" });
      document.querySelector("#birthday-title").focus({ preventScroll: true });
      launchConfetti();
    }, motion.matches ? 0 : 350);
  }, 800);
}

function rejectCode() {
  setPhase("wrong");
  setStatus("WRONG CODE – TRY AGAIN", "error");
  shakeSince = performance.now();
  showFlash("is-wrong");
  [132, 111, 91].forEach((frequency, index) => {
    tone(frequency, .105, "sawtooth", index * .13, .3);
  });

  window.setTimeout(() => {
    codeInput.value = "";
    setPhase("armed");
    drawCode();
    setStatus("AWAITING 8-DIGIT CODE");
  }, 1200);
}

async function submitCode() {
  const digits = codeInput.value;
  if (digits.length !== CODE_LENGTH) {
    setStatus("ENTER ALL 8 DIGITS", "notice");
    return;
  }

  const input = new TextEncoder().encode(digits);
  setPhase("checking");
  let hash;
  try {
    const digest = await window.crypto.subtle.digest("SHA-256", input);
    hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  } catch (error) {
    if (phase !== "checking") return;
    console.warn("Code validation requires Web Crypto on localhost or HTTPS.", error);
    codeInput.value = "";
    setPhase("armed");
    drawCode();
    setStatus("OPEN THIS PAGE ON LOCALHOST OR HTTPS", "notice");
    return;
  }

  if (phase !== "checking") return;

  if (hash === SECRET_HASH) {
    defuse();
  } else {
    rejectCode();
  }
}

function acceptInput() {
  drawCode();
  setStatus("AWAITING 8-DIGIT CODE");
  if (codeInput.value.length === CODE_LENGTH) void submitCode();
}

function useKey(key) {
  if (phase !== "armed") return;
  pulseKey(key === "Backspace" ? "Clear" : key);
  tone(880, .08, "square", 0, .18);
  if (key === "Enter") {
    void submitCode();
    return;
  }

  const { selectionStart, selectionEnd, value } = codeInput;
  const hasSelection = selectionStart !== selectionEnd;
  const start = hasSelection ? selectionStart : value.length;
  const end = hasSelection ? selectionEnd : value.length;
  if (key === "Clear") {
    codeInput.value = "";
  } else if (key === "Backspace") {
    codeInput.setRangeText("", hasSelection ? start : Math.max(0, start - 1), end, "end");
  } else if (value.length - (end - start) < CODE_LENGTH) {
    codeInput.setRangeText(key, start, end, "end");
  }
  acceptInput();
}

function syncNativeInput(event) {
  if (phase !== "armed") return;
  const { value, selectionStart } = codeInput;
  const digits = value.replace(/[^0-9]/g, "").slice(0, CODE_LENGTH);
  if (digits !== value) {
    const caret = value.slice(0, selectionStart).replace(/[^0-9]/g, "").length;
    codeInput.value = digits;
    codeInput.setSelectionRange(caret, caret);
  }
  const typed = event.data?.match(/[0-9]/g)?.at(-1);
  if (typed) pulseKey(typed);
  else if (event.inputType?.startsWith("delete")) pulseKey("Clear");
  tone(880, .08, "square", 0, .18);
  acceptInput();
}

codeInput.addEventListener("input", event => {
  if (!event.isComposing) syncNativeInput(event);
});
codeInput.addEventListener("compositionend", syncNativeInput);

function pulseKey(key) {
  const button = keys.get(key);
  if (!button) return;
  const pulse = performance.now();
  keyPulses.set(key, pulse);
  button.classList.add("is-pressed");
  window.setTimeout(() => {
    if (keyPulses.get(key) === pulse) button.classList.remove("is-pressed");
  }, 180);
}

keypad.addEventListener("pointerdown", event => {
  const button = event.target.closest("button[data-key]");
  if (button && event.button === 0 && phase === "armed") {
    heldKey = { key: button.dataset.key, pointerId: event.pointerId };
    pulseKey(heldKey.key);
  }
});

function releaseKey(event) {
  if (heldKey?.pointerId === event.pointerId) heldKey = undefined;
}
document.addEventListener("pointerup", releaseKey);
document.addEventListener("pointercancel", releaseKey);

keypad.addEventListener("click", event => {
  const button = event.target.closest("button[data-key]");
  if (button) useKey(button.dataset.key);
});

document.addEventListener("keydown", event => {
  if (game.hidden || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
  const key = event.key;
  const isDigit = /^[0-9]$/.test(key);
  if (!isDigit && !["Enter", "Backspace", "Delete", "Escape", "*", "#"].includes(key)) return;

  // Let the text field handle typing, caret movement and editing natively.
  if (event.target === codeInput && (isDigit || key === "Backspace" || key === "Delete")) return;
  // Keep native keyboard activation for a button reached with Tab.
  if (key === "Enter" && event.target.matches?.("button:focus-visible")) return;
  event.preventDefault();
  if (event.repeat || phase !== "armed") return;

  const action = { Delete: "Clear", Escape: "Clear", "*": "Clear", "#": "Enter" }[key] ?? key;
  useKey(action);
});

let audio;
let master;
let soundEnabled = true;
const voices = new Set();

function unlockAudio() {
  if (!soundEnabled) return;
  try {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    if (!audio) {
      audio = new Audio();
      master = audio.createGain();
      master.gain.value = .32;
      master.connect(audio.destination);
    }
    if (audio.state === "suspended" || audio.state === "interrupted") {
      void audio.resume().catch(() => {});
    }
  } catch (error) {
    console.warn("Sound effects are unavailable.", error);
  }
}

document.addEventListener("pointerdown", unlockAudio, { capture: true });
document.addEventListener("keydown", unlockAudio, { capture: true });
soundToggle.addEventListener("click", () => {
  soundEnabled = !soundEnabled;
  soundToggle.setAttribute("aria-pressed", String(soundEnabled));
  soundLabel.textContent = soundEnabled ? "SOUND ON" : "SOUND OFF";
  if (soundEnabled) {
    unlockAudio();
  } else {
    stopSounds();
  }
});

function playVoice(source, nodes, start, end) {
  voices.add(source);
  source.onended = () => {
    voices.delete(source);
    source.disconnect();
    nodes.forEach(node => node.disconnect());
  };
  source.start(start);
  source.stop(end);
}

function stopSounds() {
  for (const source of voices) source.stop();
  voices.clear();
}

function tone(frequency, duration, waveform, delay = 0, volume = .2) {
  if (!soundEnabled || audio?.state !== "running") return;
  const start = audio.currentTime + delay;
  const oscillator = audio.createOscillator();
  const envelope = audio.createGain();
  oscillator.type = waveform;
  oscillator.frequency.value = frequency;
  envelope.gain.setValueAtTime(.001, start);
  envelope.gain.exponentialRampToValueAtTime(volume, start + .008);
  envelope.gain.exponentialRampToValueAtTime(.001, start + duration);
  oscillator.connect(envelope).connect(master);
  playVoice(oscillator, [envelope], start, start + duration);
}

function explosion() {
  if (!soundEnabled || audio?.state !== "running") return;
  const start = audio.currentTime;
  const duration = 1.5;
  const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * duration), audio.sampleRate);
  const noise = buffer.getChannelData(0);
  for (let index = 0; index < noise.length; index++) noise[index] = Math.random() * 2 - 1;
  const source = audio.createBufferSource();
  const filter = audio.createBiquadFilter();
  const envelope = audio.createGain();
  source.buffer = buffer;
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(760, start);
  filter.frequency.exponentialRampToValueAtTime(55, start + duration);
  envelope.gain.setValueAtTime(.001, start);
  envelope.gain.exponentialRampToValueAtTime(.9, start + .035);
  envelope.gain.exponentialRampToValueAtTime(.001, start + duration);
  source.connect(filter).connect(envelope).connect(master);
  playVoice(source, [filter, envelope], start, start + duration);
}

const modelRequest = new AbortController();
let modelView;
let viewFrame;
let viewStopped = false;
let lastFrame = performance.now();
let yaw = 0;
let pitch = 0;
let pointerInView = false;

stage.addEventListener("pointerenter", event => {
  pointerInView = event.pointerType === "mouse";
});
stage.addEventListener("pointerleave", () => { pointerInView = false; });

function makeModelControls(THREE, model) {
  let body;
  let glass;
  model.traverse(node => {
    if (!node.isMesh) return;
    if (node.name.endsWith("body_hd")) body = node;
    if (node.name.endsWith("c4_screen")) glass = node;
  });
  if (!body || !glass) throw new Error("The CS2 keypad and LCD meshes are missing.");

  const positions = body.geometry.getAttribute("position");
  const colors = new THREE.BufferAttribute(new Float32Array(positions.count * 3).fill(1), 3);
  body.geometry.setAttribute("color", colors);
  body.material.vertexColors = true;
  body.material.needsUpdate = true;

  const keycaps = [...keys].map(([key, button], index) => ({
    key, button, vertices: [], depth: 0, tint: 0,
    // Centers of the original caps, in the body mesh's local coordinates.
    x: .01709 - index % 3 * .01844,
    z: -.02119 - Math.floor(index / 3) * .01715,
  }));
  for (let index = 0; index < positions.count; index++) {
    const y = positions.getY(index);
    if (y < .04050 || y > .04224) continue;
    const x = positions.getX(index);
    const z = positions.getZ(index);
    const cap = keycaps.find(key => Math.abs(x - key.x) <= .00537 && Math.abs(z - key.z) <= .00478);
    cap?.vertices.push({ index, y });
  }
  if (keycaps.some(cap => cap.vertices.length !== 30)) {
    throw new Error("Could not match all 12 keys in the CS2 model.");
  }

  const glassPos = glass.geometry.getAttribute("position");
  glass.geometry.computeBoundingBox();
  const { min, max } = glass.geometry.boundingBox;
  const glassUV = new THREE.BufferAttribute(new Float32Array(glassPos.count * 2), 2);
  for (let index = 0; index < glassPos.count; index++) {
    glassUV.setXY(index,
      (max.x - glassPos.getX(index)) / (max.x - min.x),
      (glassPos.getZ(index) - min.z) / (max.z - min.z));
  }
  glass.geometry.setAttribute("uv", glassUV);

  const lcd = document.createElement("canvas");
  lcd.width = 940;
  lcd.height = 200;
  const display = lcd.getContext("2d");
  const texture = new THREE.CanvasTexture(lcd);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const glassMaterial = new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
  glass.material = glassMaterial;

  function drawScreen() {
    const alert = phase === "wrong";
    const accent = alert ? "#ff7a6a" : phase === "defused" ? "#bcff90" : "#ffe4a1";
    display.fillStyle = alert ? "#2b100c" : "#101d10";
    display.fillRect(0, 0, lcd.width, lcd.height);
    display.fillStyle = accent;
    display.fillRect(0, 0, lcd.width, 6);
    display.textBaseline = "middle";
    display.textAlign = "center";
    display.font = "bold 130px monospace";
    const message = phase === "defused" ? "DEFUSED" : propCode.textContent;
    display.fillText(message, lcd.width / 2, 102, 850);
    texture.needsUpdate = true;
  }

  const point = new THREE.Vector3();

  function placeControl(element, mesh, camera, width, height, xMin, xMax, y, zMin, zMax) {
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    for (const x of [xMin, xMax]) {
      for (const z of [zMin, zMax]) {
        point.set(x, y, z).applyMatrix4(mesh.matrixWorld).project(camera);
        const px = (point.x + 1) * width / 2;
        const py = (1 - point.y) * height / 2;
        left = Math.min(left, px);
        right = Math.max(right, px);
        top = Math.min(top, py);
        bottom = Math.max(bottom, py);
      }
    }
    const bounds = [left, top, right - left, bottom - top].map(value => Math.round(value * 4) / 4);
    const previous = element.projectedBounds;
    if (previous?.every((value, index) => value === bounds[index])) return;
    element.projectedBounds = bounds;
    ["--control-x", "--control-y", "--control-width", "--control-height"].forEach((name, index) => {
      element.style.setProperty(name, `${bounds[index]}px`);
    });
  }

  function update(now, ease, reduced, camera, width, height) {
    let changed = false;
    for (const cap of keycaps) {
      const pressed = (heldKey?.key === cap.key && phase === "armed")
        || now - (keyPulses.get(cap.key) ?? -Infinity) < 135;
      const depth = pressed && !reduced ? .00088 : 0;
      const tint = pressed ? 1 : 0;
      if (cap.depth !== depth || cap.tint !== tint) {
        cap.depth += (depth - cap.depth) * ease;
        cap.tint += (tint - cap.tint) * ease;
        if (Math.abs(cap.depth - depth) < .00001) cap.depth = depth;
        if (Math.abs(cap.tint - tint) < .01) cap.tint = tint;
        for (const vertex of cap.vertices) {
          positions.setY(vertex.index, vertex.y - cap.depth);
          colors.setXYZ(vertex.index, 1 - cap.tint * .44, 1, 1 - cap.tint * .55);
        }
        changed = true;
      }
      placeControl(cap.button, body, camera, width, height,
        cap.x - .009, cap.x + .009, .04222, cap.z - .00835, cap.z + .00835);
    }
    if (changed) {
      positions.needsUpdate = true;
      colors.needsUpdate = true;
    }
    placeControl(codeInput, glass, camera, width, height, min.x, max.x, max.y, min.z, max.z);
  }

  drawScreen();
  return { drawScreen, update, dispose: () => { texture.dispose(); glassMaterial.dispose(); } };
}

async function loadModel() {
  const assetURL = new URL("./c4_bomb.glb", import.meta.url);
  let bytes;
  try {
    const response = await fetch(assetURL, { signal: modelRequest.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    bytes = await response.arrayBuffer();
  } catch {
    if (!viewStopped) {
      showFallback();
      console.warn("c4_bomb.glb not found – using CSS fallback bomb. See Step 0 in the prompt.");
    }
    return;
  }

  try {
    const [THREE, { GLTFLoader }] = await Promise.all([
      import("three"),
      import("three/addons/loaders/GLTFLoader.js"),
    ]);
    const { scene: model } = await new GLTFLoader().parseAsync(bytes, new URL(".", assetURL).href);
    if (viewStopped) return;

    const bounds = new THREE.Box3().setFromObject(model);
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    if (bounds.isEmpty() || !Number.isFinite(sphere.radius) || sphere.radius <= 0) {
      throw new Error("The GLB has no visible model bounds.");
    }

    const pivot = new THREE.Group();
    model.position.sub(sphere.center);
    pivot.add(model);
    const radius = .73;
    pivot.scale.setScalar(radius / sphere.radius);
    const scene = new THREE.Scene();
    scene.add(pivot, new THREE.AmbientLight("#00ff41", .24));
    scene.add(new THREE.HemisphereLight("#e4f3dd", "#333c2e", .8));

    const keyLight = new THREE.DirectionalLight("#ffffff", 2.3);
    keyLight.position.set(3, 4, -4);
    const point = new THREE.PointLight("#00ff41", .8);
    point.position.set(0, 1.4, -.8);
    scene.add(keyLight, point);

    const controls = makeModelControls(THREE, model);
    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    const camera = new THREE.PerspectiveCamera(45, 1, .01, 30);
    let width = 0;
    let height = 0;
    function resize() {
      width = stage.clientWidth;
      height = stage.clientHeight;
      if (!width || !height) return;
      camera.aspect = width / height;
      const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
      const limitingAngle = Math.min(halfFov, Math.atan(Math.tan(halfFov) * camera.aspect));
      const aspectBlend = THREE.MathUtils.clamp((camera.aspect - .86) / .3, 0, 1);
      const framing = THREE.MathUtils.lerp(.65, .85, aspectBlend);
      const distance = radius * framing / Math.sin(limitingAngle);
      // Face the original legends so the keys read 1–9 from top to bottom.
      camera.position.set(0, distance * .969, distance * -.247);
      camera.lookAt(0, 0, 0);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      renderer.setSize(width, height, false);
    }
    const observer = new ResizeObserver(resize);
    modelView = { renderer, scene, camera, pivot, point, observer, ...controls,
      update: (now, ease, reduced) => controls.update(now, ease, reduced, camera, width, height) };
    canvas.addEventListener("webglcontextlost", () => {
      if (viewStopped) return;
      showFallback();
      console.warn("WebGL context lost – using CSS fallback bomb.");
    }, { once: true });
    observer.observe(stage);
    resize();
    renderer.render(scene, camera);
    modelControls.append(codeInput, keypad);
    canvas.hidden = false;
    modelLoading.hidden = true;
  } catch (error) {
    if (viewStopped) return;
    showFallback();
    console.warn("c4_bomb.glb could not be displayed – using CSS fallback bomb.", error);
  }
}

function renderView(now) {
  const elapsedFrames = Math.min(now - lastFrame, 50) / (1000 / 60);
  lastFrame = now;
  const reduced = motion.matches;
  const smoothing = 1 - .9 ** elapsedFrames;
  const settled = reduced || pointerInView || stage.contains(document.activeElement);
  yaw += ((settled ? 0 : Math.sin(now * .0012) * .09) - yaw) * smoothing;
  pitch += ((settled ? 0 : Math.cos(now * .0013) * .035) - pitch) * smoothing;

  const sinceShake = now - shakeSince;
  const shake = !reduced && sinceShake < SHAKE_DURATION
    ? Math.sin(sinceShake * .095) * (1 - sinceShake / SHAKE_DURATION)
    : 0;

  if (modelView) {
    const { renderer, scene, camera, pivot, point } = modelView;
    pivot.rotation.set(pitch, yaw, 0);
    pivot.position.x = shake * .075;
    scene.updateMatrixWorld(true);
    modelView.update(now, reduced ? 1 : 1 - .58 ** elapsedFrames, reduced);
    point.color.setHex(urgent ? 0xff2424 : 0x00ff41);
    point.intensity = urgent ? (reduced ? 1.5 : 1.7 + Math.sin(now * .017) * .9) : .8;
    renderer.render(scene, camera);
  } else if (!reduced && !fallback.hidden) {
    prop.style.setProperty("--tilt-y", `${-10 + yaw * 45}deg`);
    prop.style.setProperty("--tilt-x", `${12 + pitch * 45}deg`);
    prop.style.setProperty("--shake", `${shake * 14}px`);
  }

  viewFrame = requestAnimationFrame(renderView);
}

function releaseModel() {
  if (!modelView) return;
  modelView.observer.disconnect();
  modelView.dispose();
  modelView.renderer.dispose();
  modelView = undefined;
  canvas.hidden = true;
  propDisplay.append(codeInput);
  propConsole.append(keypad);
}

function showFallback() {
  releaseModel();
  fallback.hidden = false;
  modelLoading.hidden = true;
}

function stopView() {
  viewStopped = true;
  modelRequest.abort();
  cancelAnimationFrame(viewFrame);
  releaseModel();
}

function launchConfetti() {
  if (motion.matches) return;
  const confetti = document.querySelector("#confetti");
  const context = confetti.getContext("2d");
  if (!context) return;

  const colors = ["#00ff41", "#ffbc58", "#ff6561", "#69acff"];
  let width;
  let height;
  let last = performance.now();

  function sizeCanvas() {
    width = confetti.clientWidth;
    height = confetti.clientHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    confetti.width = width * ratio;
    confetti.height = height * ratio;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
  }

  sizeCanvas();
  window.addEventListener("resize", sizeCanvas);
  const particles = Array.from({ length: 150 }, (_, index) => ({
    x: Math.random() * width,
    y: -10 - Math.random() * height * .85,
    speed: 90 + Math.random() * 120,
    drift: (Math.random() - .5) * 50,
    angle: Math.random() * Math.PI * 2,
    spin: (Math.random() - .5) * 4,
    size: 4 + Math.random() * 6,
    color: colors[index % colors.length],
  }));

  const start = last;
  function paint(now) {
    context.clearRect(0, 0, width, height);
    if (now - start > 8500 || motion.matches) {
      window.removeEventListener("resize", sizeCanvas);
      return;
    }

    const dt = Math.min((now - last) / 1000, .06);
    last = now;
    context.globalAlpha = Math.min(1, (8500 - (now - start)) / 1600);
    for (const piece of particles) {
      piece.x += (piece.drift + 18 * Math.sin(now * .004 + piece.angle)) * dt;
      piece.y += piece.speed * dt;
      piece.angle += piece.spin * dt;
      if (piece.y < -12 || piece.y > height + 12) continue;
      context.save();
      context.translate(piece.x, piece.y);
      context.rotate(piece.angle);
      context.fillStyle = piece.color;
      context.fillRect(-piece.size / 2, -2, piece.size, 4);
      context.restore();
    }
    requestAnimationFrame(paint);
  }
  requestAnimationFrame(paint);
}

codeInput.value = "";
setPhase("armed");
drawCode();
startClock();
viewFrame = requestAnimationFrame(renderView);
void loadModel();
