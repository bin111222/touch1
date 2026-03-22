// DOM Elements
const videoElement = document.querySelector('.input_video');
const canvasElement = document.querySelector('.output_canvas');
const canvasCtx = canvasElement.getContext('2d');
const dist1El = document.getElementById('dist1');
const dist2El = document.getElementById('dist2');
const loadingEl = document.getElementById('loading');
const audioToggleBtn = document.getElementById('audio-toggle');
const audioPanel = document.getElementById('audio-panel');
const audioPanelToggle = document.getElementById('audio-panel-toggle');
const visualPanel = document.getElementById('visual-panel');
const visualPanelToggle = document.getElementById('visual-panel-toggle');
const dimOverlayEl = document.getElementById('dim-overlay');

const baseSpacingDefault = 2.0;

// State
let currentRotationSpeed = 0.005;
let currentSpacing = baseSpacingDefault;
let targetSpacing = baseSpacingDefault;
let targetRotationSpeed = 0.005;

// ==========================================
// THREE.JS SETUP
// ==========================================
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.z = 20;

const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
document.getElementById('canvas-container').appendChild(renderer.domElement);

// Lighting
const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
scene.add(ambientLight);

const directionalLight = new THREE.DirectionalLight(0xffffff, 1.2);
directionalLight.position.set(10, 20, 15);
scene.add(directionalLight);

const pointLight = new THREE.PointLight(0xffffff, 1.0);
pointLight.position.set(-10, -10, -10);
scene.add(pointLight);

// Shared PBR material (updated from Visual Art panel)
const artMaterial = new THREE.MeshStandardMaterial({
    color: 0xc8ccd2,
    metalness: 1.0,
    roughness: 0.18,
    envMapIntensity: 1.35
});

const cubeTextureLoader = new THREE.CubeTextureLoader();
cubeTextureLoader.setPath('https://threejs.org/examples/textures/cube/Park3Med/');
cubeTextureLoader.load(
    ['px.jpg', 'nx.jpg', 'py.jpg', 'ny.jpg', 'pz.jpg', 'nz.jpg'],
    (cubeTexture) => {
        artMaterial.envMap = cubeTexture;
        artMaterial.needsUpdate = true;
    },
    undefined,
    () => {}
);

const visualSettings = {
    shape: 'sphere',
    layout: 'hollow',
    grid: 4,
    hue: 200,
    sat: 12,
    light: 72,
    metal: 1,
    rough: 0.18,
    emit: 0,
    renderMode: 'solid',
    spinMul: 1,
    wave: 0.2,
    pulse: 0.15,
    chaos: 0,
    spaceScale: 100,
    fogDensity: 0,
    dim: 0,
    strobe: 0,
    audioBeat: 0.75,
    audioMic: 0.5,
    audioTab: 0.65,
    audioHands: 0.7
};

/** Web Audio analysis → Three.js (Beat Lab bus + optional mic / tab capture) */
let beatAnalyserNode = null;
let beatFreqBuffer = null;
let micAnalyserNode = null;
let micFreqBuffer = null;
let micStreamRef = null;
let micSourceRef = null;
let tabAnalyserNode = null;
let tabFreqBuffer = null;
let tabStreamRef = null;
let tabSourceRef = null;
let smoothBeatEnergy = 0;
let smoothMicEnergy = 0;
let smoothTabEnergy = 0;
let lastVisualAudioPulse = 0;

let sharedGeometry = null;

function createPrimitiveGeometry(shape) {
    const r = 0.72;
    switch (shape) {
        case 'box':
            return new THREE.BoxGeometry(r * 1.35, r * 1.35, r * 1.35);
        case 'torus':
            return new THREE.TorusGeometry(r * 0.95, r * 0.34, 18, 52);
        case 'icosahedron':
            return new THREE.IcosahedronGeometry(r * 1.12, 0);
        case 'octahedron':
            return new THREE.OctahedronGeometry(r * 1.18, 0);
        case 'tetrahedron':
            return new THREE.TetrahedronGeometry(r * 1.28, 0);
        case 'dodecahedron':
            return new THREE.DodecahedronGeometry(r * 1.05, 0);
        case 'torusKnot':
            return new THREE.TorusKnotGeometry(0.52, 0.15, 96, 14, 3, 4);
        case 'cone':
            return new THREE.ConeGeometry(r * 0.95, r * 2.1, 28);
        case 'cylinder':
            return new THREE.CylinderGeometry(r * 0.88, r * 0.88, r * 1.9, 28);
        case 'sphere':
        default:
            return new THREE.SphereGeometry(r, 32, 32);
    }
}

function layoutHollow(n) {
    const out = [];
    const c = (n - 1) / 2;
    for (let x = 0; x < n; x++) {
        for (let y = 0; y < n; y++) {
            for (let z = 0; z < n; z++) {
                if (x === 0 || x === n - 1 || y === 0 || y === n - 1 || z === 0 || z === n - 1) {
                    out.push(new THREE.Vector3(x - c, y - c, z - c));
                }
            }
        }
    }
    return out;
}

function layoutSolid(n) {
    const out = [];
    const c = (n - 1) / 2;
    for (let x = 0; x < n; x++) {
        for (let y = 0; y < n; y++) {
            for (let z = 0; z < n; z++) {
                out.push(new THREE.Vector3(x - c, y - c, z - c));
            }
        }
    }
    return out;
}

function layoutShell(n) {
    const count = Math.min(480, 64 + n * n * 12);
    const out = [];
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const phi = Math.acos(1 - 2 * t);
        const theta = golden * i;
        const rad = 2.1 + n * 0.12;
        const x = rad * Math.sin(phi) * Math.cos(theta);
        const y = rad * Math.cos(phi);
        const z = rad * Math.sin(phi) * Math.sin(theta);
        out.push(new THREE.Vector3(x, y, z));
    }
    return out;
}

function layoutRing(n) {
    const out = [];
    const rings = Math.max(2, Math.floor(n / 2) + 1);
    const perRing = Math.max(10, n * 5);
    for (let r = 0; r < rings; r++) {
        const radius = 1.6 + r * 1.05;
        const tilt = (r / rings) * Math.PI;
        for (let i = 0; i < perRing; i++) {
            const a = (i / perRing) * Math.PI * 2;
            const x = Math.cos(a) * radius;
            const y = Math.sin(a) * radius * Math.cos(tilt);
            const z = Math.sin(a) * radius * Math.sin(tilt);
            out.push(new THREE.Vector3(x, y, z));
        }
    }
    return out;
}

function layoutHelix(n) {
    const out = [];
    const steps = Math.min(420, n * 42);
    for (let i = 0; i < steps; i++) {
        const t = (i / steps) * Math.PI * 2 * (n * 0.55);
        const y = (i / steps - 0.5) * n * 1.55;
        const rad = 1.85 + n * 0.08;
        out.push(new THREE.Vector3(Math.cos(t) * rad, y, Math.sin(t) * rad));
        out.push(new THREE.Vector3(Math.cos(t + Math.PI) * rad, y, Math.sin(t + Math.PI) * rad));
    }
    return out;
}

function layoutGalaxy(n) {
    const out = [];
    const arms = 5;
    const pts = Math.min(480, 40 + n * n * 7);
    let s = 902387;
    const rnd = () => {
        s = (s * 1103515245 + 12345) >>> 0;
        return s / 4294967296;
    };
    for (let i = 0; i < pts; i++) {
        const t = i / pts;
        const arm = (i % arms) / arms * Math.PI * 2;
        const ang = t * Math.PI * 10 + arm;
        const rad = t * (2.2 + n * 0.4);
        const x = Math.cos(ang) * rad;
        const z = Math.sin(ang) * rad;
        const y = (rnd() - 0.5) * t * 1.4;
        out.push(new THREE.Vector3(x, y, z));
    }
    return out;
}

