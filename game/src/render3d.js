// TIDEBOUND v3 harbour rendering: an isometric harbour of four
// materials — sandstone quay, timber yards, brick reach, iron steps —
// on bright open water, with big readable figures and a lighthouse
// gate whose beam can be found from anywhere on the chart. No wall
// is green: the material IS the landmark.

import * as THREE from 'three';
import { ZONE_ACCENT, ZONE_CAP, ZONE_FLOOR, ZONE_WALL, zoneOf } from './levels.js';
import { cellKey, edgeKey, rotatorOpen } from './logic.js';

const TIMBER = 0x8a5a34;
const BRASS = 0xc9962e;

function standard(color, extra = {}) {
  const { metalness, roughness, ...rest } = extra;
  return new THREE.MeshLambertMaterial({ color, ...rest });
}

export class HarbourView {
  constructor(host) {
    this.host = host;
    this.renderer = new THREE.WebGLRenderer({ antialias: false });
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    host.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x2b6cb8);
    this.scene.fog = new THREE.Fog(0x2b6cb8, 70, 150);
    this.camera = new THREE.PerspectiveCamera(42, 1.6, 0.1, 320);

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x274b63, 1.35));
    this.sun = new THREE.DirectionalLight(0xffe9c0, 2.3);
    this.sun.position.set(15, 27, 9);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.scene.add(this.sun);

    this.world = null;
    this.level = null;
    this.orbit = { azimuth: 0, lift: 0, zoom: 1 };
    this.cameraTarget = new THREE.Vector3();
    this.bursts = [];
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const width = this.host.clientWidth || window.innerWidth;
    const height = this.host.clientHeight || window.innerHeight;
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  cellToWorld(x, y) {
    const cfg = this.level.cfg;
    return new THREE.Vector3(x - cfg.width / 2 + 0.5, 0, y - cfg.height / 2 + 0.5);
  }

  worldToCell(point) {
    const cfg = this.level.cfg;
    return {
      x: Math.floor(point.x + cfg.width / 2),
      y: Math.floor(point.z + cfg.height / 2),
    };
  }

  loadLevel(level) {
    if (this.world) {
      this.scene.remove(this.world);
      this.world.traverse((node) => {
        if (node.geometry) node.geometry.dispose();
      });
    }
    this.level = level;
    this.world = new THREE.Group();
    this.scene.add(this.world);
    this.dynamic = {
      gateAmount: 0, sluiceAmount: 0, rotators: [],
      pearls: new Map(), trail: new Map(), guards: [], routeDots: [],
    };
    this.buildWaterAndBase();
    this.buildFloors();
    this.buildWalls();
    this.buildProps();
    this.buildLandmarks();
    this.buildTools();
    this.buildLighthouse();
    this.keeper = this.buildKeeper(0xc23b2a, 0x14424f, true);
    this.world.add(this.keeper.group);
    const wardenLook = {
      patrol: [0x2c4a7c, 0xf2b134],
      hunter: [0x4b2a63, 0xb388ff],
      ambush: [0x6e1423, 0xff5c7a],
    };
    for (const spawn of level.guardSpawns) {
      const [coat, hat] = wardenLook[spawn.kind] || wardenLook.hunter;
      const warden = this.buildKeeper(coat, hat, false);
      this.world.add(warden.group);
      this.dynamic.guards.push(warden);
    }
    const span = Math.max(level.cfg.width, level.cfg.height);
    const shadow = this.sun.shadow.camera;
    shadow.left = -span; shadow.right = span;
    shadow.top = span; shadow.bottom = -span;
    shadow.updateProjectionMatrix();
    this.cameraTarget.set(0, 0, 0);
    this.renderer.shadowMap.needsUpdate = true;
  }

  buildWaterAndBase() {
    const cfg = this.level.cfg;
    const water = new THREE.Mesh(
      new THREE.CircleGeometry(Math.max(cfg.width, cfg.height) * 2.4, 40),
      new THREE.MeshBasicMaterial({ color: 0x124e7d }),
    );
    water.rotation.x = -Math.PI / 2;
    water.position.y = -0.58;
    this.world.add(water);
    this.water = water;

    // Distant islets and two little boats keep the poster from
    // floating in void.
    const silhouette = standard(0x1d3f66);
    for (let i = 0; i < 9; i++) {
      const angle = (i / 9) * Math.PI * 2 + 0.35;
      const radius = 40 + (i % 3) * 7;
      const rock = new THREE.Mesh(
        new THREE.ConeGeometry(3.4 + (i % 4), 4.5 + (i % 3) * 1.7, 7), silhouette,
      );
      rock.position.set(Math.cos(angle) * radius, 0.4, Math.sin(angle) * radius - 8);
      this.world.add(rock);
    }
    for (const [bx, bz, turn] of [[-cfg.width * 0.85, cfg.height * 0.55, 0.6], [cfg.width * 0.9, -cfg.height * 0.5, -0.9]]) {
      const boat = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.55, 1.05), standard(0x8a5a34));
      hull.position.y = 0.1;
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 8), standard(0x5d4128));
      mast.position.y = 1.4;
      const sail = new THREE.Mesh(new THREE.ConeGeometry(0.85, 1.9, 4), standard(0xfdf6e3));
      sail.scale.z = 0.16;
      sail.position.set(0.45, 1.45, 0);
      boat.add(hull, mast, sail);
      boat.position.set(bx, -0.35, bz);
      boat.rotation.y = turn;
      this.world.add(boat);
    }

    const base = new THREE.Mesh(
      new THREE.BoxGeometry(cfg.width + 1.7, 0.72, cfg.height + 1.7),
      standard(0x9a7a52),
    );
    base.position.y = -0.37;
    base.receiveShadow = true;
    this.world.add(base);
    const rim = new THREE.Mesh(
      new THREE.BoxGeometry(cfg.width + 2.1, 0.24, cfg.height + 2.1),
      standard(0x6e5136),
    );
    rim.position.y = -0.7;
    this.world.add(rim);
  }

  buildFloors() {
    const level = this.level;
    const cfg = level.cfg;
    const floorGeo = new THREE.BoxGeometry(0.985, 0.09, 0.985);
    const byZone = [[], [], [], []];
    for (let y = 0; y < cfg.height; y++) {
      for (let x = 0; x < cfg.width; x++) {
        byZone[zoneOf(cfg, x, y)].push(this.cellToWorld(x, y));
      }
    }
    const dummy = new THREE.Object3D();
    byZone.forEach((positions, zone) => {
      const tiles = new THREE.InstancedMesh(floorGeo, standard(ZONE_FLOOR[zone]), positions.length);
      positions.forEach((pos, i) => {
        dummy.position.set(pos.x, 0.02, pos.z);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        tiles.setMatrixAt(i, dummy.matrix);
      });
      tiles.receiveShadow = true;
      this.world.add(tiles);
    });
    // Algae-slick stone: glossy teal with pale bubbles.
    const slickMat = standard(0x7bd88f, { emissive: 0x1d5c2e, emissiveIntensity: 0.35 });
    const bubbleMat = new THREE.MeshBasicMaterial({ color: 0xd8fff4, transparent: true, opacity: 0.8 });
    for (const key of level.slippery) {
      const [x, y] = key.split(',').map(Number);
      const pos = this.cellToWorld(x, y);
      const slab = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.05, 0.92), slickMat);
      slab.position.set(pos.x, 0.09, pos.z);
      slab.receiveShadow = true;
      this.world.add(slab);
      for (let i = 0; i < 3; i++) {
        const bubble = new THREE.Mesh(new THREE.SphereGeometry(0.05 + i * 0.02, 10, 8), bubbleMat);
        bubble.position.set(pos.x - 0.24 + i * 0.23, 0.14, pos.z + ((i * 37) % 5 - 2) * 0.11);
        this.world.add(bubble);
      }
    }
    // Tide currents: bright blue arrow tiles, direction unmistakable.
    const currentMat = standard(0x1b7fd4, { emissive: 0x0a4a7a, emissiveIntensity: 0.65 });
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const arrowTurn = { north: Math.PI, south: 0, east: -Math.PI / 2, west: Math.PI / 2 };
    for (const [key, dir] of level.currents) {
      const [x, y] = key.split(',').map(Number);
      const pos = this.cellToWorld(x, y);
      const tile = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.055, 0.94), currentMat);
      tile.position.set(pos.x, 0.095, pos.z);
      tile.receiveShadow = true;
      const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.72, 4), arrowMat);
      arrow.rotation.x = Math.PI / 2;
      arrow.scale.y = 1;
      const holder = new THREE.Group();
      holder.add(arrow);
      arrow.position.set(0, 0.16, 0.08);
      holder.position.copy(pos);
      holder.rotation.y = arrowTurn[dir];
      this.world.add(tile, holder);
    }
  }

  wallSegments() {
    const level = this.level;
    const cfg = level.cfg;
    const special = new Set();
    if (level.gate) special.add(level.gate.key);
    if (level.sluice) special.add(level.sluice.key);
    for (const rotator of level.rotators) special.add(rotator.key);
    const segments = [];
    const add = (ax, ay, bx, by, px, pz, rotated) => {
      if (special.has(edgeKey(ax, ay, bx, by))) return;
      segments.push({ px, pz, rotated, zone: zoneOf(cfg, ax, ay) });
    };
    for (let y = 0; y < cfg.height; y++) {
      for (let x = 0; x < cfg.width; x++) {
        const cell = level.cells[y][x];
        const pos = this.cellToWorld(x, y);
        if (cell.n) add(x, y, x, y - 1, pos.x, pos.z - 0.5, false);
        if (cell.w) add(x, y, x - 1, y, pos.x - 0.5, pos.z, true);
        if (y === cfg.height - 1 && cell.s) {
          segments.push({ px: pos.x, pz: pos.z + 0.5, rotated: false, zone: zoneOf(cfg, x, y) });
        }
        if (x === cfg.width - 1 && cell.e) {
          segments.push({ px: pos.x + 0.5, pz: pos.z, rotated: true, zone: zoneOf(cfg, x, y) });
        }
      }
    }
    return segments;
  }

  buildWalls() {
    // Four materials, four cap colours, corner posts at the joins:
    // sandstone + terracotta, timber + dark oak, brick + cream,
    // iron slate + brass. The quarter you are in reads instantly.
    const segments = this.wallSegments();
    const wallGeo = new THREE.BoxGeometry(1.1, 1.05, 0.34);
    const capGeo = new THREE.BoxGeometry(1.14, 0.16, 0.44);
    const dummy = new THREE.Object3D();
    for (let zone = 0; zone < 4; zone++) {
      const mine = segments.filter((s) => s.zone === zone);
      if (!mine.length) continue;
      const walls = new THREE.InstancedMesh(wallGeo, standard(ZONE_WALL[zone]), mine.length);
      const caps = new THREE.InstancedMesh(capGeo, standard(ZONE_CAP[zone]), mine.length);
      mine.forEach((segment, i) => {
        dummy.position.set(segment.px, 0.58, segment.pz);
        dummy.rotation.set(0, segment.rotated ? Math.PI / 2 : 0, 0);
        dummy.updateMatrix();
        walls.setMatrixAt(i, dummy.matrix);
        dummy.position.y = 1.16;
        dummy.updateMatrix();
        caps.setMatrixAt(i, dummy.matrix);
      });
      walls.castShadow = walls.receiveShadow = true;
      caps.receiveShadow = true;
      this.world.add(walls, caps);
    }
    // Corner posts where walls meet, capped with zone-coloured balls.
    const cfg = this.level.cfg;
    const posts = [];
    for (let gy = 0; gy <= cfg.height; gy++) {
      for (let gx = 0; gx <= cfg.width; gx++) {
        if ((gx + gy) % 2 === 0) posts.push({ gx, gy });
      }
    }
    const postGeo = new THREE.CylinderGeometry(0.13, 0.15, 1.5, 8);
    const postMesh = new THREE.InstancedMesh(postGeo, standard(0x4a3826), posts.length);
    posts.forEach((post, i) => {
      dummy.position.set(post.gx - cfg.width / 2, 0.75, post.gy - cfg.height / 2);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      postMesh.setMatrixAt(i, dummy.matrix);
    });
    postMesh.castShadow = true;
    this.world.add(postMesh);
  }

  buildProps() {
    // Harbour clutter in dead-end corners: barrels and crates in zone
    // colours. Decoration only — tucked into corners, never hiding
    // a corridor mouth.
    const level = this.level;
    const cfg = level.cfg;
    const barrelGeo = new THREE.CylinderGeometry(0.17, 0.19, 0.42, 12);
    const crateGeo = new THREE.BoxGeometry(0.36, 0.36, 0.36);
    let placed = 0;
    for (let y = 0; y < cfg.height && placed < 26; y++) {
      for (let x = 0; x < cfg.width && placed < 26; x++) {
        if ((x * 7 + y * 13) % 9 !== 0) continue;
        if (x === level.start.x && y === level.start.y) continue;
        if (x === level.exit.x && y === level.exit.y) continue;
        const pos = this.cellToWorld(x, y);
        const zone = zoneOf(cfg, x, y);
        const prop = placed % 2 === 0
          ? new THREE.Mesh(barrelGeo, standard(ZONE_ACCENT[zone]))
          : new THREE.Mesh(crateGeo, standard(0xa9743f));
        prop.position.set(pos.x + 0.31, 0.26, pos.z + 0.31);
        prop.rotation.y = (x + y) * 0.4;
        prop.castShadow = true;
        this.world.add(prop);
        placed++;
      }
    }
  }

  edgePose(edge) {
    const a = this.cellToWorld(edge.a.x, edge.a.y);
    const b = this.cellToWorld(edge.b.x, edge.b.y);
    const mid = a.clone().add(b).multiplyScalar(0.5);
    const rotated = edge.a.x !== edge.b.x;
    return { mid, rotated };
  }

  buildGateDoor(edge, color) {
    const { mid, rotated } = this.edgePose(edge);
    const group = new THREE.Group();
    group.position.copy(mid);
    group.rotation.y = rotated ? Math.PI / 2 : 0;
    const frameMat = standard(0x5d4128);
    for (const side of [-0.54, 0.54]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.6, 0.34), frameMat);
      post.position.set(side, 0.8, 0);
      post.castShadow = true;
      group.add(post);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), standard(BRASS));
      knob.position.set(side, 1.68, 0);
      group.add(knob);
    }
    const doors = [];
    for (const side of [-1, 1]) {
      const hinge = new THREE.Group();
      hinge.position.set(side * 0.52, 0, 0);
      const panel = new THREE.Mesh(new THREE.BoxGeometry(0.52, 1.14, 0.13), standard(color));
      panel.position.set(-side * 0.26, 0.62, 0);
      panel.castShadow = true;
      hinge.add(panel);
      for (const bandY of [0.3, 0.94]) {
        const band = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.1, 0.16), standard(BRASS));
        band.position.set(-side * 0.26, bandY, 0);
        hinge.add(band);
      }
      group.add(hinge);
      doors.push({ hinge, side });
    }
    const bridge = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.08, 0.22), standard(TIMBER));
      plank.position.set(0, 0.09, -0.38 + i * 0.25);
      plank.receiveShadow = true;
      bridge.add(plank);
    }
    bridge.visible = false;
    group.add(bridge);
    this.world.add(group);
    return { group, doors, bridge };
  }

  buildTools() {
    const level = this.level;
    if (level.gate) {
      this.dynamic.gate = this.buildGateDoor(level.gate, level.keyCell ? 0x7a4a12 : 0x9a6436);
    }
    if (level.sluice) {
      this.dynamic.sluice = this.buildGateDoor(level.sluice, 0x1f7a8c);
      const { mid, rotated } = this.edgePose(level.sluice);
      const channel = new THREE.Mesh(
        new THREE.BoxGeometry(rotated ? 1.6 : 0.66, 0.06, rotated ? 0.66 : 1.6),
        standard(0x1b7f9e, { emissive: 0x0a3d52, emissiveIntensity: 0.55 }),
      );
      channel.position.set(mid.x, 0.08, mid.z);
      this.world.add(channel);
    }
    if (level.switchCell) {
      const pos = this.cellToWorld(level.switchCell.x, level.switchCell.y);
      const plate = new THREE.Mesh(
        new THREE.CylinderGeometry(0.4, 0.46, 0.12, 24),
        standard(BRASS, { emissive: 0x5a3a08, emissiveIntensity: 0.4 }),
      );
      plate.position.set(pos.x, 0.12, pos.z);
      plate.castShadow = true;
      const star = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.2), new THREE.MeshBasicMaterial({ color: 0xffd98a }),
      );
      star.position.set(pos.x, 0.48, pos.z);
      this.world.add(plate, star);
      this.dynamic.switchPlate = plate;
      this.dynamic.switchStar = star;
    }
    if (level.keyCell) {
      // The great brass key, floating and turning over its plinth —
      // big enough to spot across the whole harbour.
      const pos = this.cellToWorld(level.keyCell.x, level.keyCell.y);
      const keyGroup = new THREE.Group();
      const gold = standard(0xffc93e, { emissive: 0x8a5a00, emissiveIntensity: 0.55 });
      const bow = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.09, 12, 28), gold);
      bow.position.y = 0.42;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.85, 12), gold);
      shaft.position.y = -0.25;
      const toothA = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.11, 0.11), gold);
      toothA.position.set(0.16, -0.5, 0);
      const toothB = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.11, 0.11), gold);
      toothB.position.set(0.13, -0.68, 0);
      const plinth = new THREE.Mesh(
        new THREE.CylinderGeometry(0.36, 0.46, 0.32, 8), standard(0x7a4a12),
      );
      plinth.position.y = -1.05;
      keyGroup.add(bow, shaft, toothA, toothB, plinth);
      keyGroup.position.set(pos.x, 1.35, pos.z);
      keyGroup.traverse((node) => { node.castShadow = true; });
      const glow = new THREE.PointLight(0xffc93e, 16, 8);
      glow.position.set(pos.x, 1.5, pos.z);
      this.world.add(keyGroup, glow);
      this.dynamic.keyGroup = keyGroup;
      this.dynamic.keyGlow = glow;
    }
    if (level.sluiceWheel) {
      const pos = this.cellToWorld(level.sluiceWheel.x, level.sluiceWheel.y);
      const wheel = new THREE.Group();
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.06, 10, 28), standard(0x1f7a8c));
      wheel.add(rim);
      for (let i = 0; i < 3; i++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.06, 0.06), standard(BRASS));
        spoke.rotation.z = (i * Math.PI) / 3;
        wheel.add(spoke);
      }
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.6, 10), standard(TIMBER));
      post.position.y = -0.46;
      wheel.add(post);
      wheel.position.set(pos.x + 0.3, 0.86, pos.z - 0.3);
      wheel.rotation.y = Math.PI / 5;
      this.world.add(wheel);
      this.dynamic.sluiceWheel = wheel;
    }
    for (const rotator of level.rotators) {
      const { mid, rotated } = this.edgePose(rotator);
      const pivot = new THREE.Group();
      pivot.position.copy(mid);
      const segment = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.92, 0.24), standard(0xe8dcc0));
      segment.position.y = 0.5;
      segment.castShadow = true;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.16, 0.4), standard(0xd98a2b));
      cap.position.y = 1.02;
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 1.65, 12), standard(BRASS));
      axle.position.y = 0.82;
      pivot.add(segment, cap, axle);
      pivot.rotation.y = rotated ? Math.PI / 2 : 0;
      this.world.add(pivot);
      this.dynamic.rotators.push({ rotator, pivot, baseRotation: pivot.rotation.y, angle: 0 });
    }
    const pearlMat = standard(0xffffff, { emissive: 0x999999, emissiveIntensity: 0.3 });
    const shellMat = standard(0xf2a65a);
    for (const [key, pearl] of level.pearls) {
      const pos = this.cellToWorld(pearl.x, pearl.y);
      const group = new THREE.Group();
      const shell = new THREE.Mesh(
        new THREE.SphereGeometry(0.27, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), shellMat,
      );
      shell.rotation.x = Math.PI;
      shell.position.y = 0.18;
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.19, 18, 14), pearlMat);
      orb.position.y = 0.34;
      orb.castShadow = true;
      group.add(shell, orb);
      group.position.set(pos.x, 0.05, pos.z);
      this.world.add(group);
      this.dynamic.pearls.set(key, group);
    }
    if (level.crystalCell) {
      const pos = this.cellToWorld(level.crystalCell.x, level.crystalCell.y);
      const crystal = new THREE.Group();
      const gem = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.48),
        standard(0x54e0ff, { emissive: 0x1599bb, emissiveIntensity: 0.95 }),
      );
      gem.position.y = 0.95;
      gem.castShadow = true;
      const plinth = new THREE.Mesh(
        new THREE.CylinderGeometry(0.38, 0.48, 0.38, 8), standard(0x31556b),
      );
      plinth.position.y = 0.22;
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.66, 0.04, 10, 36),
        new THREE.MeshBasicMaterial({ color: 0x9ff3ff, transparent: true, opacity: 0.9 }),
      );
      halo.rotation.x = Math.PI / 2;
      halo.position.y = 0.95;
      crystal.add(gem, plinth, halo);
      crystal.position.copy(pos);
      const light = new THREE.PointLight(0x54e0ff, 16, 8);
      light.position.set(pos.x, 1.35, pos.z);
      this.world.add(crystal, light);
      this.dynamic.crystal = crystal;
      this.dynamic.crystalGem = gem;
      this.dynamic.crystalHalo = halo;
    }
  }

  buildLandmarks() {
    const cfg = this.level.cfg;
    const spots = [
      { x: 0, y: cfg.height - 1 },
      { x: cfg.width - 1, y: cfg.height - 1 },
      { x: 0, y: 0 },
      { x: cfg.width - 1, y: 0 },
    ];
    spots.forEach((spot, zone) => {
      if (zone === 3) return;
      const pos = this.cellToWorld(spot.x, spot.y);
      const group = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 2.3, 10), standard(0x6b4a2f));
      pole.position.y = 1.15;
      pole.castShadow = true;
      const ball = new THREE.Mesh(
        new THREE.SphereGeometry(0.36, 18, 14),
        standard(ZONE_ACCENT[zone], { emissive: ZONE_ACCENT[zone], emissiveIntensity: 0.35 }),
      );
      ball.position.y = 2.55;
      ball.castShadow = true;
      const flag = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.72, 4), standard(ZONE_ACCENT[zone]));
      flag.rotation.z = -Math.PI / 2;
      flag.position.set(0.4, 2.1, 0);
      group.add(pole, ball, flag);
      const outX = spot.x === 0 ? -0.78 : 0.78;
      const outZ = spot.y === 0 ? -0.78 : 0.78;
      group.position.set(pos.x + outX, 0, pos.z + outZ);
      this.world.add(group);
    });
    const start = this.cellToWorld(this.level.start.x, this.level.start.y);
    for (const dx of [-0.44, 0.44]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.9, 10), standard(TIMBER));
      post.position.set(start.x + dx, 0.45, start.z + 0.44);
      post.castShadow = true;
      this.world.add(post);
    }
  }

  buildLighthouse() {
    const pos = this.cellToWorld(this.level.exit.x, this.level.exit.y);
    const tower = new THREE.Group();
    const stripes = [0xf6f1e3, 0xd64533, 0xf6f1e3, 0xd64533];
    stripes.forEach((color, i) => {
      const seg = new THREE.Mesh(
        new THREE.CylinderGeometry(0.38 - i * 0.045, 0.44 - i * 0.045, 0.7, 20),
        standard(color),
      );
      seg.position.y = 0.35 + i * 0.7;
      seg.castShadow = true;
      tower.add(seg);
    });
    const lamp = new THREE.Mesh(
      new THREE.SphereGeometry(0.35, 20, 16), new THREE.MeshBasicMaterial({ color: 0xffd98a }),
    );
    lamp.position.y = 3.22;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.6, 20), standard(0x14424f));
    roof.position.y = 3.8;
    roof.castShadow = true;
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.52, 8, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffd98a, transparent: true, opacity: 0.15,
        side: THREE.DoubleSide, depthWrite: false,
      }),
    );
    beam.position.y = 7.1;
    const sweep = new THREE.Mesh(
      new THREE.ConeGeometry(1.7, 7.2, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffd98a, transparent: true, opacity: 0.06,
        side: THREE.DoubleSide, depthWrite: false,
      }),
    );
    sweep.rotation.z = Math.PI / 2.25;
    sweep.position.set(-3.2, 3.0, 0);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.72, 0.08, 12, 36), new THREE.MeshBasicMaterial({ color: 0xff9d7a }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.14;
    tower.add(lamp, roof, beam, sweep, ring);
    tower.scale.setScalar(1.3);
    tower.position.copy(pos);
    const glow = new THREE.PointLight(0xffc46b, 38, 14);
    glow.position.set(pos.x, 3.5, pos.z);
    this.world.add(tower, glow);
    this.dynamic.lighthouse = tower;
    this.dynamic.lamp = lamp;
    this.dynamic.sweep = sweep;
    this.dynamic.exitRing = ring;
  }

  buildKeeper(coatColor, hatColor, isPlayer) {
    // Big figures with a ground ring: readable silhouettes even in a
    // 768x480 contact sheet. Player ring white, warden rings red.
    const group = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.46, 0.055, 10, 32),
      new THREE.MeshBasicMaterial({ color: isPlayer ? 0xffffff : 0xff4040 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.1;
    group.add(ring);
    const blob = new THREE.Mesh(
      new THREE.CircleGeometry(0.4, 20),
      new THREE.MeshBasicMaterial({ color: 0x06222e, transparent: true, opacity: 0.4 }),
    );
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.08;
    group.add(blob);
    const coat = new THREE.Mesh(new THREE.ConeGeometry(0.36, 1.0, 18), standard(coatColor));
    coat.position.y = 0.52;
    coat.castShadow = true;
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.055, 8, 20), standard(BRASS));
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 0.6;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 16), standard(0xf2c49b));
    head.position.y = 1.24;
    head.castShadow = true;
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.33, 0.26, 18), standard(hatColor));
    hat.position.y = 1.52;
    hat.castShadow = true;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.055, 20), standard(hatColor));
    brim.position.y = 1.4;
    const armL = new THREE.Group();
    const armR = new THREE.Group();
    for (const [arm, side] of [[armL, -1], [armR, 1]]) {
      const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.1, 0.62, 10), standard(coatColor));
      limb.position.y = -0.28;
      limb.castShadow = true;
      arm.add(limb);
      arm.position.set(side * 0.36, 0.96, 0);
      arm.rotation.z = side * 0.35;
      group.add(arm);
    }
    const lantern = new THREE.Mesh(
      new THREE.BoxGeometry(0.26, 0.34, 0.26),
      new THREE.MeshBasicMaterial({ color: isPlayer ? 0xffd98a : 0xc9a7ff }),
    );
    lantern.position.set(0.54, 0.66, 0.14);
    const lanternFrame = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.06, 0.3), standard(0x3a2c1c));
    lanternFrame.position.set(0.54, 0.86, 0.14);
    const ice = new THREE.Mesh(
      new THREE.BoxGeometry(1.0, 1.95, 1.0),
      new THREE.MeshStandardMaterial({ color: 0x9ff3ff, transparent: true, opacity: 0.34, roughness: 0.15 }),
    );
    ice.position.y = 0.98;
    ice.visible = false;
    group.add(coat, belt, head, hat, brim, lantern, lanternFrame, ice);
    group.scale.setScalar(isPlayer ? 1.62 : 1.56);
    return { group, armL, armR, lantern, ice, walkPhase: Math.random() * 6 };
  }

  burstAt(x, y, color = 0xffd98a, count = 26) {
    const pos = this.cellToWorld(x, y);
    const positions = new Float32Array(count * 3);
    const velocities = [];
    for (let i = 0; i < count; i++) {
      positions[i * 3] = pos.x;
      positions[i * 3 + 1] = 0.8;
      positions[i * 3 + 2] = pos.z;
      const angle = (i / count) * Math.PI * 2;
      velocities.push(new THREE.Vector3(Math.cos(angle) * 1.6, 2.4 + (i % 5) * 0.35, Math.sin(angle) * 1.6));
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const points = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({ color, size: 0.14, transparent: true, opacity: 1 }),
    );
    this.world.add(points);
    this.bursts.push({ points, velocities, life: 0 });
  }

  setRoute(cells) {
    for (const dot of this.dynamic.routeDots) this.world.remove(dot);
    this.dynamic.routeDots = [];
    const mat = new THREE.MeshBasicMaterial({ color: 0xffb703, transparent: true, opacity: 0.95 });
    for (const cell of cells) {
      const pos = this.cellToWorld(cell.x, cell.y);
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.21, 16), mat);
      dot.rotation.x = -Math.PI / 2;
      dot.position.set(pos.x, 0.13, pos.z);
      this.world.add(dot);
      this.dynamic.routeDots.push(dot);
    }
  }

  syncTrail(run) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xffb703, transparent: true, opacity: 0.95 });
    for (const key of run.visited) {
      if (this.dynamic.trail.has(key)) continue;
      const [x, y] = key.split(',').map(Number);
      const pos = this.cellToWorld(x, y);
      const dot = new THREE.Mesh(new THREE.CircleGeometry(0.18, 20), mat);
      dot.rotation.x = -Math.PI / 2;
      dot.position.set(pos.x, 0.11, pos.z);
      this.world.add(dot);
      this.dynamic.trail.set(key, dot);
    }
  }

  placeFigure(figure, cellFloat, facingAngle, moving, time, frozen) {
    const pos = this.cellToWorld(cellFloat.x, cellFloat.y);
    figure.group.position.set(
      pos.x,
      moving ? Math.abs(Math.sin(time * 11 + figure.walkPhase)) * 0.08
        : Math.sin(time * 2.2 + figure.walkPhase) * 0.02,
      pos.z,
    );
    let delta = facingAngle - figure.group.rotation.y;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    figure.group.rotation.y += delta * 0.22;
    const swing = moving
      ? Math.sin(time * 11 + figure.walkPhase) * 0.65
      : Math.sin(time * 2.2 + figure.walkPhase) * 0.08;
    figure.armL.rotation.x = swing;
    figure.armR.rotation.x = -swing;
    figure.lantern.position.y = 0.66 + Math.sin(time * 5 + figure.walkPhase) * 0.04;
    figure.ice.visible = !!frozen;
  }

  sync(run, playerFloat, guardFloats, moving, time, dt) {
    const level = this.level;
    this.syncTrail(run);
    const facingAngles = { north: Math.PI, south: 0, east: Math.PI / 2, west: -Math.PI / 2 };
    this.placeFigure(this.keeper, playerFloat, facingAngles[run.facing] ?? 0, moving, time, false);
    this.keeper.group.visible = !(run.invulnerableLeft > 0 && Math.floor(time * 8) % 2 === 0);
    run.guards.forEach((guard, i) => {
      const figure = this.dynamic.guards[i];
      if (!figure) return;
      const cell = guardFloats[i] || guard;
      const dx = guard.x - cell.x;
      const dy = guard.y - cell.y;
      const angle = Math.abs(dx) > Math.abs(dy)
        ? (dx > 0 ? Math.PI / 2 : -Math.PI / 2)
        : (dy > 0 ? 0 : Math.PI);
      this.placeFigure(figure, cell, angle, run.crystalLeft <= 0, time, run.crystalLeft > 0);
    });

    const gateTarget = run.gateOpen || run.crystalLeft > 0 ? 1 : 0;
    this.dynamic.gateAmount += (gateTarget - this.dynamic.gateAmount) * Math.min(1, dt * 3.2);
    if (this.dynamic.gate) {
      for (const door of this.dynamic.gate.doors) {
        door.hinge.rotation.y = door.side * this.dynamic.gateAmount * 1.85;
      }
      this.dynamic.gate.bridge.visible = this.dynamic.gateAmount > 0.25;
      this.dynamic.gate.bridge.position.y = -0.25 + this.dynamic.gateAmount * 0.25;
    }
    const sluiceTarget = run.sluiceOpen || run.crystalLeft > 0 ? 1 : 0;
    this.dynamic.sluiceAmount += (sluiceTarget - this.dynamic.sluiceAmount) * Math.min(1, dt * 3.2);
    if (this.dynamic.sluice) {
      for (const door of this.dynamic.sluice.doors) {
        door.hinge.rotation.y = door.side * this.dynamic.sluiceAmount * 1.85;
      }
      this.dynamic.sluice.bridge.visible = this.dynamic.sluiceAmount > 0.25;
    }
    if (this.dynamic.switchPlate) {
      this.dynamic.switchPlate.position.y = run.switchOn ? 0.07 : 0.12;
      this.dynamic.switchStar.rotation.y = time * 2.4;
      this.dynamic.switchStar.position.y = 0.48 + Math.sin(time * 3) * 0.05;
      this.dynamic.switchStar.visible = !run.switchOn;
    }
    if (this.dynamic.keyGroup) {
      this.dynamic.keyGroup.visible = !run.hasKey;
      this.dynamic.keyGlow.visible = !run.hasKey;
      this.dynamic.keyGroup.rotation.y = time * 1.6;
      this.dynamic.keyGroup.position.y = 1.35 + Math.sin(time * 2.2) * 0.1;
    }
    if (this.dynamic.sluiceWheel) {
      this.dynamic.sluiceWheel.rotation.z = run.sluiceOpen ? time * 1.4 : Math.sin(time * 1.2) * 0.08;
    }
    for (const entry of this.dynamic.rotators) {
      const open = rotatorOpen(entry.rotator, run.elapsed);
      const target = open ? Math.PI / 2 : 0;
      entry.angle += (target - entry.angle) * Math.min(1, dt * 4.5);
      entry.pivot.rotation.y = entry.baseRotation + entry.angle;
    }
    for (const [key, pearl] of run.pearlsState) {
      const mesh = this.dynamic.pearls.get(key);
      if (mesh) {
        mesh.visible = !pearl.taken;
        mesh.position.y = 0.05 + Math.sin(time * 2.6 + pearl.x) * 0.04;
        mesh.rotation.y = time * 0.8;
      }
    }
    if (this.dynamic.crystal) {
      this.dynamic.crystal.visible = !run.crystalTaken;
      this.dynamic.crystalGem.rotation.y = time * 1.8;
      this.dynamic.crystalGem.position.y = 0.95 + Math.sin(time * 2.4) * 0.1;
      this.dynamic.crystalHalo.rotation.z = time * 1.2;
    }
    this.dynamic.lamp.scale.setScalar(1 + Math.sin(time * 3.2) * 0.1);
    this.dynamic.exitRing.scale.setScalar(1 + Math.sin(time * 3.2) * 0.12);
    this.dynamic.sweep.rotation.y = Math.sin(time * 0.55) * 0.7;
    if (this.water) this.water.position.y = -0.58 + Math.sin(time * 0.8) * 0.045;

    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const burst = this.bursts[i];
      burst.life += dt;
      const positions = burst.points.geometry.attributes.position;
      for (let j = 0; j < burst.velocities.length; j++) {
        const velocity = burst.velocities[j];
        velocity.y -= 5.2 * dt;
        positions.array[j * 3] += velocity.x * dt;
        positions.array[j * 3 + 1] += velocity.y * dt;
        positions.array[j * 3 + 2] += velocity.z * dt;
      }
      positions.needsUpdate = true;
      burst.points.material.opacity = Math.max(0, 1 - burst.life / 1.15);
      if (burst.life > 1.15) {
        this.world.remove(burst.points);
        burst.points.geometry.dispose();
        this.bursts.splice(i, 1);
      }
    }

    const cfg = level.cfg;
    const span = Math.max(cfg.width, cfg.height);
    const playerWorld = this.cellToWorld(playerFloat.x, playerFloat.y);
    // Target sits west of centre so the harbour renders right of the
    // left system panel instead of underneath it.
    const desiredTarget = new THREE.Vector3(
      THREE.MathUtils.clamp(playerWorld.x * 0.18, -2.2, 2.2) - 1.55,
      0,
      THREE.MathUtils.clamp(playerWorld.z * 0.18, -2.2, 2.2),
    );
    this.cameraTarget.lerp(desiredTarget, Math.min(1, dt * 2.4));
    const azimuth = this.orbit.azimuth;
    const height = span * (1.58 + this.orbit.lift) * this.orbit.zoom;
    const depth = span * 1.2 * this.orbit.zoom;
    this.camera.position.set(
      this.cameraTarget.x + Math.sin(azimuth) * depth,
      height,
      this.cameraTarget.z + Math.cos(azimuth) * depth,
    );
    this.camera.lookAt(this.cameraTarget.x, 0, this.cameraTarget.z + 0.4);
    this.renderer.render(this.scene, this.camera);
  }

  pickCell(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const pointer = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(pointer, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const point = new THREE.Vector3();
    if (!raycaster.ray.intersectPlane(plane, point)) return null;
    const cell = this.worldToCell(point);
    const cfg = this.level.cfg;
    if (cell.x < 0 || cell.y < 0 || cell.x >= cfg.width || cell.y >= cfg.height) return null;
    return cell;
  }
}

export { cellKey };
