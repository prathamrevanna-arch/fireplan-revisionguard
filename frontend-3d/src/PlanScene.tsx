import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { LayoutDocument } from "@shared/schema";
import { toSceneModel } from "./sceneGeometry";

export interface CameraPose { position: [number, number, number]; target: [number, number, number]; }
interface Props {
  layout: LayoutDocument;
  heightScale: number;
  highlightIds: string[];
  focusPoint?: [number, number] | null;
  cameraPose?: CameraPose | null;
  syncCamera?: boolean;
  onCameraPose?: (pose: CameraPose) => void;
  onSelectElement?: (id: string) => void;
  accessibleLabel: string;
}

const COLORS: Record<string, string> = {
  room: "#d6ded8", corridor: "#b9c9c2", wall: "#334c47", door: "#af7b49",
  furniture: "#80968d", equipment: "#82939a", exit: "#598475", exit_route: "#d4aa70",
};
const HIGHLIGHT = "#bd6654";

function makeShape(rings: [number, number][][]): THREE.Shape | null {
  const outer = rings[0];
  if (!outer || outer.length < 3) return null;
  const shape = new THREE.Shape();
  shape.moveTo(outer[0][0], outer[0][1]);
  outer.slice(1).forEach(([x, y]) => shape.lineTo(x, y));
  shape.closePath();
  for (const ring of rings.slice(1)) {
    if (ring.length < 3) continue;
    const hole = new THREE.Path();
    hole.moveTo(ring[0][0], ring[0][1]);
    ring.slice(1).forEach(([x, y]) => hole.lineTo(x, y));
    hole.closePath();
    shape.holes.push(hole);
  }
  return shape;
}

function lineWall(points: [number, number][], thickness: number): THREE.Shape[] {
  const result: THREE.Shape[] = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const [ax, ay] = points[index], [bx, by] = points[index + 1];
    const dx = bx - ax, dy = by - ay, length = Math.hypot(dx, dy);
    if (length < 1e-6) continue;
    const nx = (-dy / length) * thickness / 2, ny = (dx / length) * thickness / 2;
    result.push(makeShape([[[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]]])!);
  }
  return result;
}

function buildElementMeshes(layout: LayoutDocument, heightScale: number, highlights: Set<string>): THREE.Group {
  const group = new THREE.Group();
  const model = toSceneModel(layout, heightScale);
  for (const item of model.elements) {
    const selected = highlights.has(item.id);
    const color = selected ? HIGHLIGHT : COLORS[item.type] ?? "#84918c";
    const material = new THREE.MeshStandardMaterial({
      color, roughness: 0.82, metalness: 0.02,
      transparent: item.type === "exit_route" || item.type === "room" || item.type === "corridor",
      opacity: item.type === "exit_route" ? 0.48 : item.type === "room" || item.type === "corridor" ? 0.8 : 1,
      side: THREE.DoubleSide,
      emissive: selected ? new THREE.Color(HIGHLIGHT) : new THREE.Color("#000000"),
      emissiveIntensity: selected ? 0.2 : 0,
    });
    const shapes = item.shape.kind === "polygon"
      ? [makeShape(item.shape.rings)!]
      : item.shape.kind === "line" && item.type === "wall"
        ? lineWall(item.shape.points, item.thicknessM)
        : [];
    if (shapes.length) {
      const raised = item.type === "wall" || item.type === "furniture" || item.type === "equipment";
      const height = raised ? Math.max(item.heightM, 0.08) : 0.035;
      for (const shape of shapes) {
        const mesh = new THREE.Mesh(
          new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 4 }),
          material.clone(),
        );
        mesh.position.z = item.type === "wall" ? 0 : raised ? 0.04 : 0.015;
        mesh.userData.elementId = item.id;
        mesh.userData.elementType = item.type;
        group.add(mesh);
      }
    } else if (item.shape.kind === "line") {
      const points = item.shape.points.map(([x, y]) => new THREE.Vector3(x, y, item.type === "door" ? 0.09 : 0.08));
      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, linewidth: 3 }));
      line.userData.elementId = item.id;
      group.add(line);
      if (item.type === "door" && points.length >= 2) {
        const mid = points[0].clone().add(points[points.length - 1]).multiplyScalar(0.5);
        const mark = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), material.clone());
        mark.position.copy(mid).setZ(0.12);
        mark.userData.elementId = item.id;
        group.add(mark);
      }
    } else if (item.shape.kind === "point") {
      const [x, y] = item.shape.point;
      const mark = new THREE.Mesh(
        new THREE.CylinderGeometry(0.13, 0.13, item.type === "exit" ? 0.42 : 0.18, 20),
        material.clone(),
      );
      mark.rotation.x = Math.PI / 2;
      mark.position.set(x, y, item.type === "exit" ? 0.23 : 0.12);
      mark.userData.elementId = item.id;
      group.add(mark);
    }
    material.dispose();
  }

  if (highlights.size === 0) {
    // Room labels give orientation without polluting the evidence panel with backend IDs.
    for (const item of model.elements.filter((entry) => entry.type === "room" || entry.type === "corridor")) {
      if (item.shape.kind !== "polygon") continue;
      const ring = item.shape.rings[0];
      const x = ring.reduce((sum, point) => sum + point[0], 0) / ring.length;
      const y = ring.reduce((sum, point) => sum + point[1], 0) / ring.length;
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: "#42564f" }));
      dot.position.set(x, y, 0.09);
      group.add(dot);
    }
  }

  return group;
}