function layoutTorusForm(n) {
    const out = [];
    const m = Math.max(7, n * 3);
    const R = 2.45;
    const r = 0.88;
    for (let i = 0; i < m; i++) {
        for (let j = 0; j < m; j++) {
            const u = (i / m) * Math.PI * 2;
            const v = (j / m) * Math.PI * 2;
            const x = (R + r * Math.cos(v)) * Math.cos(u);
            const z = (R + r * Math.cos(v)) * Math.sin(u);
            const y = r * Math.sin(v);
            out.push(new THREE.Vector3(x, y, z));
        }
    }
    return out;
}

function layoutChaos(n) {
    const out = [];
    const c = Math.min(420, 70 + n * 38);
    let s = 1337;
    const rnd = () => {
        s = (s * 1103515245 + 12345) >>> 0;
        return s / 4294967296;
    };
    for (let i = 0; i < c; i++) {
        out.push(
            new THREE.Vector3((rnd() - 0.5) * n * 2.3, (rnd() - 0.5) * n * 2.3, (rnd() - 0.5) * n * 2.3)
        );
    }
    return out;
}

function layoutBeam(n) {
    const out = [];
    const count = n * 8;
    for (let i = 0; i < count; i++) {
        const t = (i / count - 0.5) * n * 2.1;
        out.push(new THREE.Vector3(0, t * 1.15, 0));
    }
    return out;
}

function layoutMandala(n) {
    const out = [];
    const layers = Math.max(3, n);
    for (let L = 0; L < layers; L++) {
        const radius = 0.9 + L * 0.72;
        const count = 8 + L * 10;
        for (let i = 0; i < count; i++) {
            const a = (i / count) * Math.PI * 2;
            const wobble = Math.sin(L * 2.7 + i * 0.5) * 0.18;
            out.push(
                new THREE.Vector3(
                    Math.cos(a) * (radius + wobble),
                    Math.sin(L * 0.35) * 0.55,
                    Math.sin(a) * (radius + wobble)
                )
            );
        }
    }
    return out;
}

function getLayoutPositions(layout, grid) {
    let n = Math.max(3, Math.min(9, grid));
    if (layout === 'solid' && n * n * n > 800) {
        n = 9;
        while (n * n * n > 800 && n > 3) n -= 1;
    }
    switch (layout) {
        case 'solid':
            return layoutSolid(n);
        case 'shell':
            return layoutShell(n);
        case 'ring':
            return layoutRing(n);
        case 'helix':
            return layoutHelix(n);
        case 'galaxy':
            return layoutGalaxy(n);
        case 'torusForm':
            return layoutTorusForm(n);
        case 'chaos':
            return layoutChaos(n);
        case 'beam':
            return layoutBeam(n);
        case 'mandala':
            return layoutMandala(n);
        case 'hollow':
        default:
            return layoutHollow(n);
    }
}

function applyVisualMaterialFromSettings() {
    const c = new THREE.Color();
    c.setHSL(visualSettings.hue / 360, visualSettings.sat / 100, visualSettings.light / 100);
    artMaterial.color.copy(c);
    artMaterial.metalness = visualSettings.metal;
    artMaterial.roughness = visualSettings.rough;
    artMaterial.emissive.copy(c).multiplyScalar(visualSettings.emit);
    const mode = visualSettings.renderMode;
    artMaterial.wireframe = mode === 'wireframe';
    if (mode === 'both') artMaterial.wireframe = false;
    artMaterial.needsUpdate = true;
}

function applyAtmosphere() {
    const fd = visualSettings.fogDensity / 100;
    if (fd > 0.02) {
        const col = new THREE.Color().setHSL(visualSettings.hue / 360, 0.25, 0.06);
        scene.fog = new THREE.FogExp2(col.getHex(), 0.018 + fd * 0.055);
        scene.background = col;
        renderer.setClearColor(col.getHex(), 0.35);
    } else {
        scene.fog = null;
        scene.background = null;
        renderer.setClearColor(0x000000, 0);
    }
    if (dimOverlayEl) {
        dimOverlayEl.style.opacity = String((visualSettings.dim / 100) * 0.92);
    }
}

function rebuildArtScene() {
    while (artGroup.children.length) {
        artGroup.remove(artGroup.children[0]);
    }
    if (sharedGeometry) {
        sharedGeometry.dispose();
        sharedGeometry = null;
    }

    sharedGeometry = createPrimitiveGeometry(visualSettings.shape);
    const bases = getLayoutPositions(visualSettings.layout, visualSettings.grid);
    applyVisualMaterialFromSettings();

    bases.forEach((base) => {
        const mesh = new THREE.Mesh(sharedGeometry, artMaterial);
        mesh.userData.base = base.clone();
        mesh.userData.seed = base.x * 12.9898 + base.y * 78.233 + base.z * 37.719;
        if (visualSettings.renderMode === 'both') {
            const edges = new THREE.EdgesGeometry(sharedGeometry, 22);
            const wire = new THREE.LineSegments(
                edges,
                new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4 })
            );
            mesh.add(wire);
        }
        artGroup.add(mesh);
    });

    applyAtmosphere();
}

const VISUAL_PRESETS = {
    chrome: { shape: 'sphere', layout: 'hollow', grid: 4, hue: 210, sat: 10, light: 72, metal: 1, rough: 0.16, emit: 0, renderMode: 'solid', spin: 100, wave: 18, pulse: 12, chaos: 0, space: 100, fog: 0, dim: 0, strobe: 0 },
    neon: { shape: 'icosahedron', layout: 'shell', grid: 5, hue: 320, sat: 85, light: 55, metal: 0.35, rough: 0.35, emit: 0.55, renderMode: 'solid', spin: 160, wave: 55, pulse: 45, chaos: 8, space: 115, fog: 12, dim: 15, strobe: 25 },
    void: { shape: 'dodecahedron', layout: 'galaxy', grid: 6, hue: 265, sat: 45, light: 35, metal: 0.9, rough: 0.22, emit: 0.08, renderMode: 'solid', spin: 80, wave: 35, pulse: 8, chaos: 15, space: 95, fog: 55, dim: 45, strobe: 5 },
    acid: { shape: 'torusKnot', layout: 'helix', grid: 5, hue: 120, sat: 90, light: 52, metal: 0.5, rough: 0.28, emit: 0.35, renderMode: 'both', spin: 220, wave: 70, pulse: 60, chaos: 22, space: 130, fog: 8, dim: 10, strobe: 45 },
    glitch: { shape: 'box', layout: 'chaos', grid: 7, hue: 185, sat: 70, light: 60, metal: 0.6, rough: 0.45, emit: 0.25, renderMode: 'wireframe', spin: 280, wave: 85, pulse: 70, chaos: 55, space: 140, fog: 3, dim: 5, strobe: 85 },
    cyber: { shape: 'torus', layout: 'torusForm', grid: 5, hue: 195, sat: 75, light: 58, metal: 0.85, rough: 0.2, emit: 0.2, renderMode: 'both', spin: 190, wave: 40, pulse: 35, chaos: 12, space: 105, fog: 18, dim: 20, strobe: 35 },
    plasma: { shape: 'sphere', layout: 'shell', grid: 6, hue: 280, sat: 65, light: 62, metal: 0.25, rough: 0.15, emit: 0.45, renderMode: 'solid', spin: 130, wave: 62, pulse: 50, chaos: 18, space: 120, fog: 22, dim: 12, strobe: 40 },
    gold: { shape: 'octahedron', layout: 'solid', grid: 5, hue: 45, sat: 72, light: 58, metal: 1, rough: 0.12, emit: 0.12, renderMode: 'solid', spin: 90, wave: 15, pulse: 20, chaos: 0, space: 90, fog: 0, dim: 0, strobe: 0 },
    ice: { shape: 'tetrahedron', layout: 'mandala', grid: 6, hue: 195, sat: 35, light: 82, metal: 0.75, rough: 0.08, emit: 0.05, renderMode: 'solid', spin: 70, wave: 25, pulse: 18, chaos: 5, space: 100, fog: 28, dim: 18, strobe: 0 },
    lava: { shape: 'cone', layout: 'solid', grid: 4, hue: 15, sat: 88, light: 48, metal: 0.4, rough: 0.55, emit: 0.65, renderMode: 'solid', spin: 150, wave: 30, pulse: 55, chaos: 10, space: 110, fog: 35, dim: 25, strobe: 55 },
    wire: { shape: 'box', layout: 'hollow', grid: 6, hue: 200, sat: 5, light: 90, metal: 1, rough: 0.1, emit: 0, renderMode: 'wireframe', spin: 120, wave: 10, pulse: 0, chaos: 0, space: 100, fog: 0, dim: 0, strobe: 0 },
    chaos: { shape: 'dodecahedron', layout: 'chaos', grid: 8, hue: 300, sat: 80, light: 55, metal: 0.55, rough: 0.5, emit: 0.4, renderMode: 'both', spin: 300, wave: 95, pulse: 80, chaos: 85, space: 155, fog: 15, dim: 8, strobe: 95 }
};

