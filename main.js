import * as THREE from "three";

const sceneWrap = document.querySelector("#scene-wrap");
const letter = document.querySelector("#letter");
const finale = document.querySelector("#finale");
const yesButton = document.querySelector("#yes-button");
const noButton = document.querySelector("#no-button");
const noLabel = noButton.textContent;
const againButton = document.querySelector("#again-button");
const announcement = document.querySelector("#announcement");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.25;
sceneWrap.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, window.innerWidth / window.innerHeight, 0.1, 100);
camera.position.z = 15;

const flowers = [];
const clickTargets = [];
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2(10, 10);
const pointerWorld = new THREE.Vector3();
const clock = new THREE.Clock();
let state = "gate";
let pointerX = 0;
let pointerY = 0;

// Seeded random so the bouquet looks the same every visit
let seedState = 11;
const rand = () => (seedState = (seedState * 16807) % 2147483647) / 2147483647;

/* ---------- Geometry builders ---------- */

// A single curved, wavy petal: base at origin, length along +Y, cupped toward the flower axis (-Z)
function petalGeometry(w, h, cup, flare, wave) {
  const g = new THREE.PlaneGeometry(w, h, 8, 12);
  g.translate(0, h / 2, 0);
  const p = g.attributes.position;
  const colors = [];
  for (let i = 0; i < p.count; i++) {
    const v = p.getX(i) / w; // -0.5 .. 0.5
    const u = p.getY(i) / h; // 0 .. 1
    const outline = u < 0.62
      ? 0.28 + 0.72 * Math.sin((u / 0.62) * Math.PI / 2)
      : Math.sqrt(Math.max(0.001, 1 - ((u - 0.62) / 0.38) ** 2));
    const x = v * w * outline;
    let z = -v * v * w * cup * (0.5 + u) + u * u * h * flare;
    if (u > 0.65) z += Math.sin(v * 16 + u * 6) * wave * (u - 0.65) * h;
    p.setXYZ(i, x, p.getY(i), z);
    const edge = Math.abs(v) * outline * 0.5;
    const shade = 0.42 + 0.5 * u + edge * 0.25;
    colors.push(shade, shade, shade);
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

// [petals, radius, length, width, tilt, cup, flare, wave]
const roseLayers = [
  [3, 0.03, 0.3, 0.24, 0.05, 1.8, 0.05, 0.0],
  [4, 0.06, 0.38, 0.3, 0.12, 1.5, 0.1, 0.0],
  [5, 0.1, 0.46, 0.36, 0.3, 1.2, 0.25, 0.05],
  [6, 0.14, 0.54, 0.42, 0.55, 1.0, 0.4, 0.08],
  [7, 0.19, 0.6, 0.46, 0.85, 0.8, 0.55, 0.12],
  [8, 0.24, 0.66, 0.5, 1.15, 0.6, 0.7, 0.14],
].map((l) => ({ ...l, count: l[0], radius: l[1], tilt: l[4], geo: petalGeometry(l[3], l[2], l[5], l[6], l[7]) }));

const blossomGeo = [petalGeometry(0.15, 0.55, 0.35, 0.18, 0.1), petalGeometry(0.13, 0.5, 0.3, 0.1, 0.1)];
const sepalGeo = petalGeometry(0.1, 0.36, 0.2, 0.15, 0);
const leafGeo = (() => {
  const g = new THREE.PlaneGeometry(0.4, 0.78, 6, 10);
  g.translate(0, 0.39, 0);
  const p = g.attributes.position;
  const colors = [];
  for (let i = 0; i < p.count; i++) {
    const u = p.getY(i) / 0.78;
    const x = p.getX(i) * Math.pow(Math.sin(Math.PI * Math.min(1, u * 0.95 + 0.03)), 0.7) * 1.1;
    p.setXYZ(i, x, p.getY(i), Math.abs(x) * 0.7 - u * u * 0.22);
    const s = 0.6 + 0.4 * (1 - Math.abs(p.getX(i)) * 3) * 0.5 + u * 0.1;
    colors.push(s, s, s);
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
})();
const thornGeo = new THREE.ConeGeometry(0.018, 0.07, 5);

const greenMat = new THREE.MeshStandardMaterial({ color: 0x6b8a64, roughness: 0.7, vertexColors: true, side: THREE.DoubleSide });
const stemMat = new THREE.MeshStandardMaterial({ color: 0x5f7d58, roughness: 0.8 });
const thornMat = new THREE.MeshStandardMaterial({ color: 0x7a4f3a, roughness: 0.7 });

function petalMaterial(color) {
  const c = new THREE.Color(color);
  return new THREE.MeshPhysicalMaterial({
    color: c,
    vertexColors: true,
    roughness: 0.5,
    sheen: 1,
    sheenColor: c.clone().lerp(new THREE.Color(0xffffff), 0.45),
    sheenRoughness: 0.35,
    side: THREE.DoubleSide,
  });
}

function addPetal(head, geo, material, azimuth, radius, tilt, y = 0) {
  const pivot = new THREE.Group();
  pivot.rotation.y = azimuth;
  pivot.position.y = y;
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.z = radius;
  mesh.rotation.x = tilt;
  pivot.add(mesh);
  head.add(pivot);
  clickTargets.push(mesh);
}

function buildRoseHead(head, color) {
  const material = petalMaterial(color);
  roseLayers.forEach((layer, li) => {
    for (let i = 0; i < layer.count; i++) {
      const az = (i / layer.count) * Math.PI * 2 + li * 0.95 + (rand() - 0.5) * 0.25;
      addPetal(head, layer.geo, material, az, layer.radius, layer.tilt + (rand() - 0.5) * 0.12, -li * 0.012);
    }
  });
  const bud = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10), material);
  bud.position.y = 0.2;
  head.add(bud);
}

function buildBlossomHead(head, color) {
  const material = petalMaterial(color);
  [[11, 1.25, 0], [10, 1.05, 0.5]].forEach(([count, tilt, offset], row) => {
    for (let i = 0; i < count; i++) {
      addPetal(head, blossomGeo[row], material, (i / count) * Math.PI * 2 + offset, 0.05, tilt + (rand() - 0.5) * 0.15, row * 0.015);
    }
  });
  const disk = new THREE.Mesh(
    new THREE.SphereGeometry(0.13, 16, 12),
    new THREE.MeshStandardMaterial({ color: 0xe9b43c, roughness: 0.8 })
  );
  disk.scale.set(1, 0.5, 1);
  disk.position.y = 0.035;
  head.add(disk);
}

function makeFlower(scale, color, x, y, z, seed, type) {
  const root = new THREE.Group();
  root.position.set(x, y, z);
  root.scale.setScalar(scale * 1.3);

  const head = new THREE.Group();
  const tilt = type === "rose" ? 1.05 : 1.2;
  head.rotation.x = tilt;
  if (type === "rose") buildRoseHead(head, color);
  else buildBlossomHead(head, color);

  // Sepals + hip under the bloom
  for (let i = 0; i < 5; i++) {
    const az = (i / 5) * Math.PI * 2;
    addPetal(head, sepalGeo, greenMat, az, 0.05, 2.3, -0.1);
    clickTargets.pop();
  }
  const hip = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), greenMat);
  hip.position.y = -0.12;
  head.add(hip);
  root.add(head);

  // Curved stem with thorns
  const sway = Math.sin(seed * 3) * 0.18;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, -0.1, -0.02),
    new THREE.Vector3(sway * 0.4, -0.5, -0.06),
    new THREE.Vector3(sway, -0.95, -0.1),
    new THREE.Vector3(sway * 0.6, -1.5, -0.12),
  ]);
  root.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.024, 8), stemMat));
  if (type === "rose") {
    [0.28, 0.45, 0.62, 0.8].forEach((t, i) => {
      const thorn = new THREE.Mesh(thornGeo, thornMat);
      thorn.position.copy(curve.getPoint(t));
      thorn.rotation.z = i % 2 ? -1.1 : 1.1;
      root.add(thorn);
    });
  }

  // Leaves
  [0.4, 0.62].forEach((t, i) => {
    const pivot = new THREE.Group();
    pivot.position.copy(curve.getPoint(t));
    pivot.rotation.set(-0.3, i ? 0.5 : -0.5, i ? -1.15 : 1.15);
    pivot.scale.setScalar(0.85 - i * 0.12);
    pivot.add(new THREE.Mesh(leafGeo, greenMat));
    root.add(pivot);
  });

  root.userData = {
    seed,
    head,
    tilt,
    baseScale: scale * 1.3,
    layoutX: x,
    layoutY: y,
    homeX: x,
    homeY: y,
    phase: seed * 1.73,
    fallSpeed: 0.55 + (seed % 5) * 0.14,
    drift: (seed % 2 ? 1 : -1) * (0.25 + (seed % 4) * 0.08),
    exiting: false,
  };
  scene.add(root);
  flowers.push(root);
  return root;
}

