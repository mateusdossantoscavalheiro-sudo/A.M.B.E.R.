import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import mqtt from "mqtt";
import { colorPalette, conveyorMeta } from "./modelManifest.js";
import "./style.css";

export let esteiraRodando = false;

const $ = (id) => document.getElementById(id);
const host = $("scene");

// ==================== CENA, CÂMERA E RENDERER ====================
const scene = new THREE.Scene();
scene.background = new THREE.Color("#111722");
scene.fog = new THREE.Fog("#111722", 8.0, 20);

const camera = new THREE.PerspectiveCamera(36, 1, 0.05, 80);
camera.position.set(1.25, 2.35, 3.05);

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
host.appendChild(renderer.domElement);

// Ambiente leve nativo do Three.js para reflexo metálico real no alumínio escovado
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.5;
pmrem.dispose();

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.65, -0.18);
controls.enableDamping = true;
controls.dampingFactor = 0.055;
controls.minDistance = 1.5;
controls.maxDistance = 9.0;
controls.maxPolarAngle = Math.PI * 0.485;

// ==================== ILUMINAÇÃO ====================
scene.add(new THREE.HemisphereLight(0xf1f6ff, 0x222936, 1.9));

const keyLight = new THREE.DirectionalLight(0xfff7ed, 2.8);
keyLight.position.set(3.2, 6.5, 4.8);
keyLight.castShadow = true;
keyLight.shadow.mapSize.set(2048, 2048);
keyLight.shadow.camera.left = -3.2;
keyLight.shadow.camera.right = 3.2;
keyLight.shadow.camera.top = 3.2;
keyLight.shadow.camera.bottom = -3.2;
keyLight.shadow.bias = -0.0004;
scene.add(keyLight);

const fillLight = new THREE.DirectionalLight(0x9bd7f0, 1.2);
fillLight.position.set(-4.2, 3.0, -3.8);
scene.add(fillLight);

// ==================== PISO E GRADE ====================
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(60, 60),
  new THREE.MeshStandardMaterial({ color: 0x151c27, roughness: 0.94, metalness: 0.04 })
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = 0;
floor.receiveShadow = true;
scene.add(floor);

const grid = new THREE.GridHelper(12, 48, 0x2f3b4d, 0x1f2735);
grid.position.y = 0.002;
scene.add(grid);