function syncVisualSettingsFromDOM() {
    visualSettings.shape = document.getElementById('vx-shape').value;
    visualSettings.layout = document.getElementById('vx-layout').value;
    visualSettings.grid = Number(document.getElementById('vx-grid').value);
    visualSettings.hue = Number(document.getElementById('vx-hue').value);
    visualSettings.sat = Number(document.getElementById('vx-sat').value);
    visualSettings.light = Number(document.getElementById('vx-light').value);
    visualSettings.metal = Number(document.getElementById('vx-metal').value) / 100;
    visualSettings.rough = Number(document.getElementById('vx-rough').value) / 100;
    visualSettings.emit = Number(document.getElementById('vx-emit').value) / 100;
    visualSettings.renderMode = document.getElementById('vx-mode').value;
    visualSettings.spinMul = Number(document.getElementById('vx-spin').value) / 100;
    visualSettings.wave = Number(document.getElementById('vx-wave').value) / 100;
    visualSettings.pulse = Number(document.getElementById('vx-pulse').value) / 100;
    visualSettings.chaos = Number(document.getElementById('vx-chaos').value) / 100;
    visualSettings.spaceScale = Number(document.getElementById('vx-space').value);
    visualSettings.fogDensity = Number(document.getElementById('vx-fog').value);
    visualSettings.dim = Number(document.getElementById('vx-dim').value);
    visualSettings.strobe = Number(document.getElementById('vx-strobe').value);
    const elBeat = document.getElementById('vx-audio-beat');
    if (elBeat) visualSettings.audioBeat = Number(elBeat.value) / 100;
    const elMic = document.getElementById('vx-audio-mic');
    if (elMic) visualSettings.audioMic = Number(elMic.value) / 100;
    const elTab = document.getElementById('vx-audio-tab');
    if (elTab) visualSettings.audioTab = Number(elTab.value) / 100;
    const elH = document.getElementById('vx-audio-hands');
    if (elH) visualSettings.audioHands = Number(elH.value) / 100;
}

function refreshVisualLabels() {
    const set = (id, t) => {
        const el = document.getElementById(id);
        if (el) el.textContent = t;
    };
    set('vx-grid-val', document.getElementById('vx-grid').value);
    set('vx-hue-val', document.getElementById('vx-hue').value + '°');
    set('vx-sat-val', document.getElementById('vx-sat').value + '%');
    set('vx-light-val', document.getElementById('vx-light').value + '%');
    set('vx-metal-val', document.getElementById('vx-metal').value + '%');
    set('vx-rough-val', document.getElementById('vx-rough').value + '%');
    set('vx-emit-val', document.getElementById('vx-emit').value + '%');
    set('vx-spin-val', document.getElementById('vx-spin').value + '%');
    set('vx-wave-val', document.getElementById('vx-wave').value + '%');
    set('vx-pulse-val', document.getElementById('vx-pulse').value + '%');
    set('vx-chaos-val', document.getElementById('vx-chaos').value + '%');
    set('vx-space-val', document.getElementById('vx-space').value + '%');
    set('vx-fog-val', document.getElementById('vx-fog').value + '%');
    set('vx-dim-val', document.getElementById('vx-dim').value + '%');
    set('vx-strobe-val', document.getElementById('vx-strobe').value + '%');
    const ab = document.getElementById('vx-audio-beat');
    if (ab) set('vx-audio-beat-val', ab.value + '%');
    const am = document.getElementById('vx-audio-mic');
    if (am) set('vx-audio-mic-val', am.value + '%');
    const at = document.getElementById('vx-audio-tab');
    if (at) set('vx-audio-tab-val', at.value + '%');
    const ah = document.getElementById('vx-audio-hands');
    if (ah) set('vx-audio-hands-val', ah.value + '%');
}

function applyVisualPreset(key) {
    const p = VISUAL_PRESETS[key];
    if (!p) return;
    const setv = (id, v) => {
        const el = document.getElementById(id);
        if (el) el.value = v;
    };
    setv('vx-shape', p.shape);
    setv('vx-layout', p.layout);
    setv('vx-grid', p.grid);
    setv('vx-hue', p.hue);
    setv('vx-sat', p.sat);
    setv('vx-light', p.light);
    setv('vx-metal', Math.round(p.metal * 100));
    setv('vx-rough', Math.round(p.rough * 100));
    setv('vx-emit', Math.round(p.emit * 100));
    setv('vx-mode', p.renderMode);
    setv('vx-spin', p.spin);
    setv('vx-wave', p.wave);
    setv('vx-pulse', p.pulse);
    setv('vx-chaos', p.chaos);
    setv('vx-space', p.space);
    setv('vx-fog', p.fog);
    setv('vx-dim', p.dim);
    setv('vx-strobe', p.strobe);
    refreshVisualLabels();
    syncVisualSettingsFromDOM();
    rebuildArtScene();
}

function wireVisualPanel() {
    const ranges = [
        'vx-grid', 'vx-hue', 'vx-sat', 'vx-light', 'vx-metal', 'vx-rough', 'vx-emit',
        'vx-spin', 'vx-wave', 'vx-pulse', 'vx-chaos', 'vx-space', 'vx-fog', 'vx-dim', 'vx-strobe',
        'vx-audio-beat', 'vx-audio-mic', 'vx-audio-tab', 'vx-audio-hands'
    ];
    ranges.forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('input', () => {
                refreshVisualLabels();
                syncVisualSettingsFromDOM();
                if (['vx-fog', 'vx-dim'].includes(id)) {
                    applyAtmosphere();
                } else if (['vx-hue', 'vx-sat', 'vx-light', 'vx-metal', 'vx-rough', 'vx-emit', 'vx-mode'].includes(id)) {
                    applyVisualMaterialFromSettings();
                }
                if (['vx-shape', 'vx-layout', 'vx-grid', 'vx-mode'].includes(id)) {
                    rebuildArtScene();
                }
            });
        }
    });
    ['vx-shape', 'vx-layout', 'vx-mode'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('change', () => {
                refreshVisualLabels();
                syncVisualSettingsFromDOM();
                rebuildArtScene();
            });
        }
    });
    document.getElementById('vx-preset').addEventListener('change', (e) => {
        applyVisualPreset(e.target.value);
    });
    visualPanelToggle.addEventListener('click', () => {
        visualPanel.classList.toggle('collapsed');
        const collapsed = visualPanel.classList.contains('collapsed');
        visualPanelToggle.textContent = collapsed ? '◀' : '▶';
        visualPanelToggle.setAttribute('aria-expanded', (!collapsed).toString());
    });
    refreshVisualLabels();
    syncVisualSettingsFromDOM();
    rebuildArtScene();
}