const roseColors = [0xfaf3ee, 0xf2b8c6, 0xe68fa8, 0xfbe4ea, 0xcfe0cc, 0xf6cdd8, 0xa9c4a5];
const blossomColors = [0xfff8f2, 0xf7cbd7];

const layout = [
  [5.1, 2.45, 0.9, 0.44], [6.8, 0.2, 0.67, 1.7], [4.1, -2.35, 0.82, 2.1],
  [2.4, 1.75, 0.59, 3.8], [-0.2, 2.8, 0.48, 4.7], [1.4, -2.8, 0.6, 1.2],
  [6.7, -2.65, 0.5, 2.8], [-4.7, 2.7, 0.57, 0.6], [-6.6, 0.3, 0.68, 1.4],
  [-5.7, -2.65, 0.76, 3.2], [-2.7, -2.4, 0.5, 2.3], [3.15, 0.1, 0.42, 4.4],
  [-3.35, 0.7, 0.4, 1.9], [7.6, 2.5, 0.37, 3.6], [-7.3, -1.5, 0.42, 0.3],
];

layout.forEach(([x, y, scale, hue], index) => {
  const isBlossom = index % 5 === 3;
  const color = isBlossom ? blossomColors[index % 2] : roseColors[index % roseColors.length];
  const flower = makeFlower(scale, color, x, y, (index % 4) * 0.13, hue, isBlossom ? "blossom" : "rose");
  flower.rotation.z = (index % 5 - 2) * 0.12;
});