// ==================== TEXTURA PROCEDURAL ALUMÍNIO ESCOVADO ====================
function createBrushedMetalTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#b8c0ca";
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 1) {
    const shade = 168 + Math.floor(Math.random() * 28);
    ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 6})`;
    ctx.fillRect(0, y, 256, 1);
  }
  for (let i = 0; i < 420; i += 1) {
    const y = Math.floor(Math.random() * 256);
    const x = Math.floor(Math.random() * 256);
    const w = 18 + Math.floor(Math.random() * 90);
    const alpha = 0.04 + Math.random() * 0.09;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(25,35,48,${alpha})`;
    ctx.fillRect(x, y, w, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.5, 2.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function applyBoxUVs(geometry) {
  const pos = geometry.attributes.position;
  const norm = geometry.attributes.normal;
  if (!pos || !norm) return;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i += 1) {
    const nx = Math.abs(norm.getX(i));
    const ny = Math.abs(norm.getY(i));
    const nz = Math.abs(norm.getZ(i));
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    if (nx >= ny && nx >= nz) {
      uvs[i * 2] = z;
      uvs[i * 2 + 1] = y;
    } else if (ny >= nx && ny >= nz) {
      uvs[i * 2] = x;
      uvs[i * 2 + 1] = z;
    } else {
      uvs[i * 2] = x;
      uvs[i * 2 + 1] = y;
    }
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
}

const brushedTex = createBrushedMetalTexture();

// ==================== MATERIAIS ====================
const materials = {
  bodyBlack: new THREE.MeshStandardMaterial({
    color: 0x1d2129,
    map: brushedTex,
    roughness: 0.54,
    metalness: 0.18,
    flatShading: true
  }),
  accentOrange: new THREE.MeshStandardMaterial({
    color: 0xff6b1a,
    roughness: 0.4,
    metalness: 0.06,
    flatShading: true
  }),
  steel: new THREE.MeshStandardMaterial({
    color: 0x2d3440,
    roughness: 0.42,
    metalness: 0.62,
    flatShading: true
  }),
  belt: new THREE.MeshStandardMaterial({
    color: 0x15181e,
    roughness: 0.76,
    metalness: 0.06,
    flatShading: true
  }),
  pin: new THREE.MeshStandardMaterial({
    color: 0x1b1f26,
    roughness: 0.62,
    metalness: 0.16,
    flatShading: true
  }),
  screwSteel: new THREE.MeshStandardMaterial({
    color: 0x525c6b,
    roughness: 0.38,
    metalness: 0.55,
    flatShading: true
  }),
  screwSlot: new THREE.MeshStandardMaterial({
    color: 0x12161c,
    roughness: 0.85,
    metalness: 0.05,
    flatShading: true
  }),
  black: new THREE.MeshStandardMaterial({
    color: colorPalette.black,
    roughness: 0.42,
    metalness: 0.08
  }),
  red: new THREE.MeshStandardMaterial({
    color: colorPalette.red,
    roughness: 0.38,
    metalness: 0.06
  }),
  white: new THREE.MeshStandardMaterial({
    color: colorPalette.white,
    roughness: 0.44,
    metalness: 0.04
  })
};

// ==================== TRAJETÓRIA EXATA DA CORREIA (Y-UP) ====================
const {
  beltLinkCount,
  beltPinCount,
  leftX,
  rightX,
  centerY,
  centerZ,
  radius,
  beltTopY,
  cameraX,
  cameraPostZ,
  cameraBaseY,
  cameraTopY,
  gearboxBadge
} = conveyorMeta;

const span = rightX - leftX;
const loopLength = 2 * span + 2 * Math.PI * radius;
// Velocidade linear calibrada para acionamento de baixa rotação (~5,5 RPM no eixo motriz)
const BELT_SPEED = 0.18;

function pointOnBelt(distance) {
  let d = ((distance % loopLength) + loopLength) % loopLength;
  const arcLength = Math.PI * radius;

  // Trecho superior: esquerda -> direita (+X)
  if (d < span) {
    return new THREE.Vector3(leftX + d, centerY + radius, centerZ);
  }
  d -= span;

  // Curva direita (topo -> base)
  if (d < arcLength) {
    const angle = Math.PI / 2 - d / radius;
    return new THREE.Vector3(
      rightX + radius * Math.cos(angle),
      centerY + radius * Math.sin(angle),
      centerZ
    );
  }
  d -= arcLength;

  // Trecho inferior: direita -> esquerda (-X)
  if (d < span) {
    return new THREE.Vector3(rightX - d, centerY - radius, centerZ);
  }
  d -= span;

  // Curva esquerda (base -> topo)
  const angle = -Math.PI / 2 - d / radius;
  return new THREE.Vector3(
    leftX + radius * Math.cos(angle),
    centerY + radius * Math.sin(angle),
    centerZ
  );
}

const dummy = new THREE.Object3D();
const _pNext = new THREE.Vector3();

function updateInstancedTrack(instancedMesh, count, offset, phaseShift = 0) {
  if (!instancedMesh) return;
  const spacing = loopLength / count;
  for (let i = 0; i < count; i += 1) {
    const dist = i * spacing + phaseShift + offset;
    const p = pointOnBelt(dist);
    _pNext.copy(pointOnBelt(dist + 0.008)).sub(p).normalize();
    dummy.position.copy(p);
    dummy.rotation.set(0, 0, Math.atan2(_pNext.y, _pNext.x));
    dummy.updateMatrix();
    instancedMesh.setMatrixAt(i, dummy.matrix);
  }
  instancedMesh.instanceMatrix.needsUpdate = true;
}

// ==================== CARREGAMENTO DO ESTEIRA.GLB ====================
const conveyorRoot = new THREE.Group();
conveyorRoot.name = "Esteira_AMBER_GLB";
scene.add(conveyorRoot);

let flightsInstanced = null;
let pinsInstanced = null;
let beltDistance = 0;
const cargoItems = [];
const cargoColors = ["black", "red", "white"];
const cargoShapes = ["triangle", "square", "circle"];

async function loadConveyorGlb() {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync("/models/esteira.glb?v=2.18");

  let flightGeo = null;
  let pinGeo = null;

  gltf.scene.traverse((obj) => {
    if (!obj.isMesh) return;
    const name = obj.name.toLowerCase();

    if (name.includes("elo_esteira")) {
      flightGeo = obj.geometry.clone();
      return;
    }
    if (name.includes("pino_esteira")) {
      pinGeo = obj.geometry.clone();
      return;
    }

    let mat = materials.bodyBlack;
    if (name.includes("destaques_laranja")) mat = materials.accentOrange;
    else if (name.includes("transmissao")) mat = materials.steel;
    else if (name.includes("parafusos_m4")) mat = materials.screwSteel;
    else if (name.includes("parafusos_fenda")) mat = materials.screwSlot;

    const isScrewPart = name.includes("parafusos_");
    const mesh = new THREE.Mesh(obj.geometry, mat);
    mesh.name = obj.name;
    mesh.castShadow = !isScrewPart;
    mesh.receiveShadow = !name.includes("parafusos_fenda");

    // Textura sutil na estrutura preta; arestas sutis para destacar as quinas no fundo escuro
    if (name === "estrutura" || name === "plugs_estrutura") {
      applyBoxUVs(obj.geometry);
    }
    if (name === "estrutura") {
      const edges = new THREE.LineSegments(
        new THREE.EdgesGeometry(obj.geometry, 34),
        new THREE.LineBasicMaterial({ color: 0x3b4657, transparent: true, opacity: 0.42 })
      );
      mesh.add(edges);
    }

    conveyorRoot.add(mesh);
  });

  if (flightGeo) {
    flightsInstanced = new THREE.InstancedMesh(flightGeo, materials.belt, beltLinkCount);
    flightsInstanced.name = "correia_elos";
    flightsInstanced.castShadow = true;
    flightsInstanced.receiveShadow = true;
    conveyorRoot.add(flightsInstanced);
    updateInstancedTrack(flightsInstanced, beltLinkCount, 0);
  }

  if (pinGeo) {
    pinsInstanced = new THREE.InstancedMesh(pinGeo, materials.pin, beltPinCount);
    pinsInstanced.name = "correia_pinos";
    pinsInstanced.castShadow = true;
    pinsInstanced.receiveShadow = true;
    conveyorRoot.add(pinsInstanced);
    const pinHalfStep = (loopLength / beltPinCount) * 0.5;
    updateInstancedTrack(pinsInstanced, beltPinCount, 0, pinHalfStep);
  }
}

function buildGearboxBadge() {
  if (!gearboxBadge) return;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");

  // Gravação a laser clara + laranja sobre o topo preto fosco da caixa redutora
  ctx.clearRect(0, 0, 512, 256);
  ctx.strokeStyle = "rgba(255, 107, 26, 0.55)";
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 22, 476, 212);

  ctx.fillStyle = "rgba(248, 250, 252, 0.92)";
  ctx.font = "800 72px 'DM Sans', 'Segoe UI', sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("A.M.B.E.R.", 256, 114);

  ctx.fillStyle = "rgba(255, 107, 26, 0.9)";
  ctx.font = "600 26px 'DM Mono', monospace";
  ctx.fillText("1:3 DRIVE UNIT", 256, 178);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  const badge = new THREE.Mesh(
    new THREE.PlaneGeometry(gearboxBadge.width, gearboxBadge.depth),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false })
  );
  badge.name = "marca_amber";
  badge.rotation.x = -Math.PI / 2;
  badge.position.set(gearboxBadge.x, gearboxBadge.y + 0.002, gearboxBadge.z);
  conveyorRoot.add(badge);
}