const artGroup = new THREE.Group();
scene.add(artGroup);
artGroup.rotation.x = 0.5;
artGroup.rotation.y = 0.5;

wireVisualPanel();

// ==========================================
// GROOVE SYNTH — 16-step drums + bass & lead synthesizers
// ==========================================
let audioCtx = null;
let audioEnabled = false;
let audioBuilt = false;
/** @type {null | Record<string, any>} */
let audioRefs = null;

let grooveNextStepTime = 0;
let grooveStepIndex = 0;

/** UI-driven settings */
const audioSettings = {
    master: 0.9,
    motionLink: 1,
    bpm: 124,
    groove: 'house',
    reverb: 0.25,
    delayMix: 0.22,
    delayTime: 0.5,
    delayFb: 0.2,
    bright: 0.55,
    filterQ: 0.35,
    tremolo: 0.72,
    tremRate: 0.35,
    drive: 0.08,
    comp: 0.42,
    filterType: 'sawtooth',
    chord: 'minor'
};

/** 16th-note patterns: bass/lead use semitone offsets from root, null = rest */
const GROOVE_PATTERNS = {
    house: {
        kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
        snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
        hat: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1],
        bass: [0, null, 7, null, 5, null, 3, null, 0, null, 7, null, 5, null, 3, null],
        lead: [null, null, 12, null, null, null, 15, null, null, null, 12, null, null, null, 19, null]
    },
    techno: {
        kick: [1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 1, 0, 0, 0],
        snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
        hat: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
        bass: [0, null, 0, null, 7, null, 5, null, 0, null, 3, null, 7, null, null, null],
        lead: [null, 12, null, 15, null, 12, null, 19, null, 15, null, 12, null, null, 24, null]
    },
    dnb: {
        kick: [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0],
        snare: [0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1],
        hat: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
        bass: [0, null, 7, 12, null, 5, null, 3, 0, null, 7, null, 5, 7, null, 3],
        lead: [12, null, 15, null, 12, null, 19, null, 15, null, 12, null, 24, null, 12, null]
    },
    synthwave: {
        kick: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
        snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
        hat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1],
        bass: [0, null, null, null, 5, null, 3, null, 0, null, null, null, 7, null, 5, null],
        lead: [12, null, 15, 17, null, 12, null, 15, 19, null, 12, null, 15, null, 12, null]
    },
    hiphop: {
        kick: [1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0],
        snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
        hat: [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0],
        bass: [0, null, null, null, 7, null, null, 5, 0, null, null, null, 3, null, null, null],
        lead: [null, null, 12, null, null, null, 15, null, null, 12, null, null, null, 19, null, null]
    },
    idm: {
        kick: [1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0],
        snare: [0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0],
        hat: [1, 1, 0, 1, 0, 1, 1, 0, 1, 0, 1, 0, 1, 1, 0, 1],
        bass: [0, 3, null, 7, null, 5, null, 12, 0, null, 7, null, 5, null, 3, 7],
        lead: [15, null, 12, null, 19, null, null, 24, 12, null, 15, null, null, 19, 12, null]
    },
    minimal: {
        kick: [1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0],
        snare: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
        hat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
        bass: [0, null, null, null, null, null, 7, null, null, null, null, null, 5, null, null, null],
        lead: [null, null, null, null, 12, null, null, null, null, null, null, null, 15, null, null, null]
    },
    ambient: {
        kick: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        snare: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
        hat: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
        bass: [0, null, null, null, null, null, null, null, 7, null, null, null, null, null, 5, null],
        lead: [12, null, null, null, null, null, 15, null, null, null, null, null, 19, null, null, null]
    }
};

const AUDIO_PRESETS = {
    house: { master: 88, motion: 100, bpm: 124, reverb: 28, delayMix: 25, delayTime: 45, delayFb: 22, bright: 55, q: 35, trem: 72, tremRate: 35, drive: 8, comp: 42, filterType: 'sawtooth', chord: 'minor' },
    techno: { master: 86, motion: 100, bpm: 132, reverb: 22, delayMix: 30, delayTime: 40, delayFb: 28, bright: 48, q: 42, trem: 78, tremRate: 28, drive: 14, comp: 48, filterType: 'square', chord: 'minor' },
    dnb: { master: 84, motion: 95, bpm: 168, reverb: 18, delayMix: 22, delayTime: 35, delayFb: 32, bright: 62, q: 38, trem: 80, tremRate: 42, drive: 12, comp: 52, filterType: 'sawtooth', chord: 'minor' },
    synthwave: { master: 82, motion: 100, bpm: 110, reverb: 42, delayMix: 38, delayTime: 55, delayFb: 25, bright: 50, q: 28, trem: 65, tremRate: 25, drive: 6, comp: 38, filterType: 'triangle', chord: 'major' },
    hiphop: { master: 90, motion: 85, bpm: 92, reverb: 25, delayMix: 28, delayTime: 48, delayFb: 30, bright: 52, q: 32, trem: 85, tremRate: 45, drive: 10, comp: 55, filterType: 'sine', chord: 'minor' },
    idm: { master: 80, motion: 100, bpm: 128, reverb: 20, delayMix: 35, delayTime: 42, delayFb: 40, bright: 68, q: 48, trem: 70, tremRate: 55, drive: 22, comp: 45, filterType: 'square', chord: 'sus2' },
    minimal: { master: 78, motion: 70, bpm: 118, reverb: 35, delayMix: 18, delayTime: 30, delayFb: 15, bright: 45, q: 22, trem: 55, tremRate: 20, drive: 4, comp: 35, filterType: 'sine', chord: 'minor' },
    ambient: { master: 75, motion: 90, bpm: 80, reverb: 55, delayMix: 45, delayTime: 60, delayFb: 35, bright: 42, q: 18, trem: 35, tremRate: 15, drive: 0, comp: 30, filterType: 'triangle', chord: 'major' }
};

function mtof(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
}

function getRootMidi(chord) {
    const roots = { minor: 45, major: 48, sus2: 50, power: 40, octaves: 36 };
    return roots[chord] || 45;
}

function createNoiseBuffer(ctx, dur = 0.2) {
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
}

function playKick(ctx, time, vel, dest) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(180, time);
    osc.frequency.exponentialRampToValueAtTime(48, time + 0.07);
    g.gain.setValueAtTime(0.001, time);
    g.gain.exponentialRampToValueAtTime(0.95 * vel, time + 0.006);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.32);
    osc.connect(g);
    g.connect(dest);
    osc.start(time);
    osc.stop(time + 0.35);
}