/* ---------- Lighting ---------- */
scene.add(new THREE.HemisphereLight(0xfff4e0, 0x6b7a5c, 1.7));
const keyLight = new THREE.DirectionalLight(0xffefcf, 3.4);
keyLight.position.set(-4, 6, 9);
scene.add(keyLight);
const rimLight = new THREE.DirectionalLight(0xffc9b0, 1.8);
rimLight.position.set(6, 3, -4);
scene.add(rimLight);
const fillLight = new THREE.PointLight(0xffd9c2, 18, 30);
fillLight.position.set(3, -1, 8);
scene.add(fillLight);

/* ---------- Falling rose petals (finale) ---------- */
const rainGeo = petalGeometry(0.3, 0.34, 0.55, 0.35, 0.06);
rainGeo.translate(0, -0.17, 0);
const rainMats = [0xfaf3ee, 0xf2b8c6, 0xe68fa8, 0xfbe4ea, 0xf6cdd8, 0xcfe0cc].map(petalMaterial);
const petalRain = new THREE.Group();
petalRain.visible = false;
const rainPetals = [];
for (let i = 0; i < 90; i++) {
  const mesh = new THREE.Mesh(rainGeo, rainMats[i % rainMats.length]);
  mesh.scale.setScalar(0.7 + rand() * 0.9);
  mesh.userData = {
    speed: 0.7 + rand() * 0.9,
    sway: 0.4 + rand() * 0.8,
    phase: rand() * 6.28,
    spin: new THREE.Vector3(0.6 + rand() * 1.6, (rand() - 0.5) * 1.6, 0.4 + rand() * 1.2),
  };
  petalRain.add(mesh);
  rainPetals.push(mesh);
}
scene.add(petalRain);