// ==================== SUPORTE E CÂMERA CAM-01 ====================
let cameraLedMat = null;
let cameraBeamMat = null;
let scanFlash = 0;

function buildCameraRig() {
  const rig = new THREE.Group();
  rig.name = "cam_01";

  const darkBodyMat = new THREE.MeshStandardMaterial({ color: 0x151c26, roughness: 0.38, metalness: 0.38 });
  const accentMat = new THREE.MeshStandardMaterial({
    color: colorPalette.amber,
    roughness: 0.28,
    metalness: 0.22,
    emissive: 0x662600,
    emissiveIntensity: 0.45
  });
  const lensMat = new THREE.MeshStandardMaterial({ color: 0x090e17, roughness: 0.14, metalness: 0.92 });
  cameraLedMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 1.6
  });

  // Base de fixação na lateral da estrutura
  const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.1), materials.steel);
  clamp.position.set(cameraX, cameraBaseY, cameraPostZ + 0.02);
  clamp.castShadow = true;
  rig.add(clamp);

  // Haste vertical do suporte em L
  const postHeight = cameraTopY - cameraBaseY;
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, postHeight, 0.07), materials.steel);
  post.position.set(cameraX, cameraBaseY + postHeight / 2, cameraPostZ);
  post.castShadow = true;
  rig.add(post);

  // Braço horizontal projetado sobre o centro da esteira
  const armLength = Math.abs(centerZ - cameraPostZ) + 0.06;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, armLength), materials.steel);
  arm.position.set(cameraX, cameraTopY, (cameraPostZ + centerZ) / 2);
  arm.castShadow = true;
  rig.add(arm);

  // Corpo da câmera industrial CAM-01
  const bodyY = cameraTopY - 0.09;
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.18), darkBodyMat);
  body.position.set(cameraX, bodyY, centerZ);
  body.castShadow = true;
  rig.add(body);

  // Friso ciano A.M.B.E.R.
  const trim = new THREE.Mesh(new THREE.BoxGeometry(0.246, 0.022, 0.186), accentMat);
  trim.position.set(cameraX, bodyY - 0.045, centerZ);
  rig.add(trim);

  // Lente apontando para baixo (-Y)
  const lensY = bodyY - 0.095;
  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.055, 0.06, 24), lensMat);
  lens.position.set(cameraX, lensY, centerZ);
  rig.add(lens);

  // LED de status
  const led = new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 12), cameraLedMat);
  led.position.set(cameraX + 0.08, bodyY, centerZ + 0.092);
  rig.add(led);

  // Pirâmide de leitura óptica
  const coneTopY = lensY - 0.03;
  const coneHeight = coneTopY - (beltTopY + 0.005);
  cameraBeamMat = new THREE.MeshBasicMaterial({
    color: colorPalette.amber,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.165, coneHeight, 4, 1, true), cameraBeamMat);
  cone.rotation.y = Math.PI / 4;
  cone.position.set(cameraX, beltTopY + 0.005 + coneHeight / 2, centerZ);
  rig.add(cone);

  // Moldura da zona de leitura sobre a esteira
  const zoneGeo = new THREE.RingGeometry(0.15, 0.168, 4);
  const zoneMat = new THREE.MeshBasicMaterial({
    color: colorPalette.amber,
    transparent: true,
    opacity: 0.48,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const zone = new THREE.Mesh(zoneGeo, zoneMat);
  zone.rotation.x = -Math.PI / 2;
  zone.rotation.z = Math.PI / 4;
  zone.position.set(cameraX, beltTopY + 0.006, centerZ);
  rig.add(zone);

  conveyorRoot.add(rig);
}

// ==================== GEOMETRIAS DAS PEÇAS INSPECIONADAS ====================
const pieceGeometries = {};
const pieceHeight = 0.08;

function createRoundedPolygonShape(sides, r, cornerRadius) {
  const shape = new THREE.Shape();
  const pts = [];
  for (let i = 0; i < sides; i += 1) {
    const a = (i / sides) * Math.PI * 2 + (sides === 4 ? Math.PI / 4 : Math.PI / 2);
    pts.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r));
  }
  for (let i = 0; i < sides; i += 1) {
    const prev = pts[(i - 1 + sides) % sides];
    const curr = pts[i];
    const next = pts[(i + 1) % sides];
    const v1 = prev.clone().sub(curr).normalize().multiplyScalar(cornerRadius);
    const v2 = next.clone().sub(curr).normalize().multiplyScalar(cornerRadius);
    const pStart = curr.clone().add(v1);
    const pEnd = curr.clone().add(v2);
    if (i === 0) shape.moveTo(pStart.x, pStart.y);
    else shape.lineTo(pStart.x, pStart.y);
    shape.quadraticCurveTo(curr.x, curr.y, pEnd.x, pEnd.y);
  }
  shape.closePath();
  return shape;
}