function playSnare(ctx, time, vel, dest, noiseBuf) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1400;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3200;
    bp.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, time);
    g.gain.exponentialRampToValueAtTime(0.55 * vel, time + 0.003);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.14);
    src.connect(hp);
    hp.connect(bp);
    bp.connect(g);
    g.connect(dest);
    const body = ctx.createOscillator();
    const gb = ctx.createGain();
    body.type = 'triangle';
    body.frequency.setValueAtTime(200, time);
    gb.gain.setValueAtTime(0.001, time);
    gb.gain.exponentialRampToValueAtTime(0.25 * vel, time + 0.002);
    gb.gain.exponentialRampToValueAtTime(0.001, time + 0.08);
    body.connect(gb);
    gb.connect(dest);
    src.start(time);
    src.stop(time + 0.15);
    body.start(time);
    body.stop(time + 0.1);
}

function playHat(ctx, time, vel, dest, noiseBuf, open) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7000;
    const g = ctx.createGain();
    const dur = open ? 0.14 : 0.04;
    g.gain.setValueAtTime(0.001, time);
    g.gain.exponentialRampToValueAtTime(0.4 * vel, time + 0.001);
    g.gain.exponentialRampToValueAtTime(0.001, time + dur);
    src.connect(hp);
    hp.connect(g);
    g.connect(dest);
    src.start(time);
    src.stop(time + dur + 0.01);
}

function playSynthVoice(ctx, time, midi, duration, dest, isLead) {
    const o = ctx.createOscillator();
    const type = audioSettings.filterType;
    o.type = ['sawtooth', 'square', 'triangle', 'sine'].includes(type) ? type : 'sawtooth';
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    const cutoff = 180 + audioSettings.bright * 5200;
    const q = 0.4 + audioSettings.filterQ * 8;
    f.frequency.setValueAtTime(cutoff * (isLead ? 1.25 : 1), time);
    f.Q.value = q;
    const g = ctx.createGain();
    const peak = isLead ? 0.12 : 0.22;
    g.gain.setValueAtTime(0.001, time);
    g.gain.linearRampToValueAtTime(peak, time + 0.012);
    g.gain.exponentialRampToValueAtTime(0.001, time + duration);
    o.frequency.setValueAtTime(mtof(midi), time);
    o.connect(f);
    f.connect(g);
    g.connect(dest);
    o.start(time);
    o.stop(time + duration + 0.04);
}

function getAudioContext() {
    if (!audioCtx) {
        audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    return audioCtx;
}

function createReverbImpulse(ctx, duration, decay) {
    const sampleRate = ctx.sampleRate;
    const length = Math.min(Math.floor(sampleRate * duration), sampleRate * 4);
    const impulse = ctx.createBuffer(2, length, sampleRate);
    for (let channel = 0; channel < 2; channel++) {
        const data = impulse.getChannelData(channel);
        for (let i = 0; i < length; i++) {
            data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, decay);
        }
    }
    return impulse;
}

function makeDistortionCurve(amount) {
    const n = 2048;
    const curve = new Float32Array(n);
    const k = amount * 10;
    for (let i = 0; i < n; i++) {
        const x = (i * 2) / n - 1;
        curve[i] = Math.tanh(x * (1 + k * 2.5));
    }
    return curve;
}

function buildGrooveEngine() {
    const ctx = getAudioContext();
    if (audioBuilt) return;

    const drumBus = ctx.createGain();
    drumBus.gain.value = 0.85;
    const synthBus = ctx.createGain();
    synthBus.gain.value = 0.75;

    const preMix = ctx.createGain();
    preMix.gain.value = 1;

    const waveShaper = ctx.createWaveShaper();
    waveShaper.curve = makeDistortionCurve(audioSettings.drive);
    waveShaper.oversample = '4x';

    const delay = ctx.createDelay(1.0);
    delay.delayTime.value = 0.22;
    const delayFeedback = ctx.createGain();
    delayFeedback.gain.value = 0.18;
    const dryGain = ctx.createGain();
    const wetDelayGain = ctx.createGain();
    const convolver = ctx.createConvolver();
    convolver.buffer = createReverbImpulse(ctx, 1.8, 2.2);
    const reverbGain = ctx.createGain();
    const sumFx = ctx.createGain();

    drumBus.connect(preMix);
    synthBus.connect(preMix);
    preMix.connect(waveShaper);

    waveShaper.connect(dryGain);
    dryGain.connect(sumFx);
    waveShaper.connect(delay);
    delay.connect(wetDelayGain);
    wetDelayGain.connect(sumFx);
    delay.connect(delayFeedback);
    delayFeedback.connect(delay);
    waveShaper.connect(convolver);
    convolver.connect(reverbGain);
    reverbGain.connect(sumFx);

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 22;
    compressor.ratio.value = 3;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.18;

    const makeupGain = ctx.createGain();
    makeupGain.gain.value = 2.2;
    const master = ctx.createGain();
    master.gain.value = 0;

    const beatAn = ctx.createAnalyser();
    beatAn.fftSize = 512;
    beatAn.smoothingTimeConstant = 0.62;

    sumFx.connect(compressor);
    compressor.connect(makeupGain);
    makeupGain.connect(master);
    master.connect(beatAn);
    beatAn.connect(ctx.destination);

    beatAnalyserNode = beatAn;
    beatFreqBuffer = new Uint8Array(beatAn.frequencyBinCount);

    const noiseBuffer = createNoiseBuffer(ctx, 0.25);

    audioRefs = {
        drumBus,
        synthBus,
        preMix,
        waveShaper,
        delay,
        delayFeedback,
        dryGain,
        wetDelayGain,
        convolver,
        reverbGain,
        sumFx,
        compressor,
        makeupGain,
        master,
        beatAnalyser: beatAn,
        beatFreqBuffer,
        noiseBuffer
    };
    audioBuilt = true;
}

function applyCompressorFromSettings() {
    if (!audioRefs || !audioRefs.compressor) return;
    const ctx = getAudioContext();
    const c = audioRefs.compressor;
    const amt = audioSettings.comp;
    const now = ctx.currentTime;
    c.ratio.setTargetAtTime(1 + amt * 16, now, 0.05);
    c.threshold.setTargetAtTime(-8 - (1 - amt) * 38, now, 0.05);
    c.knee.setTargetAtTime(8 + amt * 28, now, 0.05);
}

function applyDriveFromSettings() {
    if (!audioRefs || !audioRefs.waveShaper) return;
    audioRefs.waveShaper.curve = makeDistortionCurve(audioSettings.drive);
}