function scatterPetals() {
  const halfWidth = visibleHalfWidth();
  rainPetals.forEach((petal) => {
    petal.position.set((Math.random() * 2 - 1) * halfWidth, 6 + Math.random() * 12, (Math.random() - 0.4) * 4);
    petal.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
  });
}

function updatePetals(delta, time) {
  const halfWidth = visibleHalfWidth();
  for (const petal of rainPetals) {
    const d = petal.userData;
    petal.position.y -= d.speed * delta;
    petal.position.x += Math.sin(time * d.sway + d.phase) * 0.55 * delta;
    petal.position.z += Math.cos(time * d.sway * 0.8 + d.phase) * 0.25 * delta;
    petal.rotation.x += d.spin.x * delta;
    petal.rotation.y += d.spin.y * delta;
    petal.rotation.z += d.spin.z * delta;
    if (petal.position.y < -6.5) {
      petal.position.y = 6.5 + Math.random() * 3;
      petal.position.x = (Math.random() * 2 - 1) * halfWidth;
    }
  }
}

/* ---------- Interaction ---------- */
function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  renderer.setSize(width, height);
  camera.aspect = width / height;
  camera.position.z = width < 700 ? 18 : 15;
  camera.updateProjectionMatrix();
  const horizontalScale = width < 700 ? 0.34 : 1;
  flowers.forEach((flower) => {
    flower.userData.homeX = flower.userData.layoutX * horizontalScale;
    flower.userData.homeY = width < 700 && flower.userData.layoutY > 1.5 ? -0.45 : flower.userData.layoutY;
    flower.position.set(flower.userData.homeX, flower.userData.homeY, flower.position.z);
    flower.scale.setScalar(flower.userData.baseScale * (width < 700 ? 1.12 : 1));
  });
}

function visibleHalfWidth() {
  return camera.position.z * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect * 0.9;
}

/* ---------- Avatar: covers its eyes, uncovers on the first pointer move, then watches ---------- */
const avatar = document.querySelector("#avatar");
const lastPointer = { x: 0, y: 0 };
let avatarStart = null;
const avatarParts = [
  ["#avatar .eyeL, #avatar .eyeR", 9, 6],
  ["#avatar .nose", 10, 6],
  ["#avatar .mouth", 8, 5],
  ["#avatar .chin", 6, 4],
  ["#avatar .face, #avatar .av-brow, #avatar .hair", 4, 3],
].map(([selector, x, y]) => ({ els: [...document.querySelectorAll(selector)], x, y }));

function avatarLook(clientX, clientY) {
  const box = avatar.getBoundingClientRect();
  const nx = Math.max(-1, Math.min(1, (clientX - (box.left + box.width / 2)) / 320));
  const ny = Math.max(-1, Math.min(1, (clientY - (box.top + box.height / 2)) / 320));
  avatarParts.forEach((part) => part.els.forEach((el) => { el.style.transform = `translate(${nx * part.x}px, ${ny * part.y}px)`; }));
}

function avatarOnMove(clientX, clientY) {
  if (state !== "question") return;
  if (!avatar.classList.contains("watching") && avatarStart && Math.hypot(clientX - avatarStart.x, clientY - avatarStart.y) > 6) {
    avatar.classList.add("watching");
  }
  if (avatar.classList.contains("watching")) avatarLook(clientX, clientY);
}

function avatarReset() {
  avatar.classList.remove("watching");
  avatarStart = null;
  avatarParts.forEach((part) => part.els.forEach((el) => { el.style.transform = ""; }));
}

function onPointerMove(event) {
  pointerX = (event.clientX / window.innerWidth) * 2 - 1;
  pointerY = -(event.clientY / window.innerHeight) * 2 + 1;
  pointer.set(pointerX, pointerY);
  pointerWorld.set(pointerX, pointerY, 0.35).unproject(camera);
  lastPointer.x = event.clientX;
  lastPointer.y = event.clientY;
  avatarOnMove(event.clientX, event.clientY);
}