function initPieceGeometries() {
  const extrudeOpts = {
    depth: pieceHeight - 0.018,
    bevelEnabled: true,
    bevelThickness: 0.009,
    bevelSize: 0.009,
    bevelSegments: 2,
    curveSegments: 16
  };

  const triGeo = new THREE.ExtrudeGeometry(createRoundedPolygonShape(3, 0.105, 0.016), extrudeOpts);
  triGeo.rotateX(-Math.PI / 2);
  triGeo.center();
  pieceGeometries.triangle = triGeo;

  const sqGeo = new THREE.ExtrudeGeometry(createRoundedPolygonShape(4, 0.108, 0.015), extrudeOpts);
  sqGeo.rotateX(-Math.PI / 2);
  sqGeo.center();
  pieceGeometries.square = sqGeo;

  const circleShape = new THREE.Shape();
  circleShape.absarc(0, 0, 0.088, 0, Math.PI * 2, false);
  const cirGeo = new THREE.ExtrudeGeometry(circleShape, { ...extrudeOpts, curveSegments: 28 });
  cirGeo.rotateX(-Math.PI / 2);
  cirGeo.center();
  pieceGeometries.circle = cirGeo;
}

function triggerCameraFlash(isReject = false) {
  scanFlash = 1.0;
  if (cameraBeamMat) {
    cameraBeamMat.color.setHex(isReject ? 0xef4444 : 0x22c55e);
    cameraBeamMat.opacity = 0.44;
  }
}