function scheduleGrooveSteps(rotSpeed, spacing) {
    if (!audioEnabled || !audioRefs || !audioCtx) return;
    const ctx = audioCtx;
    const pat = GROOVE_PATTERNS[audioSettings.groove] || GROOVE_PATTERNS.house;
    const m = audioSettings.motionLink;
    let rotNorm = Math.min(1, Math.max(0, (rotSpeed - 0.003) / 0.14));
    let spaceNorm = Math.min(1, Math.max(0, (spacing - 1) / 7));
    rotNorm = rotNorm * m + 0.35 * (1 - m);
    spaceNorm = spaceNorm * m + 0.35 * (1 - m);

    const bpm = audioSettings.bpm + rotNorm * 14 * m;
    const stepDur = 60 / bpm / 4;
    const swing = audioSettings.tremRate * 0.42;
    const dVel = audioSettings.tremolo;
    const root = getRootMidi(audioSettings.chord);

    let schedGuard = 0;
    while (grooveNextStepTime < ctx.currentTime + 0.14 && schedGuard++ < 64) {
        const step = grooveStepIndex % 16;
        const swingOff = step % 2 === 1 ? swing * stepDur * 0.38 : 0;
        const tPlay = grooveNextStepTime + swingOff;

        if (pat.kick[step]) {
            playKick(ctx, tPlay, dVel, audioRefs.drumBus);
        }
        if (pat.snare[step]) {
            playSnare(ctx, tPlay, dVel * 0.92, audioRefs.drumBus, audioRefs.noiseBuffer);
        }
        if (pat.hat[step]) {
            const openHat = step === 15 && pat.hat[step] > 0;
            playHat(ctx, tPlay, dVel * 0.55, audioRefs.drumBus, audioRefs.noiseBuffer, openHat);
        }

        const bOff = pat.bass[step];
        if (bOff !== null && bOff !== undefined) {
            playSynthVoice(ctx, tPlay, root + bOff, stepDur * 0.92, audioRefs.synthBus, false);
        }
        const lOff = pat.lead[step];
        if (lOff !== null && lOff !== undefined) {
            playSynthVoice(ctx, tPlay, root + 12 + lOff, stepDur * 0.75, audioRefs.synthBus, true);
        }

        grooveStepIndex++;
        grooveNextStepTime += stepDur;
    }

    const tt = ctx.currentTime;
    const wetD = audioSettings.delayMix * 0.5 + rotNorm * 0.12 * m;
    const wetR = audioSettings.reverb * 0.55 + spaceNorm * 0.15 * m;
    const dry = Math.max(0.38, 1 - wetD * 0.7 - wetR * 0.5);
    audioRefs.wetDelayGain.gain.setTargetAtTime(wetD * 0.9, tt, 0.08);
    audioRefs.reverbGain.gain.setTargetAtTime(wetR * 0.85, tt, 0.08);
    audioRefs.dryGain.gain.setTargetAtTime(dry, tt, 0.08);
    const dT = 0.06 + audioSettings.delayTime * 0.42;
    audioRefs.delay.delayTime.setTargetAtTime(dT, tt, 0.1);
    audioRefs.delayFeedback.gain.setTargetAtTime(audioSettings.delayFb * 0.35, tt, 0.08);

    const out = Math.min(0.58, Math.max(0.28, 0.35 * audioSettings.master));
    audioRefs.master.gain.setTargetAtTime(out, tt, 0.12);
}

function updateGrooveAudio(rotSpeed, spacing) {
    scheduleGrooveSteps(rotSpeed, spacing);
}

async function toggleAmbientAudio() {
    const ctx = getAudioContext();
    buildGrooveEngine();
    await ctx.resume();

    audioEnabled = !audioEnabled;

    if (audioEnabled) {
        syncAudioSettingsFromDOM();
        applyDriveFromSettings();
        applyCompressorFromSettings();
        grooveStepIndex = 0;
        grooveNextStepTime = ctx.currentTime + 0.08;
        const tt = ctx.currentTime;
        audioRefs.master.gain.cancelScheduledValues(tt);
        audioRefs.master.gain.setValueAtTime(0, tt);
        audioRefs.master.gain.setTargetAtTime(0.38 * audioSettings.master, tt, 0.25);
        audioToggleBtn.textContent = '🔊 Beat Lab on';
        audioToggleBtn.classList.add('on');
        audioToggleBtn.setAttribute('aria-pressed', 'true');
    } else {
        const tt = ctx.currentTime;
        audioRefs.master.gain.cancelScheduledValues(tt);
        audioRefs.master.gain.setTargetAtTime(0, tt, 0.35);
        audioToggleBtn.textContent = '🔇 Enable audio';
        audioToggleBtn.classList.remove('on');
        audioToggleBtn.setAttribute('aria-pressed', 'false');
    }
}

function syncAudioSettingsFromDOM() {
    audioSettings.master = Number(document.getElementById('fx-master').value) / 100;
    audioSettings.motionLink = Number(document.getElementById('fx-motion').value) / 100;
    audioSettings.bpm = Number(document.getElementById('fx-bpm').value);
    audioSettings.groove = document.getElementById('fx-preset').value;
    audioSettings.reverb = Number(document.getElementById('fx-reverb').value) / 100;
    audioSettings.delayMix = Number(document.getElementById('fx-delay-mix').value) / 100;
    audioSettings.delayTime = Number(document.getElementById('fx-delay-time').value) / 100;
    audioSettings.delayFb = Number(document.getElementById('fx-delay-fb').value) / 100;
    audioSettings.bright = Number(document.getElementById('fx-bright').value) / 100;
    audioSettings.filterQ = Number(document.getElementById('fx-q').value) / 100;
    audioSettings.tremolo = Number(document.getElementById('fx-trem').value) / 100;
    audioSettings.tremRate = Number(document.getElementById('fx-trem-rate').value) / 100;
    audioSettings.drive = Number(document.getElementById('fx-drive').value) / 100;
    audioSettings.comp = Number(document.getElementById('fx-comp').value) / 100;
    audioSettings.filterType = document.getElementById('fx-filter-type').value;
    audioSettings.chord = document.getElementById('fx-chord').value;
}

function updateFxLabel(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
}

function applyPreset(presetKey) {
    const p = AUDIO_PRESETS[presetKey];
    if (!p) return;

    const set = (id, v) => {
        const el = document.getElementById(id);
        if (el) el.value = v;
    };

    set('fx-master', p.master);
    set('fx-motion', p.motion);
    set('fx-bpm', p.bpm);
    set('fx-reverb', p.reverb);
    set('fx-delay-mix', p.delayMix);
    set('fx-delay-time', p.delayTime);
    set('fx-delay-fb', p.delayFb);
    set('fx-bright', p.bright);
    set('fx-q', p.q);
    set('fx-trem', p.trem);
    set('fx-trem-rate', p.tremRate);
    set('fx-drive', p.drive);
    set('fx-comp', p.comp);
    document.getElementById('fx-filter-type').value = p.filterType;
    document.getElementById('fx-chord').value = p.chord;
    document.getElementById('fx-preset').value = presetKey;

    refreshFxLabels();
    syncAudioSettingsFromDOM();
    applyDriveFromSettings();
    applyCompressorFromSettings();
}

function refreshFxLabels() {
    updateFxLabel('fx-master-val', document.getElementById('fx-master').value + '%');
    updateFxLabel('fx-motion-val', document.getElementById('fx-motion').value + '%');
    updateFxLabel('fx-bpm-val', document.getElementById('fx-bpm').value);
    updateFxLabel('fx-reverb-val', document.getElementById('fx-reverb').value + '%');
    updateFxLabel('fx-delay-mix-val', document.getElementById('fx-delay-mix').value + '%');
    updateFxLabel('fx-delay-time-val', document.getElementById('fx-delay-time').value + '%');
    updateFxLabel('fx-delay-fb-val', document.getElementById('fx-delay-fb').value + '%');
    updateFxLabel('fx-bright-val', document.getElementById('fx-bright').value + '%');
    updateFxLabel('fx-q-val', document.getElementById('fx-q').value + '%');
    updateFxLabel('fx-trem-val', document.getElementById('fx-trem').value + '%');
    updateFxLabel('fx-trem-rate-val', document.getElementById('fx-trem-rate').value + '%');
    updateFxLabel('fx-drive-val', document.getElementById('fx-drive').value + '%');
    updateFxLabel('fx-comp-val', document.getElementById('fx-comp').value + '%');
}

