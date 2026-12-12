import { isFullPage } from "@notionhq/client";
import { notion, queryAll, readDate, readNumber, readRelationIds, readSelect, readText } from "@/lib/notion";

// Notion: Workout → Library → Calisthenics
export const EXERCISES_DATA_SOURCE = "fb6c6c6e-749f-4f83-a733-3fcad60bec1b";
export const LOG_DATA_SOURCE = "cd48e940-16db-4ba1-be19-50e0f20794ab";

// Sæt datoen for uge 1, når programmet starter (efter testen i uge 0).
export const PROGRAM_START: string | null = "2026-11-30";

export const SESSIONS = [
  { key: "A", name: "A – Man" },
  { key: "B", name: "B – Ons" },
  { key: "C", name: "C – Fre" },
] as const;

export type SessionKey = (typeof SESSIONS)[number]["key"];

export type Exercise = {
  id: string;
  name: string;
  type: string;
  variation: string;
  dose: string;
  superset: string;
  nextStep: string;
  pr: number | null;
};

export type LogEntry = {
  exerciseIds: string[];
  sets: string;
  date: string;
  session: string;
  area: string;
  ringHeight: number | null;
};

export async function getExercises(session: string): Promise<Exercise[]> {
  const pages = await queryAll(EXERCISES_DATA_SOURCE, {
    filter: {
      and: [
        { property: "Pas", multi_select: { contains: session } },
        { property: "Status", select: { equals: "Aktiv" } },
      ],
    },
    sorts: [{ property: "#", direction: "ascending" }],
  });

  return pages.map(({ id, properties: p }) => ({
    id,
    name: readText(p["Øvelse"]),
    type: readSelect(p["Type"]),
    variation: readText(p["Nuværende variation"]),
    dose: readText(p["Dosis"]),
    superset: readText(p["Superset"]),
    nextStep: readText(p["Næste trin"]),
    pr: readNumber(p["PR"]),
  }));
}

// De seneste 100 log-rækker (ca. 3 uger) – nok til både "i dag" og "sidst" pr. øvelse.
export async function getRecentLog(): Promise<LogEntry[]> {
  const { results } = await notion.dataSources.query({
    data_source_id: LOG_DATA_SOURCE,
    sorts: [{ property: "Dato", direction: "descending" }],
    page_size: 100,
  });

  return results.filter(isFullPage).map(({ properties: p }) => ({
    exerciseIds: readRelationIds(p["Øvelse"]),
    sets: readText(p["Sæt × reps / s"]),
    date: readDate(p["Dato"]),
    session: readSelect(p["Pas"]),
    area: readSelect(p["Område"]),
    ringHeight: readNumber(p["Ringhøjde"]),
  }));
}

// Pasene følger ikke ugedagene: har du logget i dag, er det dagens pas,
// ellers er det passet efter det, du sidst lavede (A → B → C → A).
export function nextSession(log: LogEntry[], today: string) {
  const last = log.find((entry) => SESSIONS.some((s) => s.name === entry.session));
  const index = SESSIONS.findIndex((s) => s.name === last?.session);
  if (!last || index === -1) return SESSIONS[0];
  return last.date === today ? SESSIONS[index] : SESSIONS[(index + 1) % SESSIONS.length];
}

// Ringenes højde afhænger af, hvilken bar i centret de hænger på.
export function usesRings(exercise: Exercise) {
  return /ring/i.test(`${exercise.name} ${exercise.variation}`);
}