function markItemDefective(item, geometry) {
  item.userData.defective = true;
  if (geometry) {
    const haloMat = new THREE.LineBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.95 });
    const halo = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 24), haloMat);
    halo.scale.setScalar(1.14);
    item.userData.defectHalo = halo;
    item.add(halo);
  }
}

function addCargo(options = {}) {
  const shape = cargoShapes.includes(options.shape)
    ? options.shape
    : cargoShapes[Math.floor(Math.random() * cargoShapes.length)];
  const fallbackColor = cargoColors[Math.floor(Math.random() * cargoColors.length)];
  const color = Number.isInteger(options.color)
    ? Object.keys(colorPalette).find((key) => colorPalette[key] === options.color)
    : options.color;
  const colorKey = cargoColors.includes(color) ? color : fallbackColor;

  const geometry = pieceGeometries[shape] || pieceGeometries.square;
  const pieceMat = materials[colorKey].clone();
  pieceMat.transparent = true;
  pieceMat.opacity = 1;
  const mesh = new THREE.Mesh(geometry, pieceMat);
  mesh.name = `${shape}_${colorKey}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const spawnX = Number.isFinite(options.x) ? options.x : cameraX;
  const spawnZ = Number.isFinite(options.z) ? options.z : centerZ;
  const baseY = beltTopY + pieceHeight / 2 + 0.004;
  mesh.position.set(spawnX, baseY, spawnZ);
  mesh.userData.baseY = baseY;

  if (colorKey === "black") {
    const edgeMat = new THREE.LineBasicMaterial({ color: 0x8b95a5, transparent: true, opacity: 0.85 });
    mesh.userData.edgeMat = edgeMat;
    mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 28), edgeMat));
  }

  if (options.defective) {
    markItemDefective(mesh, geometry);
  }

  mesh.userData.speed = BELT_SPEED;
  conveyorRoot.add(mesh);
  cargoItems.push(mesh);
  return mesh;
}

function disposeCargoItem(item) {
  conveyorRoot.remove(item);
  if (item.material) item.material.dispose();
  if (item.userData.edgeMat) item.userData.edgeMat.dispose();
  if (item.userData.defectHalo) {
    item.userData.defectHalo.geometry?.dispose();
    item.userData.defectHalo.material?.dispose();
  }
}

function clearCargo() {
  for (const item of cargoItems) {
    disposeCargoItem(item);
  }
  cargoItems.length = 0;
}

function setRunning(next) {
  esteiraRodando = Boolean(next);
  if (cameraLedMat) {
    const col = esteiraRodando ? 0x22c55e : 0xef4444;
    cameraLedMat.color.setHex(col);
    cameraLedMat.emissive.setHex(col);
  }
  if (cameraBeamMat && scanFlash <= 0.01) {
    cameraBeamMat.color.setHex(esteiraRodando ? colorPalette.amber : 0xef4444);
  }
}

// ==================== MQTT & INTEGRAÇÃO ====================
const TOPIC_COMANDO = "linha/esteira/comando";
const TOPIC_VISAO = "linha/visao";
let mqttClient = null;

function parseVisionPiece(raw, data) {
  let tag = "";
  if (data && typeof data === "object") {
    tag = data.class || data.classe || "";
  } else {
    tag = raw;
  }
  const clean = String(tag || "")
    .replace(/["'{}]/g, "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\s_]+/g, "-");
  const [color, shape] = clean.split("-");
  if (cargoColors.includes(color) && cargoShapes.includes(shape)) {
    return { color, shape };
  }
  return null;
}

function handleMqttMessage(topic, payloadBuffer) {
  const raw = payloadBuffer.toString().trim();
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    data = raw;
  }

  if (topic === TOPIC_COMANDO) {
    const cmd = (typeof data === "string" ? data : String(data?.action || data?.command || "")).trim().toUpperCase();
    if (["LIGAR", "START", "RUN", "ON", "INICIAR"].includes(cmd)) setRunning(true);
    else if (["PARAR", "STOP", "OFF", "DESLIGAR"].includes(cmd)) setRunning(false);
    return;
  }

  if (topic === TOPIC_VISAO) {
    const piece = parseVisionPiece(raw, data);
    if (piece) {
      addCargo({ shape: piece.shape, color: piece.color, x: cameraX, z: centerZ });
      triggerCameraFlash(false);
    }
  }
}

function connectMqtt(url, topic) {
  if (mqttClient) {
    mqttClient.end(true);
    mqttClient = null;
  }
  try {
    mqttClient = mqtt.connect(url, { reconnectPeriod: 2500, connectTimeout: 10000, clean: true });
    mqttClient.on("connect", () => {
      mqttClient?.subscribe(topic, { qos: 0 });
    });
    mqttClient.on("message", handleMqttMessage);
    mqttClient.on("error", () => {});
  } catch {}
}

// ==================== PRESETS DE CÂMERA & RESIZE ====================
function resize() {
  const width = host.clientWidth;
  const height = host.clientHeight;
  if (!width || !height) return;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
}

const resizeObserver = new ResizeObserver(resize);
resizeObserver.observe(host);
window.addEventListener("resize", resize);
resize();

const CAMERA_PRESETS = {
  geral: { pos: new THREE.Vector3(1.25, 2.35, 3.05), target: new THREE.Vector3(0, 0.65, -0.18) },
  cam01: { pos: new THREE.Vector3(cameraX, 1.82, centerZ + 1.55), target: new THREE.Vector3(cameraX, 1.05, centerZ) },
  topo: { pos: new THREE.Vector3(0.0, 4.1, centerZ + 0.2), target: new THREE.Vector3(0, 0.7, centerZ) }
};
let camTransition = null;

function applyCameraPreset(name) {
  const preset = CAMERA_PRESETS[name] || CAMERA_PRESETS.geral;
  camTransition = { pos: preset.pos.clone(), target: preset.target.clone() };
  document.querySelectorAll(".cam-preset-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.cam === name);
  });
}

document.querySelectorAll(".cam-preset-btn").forEach((btn) => {
  btn.addEventListener("click", () => applyCameraPreset(btn.dataset.cam));
});

$("reset-view").addEventListener("click", () => applyCameraPreset("geral"));

// ==================== LOOP DE ANIMAÇÃO ====================
const clock = new THREE.Clock();
const pinHalfStep = (loopLength / beltPinCount) * 0.5;

function animate() {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 0.05);

  if (esteiraRodando) {
    beltDistance = (beltDistance + BELT_SPEED * delta) % loopLength;
    updateInstancedTrack(flightsInstanced, beltLinkCount, beltDistance);
    updateInstancedTrack(pinsInstanced, beltPinCount, beltDistance, pinHalfStep);

    const fadeStartX = rightX - 0.14;
    const fadeEndX = rightX + 0.18;

    for (let i = cargoItems.length - 1; i >= 0; i -= 1) {
      const item = cargoItems[i];
      item.position.x += item.userData.speed * delta;
      if (item.position.x > fadeStartX) {
        const t = Math.min(1, (item.position.x - fadeStartX) / (fadeEndX - fadeStartX));
        const alpha = 1 - t * t;
        item.material.opacity = alpha;
        item.castShadow = alpha > 0.35;
        if (item.userData.edgeMat) item.userData.edgeMat.opacity = 0.85 * alpha;
        if (Number.isFinite(item.userData.baseY)) {
          item.position.y = item.userData.baseY - t * t * 0.04;
        }
        item.scale.setScalar(1 - t * 0.08);
      }
      if (item.position.x >= fadeEndX) {
        disposeCargoItem(item);
        cargoItems.splice(i, 1);
      }
    }
  }

  if (scanFlash > 0 && cameraBeamMat) {
    scanFlash = Math.max(0, scanFlash - delta * 2.2);
    cameraBeamMat.opacity = 0.14 + scanFlash * 0.34;
    if (scanFlash === 0) {
      cameraBeamMat.color.setHex(esteiraRodando ? colorPalette.amber : 0xef4444);
    }
  } else if (cameraBeamMat && esteiraRodando) {
    cameraBeamMat.opacity = 0.12 + Math.sin(clock.elapsedTime * 4.5) * 0.04;
  }

  const pulse = 0.5 + 0.5 * Math.sin(clock.elapsedTime * 7.5);
  for (const item of cargoItems) {
    if (item.userData.defective && item.userData.defectHalo) {
      item.userData.defectHalo.material.color.setHex(pulse > 0.5 ? 0xff4d4d : 0xdc2626);
      item.userData.defectHalo.material.opacity = 0.45 + pulse * 0.55;
      item.userData.defectHalo.scale.setScalar(1.1 + pulse * 0.08);
    }
  }

  if (camTransition) {
    const t = Math.min(1, delta * 6.5);
    camera.position.lerp(camTransition.pos, t);
    controls.target.lerp(camTransition.target, t);
    if (
      camera.position.distanceTo(camTransition.pos) < 0.015 &&
      controls.target.distanceTo(camTransition.target) < 0.015
    ) {
      camera.position.copy(camTransition.pos);
      controls.target.copy(camTransition.target);
      camTransition = null;
    }
  }

  controls.update();
  renderer.render(scene, camera);
}

// ==================== COMUNICAÇÃO COM O SCADA (IFRAME) ====================
window.addEventListener("message", (event) => {
  if (!event.data || typeof event.data !== "object") return;
  if (event.data.type === "CLEAR_PIECES") {
    clearCargo();
  } else if (event.data.type === "SET_RUNNING") {
    setRunning(Boolean(event.data.running));
  } else if (event.data.type === "INSPECTION_RESULT") {
    const isReject = Boolean(event.data.isReject);
    triggerCameraFlash(isReject);
    if (isReject && cargoItems.length > 0) {
      const last = cargoItems[cargoItems.length - 1];
      if (!last.userData.defective) {
        markItemDefective(last, last.geometry);
      }
    }
  }
});

// ==================== INICIALIZAÇÃO ====================
initPieceGeometries();
buildGearboxBadge();
buildCameraRig();
setRunning(false);

const defaultHost = window.location.hostname || "localhost";
connectMqtt(`ws://${defaultHost}:9001`, "linha/#");

loadConveyorGlb().catch((error) => {
  console.error("Não foi possível carregar esteira.glb:", error);
});

animate();
