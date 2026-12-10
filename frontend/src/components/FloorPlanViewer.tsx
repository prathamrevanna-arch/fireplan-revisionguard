import { useMemo, useRef, useState } from "react";
import type { PointerEvent, WheelEvent } from "react";

import type {
  DiffEntry,
  LayoutDocument,
  LayoutElement,
  Point2D,
  RevisionDiff,
  RuleFinding,
} from "@shared/schema";
import { layoutElementLabel } from "../utils/presentation";

export interface FloorPlanViewerProps {
  layoutA?: LayoutDocument | null;
  layoutB: LayoutDocument;
  diff?: RevisionDiff | null;
  findings?: RuleFinding[];
  /** Proposed geometry in the same meter-based coordinates as the layouts. */
  proposedOverlay?: LayoutElement[];
  selectedChange?: DiffEntry | null;
  onSelectChange?: (change: DiffEntry) => void;
  className?: string;
}

interface Camera {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Extent = [number, number, number, number];

const COLORS: Record<string, string> = {
  wall: "#66716b",
  room: "#aeb9b3",
  corridor: "#789a8e",
  door: "#aa906c",
  furniture: "#7b8b9d",
  equipment: "#95879b",
  exit: "#72917a",
  exit_route: "#92aa9c",
};

const STATUS_COLORS: Record<string, string> = {
  ADDED: "#5c7e62",
  REMOVED: "#9b5857",
  MODIFIED: "#a07944",
  RELOCATED: "#5d7792",
  UNCHANGED: "#64756e",
  UNCERTAIN: "#7b6886",
};

function geometryExtent(element: LayoutElement): Extent {
  const points: Point2D[] = [];
  const geometry = element.geometry;
  if (geometry.kind === "point") points.push(geometry.coordinates);
  else if (geometry.kind === "linestring") points.push(...geometry.coordinates);
  else for (const ring of geometry.coordinates) points.push(...ring);
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function combineExtents(extents: Extent[]): Extent {
  return [
    Math.min(...extents.map(([minX]) => minX)),
    Math.min(...extents.map(([, minY]) => minY)),
    Math.max(...extents.map(([, , maxX]) => maxX)),
    Math.max(...extents.map(([, , , maxY]) => maxY)),
  ];
}

function elementChange(elementId: string, changes: DiffEntry[]): DiffEntry | undefined {
  return changes.find(
    (change) =>
      change.before_element_id === elementId ||
      change.after_element_id === elementId ||
      change.candidate_ids.includes(elementId),
  );
}

function shapePath(element: LayoutElement, project: (point: Point2D) => Point2D): string {
  const geometry = element.geometry;
  if (geometry.kind === "point") return "";
  const rings = geometry.kind === "linestring" ? [geometry.coordinates] : geometry.coordinates;
  return rings
    .map((ring) => {
      const points = ring.map(project);
      return points.map(([x, y], index) => `${index === 0 ? "M" : "L"}${x} ${y}`).join(" ") +
        (geometry.kind === "polygon" ? " Z" : "");
    })
    .join(" ");
}

function representativePoint(element: LayoutElement): Point2D {
  const geometry = element.geometry;
  if (geometry.kind === "point") return geometry.coordinates;
  const points = geometry.kind === "linestring" ? geometry.coordinates : geometry.coordinates[0];
  const sums = points.reduce<[number, number]>(
    ([sumX, sumY], [x, y]) => [sumX + x, sumY + y],
    [0, 0],
  );
  return [sums[0] / points.length, sums[1] / points.length];
}

function entryKey(entry: DiffEntry): string {
  return [entry.status, entry.before_element_id ?? "", entry.after_element_id ?? "", ...entry.candidate_ids].join(":");
}

function ElementShape({
  element,
  project,
  version,
  selected,
  issue,
  onSelect,
}: {
  element: LayoutElement;
  project: (point: Point2D) => Point2D;
  version: "A" | "B" | "proposal";
  selected: boolean;
  issue: boolean;
  onSelect?: () => void;
}) {
  const base = COLORS[element.type] ?? "#64748b";
  const isProposal = version === "proposal";
  const isGhost = version === "A";
  const stroke = issue ? "#a34f4b" : isProposal ? "#8a6987" : selected ? "#946f4c" : base;
  const fill = isProposal ? "#b392ad" : base;
  const common = {
    stroke,
    strokeWidth: selected || issue ? 0.09 : 0.045,
    strokeDasharray: isProposal ? "0.18 0.11" : isGhost ? "0.15 0.1" : undefined,
    fill: element.geometry.kind === "polygon" && !isGhost && !isProposal ? fill : "none",
    fillOpacity: isGhost ? 0 : isProposal ? 0.12 : 0.12,
    opacity: isGhost ? 0.48 : 1,
    fillRule: "evenodd" as const,
    vectorEffect: "non-scaling-stroke" as const,
    onClick: onSelect,
    style: { cursor: onSelect ? "pointer" : undefined },
  };

  if (element.geometry.kind === "point") {
    const [cx, cy] = project(element.geometry.coordinates);
    return (
      <g onClick={onSelect} style={{ cursor: onSelect ? "pointer" : undefined }}>
        {selected && issue && <circle cx={cx} cy={cy} r={0.21} fill="none" stroke="#946f4c" strokeWidth={0.12} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
        <circle cx={cx} cy={cy} r={0.13} fill={fill} stroke={stroke} strokeWidth={0.05} vectorEffect="non-scaling-stroke" />
        {version !== "A" && <text x={cx + 0.18} y={cy - 0.12} className="fpv-label">{layoutElementLabel(element)}</text>}
      </g>
    );
  }

  const path = shapePath(element, project);
  return (
    <g onClick={onSelect} style={{ cursor: onSelect ? "pointer" : undefined }}>
      {selected && issue && <path d={path} fill="none" stroke="#946f4c" strokeWidth={0.14} vectorEffect="non-scaling-stroke" pointerEvents="none" />}
      <path d={path} {...common} />
      {version !== "A" && (
        <text
          x={project(representativePoint(element))[0]}
          y={project(representativePoint(element))[1]}
          className="fpv-label"
        >
          {layoutElementLabel(element)}
        </text>
      )}
    </g>
  );
}

export function FloorPlanViewer({
  layoutA,
  layoutB,
  diff,
  findings = [],
  proposedOverlay = [],
  selectedChange = null,
  onSelectChange,
  className,
}: FloorPlanViewerProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<{ pointerX: number; pointerY: number; camera: Camera } | null>(null);
  const [camera, setCamera] = useState<Camera | null>(null);
  const [dragging, setDragging] = useState(false);

  const isComparisonMode = Boolean(layoutA && diff);

  const sourceExtent = useMemo(
    () =>
      combineExtents([
        ...(layoutA ? [layoutA.bounds] : []),
        layoutB.bounds,
        ...proposedOverlay.map(geometryExtent),
      ]),
    [layoutA, layoutB, proposedOverlay],
  );
  const [minX, minY, maxX, maxY] = sourceExtent;
  const rawWidth = Math.max(maxX - minX, 1);
  const rawHeight = Math.max(maxY - minY, 1);
  const padding = Math.max(rawWidth, rawHeight) * 0.04;
  const width = rawWidth + padding * 2;
  const height = rawHeight + padding * 2;
  const initialCamera = { x: 0, y: 0, width, height };
  const visibleCamera = camera ?? initialCamera;

  const project = (point: Point2D): Point2D => [
    point[0] - minX + padding,
    maxY - point[1] + padding,
  ];
  const selectedIds = new Set(
    selectedChange
      ? [selectedChange.before_element_id, selectedChange.after_element_id, ...selectedChange.candidate_ids].filter(
          (id): id is string => Boolean(id),
        )
      : [],
  );
  const issueIds = new Set(findings.filter((finding) => finding.status === "FAIL").flatMap((finding) => finding.affected_elements));

  function selectElement(element: LayoutElement) {
    if (!diff) return;
    const change = elementChange(element.id, diff.changes);
    if (change) onSelectChange?.(change);
  }

  function zoom(factor: number, anchorX = visibleCamera.x + visibleCamera.width / 2, anchorY = visibleCamera.y + visibleCamera.height / 2) {
    const nextWidth = Math.min(width * 4, Math.max(width / 30, visibleCamera.width * factor));
    const nextHeight = Math.min(height * 4, Math.max(height / 30, visibleCamera.height * factor));
    const ratioX = (anchorX - visibleCamera.x) / visibleCamera.width;
    const ratioY = (anchorY - visibleCamera.y) / visibleCamera.height;
    setCamera({
      x: anchorX - ratioX * nextWidth,
      y: anchorY - ratioY * nextHeight,
      width: nextWidth,
      height: nextHeight,
    });
  }

  function handleWheel(event: WheelEvent<SVGSVGElement>) {
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    const anchorX = visibleCamera.x + ((event.clientX - rect.left) / rect.width) * visibleCamera.width;
    const anchorY = visibleCamera.y + ((event.clientY - rect.top) / rect.height) * visibleCamera.height;
    zoom(event.deltaY < 0 ? 0.85 : 1.18, anchorX, anchorY);
  }

  function handlePointerDown(event: PointerEvent<SVGSVGElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerX: event.clientX, pointerY: event.clientY, camera: visibleCamera };
    setDragging(true);
  }

  function handlePointerMove(event: PointerEvent<SVGSVGElement>) {
    if (!dragRef.current || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const { pointerX, pointerY, camera: start } = dragRef.current;
    setCamera({
      ...start,
      x: start.x - ((event.clientX - pointerX) / rect.width) * start.width,
      y: start.y - ((event.clientY - pointerY) / rect.height) * start.height,
    });
  }

  function handlePointerUp() {
    dragRef.current = null;
    setDragging(false);
  }

  return (
    <section className={className ? `floor-plan-viewer ${className}` : "floor-plan-viewer"} aria-label="Floor plan comparison viewer">
      <style>{`
        .floor-plan-viewer { color:#172033; font:14px/1.4 system-ui,sans-serif; border:1px solid #cbd5e1; border-radius:12px; overflow:hidden; background:#fff; }
        .fpv-toolbar { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:10px 12px; border-bottom:1px solid #e2e8f0; flex-wrap:wrap; }
        .fpv-versions,.fpv-controls,.fpv-legend { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
        .fpv-version { padding:4px 8px; border-radius:999px; font-weight:650; }
        .fpv-version-a { background:#e2e8f0; color:#475569; }
        .fpv-version-b { background:#dbeafe; color:#1d4ed8; }
        .fpv-controls button { border:1px solid #cbd5e1; border-radius:6px; padding:4px 9px; color:#172033; background:#fff; cursor:pointer; }
        .fpv-controls button:focus-visible { outline:3px solid #93c5fd; outline-offset:2px; }
        .fpv-canvas { display:block; width:100%; height:min(62vh,560px); min-height:320px; touch-action:none; background-color:#f8fafc; background-image:linear-gradient(#e2e8f0 1px,transparent 1px),linear-gradient(90deg,#e2e8f0 1px,transparent 1px); background-size:24px 24px; }
        .fpv-label { font-family:system-ui,sans-serif; font-size:0.16px; fill:#334155; paint-order:stroke; stroke:white; stroke-width:0.04; stroke-linejoin:round; pointer-events:none; }
        .fpv-legend { padding:8px 12px; border-top:1px solid #e2e8f0; color:#475569; font-size:12px; }
        .fpv-legend-item { display:inline-flex; align-items:center; gap:5px; }
        .fpv-swatch { width:12px; height:12px; display:inline-block; border:2px solid currentColor; border-radius:3px; }
        .fpv-note { margin-left:auto; }
      `}</style>
      <div className="fpv-toolbar">
        <div
          className="fpv-versions"
          aria-label={isComparisonMode ? "Compared plan versions" : "Reviewed plan version"}
        >
          {isComparisonMode && (
            <>
              <span className="fpv-version fpv-version-a">Earlier plan</span>
              <span aria-hidden="true">→</span>
            </>
          )}
          <span className="fpv-version fpv-version-b">Current plan</span>
          {proposedOverlay.length > 0 && <span className="fpv-version fpv-version-proposal">Suggested position</span>}
        </div>
        <div className="fpv-controls" aria-label="Viewer controls">
          <button type="button" onClick={() => zoom(0.8)} aria-label="Zoom in">＋</button>
          <button type="button" onClick={() => zoom(1.25)} aria-label="Zoom out">−</button>
          <button type="button" onClick={() => setCamera(null)}>Reset view</button>
        </div>
      </div>
      <svg
        ref={svgRef}
        className="fpv-canvas"
        viewBox={`${visibleCamera.x} ${visibleCamera.y} ${visibleCamera.width} ${visibleCamera.height}`}
        role="img"
        aria-label={
          isComparisonMode
            ? "Earlier plan shown as an outline and current plan shown in color. Scroll to zoom and drag to move around."
            : "Current floor plan shown in color. Scroll to zoom and drag to move around."
        }
        onWheel={handleWheel}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        style={{ cursor: dragging ? "grabbing" : "grab" }}
      >
        <title>{isComparisonMode ? "Plan comparison" : "Floor plan review"}</title>
        <desc>
          {isComparisonMode
            ? "Earlier plan, current plan, safety issues, and any suggested position."
            : "Current plan, safety issues, and any suggested position."}
        </desc>
        {layoutA && (
          <g aria-label="Earlier plan">
            {layoutA.elements.map((element) => (
              <ElementShape key={`a:${element.id}`} element={element} project={project} version="A"
                selected={selectedIds.has(element.id)} issue={issueIds.has(element.id)} onSelect={() => selectElement(element)} />
            ))}
          </g>
        )}
        <g aria-label="Current plan">
          {layoutB.elements.map((element) => (
            <ElementShape key={`b:${element.id}`} element={element} project={project} version="B"
              selected={selectedIds.has(element.id)} issue={issueIds.has(element.id)} onSelect={() => selectElement(element)} />
          ))}
        </g>
        <g aria-label="Proposed overlay">
          {proposedOverlay.map((element) => (
            <ElementShape key={`proposal:${element.id}`} element={element} project={project} version="proposal"
              selected={false} issue={false} />
          ))}
        </g>
        <g aria-label="Safety issue locations" pointerEvents="none">
          {findings.filter((finding) => finding.status === "FAIL" && finding.pinch_point).map((finding) => {
            const [cx, cy] = project(finding.pinch_point as Point2D);
            return <g key={finding.finding_key}><circle cx={cx} cy={cy} r={0.18} fill="#c88b84" fillOpacity={0.25} stroke="#a34f4b" strokeWidth={0.06} vectorEffect="non-scaling-stroke" /><circle cx={cx} cy={cy} r={0.045} fill="#a34f4b" /></g>;
          })}
        </g>
      </svg>
      <div className="fpv-legend" aria-label="Map legend">
        {isComparisonMode && (
          <span className="fpv-legend-item"><i className="fpv-swatch" style={{ color: "#9da89e", borderStyle: "dashed" }} /> Earlier plan</span>
        )}
        <span className="fpv-legend-item"><i className="fpv-swatch" style={{ color: "#91aa9c" }} /> Current plan</span>
        <span className="fpv-legend-item"><i className="fpv-swatch" style={{ color: "#b18c70", borderStyle: "dashed" }} /> Suggested position</span>
        <span className="fpv-legend-item"><i className="fpv-swatch" style={{ color: "#b5756c" }} /> Safety issue</span>
        <span className="fpv-note">
          {isComparisonMode
            ? "Drag to move · scroll to zoom · select a change to highlight it"
            : "Drag to move · scroll to zoom"}
        </span>
      </div>
    </section>
  );
}

export default FloorPlanViewer;
