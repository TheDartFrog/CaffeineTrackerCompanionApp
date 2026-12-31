import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import {
  CAFE_DRINK_PRESETS,
  CUP_SHAPE_PRESETS,
  calculateCupVolumeMl,
  estimateCaffeineMg,
  suggestShotCount,
  type CupDimensions,
} from "../lib/arVolume";
import { withLegacyXrBaseLayer } from "../lib/webxrCompat";
import type { DrinkCategory } from "../types";

export interface ArEstimateResult {
  volumeMl: number;
  caffeineMg: number;
  category: DrinkCategory;
  suggestedFlavour: string;
}

interface ArCupEstimatorProps {
  open: boolean;
  onClose: () => void;
  onApply: (result: ArEstimateResult) => void;
}

type ArStatus = "checking" | "supported" | "unsupported";

export function ArCupEstimator({ open, onClose, onApply }: ArCupEstimatorProps) {
  const [dims, setDims] = useState<CupDimensions>(CUP_SHAPE_PRESETS[1].dims);
  const [presetId, setPresetId] = useState<string>("latte");
  const [shotOverride, setShotOverride] = useState<number | undefined>(undefined);
  const [arStatus, setArStatus] = useState<ArStatus>("checking");
  const [arActive, setArActive] = useState(false);
  const [arPlaced, setArPlaced] = useState(false);
  const [surfaceFound, setSurfaceFound] = useState(false);
  const [arMessage, setArMessage] = useState<string | null>(null);

  const dimsRef = useRef<CupDimensions>(dims);
  dimsRef.current = dims;

  const arPlacedRef = useRef<boolean>(false);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const sessionRef = useRef<XRSession | null>(null);
  const cupGroupRef = useRef<THREE.Group | null>(null);
  const rebuildCupMeshRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const checkXr = async () => {
      try {
        if (navigator.xr && typeof navigator.xr.isSessionSupported === "function") {
          const ok = await navigator.xr.isSessionSupported("immersive-ar");
          if (!cancelled) setArStatus(ok ? "supported" : "unsupported");
        } else if (!cancelled) {
          setArStatus("unsupported");
        }
      } catch {
        if (!cancelled) setArStatus("unsupported");
      }
    };
    checkXr();
    return () => {
      cancelled = true;
    };
  }, [open]);

  // Rebuild 3D holographic cup geometry whenever dimensions change during live AR
  useEffect(() => {
    if (arActive && rebuildCupMeshRef.current) {
      rebuildCupMeshRef.current();
    }
  }, [dims, arActive]);

  const stopArSession = async () => {
    if (sessionRef.current) {
      try {
        await sessionRef.current.end();
      } catch {
        // already ended
      }
      sessionRef.current = null;
    }
    setArActive(false);
    setArPlaced(false);
    setSurfaceFound(false);
    arPlacedRef.current = false;
  };

  useEffect(() => {
    if (!open && sessionRef.current) {
      void stopArSession();
    }
  }, [open]);

  // Prevent taps on DOM overlay controls/sliders from firing WebXR screen-tap select events
  useEffect(() => {
    if (!open) return;
    const overlayEl = overlayRef.current;
    if (!overlayEl) return;

    const blockSelectOnUi = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".xr-top-bar, .xr-controls-sheet")) {
        event.preventDefault();
      }
    };

    overlayEl.addEventListener("beforexrselect", blockSelectOnUi);
    return () => {
      overlayEl.removeEventListener("beforexrselect", blockSelectOnUi);
    };
  }, [open]);

  // Ensure active AR sessions terminate cleanly if the estimator unmounts
  useEffect(() => {
    return () => {
      if (sessionRef.current) {
        void sessionRef.current.end().catch(() => {
          // already ended
        });
      }
    };
  }, []);

  const startArSession = async () => {
    if (!navigator.xr) return;
    setArMessage(null);

    let session: XRSession | null = null;
    let cleanupSession: (() => void) | null = null;

    try {
      const overlayEl = overlayRef.current;
      const sessionInit: XRSessionInit = {
        requiredFeatures: ["hit-test"],
        optionalFeatures: ["dom-overlay", "local", "local-floor"],
      };
      if (overlayEl) {
        (sessionInit as XRSessionInit & { domOverlay?: { root: HTMLElement } }).domOverlay = {
          root: overlayEl,
        };
      }

      session = await navigator.xr.requestSession("immersive-ar", sessionInit);
      sessionRef.current = session;
      arPlacedRef.current = false;
      setArPlaced(false);
      setSurfaceFound(false);

      // Attach WebGL canvas to the DOM before XR setup so Chrome composites the layer reliably
      const renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.setClearColor(0x000000, 0);
      renderer.xr.enabled = true;
      renderer.xr.setReferenceSpaceType("local");

      const canvas = renderer.domElement;
      canvas.className = "xr-webgl-canvas";
      document.body.appendChild(canvas);

      const scene = new THREE.Scene();
      scene.background = null;

      // 1 cm near clip plane prevents close-up tabletop cups from clipping out
      const camera = new THREE.PerspectiveCamera(
        70,
        window.innerWidth / Math.max(1, window.innerHeight),
        0.01,
        20,
      );

      const hemiLight = new THREE.HemisphereLight(0xffe7f1, 0x1b3a31, 1.4);
      scene.add(hemiLight);

      const disposeGroupChildren = (group: THREE.Group) => {
        while (group.children.length > 0) {
          const child = group.children.pop()!;
          child.traverse((node) => {
            const mesh = node as THREE.Mesh;
            if (mesh.geometry) mesh.geometry.dispose();
            const mat = mesh.material;
            if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
            else if (mat) mat.dispose();
          });
        }
      };

      // High-contrast geometric bullseye reticle (pastel-pink outer + mint inner + white dot)
      const reticle = new THREE.Group();
      reticle.visible = false;

      const outerRingGeo = new THREE.RingGeometry(0.03, 0.042, 40).rotateX(-Math.PI / 2);
      const outerRingMat = new THREE.MeshBasicMaterial({
        color: 0xff8fb8,
        side: THREE.DoubleSide,
      });
      const outerRing = new THREE.Mesh(outerRingGeo, outerRingMat);
      outerRing.position.y = 0.001;
      outerRing.frustumCulled = false;
      reticle.add(outerRing);

      const innerRingGeo = new THREE.RingGeometry(0.013, 0.018, 32).rotateX(-Math.PI / 2);
      const innerRingMat = new THREE.MeshBasicMaterial({
        color: 0x6fd4b8,
        side: THREE.DoubleSide,
      });
      const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
      innerRing.position.y = 0.0015;
      innerRing.frustumCulled = false;
      reticle.add(innerRing);

      const dotGeo = new THREE.CircleGeometry(0.0045, 20).rotateX(-Math.PI / 2);
      const dotMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        side: THREE.DoubleSide,
      });
      const dot = new THREE.Mesh(dotGeo, dotMat);
      dot.position.y = 0.002;
      dot.frustumCulled = false;
      reticle.add(dot);

      scene.add(reticle);

      // Holographic geometric 3D cup group
      const cupGroup = new THREE.Group();
      cupGroup.visible = false;
      scene.add(cupGroup);
      cupGroupRef.current = cupGroup;

      const rebuildCupGeometry = () => {
        disposeGroupChildren(cupGroup);

        const d = dimsRef.current;
        const offsetM = d.bottomOffsetCm / 100;
        const rBottomM = d.bottomDiameterCm / 200;
        const rTopM = d.topDiameterCm / 200;
        const hM = d.liquidHeightCm / 100;

        // Optional stem + table base ring for stemmed / wine-glass shaped cafe glasses
        if (offsetM > 0.002) {
          const footR = Math.max(0.024, rBottomM * 0.85);
          const footGeo = new THREE.TorusGeometry(footR, 0.0018, 10, 36).rotateX(Math.PI / 2);
          const footMat = new THREE.MeshBasicMaterial({ color: 0x6fd4b8 });
          const footMesh = new THREE.Mesh(footGeo, footMat);
          footMesh.position.y = 0.0018;
          cupGroup.add(footMesh);

          const stemGeo = new THREE.CylinderGeometry(0.0045, 0.0055, offsetM, 16);
          const stemMat = new THREE.MeshBasicMaterial({
            color: 0x6fd4b8,
            transparent: true,
            opacity: 0.85,
          });
          const stemMesh = new THREE.Mesh(stemGeo, stemMat);
          stemMesh.position.y = offsetM / 2;
          cupGroup.add(stemMesh);
        }

        // Translucent liquid frustum
        const cylGeo = new THREE.CylinderGeometry(rTopM, rBottomM, hM, 40, 1, false);
        const cylMat = new THREE.MeshBasicMaterial({
          color: 0xf6b6cf,
          transparent: true,
          opacity: 0.4,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const cylMesh = new THREE.Mesh(cylGeo, cylMat);
        cylMesh.position.y = offsetM + hM / 2;
        cupGroup.add(cylMesh);

        // Real-thickness geometric torus hoops (far clearer than 1px WebGL lines on high-DPI phones)
        const topRingGeo = new THREE.TorusGeometry(rTopM, 0.002, 10, 48).rotateX(Math.PI / 2);
        const topRingMat = new THREE.MeshBasicMaterial({ color: 0xffe6f0 });
        const topRing = new THREE.Mesh(topRingGeo, topRingMat);
        topRing.position.y = offsetM + hM;
        cupGroup.add(topRing);

        const midRingGeo = new THREE.TorusGeometry(
          (rBottomM + rTopM) / 2,
          0.0012,
          8,
          40,
        ).rotateX(Math.PI / 2);
        const midRingMat = new THREE.MeshBasicMaterial({
          color: 0xffb3d1,
          transparent: true,
          opacity: 0.85,
        });
        const midRing = new THREE.Mesh(midRingGeo, midRingMat);
        midRing.position.y = offsetM + hM / 2;
        cupGroup.add(midRing);

        const botRingGeo = new THREE.TorusGeometry(rBottomM, 0.002, 10, 48).rotateX(Math.PI / 2);
        const botRingMat = new THREE.MeshBasicMaterial({ color: 0x6fd4b8 });
        const botRing = new THREE.Mesh(botRingGeo, botRingMat);
        botRing.position.y = offsetM;
        cupGroup.add(botRing);

        // Four vertical silhouette ribs along the cup wall for crisp edge alignment
        const dr = rTopM - rBottomM;
        const ribLen = Math.hypot(dr, hM);
        const rMid = (rBottomM + rTopM) / 2;
        const tilt = Math.atan2(dr, hM);
        for (let i = 0; i < 4; i++) {
          const pivot = new THREE.Group();
          pivot.rotation.y = (i * Math.PI) / 2;
          const ribGeo = new THREE.CylinderGeometry(0.0015, 0.0015, ribLen, 8);
          const ribMat = new THREE.MeshBasicMaterial({ color: 0xffd8e8 });
          const rib = new THREE.Mesh(ribGeo, ribMat);
          rib.position.set(rMid, offsetM + hM / 2, 0);
          rib.rotation.z = -tilt;
          pivot.add(rib);
          cupGroup.add(pivot);
        }

        cupGroup.traverse((node) => {
          node.frustumCulled = false;
        });
      };

      rebuildCupMeshRef.current = rebuildCupGeometry;
      rebuildCupGeometry();

      let hitTestSource: XRHitTestSource | null = null;
      let sessionEnded = false;
      let cleanedUp = false;
      let lastSurfaceFound = false;

      // Tap anywhere on the live AR view to anchor the holographic cup onto the reticle
      const onSelect = () => {
        if (reticle.visible && !arPlacedRef.current) {
          cupGroup.position.copy(reticle.position);
          cupGroup.visible = true;
          reticle.visible = false;
          arPlacedRef.current = true;
          setArPlaced(true);
        }
      };
      session.addEventListener("select", onSelect);

      cleanupSession = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        sessionEnded = true;
        if (hitTestSource) {
          try {
            hitTestSource.cancel();
          } catch {
            // already cancelled
          }
          hitTestSource = null;
        }
        session?.removeEventListener("select", onSelect);
        renderer.setAnimationLoop(null);
        disposeGroupChildren(reticle);
        disposeGroupChildren(cupGroup);
        renderer.dispose();
        if (canvas.parentNode) {
          canvas.parentNode.removeChild(canvas);
        }
        sessionRef.current = null;
        cupGroupRef.current = null;
        rebuildCupMeshRef.current = null;
        setArActive(false);
        setArPlaced(false);
        setSurfaceFound(false);
        arPlacedRef.current = false;
      };

      session.addEventListener("end", cleanupSession);

      // Register the XR animation loop BEFORE setSession so initial XR frames render immediately
      // and WebGLRenderer cleanly pauses its non-XR window.requestAnimationFrame loop.
      renderer.setAnimationLoop((timestamp, frame) => {
        if (!frame) return;
        const referenceSpace = renderer.xr.getReferenceSpace();

        if (referenceSpace && hitTestSource && !arPlacedRef.current) {
          const hits = frame.getHitTestResults(hitTestSource);
          if (hits.length > 0) {
            const pose = hits[0].getPose(referenceSpace);
            if (pose) {
              const p = pose.transform.position;
              const o = pose.transform.orientation;
              reticle.position.set(p.x, p.y, p.z);
              reticle.quaternion.set(o.x, o.y, o.z, o.w);
              reticle.scale.setScalar(1 + 0.06 * Math.sin(timestamp * 0.006));
              reticle.visible = true;
              if (!lastSurfaceFound) {
                lastSurfaceFound = true;
                setSurfaceFound(true);
              }
            }
          } else {
            reticle.visible = false;
            if (lastSurfaceFound) {
              lastSurfaceFound = false;
              setSurfaceFound(false);
            }
          }
        }

        renderer.render(scene, camera);
      });

      // Force classic XRWebGLLayer (baseLayer) so Chrome Android's broken XRProjectionLayer
      // compositing bug does not make the 3D reticle and cup render invisible.
      const activeSession = session;
      await withLegacyXrBaseLayer(() => renderer.xr.setSession(activeSession));
      setArActive(true);

      // Start hit-test raycasting from the device viewer pose
      activeSession
        .requestReferenceSpace("viewer")
        .then((viewerSpace) => activeSession.requestHitTestSource?.({ space: viewerSpace }))
        .then((source) => {
          if (sessionEnded) {
            source?.cancel?.();
            return;
          }
          hitTestSource = source ?? null;
        })
        .catch(() => {
          // Viewer hit-test unavailable
        });
    } catch (err) {
      cleanupSession?.();
      if (session) {
        try {
          await session.end();
        } catch {
          // already ended
        }
      }
      setArActive(false);
      setArMessage(
        err instanceof Error
          ? `Could not start WebXR AR: ${err.message}. You can still use the geometric guide below.`
          : "WebXR AR could not start on this browser; use the geometric estimator below.",
      );
    }
  };

  const selectedPreset = useMemo(
    () => CAFE_DRINK_PRESETS.find((p) => p.id === presetId) ?? CAFE_DRINK_PRESETS[0],
    [presetId],
  );

  const volumeMl = useMemo(() => calculateCupVolumeMl(dims), [dims]);
  const activeShots = useMemo(
    () =>
      selectedPreset.mode === "shots"
        ? (shotOverride ?? suggestShotCount(volumeMl, selectedPreset.id))
        : undefined,
    [selectedPreset, shotOverride, volumeMl],
  );
  const caffeineMg = useMemo(
    () => estimateCaffeineMg(volumeMl, selectedPreset, activeShots),
    [volumeMl, selectedPreset, activeShots],
  );

  const updateDim = <K extends keyof CupDimensions>(key: K, value: CupDimensions[K]) => {
    setDims((prev) => ({ ...prev, [key]: value }));
  };

  // SVG side-profile geometry coordinates for the live visual preview
  const svgPreview = useMemo(() => {
    const pxPerCm = 7.4;
    const baseY = 204;
    const centerX = 110;
    const stemPx = dims.bottomOffsetCm * pxPerCm;
    const hPx = dims.liquidHeightCm * pxPerCm;
    const rBotPx = (dims.bottomDiameterCm / 2) * pxPerCm;
    const rTopPx = (dims.topDiameterCm / 2) * pxPerCm;
    const wallPx = (dims.wallThicknessMm / 10) * pxPerCm;

    const cupBotY = Math.max(46, baseY - stemPx);
    const cupTopY = Math.max(18, cupBotY - hPx);

    const outerPath = `M ${centerX - rTopPx} ${cupTopY} L ${centerX + rTopPx} ${cupTopY} L ${centerX + rBotPx} ${cupBotY} L ${centerX - rBotPx} ${cupBotY} Z`;
    const innerRTop = Math.max(4, rTopPx - wallPx);
    const innerRBot = Math.max(4, rBotPx - wallPx);
    const innerPath = `M ${centerX - innerRTop} ${cupTopY + 3} L ${centerX + innerRTop} ${cupTopY + 3} L ${centerX + innerRBot} ${cupBotY - 2} L ${centerX - innerRBot} ${cupBotY - 2} Z`;

    return {
      baseY,
      centerX,
      stemPx,
      cupBotY,
      cupTopY,
      rBotPx,
      rTopPx,
      outerPath,
      innerPath,
    };
  }, [dims]);

  if (!open) return null;

  return (
    <>
      {/* WebXR DOM Overlay container (only shown while an AR session is active) */}
      <div
        ref={overlayRef}
        className={`xr-overlay ${arActive ? "xr-overlay-active" : "xr-overlay-hidden"}`}
      >
        <div className="xr-top-stack">
          <div className="xr-top-bar">
            <div className="xr-readout">
              <strong>{volumeMl} ml</strong>
              <span>≈ {caffeineMg} mg</span>
            </div>
            <div className="xr-top-actions">
              {arPlaced && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => {
                    arPlacedRef.current = false;
                    setArPlaced(false);
                    if (cupGroupRef.current) cupGroupRef.current.visible = false;
                  }}
                >
                  Reposition
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => void stopArSession()}
              >
                Done AR
              </button>
            </div>
          </div>

          {!arPlaced && (
            <div className={`xr-hint-pill ${surfaceFound ? "xr-hint-ready" : ""}`}>
              {surfaceFound
                ? "Surface locked — tap anywhere to place the 3D cup."
                : "Move your phone gently over the table beside your cup until the pink ring appears."}
            </div>
          )}
        </div>

        {arPlaced && (
          <div className="xr-controls-sheet">
            <label className="xr-slider">
              <span>Bottom offset (stem): <strong>{dims.bottomOffsetCm.toFixed(1)} cm</strong></span>
              <input
                type="range"
                min={0}
                max={15}
                step={0.2}
                value={dims.bottomOffsetCm}
                onChange={(e) => updateDim("bottomOffsetCm", Number(e.target.value))}
              />
            </label>
            <label className="xr-slider">
              <span>Bottom width: <strong>{dims.bottomDiameterCm.toFixed(1)} cm</strong></span>
              <input
                type="range"
                min={3}
                max={12}
                step={0.1}
                value={dims.bottomDiameterCm}
                onChange={(e) => updateDim("bottomDiameterCm", Number(e.target.value))}
              />
            </label>
            <label className="xr-slider">
              <span>Top width: <strong>{dims.topDiameterCm.toFixed(1)} cm</strong></span>
              <input
                type="range"
                min={3}
                max={13}
                step={0.1}
                value={dims.topDiameterCm}
                onChange={(e) => updateDim("topDiameterCm", Number(e.target.value))}
              />
            </label>
            <label className="xr-slider">
              <span>Liquid height: <strong>{dims.liquidHeightCm.toFixed(1)} cm</strong></span>
              <input
                type="range"
                min={2}
                max={22}
                step={0.2}
                value={dims.liquidHeightCm}
                onChange={(e) => updateDim("liquidHeightCm", Number(e.target.value))}
              />
            </label>
          </div>
        )}
      </div>

      {/* Main Estimator Modal */}
      {!arActive && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="AR Volume & Caffeine Estimator">
          <div className="modal-card modal-card-lg">
            <div className="modal-header">
              <div>
                <h2>AR Cup Volume & Caffeine Estimator</h2>
                <p className="muted-text">
                  Fit the 3D cup on your table with WebXR AR (S23 Ultra Chrome) or tune dimensions below.
                </p>
              </div>
              <button type="button" className="close-btn" onClick={onClose} aria-label="Close">
                ✕
              </button>
            </div>

            <div className="ar-launch-bar">
              {arStatus === "supported" ? (
                <button
                  type="button"
                  className="btn btn-primary btn-wide"
                  onClick={() => void startArSession()}
                >
                  Open Live 3D AR Camera Measurer
                </button>
              ) : (
                <div className="info-pill">
                  {arStatus === "checking"
                    ? "Checking WebXR AR support..."
                    : "WebXR AR is available on Android Chrome (HTTPS) — use the geometric cup guide below on this device."}
                </div>
              )}
              {arMessage && <div className="info-pill error">{arMessage}</div>}
            </div>

            <div className="ar-grid">
              {/* Geometric Side-Profile Cup Diagram */}
              <div className="cup-preview-panel">
                <svg viewBox="0 0 220 224" className="cup-svg" aria-label="Cup geometry diagram">
                  {/* Table plane line */}
                  <line x1="16" y1={svgPreview.baseY} x2="204" y2={svgPreview.baseY} stroke="#4e8b7a" strokeDasharray="4 4" strokeWidth="1.5" />
                  <text x="198" y={svgPreview.baseY + 14} textAnchor="end" fill="#7fa59a" fontSize="10">
                    table
                  </text>

                  {/* Optional stem/pedestal */}
                  {dims.bottomOffsetCm > 0.1 && (
                    <>
                      <line
                        x1={svgPreview.centerX - Math.max(16, svgPreview.rBotPx * 0.85)}
                        y1={svgPreview.baseY}
                        x2={svgPreview.centerX + Math.max(16, svgPreview.rBotPx * 0.85)}
                        y2={svgPreview.baseY}
                        stroke="#6fd4b8"
                        strokeWidth="3"
                        strokeLinecap="round"
                      />
                      <line
                        x1={svgPreview.centerX}
                        y1={svgPreview.baseY}
                        x2={svgPreview.centerX}
                        y2={svgPreview.cupBotY}
                        stroke="#6fd4b8"
                        strokeWidth="3"
                      />
                    </>
                  )}

                  {/* Outer cup wall */}
                  <path d={svgPreview.outerPath} fill="#162d27" stroke="#6fd4b8" strokeWidth="2.2" strokeLinejoin="round" />

                  {/* Inner liquid fill */}
                  <path d={svgPreview.innerPath} fill="#f6b6cf" opacity="0.72" />

                  {/* Simple geometric fizz bubbles inside liquid */}
                  <circle cx={svgPreview.centerX - 8} cy={(svgPreview.cupTopY + svgPreview.cupBotY) / 2 + 6} r="3.5" fill="#fff2f7" opacity="0.75" />
                  <circle cx={svgPreview.centerX + 9} cy={(svgPreview.cupTopY + svgPreview.cupBotY) / 2 - 4} r="4.5" fill="#fff2f7" opacity="0.65" />
                  <circle cx={svgPreview.centerX} cy={svgPreview.cupTopY + 10} r="2.4" fill="#fff2f7" opacity="0.85" />

                  {/* Dimension callouts */}
                  <text x={svgPreview.centerX} y={Math.max(12, svgPreview.cupTopY - 5)} textAnchor="middle" fill="#ffd4e5" fontSize="11">
                    top {dims.topDiameterCm.toFixed(1)} cm
                  </text>
                  <text x="14" y={(svgPreview.cupTopY + svgPreview.cupBotY) / 2} fill="#b3cfc5" fontSize="10">
                    h {dims.liquidHeightCm.toFixed(1)} cm
                  </text>
                  {dims.bottomOffsetCm > 0.1 && (
                    <text x={svgPreview.centerX + 8} y={(svgPreview.baseY + svgPreview.cupBotY) / 2 + 3} fill="#6fd4b8" fontSize="10">
                      +{dims.bottomOffsetCm.toFixed(1)} cm
                    </text>
                  )}
                </svg>

                <div className="estimate-readout-row">
                  <div className="readout-box">
                    <span className="readout-label">Estimated Volume</span>
                    <strong className="readout-value pink">{volumeMl} ml</strong>
                  </div>
                  <div className="readout-box">
                    <span className="readout-label">Estimated Caffeine</span>
                    <strong className="readout-value mint">{caffeineMg} mg</strong>
                  </div>
                </div>

                <div className="chip-wrap">
                  {CUP_SHAPE_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="chip-btn"
                      onClick={() => setDims(p.dims)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Sliders + Cafe Drink Selector */}
              <div className="stack-sm">
                <label className="slider-field">
                  <div className="slider-header">
                    <span>Bottom offset (stem / foot)</span>
                    <strong>{dims.bottomOffsetCm.toFixed(1)} cm</strong>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={15}
                    step={0.2}
                    value={dims.bottomOffsetCm}
                    onChange={(e) => updateDim("bottomOffsetCm", Number(e.target.value))}
                  />
                </label>

                <label className="slider-field">
                  <div className="slider-header">
                    <span>Bottom diameter</span>
                    <strong>{dims.bottomDiameterCm.toFixed(1)} cm</strong>
                  </div>
                  <input
                    type="range"
                    min={3}
                    max={12}
                    step={0.1}
                    value={dims.bottomDiameterCm}
                    onChange={(e) => updateDim("bottomDiameterCm", Number(e.target.value))}
                  />
                </label>

                <label className="slider-field">
                  <div className="slider-header">
                    <span>Top diameter</span>
                    <strong>{dims.topDiameterCm.toFixed(1)} cm</strong>
                  </div>
                  <input
                    type="range"
                    min={3}
                    max={13}
                    step={0.1}
                    value={dims.topDiameterCm}
                    onChange={(e) => updateDim("topDiameterCm", Number(e.target.value))}
                  />
                </label>

                <label className="slider-field">
                  <div className="slider-header">
                    <span>Liquid height</span>
                    <strong>{dims.liquidHeightCm.toFixed(1)} cm</strong>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={22}
                    step={0.2}
                    value={dims.liquidHeightCm}
                    onChange={(e) => updateDim("liquidHeightCm", Number(e.target.value))}
                  />
                </label>

                <div className="two-col">
                  <div>
                    <span className="mini-label">Wall thickness</span>
                    <div className="segmented-sm">
                      {[
                        { label: "Thin", val: 2 },
                        { label: "Mug", val: 4 },
                        { label: "Thick", val: 6 },
                      ].map((w) => (
                        <button
                          key={w.val}
                          type="button"
                          className={dims.wallThicknessMm === w.val ? "active" : ""}
                          onClick={() => updateDim("wallThicknessMm", w.val)}
                        >
                          {w.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <span className="mini-label">Ice fill</span>
                    <div className="segmented-sm">
                      {[
                        { label: "None", val: 1.0 },
                        { label: "Light", val: 0.85 },
                        { label: "Iced", val: 0.7 },
                      ].map((ice) => (
                        <button
                          key={ice.val}
                          type="button"
                          className={dims.iceFactor === ice.val ? "active" : ""}
                          onClick={() => updateDim("iceFactor", ice.val)}
                        >
                          {ice.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <label className="field-label">
                  <span>Drink Type (for caffeine estimate)</span>
                  <select
                    value={presetId}
                    onChange={(e) => {
                      setPresetId(e.target.value);
                      setShotOverride(undefined);
                    }}
                  >
                    {CAFE_DRINK_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label} — {p.noteHint}
                      </option>
                    ))}
                  </select>
                </label>

                {selectedPreset.mode === "shots" && (
                  <div>
                    <span className="mini-label">Espresso shots (auto-suggested by cup size)</span>
                    <div className="segmented-sm">
                      {[1, 2, 3, 4].map((s) => (
                        <button
                          key={s}
                          type="button"
                          className={activeShots === s ? "active" : ""}
                          onClick={() => setShotOverride(s)}
                        >
                          {s} {s === 1 ? "shot" : "shots"}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="row-end modal-footer">
              <button type="button" className="btn btn-ghost" onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onApply({
                    volumeMl,
                    caffeineMg,
                    category: selectedPreset.category,
                    suggestedFlavour: selectedPreset.label,
                  });
                  onClose();
                }}
              >
                Apply {volumeMl} ml & {caffeineMg} mg
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
