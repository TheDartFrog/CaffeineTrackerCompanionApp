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
    arPlacedRef.current = false;
  };

  useEffect(() => {
    if (!open && sessionRef.current) {
      void stopArSession();
    }
  }, [open]);

  const startArSession = async () => {
    if (!navigator.xr) return;
    setArMessage(null);

    try {
      const overlayEl = overlayRef.current;
      const sessionInit: XRSessionInit = {
        requiredFeatures: ["hit-test"],
        optionalFeatures: ["dom-overlay", "local-floor"],
      };
      if (overlayEl) {
        (sessionInit as XRSessionInit & { domOverlay?: { root: HTMLElement } }).domOverlay = {
          root: overlayEl,
        };
      }

      const session = await navigator.xr.requestSession("immersive-ar", sessionInit);
      sessionRef.current = session;
      setArActive(true);
      setArPlaced(false);
      arPlacedRef.current = false;

      const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.xr.enabled = true;
      renderer.xr.setReferenceSpaceType("local");
      await renderer.xr.setSession(session);

      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera();

      const hemiLight = new THREE.HemisphereLight(0xffe7f1, 0x1b3a31, 1.4);
      scene.add(hemiLight);

      // Reticle ring on detected table surface
      const reticleGeo = new THREE.RingGeometry(0.025, 0.036, 36).rotateX(-Math.PI / 2);
      const reticleMat = new THREE.MeshBasicMaterial({
        color: 0xf6b6cf,
        side: THREE.DoubleSide,
      });
      const reticle = new THREE.Mesh(reticleGeo, reticleMat);
      reticle.matrixAutoUpdate = false;
      reticle.visible = false;
      scene.add(reticle);

      // Holographic geometric 3D cup group
      const cupGroup = new THREE.Group();
      cupGroup.visible = false;
      scene.add(cupGroup);
      cupGroupRef.current = cupGroup;

      const rebuildCupGeometry = () => {
        while (cupGroup.children.length > 0) {
          const child = cupGroup.children.pop()!;
          if ((child as THREE.Mesh).geometry) {
            (child as THREE.Mesh).geometry.dispose();
          }
          const mat = (child as THREE.Mesh).material;
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else if (mat) mat.dispose();
        }

        const d = dimsRef.current;
        const offsetM = d.bottomOffsetCm / 100;
        const rBottomM = d.bottomDiameterCm / 200;
        const rTopM = d.topDiameterCm / 200;
        const hM = d.liquidHeightCm / 100;

        // Optional stem + table base disc for stemmed / wine-glass shaped cafe glasses
        if (offsetM > 0.002) {
          const footR = Math.max(0.022, rBottomM * 0.85);
          const footGeo = new THREE.RingGeometry(footR * 0.72, footR, 32).rotateX(-Math.PI / 2);
          const footMat = new THREE.MeshBasicMaterial({
            color: 0x6fd4b8,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.85,
          });
          cupGroup.add(new THREE.Mesh(footGeo, footMat));

          const stemGeo = new THREE.CylinderGeometry(0.004, 0.005, offsetM, 14);
          const stemMat = new THREE.MeshBasicMaterial({
            color: 0x6fd4b8,
            transparent: true,
            opacity: 0.75,
          });
          const stemMesh = new THREE.Mesh(stemGeo, stemMat);
          stemMesh.position.y = offsetM / 2;
          cupGroup.add(stemMesh);
        }

        // Translucent liquid frustum
        const cylGeo = new THREE.CylinderGeometry(rTopM, rBottomM, hM, 36, 1, false);
        const cylMat = new THREE.MeshBasicMaterial({
          color: 0xf6b6cf,
          transparent: true,
          opacity: 0.34,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const cylMesh = new THREE.Mesh(cylGeo, cylMat);
        cylMesh.position.y = offsetM + hM / 2;
        cupGroup.add(cylMesh);

        // Crisp geometric wireframe edges
        const edgesGeo = new THREE.EdgesGeometry(cylGeo, 20);
        const edgesMat = new THREE.LineBasicMaterial({ color: 0xffd8e8 });
        const edges = new THREE.LineSegments(edgesGeo, edgesMat);
        edges.position.y = offsetM + hM / 2;
        cupGroup.add(edges);

        // Top meniscus ring & bottom liquid ring for easy visual alignment
        const topRingGeo = new THREE.RingGeometry(
          Math.max(0.002, rTopM - 0.0025),
          rTopM + 0.001,
          40,
        ).rotateX(-Math.PI / 2);
        const topRingMat = new THREE.MeshBasicMaterial({
          color: 0xffe6f0,
          side: THREE.DoubleSide,
        });
        const topRing = new THREE.Mesh(topRingGeo, topRingMat);
        topRing.position.y = offsetM + hM;
        cupGroup.add(topRing);

        const botRingGeo = new THREE.RingGeometry(
          Math.max(0.002, rBottomM - 0.0025),
          rBottomM + 0.001,
          40,
        ).rotateX(-Math.PI / 2);
        const botRingMat = new THREE.MeshBasicMaterial({
          color: 0x6fd4b8,
          side: THREE.DoubleSide,
        });
        const botRing = new THREE.Mesh(botRingGeo, botRingMat);
        botRing.position.y = offsetM;
        cupGroup.add(botRing);
      };

      rebuildCupMeshRef.current = rebuildCupGeometry;
      rebuildCupGeometry();

      // Tap anywhere on the XR canvas to anchor the holographic cup onto the reticle
      const controller = renderer.xr.getController(0);
      controller.addEventListener("select", () => {
        if (reticle.visible && !arPlacedRef.current) {
          cupGroup.position.setFromMatrixPosition(reticle.matrix);
          cupGroup.visible = true;
          reticle.visible = false;
          arPlacedRef.current = true;
          setArPlaced(true);
        }
      });
      scene.add(controller);

      let hitTestSource: XRHitTestSource | null = null;
      let hitTestRequested = false;

      session.addEventListener("end", () => {
        renderer.setAnimationLoop(null);
        renderer.dispose();
        sessionRef.current = null;
        cupGroupRef.current = null;
        rebuildCupMeshRef.current = null;
        setArActive(false);
        setArPlaced(false);
        arPlacedRef.current = false;
      });

      renderer.setAnimationLoop((_timestamp, frame) => {
        if (!frame) return;
        const referenceSpace = renderer.xr.getReferenceSpace();
        if (!referenceSpace) return;

        if (!hitTestRequested) {
          hitTestRequested = true;
          session.requestReferenceSpace("viewer").then((viewerSpace) => {
            session.requestHitTestSource?.({ space: viewerSpace })?.then((source) => {
              hitTestSource = source;
            });
          });
        }

        if (hitTestSource && !arPlacedRef.current) {
          const hits = frame.getHitTestResults(hitTestSource);
          if (hits.length > 0) {
            const pose = hits[0].getPose(referenceSpace);
            if (pose) {
              reticle.visible = true;
              reticle.matrix.fromArray(pose.transform.matrix);
            }
          } else {
            reticle.visible = false;
          }
        }

        renderer.render(scene, camera);
      });
    } catch (err) {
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

        {!arPlaced ? (
          <div className="xr-hint-pill">
            Point at the table beside your cup until the pink ring appears, then tap to place the 3D cup.
          </div>
        ) : (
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
