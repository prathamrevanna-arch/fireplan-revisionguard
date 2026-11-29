import type { LayoutDocument, LayoutElement, Point2D, ProposalAction } from "@shared/schema";

function rotatePointAround(pt: Point2D, cx: number, cy: number, angleDeg: number): Point2D {
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = pt[0] - cx;
  const dy = pt[1] - cy;
  return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
}

function getCentroid(el: LayoutElement): Point2D {
  if (el.geometry.kind === "point") {
    return el.geometry.coordinates;
  }
  const pts =
    el.geometry.kind === "linestring"
      ? el.geometry.coordinates
      : el.geometry.coordinates[0] ?? [];
  if (pts.length === 0) return [0, 0];
  let sx = 0;
  let sy = 0;
  for (const [x, y] of pts) {
    sx += x;
    sy += y;
  }
  return [sx / pts.length, sy / pts.length];
}

/**
 * Computes an unverified client-side preview overlay element from a ProposalAction
 * without mutating the source LayoutDocument.
 */
export function buildProposedOverlay(
  layout: LayoutDocument | null,
  proposal: ProposalAction | null,
  verifiedWorkingCopy?: LayoutDocument | null
): LayoutElement[] {
  if (!layout || !proposal) return [];

  // A manual-redesign flag has no proposed geometry, even though the backend
  // retains the unchanged target element in its working-copy snapshot.
  if (proposal.action === "flag_for_manual_redesign") return [];

  // Prefer the authoritative backend working copy geometry when verified
  if (verifiedWorkingCopy) {
    const verifiedEl = verifiedWorkingCopy.elements.find(
      (el) => el.id === proposal.element_id
    );
    return verifiedEl ? [verifiedEl] : [];
  }

  const target = layout.elements.find((el) => el.id === proposal.element_id);
  if (!target) return [];

  if (proposal.action === "remove_element") {
    return [];
  }

  if (proposal.action === "move_element") {
    const dx = proposal.dx ?? 0;
    const dy = proposal.dy ?? 0;
    if (Math.hypot(dx, dy) < 1e-4) {
      return [];
    }
    const clone = structuredClone(target);
    if (clone.geometry.kind === "point") {
      clone.geometry.coordinates = [
        clone.geometry.coordinates[0] + dx,
        clone.geometry.coordinates[1] + dy,
      ];
    } else if (clone.geometry.kind === "linestring") {
      clone.geometry.coordinates = clone.geometry.coordinates.map(([x, y]) => [
        x + dx,
        y + dy,
      ]);
    } else {
      clone.geometry.coordinates = clone.geometry.coordinates.map((ring) =>
        ring.map(([x, y]) => [x + dx, y + dy])
      );
    }
    return [clone];
  }

  if (proposal.action === "rotate_element") {
    const angle = proposal.angle_deg ?? 0;
    if (Math.abs(angle) < 1e-4) {
      return [];
    }
    const [cx, cy] = getCentroid(target);
    const clone = structuredClone(target);
    if (clone.geometry.kind === "linestring") {
      clone.geometry.coordinates = clone.geometry.coordinates.map((pt) =>
        rotatePointAround(pt, cx, cy, angle)
      );
    } else if (clone.geometry.kind === "polygon") {
      clone.geometry.coordinates = clone.geometry.coordinates.map((ring) =>
        ring.map((pt) => rotatePointAround(pt, cx, cy, angle))
      );
    }
    return [clone];
  }

  return [structuredClone(target)];
}

