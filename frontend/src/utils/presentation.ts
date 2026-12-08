import type { LayoutElement, RuleFinding } from "@shared/schema";

const PREFIX_LABELS: Record<string, string> = {
  DOOR: "Door",
  CORR: "Corridor",
  ROOM: "Room",
  EXIT: "Exit",
  ROUTE: "Exit route",
  FURN: "Furniture",
  EQUIP: "Equipment",
  WALL: "Wall",
};

export function elementLabel(id: string | null | undefined, fallback = "Plan item"): string {
  const trimmed = id?.trim();
  if (!trimmed) return fallback;
  const match = trimmed.match(/^(DOOR|CORR|ROOM|EXIT|ROUTE|FURN|EQUIP|WALL)-0*(\d+)$/i);
  if (!match) return trimmed;
  const prefix = match[1].toUpperCase();
  return `${PREFIX_LABELS[prefix] ?? fallback} ${Number(match[2])}`;
}

export function layoutElementLabel(element: LayoutElement): string {
  const layer = element.source_ref?.layer;
  const name = element.properties?.name;
  const fallback = typeof name === "string" && name.trim()
    ? name.trim()
    : typeof layer === "string" && layer.trim()
      ? layer.trim()
      : elementTypeLabel(element.type);
  return elementLabel(element.id, fallback);
}

export function readableError(message: string): string {
  if (message.toLowerCase().includes("backend unreachable")) return "The app server could not be reached. Check that it is running, then try again.";
  if (/invalid[_ ]proposal/i.test(message) && /outside the declared layout bounds/i.test(message)) {
    return "This suggestion would put part of an item outside the floor plan. It was rejected before the safety check, so your saved plan is unchanged. Ask for another suggestion.";
  }
  if (message.includes("Agnes could not suggest a safe change")) {
    return "The AI could not find a safe change that fits inside the plan. Your saved plan is unchanged. Ask again or have a designer revise it.";
  }
  if (message.includes("AGNES_API_KEY is not configured")) {
    return "AI suggestions are not set up yet. Add your Agnes API key to the repository's .env file, then restart the app server. Keep the key out of GitHub.";
  }
  if (message.includes("No supported geometry was imported")) return "No plan shapes were imported. Choose a drawing layer and match it to the right plan item type, then try again.";
  if (message.includes("drawing units are unknown") || message.includes("unit_scale")) return "The drawing scale is missing or invalid. Enter a number greater than zero in metres per drawing unit.";
  return message
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, "this review")
    .replace(/\b(?:DOOR|CORR|ROOM|EXIT|ROUTE|FURN|EQUIP|WALL)-0*(\d+)\b/gi, (_match, number: string) => `plan item ${Number(number)}`)
    .replace(/\b(?:layout_version_id|project_id|finding_id|proposal_id|verification_id)\b/gi, "plan record")
    .replace(/\b(?:CORRIDOR_CLEARANCE|EXIT_OBSTRUCTION|EXIT_REACHABILITY)\b/g, "safety check")
    .replace(/_/g, " ");
}

export function elementTypeLabel(type: LayoutElement["type"] | undefined): string {
  if (!type) return "Plan item";
  const labels: Record<LayoutElement["type"], string> = {
    wall: "Wall",
    room: "Room",
    corridor: "Corridor",
    door: "Door",
    furniture: "Furniture",
    equipment: "Equipment",
    exit: "Exit",
    exit_route: "Exit route",
  };
  return labels[type];
}

export function findingTitle(finding: RuleFinding): string {
  const labels: Record<string, string> = {
    R01: "Units and plan bounds",
    R02: "Geometry validity",
    CORRIDOR_CLEARANCE: "Corridor is too narrow",
    EXIT_OBSTRUCTION: "Exit route is blocked",
    EXIT_REACHABILITY: "Room exit access",
  };
  return labels[finding.rule_id] ?? "Safety check";
}

export function findingCopy(finding: RuleFinding): string {
  const itemId = finding.rule_id === "EXIT_OBSTRUCTION"
    ? finding.finding_key.split(":").at(-1) ?? finding.affected_elements.at(-1)
    : finding.affected_elements[0];
  const item = elementLabel(itemId, "This area");
  if (finding.rule_id === "CORRIDOR_CLEARANCE" && finding.measured_value !== null) {
    return `${item}: the narrowest clear point is ${formatMeters(finding.measured_value)} m. It needs at least ${formatMeters(finding.required_value)} m.`;
  }
  if (finding.rule_id === "EXIT_OBSTRUCTION" && finding.measured_value !== null) {
    const distance = formatMeters(finding.measured_value);
    const required = formatMeters(finding.required_value);
    return finding.measured_value === 0
      ? `${item} is touching the route to an exit. Move it until there is clear space.`
      : `${item} is ${distance} m from the route to an exit. It needs to be more than ${required} m away.`;
  }
  if (finding.rule_id === "EXIT_REACHABILITY" && (finding.status === "PASS" || finding.status === "FAIL")) {
    return finding.status === "PASS"
      ? `${item} has a connected path to an exit.`
      : `${item} does not have a connected path to an exit.`;
  }
  if (finding.rule_id === "R01" || finding.rule_id === "R02") {
    return finding.explanation.replace(
      /\b(?:DOOR|CORR|ROOM|EXIT|ROUTE|FURN|EQUIP|WALL)-\d+\b/gi,
      (id) => elementLabel(id),
    );
  }
  return finding.explanation
    .replace(/\b(?:DOOR|CORR|ROOM|EXIT|ROUTE|FURN|EQUIP|WALL)-\d+\b/gi, (id) => elementLabel(id))
    .replace(/\b(?:CORRIDOR_CLEARANCE|EXIT_OBSTRUCTION|EXIT_REACHABILITY|UNITS_VALIDATION|GEOMETRY_VALIDATION)\b/g, "this check");
}

export function formatMeters(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return Number(value.toFixed(2)).toString();
}

export function findingKeyLabel(key: string): string {
  const [rule, ...parts] = key.split(":");
  const title = ({
    UNITS_VALIDATION: "Units and plan bounds",
    GEOMETRY_VALIDATION: "Geometry validity",
    CORRIDOR_CLEARANCE: "Corridor clearance",
    EXIT_OBSTRUCTION: "Exit route obstruction",
    EXIT_REACHABILITY: "Room exit access",
  } as Record<string, string>)[rule] ?? "Safety check";
  if (rule === "UNITS_VALIDATION" || rule === "GEOMETRY_VALIDATION") {
    return title;
  }
  const targets = parts.map((part) => elementLabel(part, "")).filter(Boolean);
  return targets.length ? `${title} · ${targets.join(", ")}` : title;
}

export function verificationCopy(status: string): string {
  const summaries: Record<string, string> = {
    RESOLVED: "The selected issue is cleared, and no new failures were found.",
    PARTIALLY_RESOLVED: "The plan improved, but the selected issue still needs work.",
    UNRESOLVED: "The selected issue is still present.",
    REGRESSION: "The suggested change introduced a new safety issue.",
    INVALID_PROPOSAL: "The suggested change could not be applied safely.",
    INDETERMINATE: "The checker could not reach a reliable result.",
  };
  return summaries[status] ?? "The plan check is complete.";
}