function wireAudioPanel() {
    const ids = [
        'fx-master', 'fx-motion', 'fx-bpm', 'fx-reverb', 'fx-delay-mix', 'fx-delay-time', 'fx-delay-fb',
        'fx-bright', 'fx-q', 'fx-trem', 'fx-trem-rate', 'fx-drive', 'fx-comp'
    ];
    ids.forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('input', () => {
                refreshFxLabels();
                syncAudioSettingsFromDOM();
                if (id === 'fx-drive') applyDriveFromSettings();
                if (id === 'fx-comp') applyCompressorFromSettings();
            });
        }
    });

    document.getElementById('fx-filter-type').addEventListener('change', syncAudioSettingsFromDOM);
    document.getElementById('fx-chord').addEventListener('change', syncAudioSettingsFromDOM);

    document.getElementById('fx-preset').addEventListener('change', (e) => {
        applyPreset(e.target.value);
    });

    audioPanelToggle.addEventListener('click', () => {
        audioPanel.classList.toggle('collapsed');
        const collapsed = audioPanel.classList.contains('collapsed');
        audioPanelToggle.textContent = collapsed ? '▶' : '◀';
        audioPanelToggle.setAttribute('aria-expanded', (!collapsed).toString());
    });

    syncAudioSettingsFromDOM();
    refreshFxLabels();
}

wireAudioPanel();

audioToggleBtn.addEventListener('click', () => {
    toggleAmbientAudio().catch(() => {});
});

// Resume audio after tab focus (Safari / mobile)
document.addEventListener('visibilitychange', () => {
    if (!document.hidden && audioCtx && audioEnabled) {
        audioCtx.resume().catch(() => {});
    }
});

// ==========================================
// MEDIAPIPE HANDS SETUP
// ==========================================

function onResults(results) {
    // Hide loading text once we get first results
    if (loadingEl.style.display !== 'none') {
        loadingEl.style.display = 'none';
    }

    // Set canvas dimensions to match video aspect
    if (canvasElement.width !== videoElement.videoWidth) {
        canvasElement.width = videoElement.videoWidth;
        canvasElement.height = videoElement.videoHeight;
    }

    canvasCtx.save();
    canvasCtx.clearRect(0, 0, canvasElement.width, canvasElement.height);

    // Draw the camera feed (mirrored)
    canvasCtx.translate(canvasElement.width, 0);
    canvasCtx.scale(-1, 1);
    canvasCtx.drawImage(results.image, 0, 0, canvasElement.width, canvasElement.height);

    let hand1Dist = null;
    let hand2Dist = null;

    if (results.multiHandLandmarks && results.multiHandedness) {
        for (let i = 0; i < results.multiHandLandmarks.length; i++) {
            const landmarks = results.multiHandLandmarks[i];
            const handedness = results.multiHandedness[i].label; // "Left" or "Right"
            
            // Draw Hand Tracking visuals
            drawConnectors(canvasCtx, landmarks, HAND_CONNECTIONS, {color: '#FFFFFF', lineWidth: 3});
            drawLandmarks(canvasCtx, landmarks, {color: '#FF0000', lineWidth: 1, radius: 3});
            
            // Thumb is 4, Index is 8
            const thumb = landmarks[4];
            const index = landmarks[8];
            
            // Draw connecting line between thumb and index
            canvasCtx.beginPath();
            canvasCtx.moveTo(thumb.x * canvasElement.width, thumb.y * canvasElement.height);
            canvasCtx.lineTo(index.x * canvasElement.width, index.y * canvasElement.height);
            canvasCtx.lineWidth = 4;
            canvasCtx.strokeStyle = '#00FFCC';
            canvasCtx.stroke();
            
            // Calculate distance (compensating for aspect ratio)
            const aspectRatio = videoElement.videoHeight / videoElement.videoWidth;
            const dx = thumb.x - index.x;
            const dy = (thumb.y - index.y) * aspectRatio;
            const dist = Math.sqrt(dx*dx + dy*dy);
            
            // Assign distances. Usually index 0 is first detected hand, index 1 is second.
            // We can strictly use Left/Right, but MediaPipe swaps them on front camera sometimes.
            // Let's use i=0 for Hand 1 and i=1 for Hand 2 to be consistent if both hands are up.
            if (i === 0) {
                hand1Dist = dist;
            } else if (i === 1) {
                hand2Dist = dist;
            }

            // Draw distance text on canvas
            canvasCtx.save();
            canvasCtx.translate(canvasElement.width, 0); // Un-mirror for text
            canvasCtx.scale(-1, 1);
            canvasCtx.font = "bold 20px Arial";
            canvasCtx.fillStyle = "#FFFFFF";
            const textX = (1 - thumb.x) * canvasElement.width;
            const textY = thumb.y * canvasElement.height - 20;
            const displayText = (i === 0) ? `Rotation ${dist.toFixed(2)}` : `Distance ${dist.toFixed(2)}`;
            canvasCtx.fillText(displayText, textX, textY);
            canvasCtx.restore();
        }
    }
    canvasCtx.restore();

    // -- Map Distances to 3D Controls -- //
    
    // Hand 1 (Rotation Control)
    if (hand1Dist !== null) {
        dist1El.innerText = hand1Dist.toFixed(3);
        // Dist usually ranges ~0.02 (closed) to ~0.3 (open)
        // Map 0 -> 0.3 to 0.0 -> 0.15 rotation speed
        targetRotationSpeed = hand1Dist * 0.5;
    } else {
        // Slow down if no hand
        targetRotationSpeed = 0.005; 
        dist1El.innerText = "---";
    }

    // Hand 2 (Spacing Control)
    if (hand2Dist !== null) {
        dist2El.innerText = hand2Dist.toFixed(3);
        // Map dist ~0.02 (closed) -> spacing = 1.0 (clumped)
        // Map dist ~0.3  (open)   -> spacing = 5.0 (spread)
        // Let's clamp and scale
        let mappedSpacing = 1.5 + (hand2Dist * 15.0);
        targetSpacing = Math.max(1.0, Math.min(mappedSpacing, 8.0));
    } else {
        targetSpacing = baseSpacingDefault; // default
        dist2El.innerText = "---";
    }
}

// Init MediaPipe Hands
const hands = new Hands({locateFile: (file) => {
    return `https://cdn.jsdelivr.net/npm/@mediapipe/hands/${file}`;
}});
hands.setOptions({
    maxNumHands: 2,
    modelComplexity: 1, // 0 for fast, 1 for accurate
    minDetectionConfidence: 0.5,
    minTrackingConfidence: 0.5
});
hands.onResults(onResults);

// Setup WebCam
const cameraFeed = new Camera(videoElement, {
    onFrame: async () => {
        await hands.send({image: videoElement});
    },
    width: 1280,
    height: 720
});
cameraFeed.start();

// ==========================================
// AUDIO → VISUALS (analysers + optional mic / tab)
// ==========================================
function analyzeBandEnergy(analyser, buf) {
    if (!analyser || !buf) return { bass: 0, energy: 0 };
    analyser.getByteFrequencyData(buf);
    const n = buf.length;
    const bassEnd = Math.max(2, Math.floor(n * 0.12));
    let bSum = 0;
    for (let i = 0; i < bassEnd; i++) bSum += buf[i];
    const bass = (bSum / bassEnd) / 255;
    let t = 0;
    for (let i = 0; i < n; i++) t += buf[i];
    const energy = (t / n) / 255;
    return { bass, energy };
}

