import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, Maximize2, Minimize2, RotateCcw } from 'lucide-react';
import {
  parsePortfolioMetrics,
  type PortfolioSnapshotInput,
  type RiskAlertNotification,
  type RiskThresholdRule,
} from '../../lib/riskAlerts';

interface RiskTerrain3DProps {
  snapshot: PortfolioSnapshotInput;
  rules: RiskThresholdRule[];
  alerts: RiskAlertNotification[];
}

type CameraPreset = 'overview' | 'desk1' | 'desk2' | 'desk3' | 'threshold';

const CAMERA_PRESETS: Record<
  CameraPreset,
  { label: string; pos: [number, number, number]; target: [number, number, number] }
> = {
  overview: { label: 'Overview', pos: [0, 6.4, 10.6], target: [0, 1.35, 0] },
  desk1: { label: 'Desk 1', pos: [-6.1, 4.1, 6.2], target: [-3.2, 1.6, 0] },
  desk2: { label: 'Desk 2', pos: [0.3, 4.0, 6.8], target: [0, 1.5, 0] },
  desk3: { label: 'Desk 3', pos: [6.2, 4.2, 6.2], target: [3.2, 1.7, 0] },
  threshold: { label: 'Limit Plane', pos: [8.8, 2.7, 5.2], target: [0, 1.6, 0] },
};

function detectSoftwareGl(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = ext
      ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '')
      : String(gl.getParameter(gl.RENDERER) || '');
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
  } catch {
    return true;
  }
}

function createBrushedMetalTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 2) {
      const shade = 110 + ((y * 37) % 38);
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.fillRect(0, y, 256, 1);
    }
    for (let x = 0; x < 256; x += 32) {
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(x, 0, 1, 256);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function createArchitecturalFloorTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#131926';
    ctx.fillRect(0, 0, 512, 512);
    // Subtle matte stone grain
    for (let i = 0; i < 2400; i++) {
      const x = (i * 97) % 512;
      const y = (i * 53) % 512;
      const v = 22 + (i % 14);
      ctx.fillStyle = `rgb(${v},${v + 5},${v + 12})`;
      ctx.fillRect(x, y, 2, 2);
    }
    // Fine architectural grid lines
    ctx.strokeStyle = 'rgba(130, 165, 210, 0.16)';
    ctx.lineWidth = 1;
    for (let g = 0; g <= 512; g += 64) {
      ctx.beginPath();
      ctx.moveTo(g, 0);
      ctx.lineTo(g, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, g);
      ctx.lineTo(512, g);
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createRadialShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
    grad.addColorStop(0, 'rgba(2, 5, 12, 0.68)');
    grad.addColorStop(0.55, 'rgba(2, 5, 12, 0.28)');
    grad.addColorStop(1, 'rgba(2, 5, 12, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(c);
}

interface DeskTowerRefs {
  group: THREE.Group;
  coreColumn: THREE.Mesh;
  beaconSleeve: THREE.Mesh;
  crownGroup: THREE.Group;
  haloRing: THREE.Mesh;
  coreMaterial: THREE.MeshStandardMaterial;
  beaconMaterial: THREE.MeshPhysicalMaterial;
}

export const RiskTerrain3D: React.FC<RiskTerrain3DProps> = ({ snapshot, rules, alerts }) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [activePreset, setActivePreset] = useState<CameraPreset>('overview');
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  const metrics = useMemo(() => parsePortfolioMetrics(snapshot), [snapshot]);

  const ddRuleThreshold = useMemo(() => {
    const rule = rules.find((r) => r.metric === 'max_drawdown_pct' && r.enabled);
    return rule ? Math.abs(rule.threshold) : 2.0;
  }, [rules]);

  const corrRuleThreshold = useMemo(() => {
    const rule = rules.find((r) => r.metric === 'cross_desk_corr' && r.enabled);
    return rule ? rule.threshold : 0.35;
  }, [rules]);

  const hasCriticalBreach = useMemo(
    () => alerts.some((a) => a.severity === 'critical' && !a.acknowledged),
    [alerts]
  );

  // Derived per-desk exposure/risk heights (scaled nicely between 1.2 and 3.9 world units)
  const deskMetrics = useMemo(() => {
    const baseExp = metrics.grossExposurePct / 100;
    const ddFactor = Math.abs(metrics.maxDrawdownPct) / 2.2;
    const corr13 = Math.abs(snapshot.corr[0]?.[2] ?? 0.39);
    return [
      {
        id: 'alpaca-1',
        height: THREE.MathUtils.clamp(1.6 + baseExp * 1.45 + ddFactor * 0.45, 1.3, 4.1),
        breached: Math.abs(metrics.maxDrawdownPct) > ddRuleThreshold,
        color: 0x3b82f6,
      },
      {
        id: 'alpaca-2',
        height: THREE.MathUtils.clamp(1.3 + baseExp * 1.1 + metrics.netBeta * 0.85, 1.1, 3.7),
        breached: metrics.dailyVarUsd > (rules.find((r) => r.metric === 'daily_var_usd')?.threshold ?? 1200),
        color: 0x10b981,
      },
      {
        id: 'alpaca-3',
        height: THREE.MathUtils.clamp(1.5 + baseExp * 1.3 + corr13 * 2.1, 1.3, 4.2),
        breached: corr13 > corrRuleThreshold || hasCriticalBreach,
        color: 0x38bdf8,
      },
    ];
  }, [metrics, snapshot.corr, ddRuleThreshold, corrRuleThreshold, hasCriticalBreach, rules]);

  const sceneStateRef = useRef({
    deskMetrics,
    ddRuleThreshold,
    corrBreached: metrics.maxCrossDeskCorr > corrRuleThreshold,
    hasCriticalBreach,
    targetPreset: 'overview' as CameraPreset,
    transitionActive: false,
  });

  useEffect(() => {
    sceneStateRef.current.deskMetrics = deskMetrics;
    sceneStateRef.current.ddRuleThreshold = ddRuleThreshold;
    sceneStateRef.current.corrBreached = metrics.maxCrossDeskCorr > corrRuleThreshold;
    sceneStateRef.current.hasCriticalBreach = hasCriticalBreach;
  }, [deskMetrics, ddRuleThreshold, metrics.maxCrossDeskCorr, corrRuleThreshold, hasCriticalBreach]);

  const requestRenderFnRef = useRef<(() => void) | null>(null);

  const handleSelectPreset = (preset: CameraPreset) => {
    setActivePreset(preset);
    sceneStateRef.current.targetPreset = preset;
    sceneStateRef.current.transitionActive = true;
    requestRenderFnRef.current?.();
  };

  useEffect(() => {
    requestRenderFnRef.current?.();
  }, [deskMetrics, ddRuleThreshold, hasCriticalBreach, expanded]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const width = Math.max(320, container.clientWidth);
    const height = Math.max(260, container.clientHeight);
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const bgHex = 0x0c111b;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.032);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    camera.position.set(...CAMERA_PRESETS.overview.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.overview.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.minDistance = 4.2;
    controls.maxDistance = 19;
    controls.maxPolarAngle = Math.PI / 2 - 0.08;
    controls.update();

    // Studio Lighting: warm directional key + cool hemisphere sky/ground + subtle back rim
    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.3);
    keyLight.position.set(7, 12, 8);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.left = -9;
      keyLight.shadow.camera.right = 9;
      keyLight.shadow.camera.top = 9;
      keyLight.shadow.camera.bottom = -9;
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 30;
      keyLight.shadow.bias = -0.0004;
      keyLight.shadow.normalBias = 0.025;
    }
    scene.add(keyLight);

    const hemiLight = new THREE.HemisphereLight(0x9ec5ff, 0x1e2536, 0.9);
    scene.add(hemiLight);

    const rimLight = new THREE.DirectionalLight(0x7cc4ff, 0.75);
    rimLight.position.set(-8, 6, -7);
    scene.add(rimLight);

    // Procedural PBR textures
    const metalTex = createBrushedMetalTexture();
    const floorTex = createArchitecturalFloorTexture();
    const shadowTex = createRadialShadowTexture();
    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    metalTex.anisotropy = maxAniso;
    floorTex.anisotropy = maxAniso;

    // Ground plane (architectural matte slate)
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.84,
      metalness: 0.12,
    });
    const floorMesh = new THREE.Mesh(new THREE.CircleGeometry(24, 48), floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    // Shared materials with varied roughness/metalness deltas >= 0.30
    const darkSteelMat = new THREE.MeshStandardMaterial({
      color: 0x263145,
      metalness: 0.78,
      roughness: 0.28,
      bumpMap: metalTex,
      bumpScale: 0.015,
    });
    const matteCeramicMat = new THREE.MeshStandardMaterial({
      color: 0x3b475e,
      metalness: 0.1,
      roughness: 0.74,
    });
    const warmBrassMat = new THREE.MeshStandardMaterial({
      color: 0xd9a452,
      metalness: 0.86,
      roughness: 0.24,
      bumpMap: metalTex,
      bumpScale: 0.012,
    });
    const contactShadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    });

    // Build 3 composite 8-part Desk Risk Towers
    const towerPositions: [number, number, number][] = [
      [-3.2, 0, 0.3],
      [0, 0, -0.6],
      [3.2, 0, 0.3],
    ];
    const towers: DeskTowerRefs[] = [];

    for (let i = 0; i < 3; i++) {
      const dm = sceneStateRef.current.deskMetrics[i];
      const group = new THREE.Group();
      group.position.set(...towerPositions[i]);

      // 1. Contact shadow disc at y = 0.015
      const shadowDisc = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 3.1), contactShadowMat);
      shadowDisc.rotation.x = -Math.PI / 2;
      shadowDisc.position.y = 0.015;
      group.add(shadowDisc);

      // 2. Octagonal steel plinth base
      const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.08, 1.24, 0.28, 8), darkSteelMat);
      plinth.position.y = 0.14;
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      group.add(plinth);

      // 3. Stepped matte ceramic collar (high roughness contrast)
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.98, 0.2, 8), matteCeramicMat);
      collar.position.y = 0.38;
      collar.castShadow = true;
      collar.receiveShadow = true;
      group.add(collar);

      // 4. Calibrated brass base trim ring
      const baseRing = new THREE.Mesh(new THREE.TorusGeometry(0.92, 0.04, 12, 32), warmBrassMat);
      baseRing.rotation.x = Math.PI / 2;
      baseRing.position.y = 0.49;
      group.add(baseRing);

      // 5. Fluted central risk column (scaled vertically in update pass)
      const coreMaterial = new THREE.MeshStandardMaterial({
        color: dm.color,
        metalness: 0.48,
        roughness: 0.32,
        bumpMap: metalTex,
        bumpScale: 0.02,
      });
      const coreColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.64, 1.0, 12), coreMaterial);
      coreColumn.position.y = 0.48 + dm.height * 0.5;
      coreColumn.scale.y = dm.height;
      coreColumn.castShadow = true;
      coreColumn.receiveShadow = true;
      group.add(coreColumn);

      // 6. Translucent glass beacon sleeve around core
      const beaconMaterial = new THREE.MeshPhysicalMaterial({
        color: dm.breached ? 0xf87171 : dm.color,
        emissive: dm.breached ? 0x991b1b : 0x0f2544,
        emissiveIntensity: dm.breached ? 0.85 : 0.3,
        roughness: 0.14,
        metalness: 0.08,
        transparent: true,
        opacity: 0.38,
      });
      const beaconSleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.7, 1.0, 16), beaconMaterial);
      beaconSleeve.position.y = 0.48 + dm.height * 0.5;
      beaconSleeve.scale.y = dm.height * 0.92;
      group.add(beaconSleeve);

      // 7. Crown assembly (metal cap + brass finial + perimeter status halo)
      const crownGroup = new THREE.Group();
      crownGroup.position.y = 0.48 + dm.height;

      const capPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.62, 0.16, 8), darkSteelMat);
      capPlate.position.y = 0.08;
      capPlate.castShadow = true;
      crownGroup.add(capPlate);

      const finial = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), warmBrassMat);
      finial.position.y = 0.36;
      finial.castShadow = true;
      crownGroup.add(finial);

      const haloRingMat = new THREE.MeshStandardMaterial({
        color: dm.breached ? 0xef4444 : 0x38bdf8,
        emissive: dm.breached ? 0xdc2626 : 0x0284c7,
        emissiveIntensity: 0.9,
        roughness: 0.25,
        metalness: 0.6,
      });
      const haloRing = new THREE.Mesh(new THREE.TorusGeometry(0.84, 0.035, 10, 32), haloRingMat);
      haloRing.rotation.x = Math.PI / 2;
      haloRing.position.y = 0.14;
      crownGroup.add(haloRing);

      group.add(crownGroup);
      scene.add(group);

      towers.push({
        group,
        coreColumn,
        beaconSleeve,
        crownGroup,
        haloRing,
        coreMaterial,
        beaconMaterial,
      });
    }

    // Correlation bridge arc connecting Desk 1 & Desk 3 (reacts to cross-desk correlation threshold)
    const arcCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-3.2, 1.2, 0.3),
      new THREE.Vector3(0, 2.55, -0.9),
      new THREE.Vector3(3.2, 1.2, 0.3),
    ]);
    const bridgeMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0369a1,
      emissiveIntensity: 0.7,
      roughness: 0.3,
      metalness: 0.65,
    });
    const bridgeTube = new THREE.Mesh(new THREE.TubeGeometry(arcCurve, 40, 0.055, 8, false), bridgeMat);
    scene.add(bridgeTube);

    // Custom Risk Threshold Plane (vertical elevation tracks Drawdown limit)
    const thresholdGroup = new THREE.Group();
    const planeMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0x92400e,
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const thresholdPlane = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 3.6), planeMat);
    thresholdPlane.rotation.x = -Math.PI / 2;
    thresholdGroup.add(thresholdPlane);

    const borderPoints = [
      new THREE.Vector3(-4.6, 0, -1.8),
      new THREE.Vector3(4.6, 0, -1.8),
      new THREE.Vector3(4.6, 0, 1.8),
      new THREE.Vector3(-4.6, 0, 1.8),
      new THREE.Vector3(-4.6, 0, -1.8),
    ];
    const borderGeo = new THREE.BufferGeometry().setFromPoints(borderPoints);
    const borderMat = new THREE.LineBasicMaterial({ color: 0xf59e0b });
    const borderLine = new THREE.Line(borderGeo, borderMat);
    thresholdGroup.add(borderLine);
    scene.add(thresholdGroup);

    // Sync scene geometry/materials to current risk state
    const applyRiskStateToScene = () => {
      const st = sceneStateRef.current;
      const limitY = THREE.MathUtils.clamp(1.1 + st.ddRuleThreshold * 0.58, 1.15, 3.85);
      thresholdGroup.position.y = limitY;

      const planeColor = st.hasCriticalBreach ? 0xef4444 : 0xf59e0b;
      planeMat.color.setHex(planeColor);
      planeMat.emissive.setHex(st.hasCriticalBreach ? 0x7f1d1d : 0x78350f);
      borderMat.color.setHex(planeColor);

      bridgeMat.color.setHex(st.corrBreached ? 0xf59e0b : 0x38bdf8);
      bridgeMat.emissive.setHex(st.corrBreached ? 0xb45309 : 0x0369a1);

      for (let i = 0; i < 3; i++) {
        const t = towers[i];
        const dm = st.deskMetrics[i];
        t.coreColumn.scale.y = dm.height;
        t.coreColumn.position.y = 0.48 + dm.height * 0.5;
        t.beaconSleeve.scale.y = dm.height * 0.92;
        t.beaconSleeve.position.y = 0.48 + dm.height * 0.5;
        t.crownGroup.position.y = 0.48 + dm.height;

        t.beaconMaterial.color.setHex(dm.breached ? 0xf87171 : dm.color);
        t.beaconMaterial.emissive.setHex(dm.breached ? 0x991b1b : 0x0f2544);
        t.beaconMaterial.emissiveIntensity = dm.breached ? 0.9 : 0.28;

        const haloMat = t.haloRing.material as THREE.MeshStandardMaterial;
        haloMat.color.setHex(dm.breached ? 0xef4444 : dm.color);
        haloMat.emissive.setHex(dm.breached ? 0xdc2626 : dm.color);
      }
    };

    // Software-GL safe render scheduler with WebGL2 fenceSync pacing
    let disposed = false;
    let dirty = true;
    let inFlight = false;
    let rafId = 0;

    const afterDraw = (done: () => void) => {
      if (!isSoftwareGl) {
        done();
        return;
      }
      const gl = renderer.getContext();
      if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) {
          gl.flush();
          const poll = () => {
            if (disposed) {
              gl.deleteSync(sync);
              return;
            }
            const status = gl.clientWaitSync(sync, 0, 0);
            if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED) {
              gl.deleteSync(sync);
              done();
            } else {
              window.setTimeout(poll, 16);
            }
          };
          window.setTimeout(poll, 0);
          return;
        }
      }
      window.setTimeout(done, 16);
    };

    const destPos = new THREE.Vector3();
    const destTarget = new THREE.Vector3();

    const renderFrame = () => {
      if (disposed) return;
      inFlight = true;
      dirty = false;

      applyRiskStateToScene();

      // Smooth damped camera preset transition (instant snap on software GL to avoid long queues)
      if (sceneStateRef.current.transitionActive) {
        const preset = CAMERA_PRESETS[sceneStateRef.current.targetPreset];
        destPos.set(...preset.pos);
        destTarget.set(...preset.target);
        if (isSoftwareGl) {
          camera.position.copy(destPos);
          controls.target.copy(destTarget);
          sceneStateRef.current.transitionActive = false;
        } else {
          camera.position.lerp(destPos, 0.14);
          controls.target.lerp(destTarget, 0.14);
          if (
            camera.position.distanceTo(destPos) < 0.04 &&
            controls.target.distanceTo(destTarget) < 0.04
          ) {
            camera.position.copy(destPos);
            controls.target.copy(destTarget);
            sceneStateRef.current.transitionActive = false;
          } else {
            dirty = true;
          }
        }
      }

      controls.update();
      renderer.render(scene, camera);

      afterDraw(() => {
        inFlight = false;
        if (dirty && !disposed) {
          rafId = window.requestAnimationFrame(renderFrame);
        }
      });
    };

    const requestRender = () => {
      if (disposed) return;
      dirty = true;
      if (!inFlight) {
        rafId = window.requestAnimationFrame(renderFrame);
      }
    };

    requestRenderFnRef.current = requestRender;
    controls.addEventListener('change', requestRender);

    const resizeObserver = new ResizeObserver(() => {
      if (disposed || !container) return;
      const w = Math.max(320, container.clientWidth);
      const h = Math.max(260, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    resizeObserver.observe(container);

    // Initial render
    requestRender();

    return () => {
      disposed = true;
      requestRenderFnRef.current = null;
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      envTarget.dispose();
      pmrem.dispose();
      metalTex.dispose();
      floorTex.dispose();
      shadowTex.dispose();
      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
          else m.material.dispose();
        }
      });
      renderer.dispose();
    };
  }, []);

  return (
    <div
      className={
        expanded
          ? 'fixed inset-0 z-50 w-screen h-screen bg-[#0c111b] flex flex-col'
          : 'relative w-full h-[340px] sm:h-[360px] rounded-xl overflow-hidden border border-outline bg-[#0c111b]'
      }
    >
      {/* Dedicated WebGL Mount Container (strictly isolated from React overlays) */}
      <div
        ref={mountRef}
        className="w-full h-full"
        aria-label="Interactive 3D portfolio risk topography showing 3 desk exposure towers and custom drawdown threshold plane"
      />

      {webglUnavailable && (
        <div className="absolute inset-0 flex items-center justify-center p-6 text-center bg-[#0c111b] text-on-surface">
          <div className="max-w-sm">
            <p className="font-headline text-[16px]">3D WebGL Context Unavailable</p>
            <p className="text-[12px] text-muted mt-1">
              Enable hardware or software WebGL in your browser to inspect the interactive 3D desk exposure towers.
            </p>
          </div>
        </div>
      )}

      {/* Minimal Top Corner Expand Action (no backdrop-filter over WebGL) */}
      <div className="absolute top-3 left-3 right-3 flex items-center justify-between pointer-events-none">
        <div className="pointer-events-auto px-3 py-1.5 rounded-lg bg-[#0f1624] border border-[#2a354b] text-[#e8eef8] text-[12px] flex items-center gap-2">
          <span className="font-semibold">3D Risk Topography</span>
          <span className="font-mono text-[11px] text-[#94a3b8] tabular-nums">
            Limit -{ddRuleThreshold.toFixed(2)}% · {snapshot.rangeKey}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-label={expanded ? 'Exit fullscreen 3D view' : 'Expand 3D view fullscreen'}
          className="pointer-events-auto min-h-[34px] px-2.5 rounded-lg bg-[#0f1624] border border-[#2a354b] hover:border-primary text-[#e8eef8] text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
        >
          {expanded ? (
            <>
              <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Exit Fullscreen</span>
            </>
          ) : (
            <>
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Fullscreen</span>
            </>
          )}
        </button>
      </div>

      {/* Collapsible Bottom Control Dock (<= 15% height, solid fill, zero backdrop-filter) */}
      <div className="absolute bottom-3 left-3 right-3 flex justify-center pointer-events-none">
        {dockOpen ? (
          <div className="pointer-events-auto bg-[#0f1624] border border-[#2a354b] rounded-lg px-3 py-2 flex flex-wrap items-center justify-center gap-2 max-w-full">
            {(Object.keys(CAMERA_PRESETS) as CameraPreset[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => handleSelectPreset(key)}
                className={`min-h-[30px] px-2.5 rounded font-mono text-[11px] border cursor-pointer transition-colors ${
                  activePreset === key
                    ? 'bg-[#1c2840] border-primary text-primary-active'
                    : 'bg-[#141d2e] border-[#2a354b] text-[#cbd5e1] hover:text-white'
                }`}
              >
                {CAMERA_PRESETS[key].label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => handleSelectPreset('overview')}
              title="Reset camera"
              aria-label="Reset 3D camera"
              className="min-h-[30px] px-2 rounded bg-[#141d2e] border border-[#2a354b] text-[#cbd5e1] hover:text-white inline-flex items-center cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setDockOpen(false)}
              aria-label="Collapse 3D camera dock"
              className="min-h-[30px] px-2 rounded bg-[#141d2e] border border-[#2a354b] text-[#94a3b8] hover:text-white inline-flex items-center gap-1 text-[11px] cursor-pointer"
            >
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Hide</span>
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setDockOpen(true)}
            className="pointer-events-auto min-h-[32px] px-3 rounded-lg bg-[#0f1624] border border-[#2a354b] text-[#cbd5e1] hover:text-white text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Camera Controls</span>
          </button>
        )}
      </div>
    </div>
  );
};