function beginReveal() {
  if (state !== "garden") return;
  state = "leaving";
  announcement.textContent = "A little question, just for you.";
  sceneWrap.classList.add("leaving");
  document.querySelector(".intro").style.opacity = "0";
  document.querySelector(".garden-note").classList.add("hidden");
  window.setTimeout(() => {
    letter.classList.add("visible");
    letter.setAttribute("aria-hidden", "false");
    state = "question";
    avatarStart = { x: lastPointer.x, y: lastPointer.y };
    yesButton.focus({ preventScroll: true });
  }, reducedMotion ? 0 : 650);
}

const isTouch = window.matchMedia("(pointer: coarse)").matches;
if (isTouch) document.querySelector(".garden-note span:nth-child(2)").textContent = "tap anywhere to begin";

function bloomAtPointer(event) {
  if (state !== "garden") return;
  if (event.target.closest("button, input, .letter, .finale, .gate")) return;
  // On phones a tap has no earlier pointermove, so read the position from the tap itself
  pointer.set((event.clientX / window.innerWidth) * 2 - 1, -(event.clientY / window.innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  if (isTouch || raycaster.intersectObjects(clickTargets, false).length) beginReveal();
}

const song = document.querySelector("#song");
let songFade = null;
// عدّل هنا: وقت بداية الأغنية = الدقيقة * 60 + الثواني (مثال: 1:30 يبقى 1 * 60 + 30)
const SONG_START = 0 * 60 + 0;


function seekSong() {
  if (song.readyState >= 1) song.currentTime = SONG_START;
  else song.addEventListener("loadedmetadata", () => { song.currentTime = SONG_START; }, { once: true });
}

// لما الأغنية تخلص تبدأ تاني من نفس النقطة
song.addEventListener("ended", () => { seekSong(); song.play().catch(() => {}); });

function playSong() {
  clearInterval(songFade);
  song.volume = 0;
  seekSong();
  song.play().then(() => {
    songFade = setInterval(() => {
      song.volume = Math.min(1, song.volume + 0.05);
      if (song.volume >= 1) clearInterval(songFade);
    }, 120);
  }).catch(() => {});
}

function sayYes() {
  if (state !== "question") return;
  state = "finale";
  letter.classList.remove("visible");
  letter.setAttribute("aria-hidden", "true");
  finale.classList.add("visible");
  finale.setAttribute("aria-hidden", "false");
  sceneWrap.classList.remove("leaving");
  sceneWrap.classList.add("falling");
  flowers.forEach((flower) => { flower.visible = false; });
  scatterPetals();
  petalRain.visible = true;
  announcement.textContent = "Mission complete. Just keep being you.";
  playSong();
  window.setTimeout(() => againButton.focus({ preventScroll: true }), 120);
}

let noCount = 0;
function dodgeNo() {
  if (state !== "question") return;
  noCount++;
  const padX = Math.min(28, window.innerWidth * 0.06);
  const padY = Math.min(28, window.innerHeight * 0.06);
  const maxX = Math.max(padX, window.innerWidth - letter.offsetWidth - padX);
  const maxY = Math.max(padY, window.innerHeight - letter.offsetHeight - padY);
  const nextX = padX + Math.random() * (maxX - padX);
  const nextY = padY + Math.random() * (maxY - padY);
  letter.classList.add("repositioning");
  letter.style.left = `${nextX + letter.offsetWidth / 2}px`;
  letter.style.top = `${nextY + letter.offsetHeight / 2}px`;
  const noLabels = [noLabel, "Are you sure?", "Think again?", "وبعديين🤯", "One more try?🤦", "I won't give up.😊"];
  noButton.textContent = noLabels[Math.min(noCount, noLabels.length - 1)];
  announcement.textContent = "The question has moved.";
  window.setTimeout(() => letter.classList.remove("repositioning"), 300);
}

function reset() {
  state = "garden";
  noCount = 0;
  avatarReset();
  letter.style.left = "50%";
  letter.style.top = "50%";
  letter.classList.remove("visible", "repositioning");
  letter.setAttribute("aria-hidden", "true");
  finale.classList.remove("visible");
  finale.setAttribute("aria-hidden", "true");
  document.querySelector(".intro").style.opacity = "1";
  document.querySelector(".garden-note").classList.remove("hidden");
  sceneWrap.classList.remove("leaving", "falling");
  petalRain.visible = false;
  flowers.forEach((flower) => {
    flower.visible = true;
    flower.position.set(flower.userData.homeX, flower.userData.homeY, 0);
    flower.userData.exiting = false;
  });
  noButton.textContent = noLabel;
  clearInterval(songFade);
  song.pause();
  announcement.textContent = "Back to the little garden.";
}

function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 0.05);
  const time = clock.elapsedTime;

  camera.position.x += (pointerX * 0.34 - camera.position.x) * 0.025;
  camera.position.y += (pointerY * 0.23 - camera.position.y) * 0.025;
  camera.lookAt(0, 0, 0);

  for (const [index, flower] of flowers.entries()) {
    const data = flower.userData;
    const head = data.head;
    if (state === "garden" || state === "gate") {
      const dx = pointerWorld.x - flower.position.x;
      const dy = pointerWorld.y - flower.position.y;
      const distance = Math.sqrt(dx * dx + dy * dy);
      const influence = Math.max(0, 1 - distance / 4.2);
      flower.position.x += (data.homeX + Math.sin(time * 0.52 + data.phase) * 0.12 + dx * influence * 0.12 - flower.position.x) * 0.025;
      flower.position.y += (data.homeY + Math.cos(time * 0.68 + data.phase) * 0.14 + dy * influence * 0.12 - flower.position.y) * 0.025;
      flower.rotation.z = Math.sin(time * 0.42 + data.phase) * 0.08 + pointerX * 0.03;
      // Blooms slowly turn and lean toward the pointer, so the 3D form reads from every angle
      head.rotation.y = Math.sin(time * 0.35 + data.phase) * 0.6 + pointerX * 0.5;
      head.rotation.x = data.tilt + Math.cos(time * 0.3 + data.phase) * 0.08 - pointerY * 0.18;
    } else if (state === "leaving") {
      flower.position.y += 0.018 + (index % 4) * 0.003;
      flower.position.x += Math.sin(time + data.phase) * 0.012;
      flower.rotation.z += 0.012;
      head.rotation.y += 0.01;
    }
  }

  if (state === "finale") updatePetals(delta, time);

  renderer.render(scene, camera);
}