function sameCameraPose(a: CameraPose, b: CameraPose): boolean {
  for (let index = 0; index < 3; index += 1) {
    if (Math.abs(a.position[index] - b.position[index]) >= 1e-4) return false;
    if (Math.abs(a.target[index] - b.target[index]) >= 1e-4) return false;
  }
  return true;
}

export default function PlanScene({ layout, heightScale, highlightIds, focusPoint, cameraPose, syncCamera, onCameraPose, onSelectElement, accessibleLabel }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const initialPoseRef = useRef<CameraPose | null>(null);
  const lastPoseSentAtRef = useRef(0);
  const lastEmittedPoseRef = useRef<CameraPose | null>(null);
  const applyingCameraPoseRef = useRef(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    } catch {
      setFailed(true);
      return;
    }
    setFailed(false);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor("#e8ece7", 1);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#e8ece7");
    const [minX, minY, maxX, maxY] = layout.bounds;
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    const span = Math.max(maxX - minX, maxY - minY, 8);
    const camera = new THREE.PerspectiveCamera(42, host.clientWidth / Math.max(host.clientHeight, 1), 0.05, span * 50);
    camera.up.set(0, 0, 1);
    camera.position.set(cx + span * 0.9, cy - span * 1.15, span * 1.15);
    camera.lookAt(cx, cy, 0);
    cameraRef.current = camera;

    const ambient = new THREE.HemisphereLight("#ffffff", "#9fa9a2", 2.0);
    scene.add(ambient);
    const keyLight = new THREE.DirectionalLight("#fff8e9", 2.3);
    keyLight.position.set(cx - span, cy - span, span * 2.5);
    scene.add(keyLight);
    const grid = new THREE.GridHelper(Math.ceil(span * 2), Math.ceil(span * 2), "#c7d0ca", "#d5dcd7");
    grid.rotation.x = Math.PI / 2;
    grid.position.set(cx, cy, -0.08);
    scene.add(grid);
    const model = buildElementMeshes(layout, heightScale, new Set(highlightIds));
    scene.add(model);
    if (focusPoint) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.035, 8, 32), new THREE.MeshBasicMaterial({ color: HIGHLIGHT }));
      ring.position.set(focusPoint[0], focusPoint[1], 0.24);
      scene.add(ring);
      const pin = new THREE.Mesh(new THREE.SphereGeometry(0.095, 14, 10), new THREE.MeshBasicMaterial({ color: HIGHLIGHT }));
      pin.position.set(focusPoint[0], focusPoint[1], 0.24);
      scene.add(pin);
    }
    const controls = new OrbitControls(camera, renderer.domElement);
    // Preserve vertical touch scrolling over the large viewer while horizontal
    // drags remain available for orbiting. Zoom is handled by explicit controls.
    renderer.domElement.style.touchAction = "pan-y";
    controls.target.set(cx, cy, 0);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    // Keep the browser wheel available for page scrolling. Zoom remains available
    // from the visible controls and keyboard shortcuts below.
    controls.enableZoom = false;
    controls.minDistance = Math.max(span * 0.35, 2);
    controls.maxDistance = span * 8;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.update();
    const zoomStep = 1 / 1.2;
    controlsRef.current = controls;
    initialPoseRef.current = { position: [camera.position.x, camera.position.y, camera.position.z], target: [cx, cy, 0] };
    lastEmittedPoseRef.current = initialPoseRef.current;

    const poseListener = () => {
      if (!syncCamera || applyingCameraPoseRef.current) return;
      const now = performance.now();
      const pose: CameraPose = { position: [camera.position.x, camera.position.y, camera.position.z], target: [controls.target.x, controls.target.y, controls.target.z] };
      const previous = lastEmittedPoseRef.current;
      const unchanged = previous && sameCameraPose(pose, previous);
      if (unchanged || now - lastPoseSentAtRef.current <= 45) return;
      lastPoseSentAtRef.current = now;
      lastEmittedPoseRef.current = pose;
      onCameraPose?.(pose);
    };
    controls.addEventListener("change", poseListener);
    const resetView = () => {
      const pose = initialPoseRef.current;
      if (!pose) return;
      camera.position.fromArray(pose.position);
      controls.target.fromArray(pose.target);
      camera.up.set(0, 0, 1);
      controls.update();
    };
    const topView = () => {
      camera.position.set(cx, cy, span * 2.2);
      controls.target.set(cx, cy, 0);
      camera.up.set(0, 1, 0);
      controls.update();
      camera.up.set(0, 0, 1);
    };
    const onReset = () => resetView();
    const onTop = () => topView();
    const zoomIn = () => controls.dollyIn(zoomStep);
    const zoomOut = () => controls.dollyOut(zoomStep);
    window.addEventListener(`saferev-reset-${layout.layout_version_id}`, onReset);
    window.addEventListener(`saferev-top-${layout.layout_version_id}`, onTop);
    window.addEventListener(`saferev-zoom-in-${layout.layout_version_id}`, zoomIn);
    window.addEventListener(`saferev-zoom-out-${layout.layout_version_id}`, zoomOut);
    const onPointer = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const pointer = new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(model.children, true).find((item) => item.object.userData.elementId);
      if (hit) onSelectElement?.(String(hit.object.userData.elementId));
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const rotateStep = Math.PI / 18;
      const key = event.key.toLowerCase();
      if (event.key === "ArrowLeft") controls.rotateLeft(rotateStep);
      else if (event.key === "ArrowRight") controls.rotateLeft(-rotateStep);
      else if (event.key === "ArrowUp") controls.rotateUp(rotateStep);
      else if (event.key === "ArrowDown") controls.rotateUp(-rotateStep);
      else if (event.key === "+" || event.key === "=") controls.dollyIn(zoomStep);
      else if (event.key === "-") controls.dollyOut(zoomStep);
      else if (key === "a") controls.pan(-24, 0);
      else if (key === "d") controls.pan(24, 0);
      else if (key === "w") controls.pan(0, -24);
      else if (key === "s") controls.pan(0, 24);
      else return;
      event.preventDefault();
      controls.update();
    };
    const onContextMenu = (event: MouseEvent) => event.preventDefault();
    renderer.domElement.addEventListener("click", onPointer);
    renderer.domElement.addEventListener("keydown", onKeyDown);
    renderer.domElement.addEventListener("contextmenu", onContextMenu);
    const resize = new ResizeObserver(() => {
      if (!host.clientWidth || !host.clientHeight) return;
      camera.aspect = host.clientWidth / host.clientHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(host.clientWidth, host.clientHeight);
    });
    resize.observe(host);
    let frame = 0;
    const animate = () => { frame = requestAnimationFrame(animate); controls.update(); renderer.render(scene, camera); };
    animate();

    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      renderer.domElement.removeEventListener("click", onPointer);
      renderer.domElement.removeEventListener("keydown", onKeyDown);
      renderer.domElement.removeEventListener("contextmenu", onContextMenu);
      window.removeEventListener(`saferev-reset-${layout.layout_version_id}`, onReset);
      window.removeEventListener(`saferev-top-${layout.layout_version_id}`, onTop);
      window.removeEventListener(`saferev-zoom-in-${layout.layout_version_id}`, zoomIn);
      window.removeEventListener(`saferev-zoom-out-${layout.layout_version_id}`, zoomOut);
      controls.removeEventListener("change", poseListener);
      controls.dispose();
      controlsRef.current = null;
      cameraRef.current = null;
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
          object.geometry.dispose();
          const mats = Array.isArray(object.material) ? object.material : [object.material];
          mats.forEach((mat) => mat.dispose());
        }
      });
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [layout, heightScale, highlightIds.join("|"), focusPoint?.join("|"), onSelectElement, onCameraPose, syncCamera]);

  useEffect(() => {
    if (!syncCamera || !cameraPose || !cameraRef.current || !controlsRef.current) return;
    applyingCameraPoseRef.current = true;
    try {
      lastEmittedPoseRef.current = cameraPose;
      cameraRef.current.position.fromArray(cameraPose.position);
      controlsRef.current.target.fromArray(cameraPose.target);
      controlsRef.current.update();
    } finally {
      applyingCameraPoseRef.current = false;
    }
  }, [cameraPose, syncCamera]);

  return (
    <div className="scene-wrap">
      <div ref={hostRef} className="scene-canvas" role="region" aria-label={`${accessibleLabel}. Use arrow keys to rotate, W A S D to pan, plus and minus to zoom. Use the on-screen controls to zoom, reset, or return to top view.`} tabIndex={0} />
      {failed && <div className="scene-unavailable" role="status"><strong>3D view is unavailable in this browser.</strong><span>Try an up-to-date browser with WebGL enabled. Your plan review data is still available in the findings panel.</span></div>}
      {!failed && <div className="scene-hint" aria-hidden="true">Drag to orbit · use −/+ to zoom · right-drag to pan · scroll to move through the review</div>}
      <div className="scene-controls" aria-label="3D view controls">
        <button type="button" onClick={() => window.dispatchEvent(new CustomEvent(`saferev-zoom-out-${layout.layout_version_id}`))} aria-label="Zoom out">−</button>
        <button type="button" onClick={() => window.dispatchEvent(new CustomEvent(`saferev-zoom-in-${layout.layout_version_id}`))} aria-label="Zoom in">+</button>
        <button type="button" onClick={() => window.dispatchEvent(new CustomEvent(`saferev-reset-${layout.layout_version_id}`))} aria-label="Reset 3D view">Reset</button>
        <button type="button" onClick={() => window.dispatchEvent(new CustomEvent(`saferev-top-${layout.layout_version_id}`))} aria-label="Show top-down view">Top view</button>
      </div>
    </div>
  );
}