function updateVisualAudioPulse() {
    if (audioEnabled && beatAnalyserNode && beatFreqBuffer) {
        const { bass, energy } = analyzeBandEnergy(beatAnalyserNode, beatFreqBuffer);
        const comb = bass * 0.62 + energy * 0.38;
        smoothBeatEnergy = smoothBeatEnergy * 0.76 + comb * 0.24;
    } else {
        smoothBeatEnergy *= 0.9;
    }

    if (micAnalyserNode && micFreqBuffer) {
        const { energy } = analyzeBandEnergy(micAnalyserNode, micFreqBuffer);
        smoothMicEnergy = smoothMicEnergy * 0.74 + energy * 0.26;
    } else {
        smoothMicEnergy *= 0.92;
    }

    if (tabAnalyserNode && tabFreqBuffer) {
        const { energy } = analyzeBandEnergy(tabAnalyserNode, tabFreqBuffer);
        smoothTabEnergy = smoothTabEnergy * 0.74 + energy * 0.26;
    } else {
        smoothTabEnergy *= 0.92;
    }

    const rotN = Math.min(1, currentRotationSpeed / 0.16);
    const spaceN = Math.min(1, (currentSpacing - 1) / 7);
    const handMag = (rotN + spaceN) * 0.5;
    const ml = audioSettings.motionLink || 0;
    const handBlend =
        visualSettings.audioHands * (0.25 + handMag * 0.75) * (0.35 + ml * 0.65);

    const wb = visualSettings.audioBeat;
    const wm = visualSettings.audioMic;
    const wt = visualSettings.audioTab;
    const wSum = wb + wm + wt + 0.001;
    const mix =
        (smoothBeatEnergy * wb + smoothMicEnergy * wm + smoothTabEnergy * wt) / wSum;

    lastVisualAudioPulse = mix * (0.45 + handBlend * 0.55);
    return lastVisualAudioPulse;
}

async function ensureCtxForCapture() {
    const ctx = getAudioContext();
    await ctx.resume();
    return ctx;
}

async function toggleMicVisual() {
    const btn = document.getElementById('btn-mic-visual');
    const status = document.getElementById('mic-visual-status');
    if (micStreamRef) {
        micStreamRef.getTracks().forEach((tr) => tr.stop());
        micStreamRef = null;
        micSourceRef = null;
        micAnalyserNode = null;
        micFreqBuffer = null;
        if (btn) btn.classList.remove('on');
        if (status) status.textContent = 'Capture: mic off';
        return;
    }
    try {
        const ctx = await ensureCtxForCapture();
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
            video: false
        });
        micStreamRef = stream;
        const src = ctx.createMediaStreamSource(stream);
        micSourceRef = src;
        const an = ctx.createAnalyser();
        an.fftSize = 512;
        an.smoothingTimeConstant = 0.55;
        src.connect(an);
        micAnalyserNode = an;
        micFreqBuffer = new Uint8Array(an.frequencyBinCount);
        if (btn) btn.classList.add('on');
        if (status) status.textContent = 'Mic: on — feeds visuals (no speaker playback)';
    } catch (e) {
        if (status) status.textContent = 'Mic permission denied or unavailable';
    }
}

async function toggleTabAudioVisual() {
    const btn = document.getElementById('btn-tab-audio-visual');
    const status = document.getElementById('mic-visual-status');
    if (tabStreamRef) {
        tabStreamRef.getTracks().forEach((tr) => tr.stop());
        tabStreamRef = null;
        tabSourceRef = null;
        tabAnalyserNode = null;
        tabFreqBuffer = null;
        if (btn) btn.classList.remove('on');
        if (status) status.textContent = 'Capture: tab off';
        return;
    }
    try {
        const ctx = await ensureCtxForCapture();
        const stream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: true
        });
        tabStreamRef = stream;
        const src = ctx.createMediaStreamSource(stream);
        tabSourceRef = src;
        const an = ctx.createAnalyser();
        an.fftSize = 512;
        an.smoothingTimeConstant = 0.5;
        src.connect(an);
        tabAnalyserNode = an;
        tabFreqBuffer = new Uint8Array(an.frequencyBinCount);
        if (btn) btn.classList.add('on');
        if (status) status.textContent = 'Tab: on — share a tab with music (Chrome)';
        stream.getVideoTracks().forEach((tr) => {
            tr.addEventListener('ended', () => {
                if (tabStreamRef === stream) toggleTabAudioVisual().catch(() => {});
            });
        });
    } catch (e) {
        if (status) status.textContent = 'Tab capture cancelled';
    }
}

const btnMicVis = document.getElementById('btn-mic-visual');
if (btnMicVis) btnMicVis.addEventListener('click', () => toggleMicVisual().catch(() => {}));
const btnTabVis = document.getElementById('btn-tab-audio-visual');
if (btnTabVis) btnTabVis.addEventListener('click', () => toggleTabAudioVisual().catch(() => {}));

// ==========================================
// RENDER LOOP
// ==========================================
function animate() {
    requestAnimationFrame(animate);

    const t = performance.now() * 0.001;

    updateVisualAudioPulse();

    // Smoothly interpolate rotation speed
    currentRotationSpeed += (targetRotationSpeed - currentRotationSpeed) * 0.1;

    const spin = currentRotationSpeed * visualSettings.spinMul;
    artGroup.rotation.y += spin;
    artGroup.rotation.x += spin * 0.52;

    // Smoothly interpolate spacing
    currentSpacing += (targetSpacing - currentSpacing) * 0.1;

    const ss = currentSpacing * (visualSettings.spaceScale / 100);
    const wv = visualSettings.wave;
    const pu = visualSettings.pulse;
    const ch = visualSettings.chaos;

    artGroup.children.forEach((mesh) => {
        if (!mesh.isMesh || !mesh.userData.base) return;
        const b = mesh.userData.base;
        const seed = mesh.userData.seed || 0;
        let x = b.x * ss;
        let y = b.y * ss;
        let z = b.z * ss;
        if (wv > 0) {
            x += Math.sin(t * 1.9 + seed) * wv * 0.55;
            y += Math.cos(t * 1.4 + seed * 0.8) * wv * 0.55;
            z += Math.sin(t * 1.1 + seed * 0.4) * wv * 0.55;
        }
        if (ch > 0) {
            x += Math.sin(seed * 3.17 + t * 2.2) * ch * 0.32;
            y += Math.cos(seed * 2.41 + t * 1.8) * ch * 0.32;
            z += Math.sin(seed * 4.02 + t * 2.6) * ch * 0.32;
        }
        mesh.position.set(x, y, z);
        const ap = lastVisualAudioPulse;
        if (pu > 0) {
            const sc = (1 + pu * 0.42 * Math.sin(t * 2.5 + seed)) * (1 + ap * 0.5);
            mesh.scale.setScalar(sc);
        } else {
            mesh.scale.setScalar(1 + ap * 0.35);
        }
    });

    artGroup.scale.setScalar(1 + lastVisualAudioPulse * 0.12);

    const st = visualSettings.strobe / 100;
    if (st > 0) {
        const flick = 0.5 + 0.5 * Math.sin(t * (4 + st * 14)) ** 2;
        directionalLight.intensity = 1.2 * (0.55 + flick * st * 1.8);
        pointLight.intensity = 1.0 * (0.55 + flick * st * 1.5);
        ambientLight.intensity = 0.5 + st * 0.45 * flick;
    } else {
        const b = 1 + lastVisualAudioPulse * 0.55;
        directionalLight.intensity = 1.2 * b;
        pointLight.intensity = 1.0 * b;
        ambientLight.intensity = 0.55 + lastVisualAudioPulse * 0.28;
    }

    updateGrooveAudio(currentRotationSpeed, currentSpacing);

    renderer.render(scene, camera);
}
animate();

// Handle Window Resize
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
});
