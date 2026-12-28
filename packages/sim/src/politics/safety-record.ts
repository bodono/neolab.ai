import type { DecisionMemory, GameState, IncidentState } from "../model/state.ts";

/**
 * What the government remembers. Trust used to climb back to the same level a
 * point a week whatever the lab had done, so the most reckless lab in the world
 * was trusted like any other within a few months. Each thing here lowers the
 * level trust climbs back to, and fades to nothing over three years.
 */
export const RECORD_FADES_WEEKS = 156;
/** However thick the folder, somebody still answers the telephone. */
export const RECORD_LARGEST = 30;

const INCIDENT_WEIGHT: Readonly<Record<IncidentState["category"], number>> = {
  minor: 0,
  serious: 2,
  major: 5,
  critical: 8,
  catastrophe: 12,
};

interface RecordKind {
  readonly id: string;
  readonly one: string;
  readonly many: string;
}

const KINDS = {
  incidents: { id: "incidents", one: "serious incident", many: "serious incidents" },
  refusals: { id: "refusals", one: "order refused", many: "orders refused" },
  escapes: { id: "escapes", one: "model that got out", many: "models that got out" },
  finds: {
    id: "finds",
    one: "thing you hadn't noticed",
    many: "things you hadn't noticed",
  },
} as const satisfies Record<string, RecordKind>;

/** By the tag an answer leaves behind. A refusal to a request for papers weighs nothing. */
const MEMORY_WEIGHTS: readonly {
  readonly tag: string;
  readonly kind: RecordKind;
  readonly weight: number;
}[] = [
  { tag: "government-response:refused", kind: KINDS.refusals, weight: 8 },
  { tag: "egress-on-record", kind: KINDS.escapes, weight: 8 },
  { tag: "autonomy-late:published", kind: KINDS.finds, weight: 4 },
];

export interface SafetyRecordItem {
  readonly id: string;
  readonly count: number;
  readonly label: string;
  /** Points off the level trust settles at, today. */
  readonly points: number;
}

export interface SafetyRecord {
  readonly items: readonly SafetyRecordItem[];
  /** Whole points, so that trust stays a whole number. */
  readonly total: number;
}

function playerMemory(state: Readonly<GameState>, memory: DecisionMemory): boolean {
  return memory.subjects.some(
    (subject) => subject.type === "lab" && subject.labId === state.run.playerLabId,
  );
}

export function safetyRecord(state: Readonly<GameState>): SafetyRecord {
  const totals = new Map<string, { kind: RecordKind; count: number; points: number }>();
  const add = (kind: RecordKind, weight: number, at: number): void => {
    const left = 1 - (state.run.tick - at) / RECORD_FADES_WEEKS;
    if (weight <= 0 || left <= 0) return;
    const entry = totals.get(kind.id) ?? { kind, count: 0, points: 0 };
    entry.count += 1;
    entry.points += weight * Math.min(1, left);
    totals.set(kind.id, entry);
  };
  for (const incident of state.incidents) {
    if (state.models[incident.modelId]?.ownerLabId !== state.run.playerLabId) continue;
    add(KINDS.incidents, INCIDENT_WEIGHT[incident.category], incident.occurredAt);
  }
  for (const memory of state.decisionMemories) {
    const rule = MEMORY_WEIGHTS.find(({ tag }) => memory.tags.includes(tag));
    if (rule === undefined || !playerMemory(state, memory)) continue;
    add(rule.kind, rule.weight, memory.createdAt);
  }
  const items = [...totals.values()]
    .map(({ kind, count, points }) => ({
      id: kind.id,
      count,
      label: `${String(count)} ${count === 1 ? kind.one : kind.many}`,
      points,
    }))
    .sort((left, right) => right.points - left.points);
  return {
    items,
    total: Math.min(
      RECORD_LARGEST,
      Math.round(items.reduce((sum, item) => sum + item.points, 0)),
    ),
  };
}