window.addEventListener("resize", resize);
window.addEventListener("pointermove", onPointerMove);
window.addEventListener("click", bloomAtPointer);
window.addEventListener("pointerdown", () => { if (state === "question") avatar.classList.add("watching"); });
yesButton.addEventListener("click", sayYes);
noButton.addEventListener("click", dodgeNo);
againButton.addEventListener("click", reset);
resize();
animate();

/* ---------- Name gate ---------- */
// EDIT HERE: the names that are allowed in (case, spaces and accents are ignored)
const ALLOWED_NAMES = ["Haneen", "Hanin", "حنين"];

const gate = document.querySelector("#gate");
const gateForm = document.querySelector("#gate-form");
const nameInput = document.querySelector("#name-input");
const gateError = document.querySelector("#gate-error");
const gardenEl = document.querySelector("#garden");

const normalize = (text) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[\u0640]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

function unlock(name) {
  gate.classList.add("hidden");
  gate.setAttribute("aria-hidden", "true");
  announcement.textContent = `Welcome, ${name}.`;
  state = "garden";
  gardenEl.classList.add("ready");
}

gateForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (state !== "gate") return;
  const typed = nameInput.value.trim();
  if (ALLOWED_NAMES.some((allowed) => normalize(allowed) === normalize(typed))) {
    gateError.textContent = "";
    unlock(typed);
  } else {
    gateError.textContent = "Hmm, that’s not the name I was expecting. Try again?";
    nameInput.select();
    gate.classList.remove("shake");
    void gate.offsetWidth;
    gate.classList.add("shake");
  }
});
nameInput.focus({ preventScroll: true });

