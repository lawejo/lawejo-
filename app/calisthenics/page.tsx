import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import {
  PROGRAM_START,
  SESSIONS,
  getExercises,
  getRecentLog,
  nextSession,
  usesRings,
  type Exercise,
  type LogEntry,
} from "@/lib/calisthenics";
import { dayLabel, todayIso } from "@/lib/date";
import { ActionForm } from "@/components/ActionForm";
import { logExercise } from "./actions";

export default function CalisthenicsPage({ searchParams }: PageProps<"/calisthenics">) {
  return (
    <>
      <h1>Calisthenics</h1>
      {!PROGRAM_START && (
        <p className="muted">Programmet er ikke startet. Start med testen i uge 0.</p>
      )}
      <Suspense fallback={<p className="muted">Henter pas…</p>}>
        <Session searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Session({ searchParams }: Pick<PageProps<"/calisthenics">, "searchParams">) {
  await connection();
  const today = todayIso();
  const { pas } = await searchParams;
  const log = await getRecentLog();
  const session = SESSIONS.find((s) => s.key === pas) ?? nextSession(log, today);
  const exercises = await getExercises(session.name);

  return (
    <>
      <nav className="tabs">
        {SESSIONS.map((s) => (
          <Link key={s.key} href={`?pas=${s.key}`} aria-current={s.key === session.key ? "page" : undefined}>
            {s.name}
          </Link>
        ))}
      </nav>
      {exercises.map((exercise) => (
        <ExerciseItem
          key={exercise.id}
          exercise={exercise}
          session={session.name}
          today={today}
          entries={log.filter((entry) => entry.exerciseIds.includes(exercise.id))}
        />
      ))}
    </>
  );
}

type ExerciseItemProps = { exercise: Exercise; session: string; today: string; entries: LogEntry[] };

function ExerciseItem({ exercise, session, today, entries }: ExerciseItemProps) {
  const logged = entries.filter((entry) => entry.date === today);
  // Seneste gang før i dag – det er den, progressionsreglen (3×8 rent) skal sammenlignes med.
  const last = entries.find((entry) => entry.date < today);
  // Opvarmning og mobilitet har ingen reps – de skal bare krydses af.
  const checkOnly = exercise.type === "Opvarmning" || exercise.type === "Mobilitet";
  const rings = usesRings(exercise);
  // Seneste ringhøjde pr. område, fx "A 8.5 · B 11".
  const heights = new Map<string, number>();
  for (const entry of entries) {
    if (entry.area && entry.ringHeight != null && !heights.has(entry.area)) heights.set(entry.area, entry.ringHeight);
  }

  return (
    <details className={`card exercise ${logged.length ? "today" : ""}`}>
      <summary>
        <strong>{exercise.name}</strong>
        <span className="badge">{exercise.type}</span>
        <span className="muted">
          {exercise.variation}
          {exercise.dose && ` · ${exercise.dose}`}
        </span>
        {/* Dagens sæt, når øvelsen er logget i dag, så man kan se, hvad der mangler i passet. */}
        <span className="muted">
          {logged.length > 0
            ? `✓ ${logged.map((entry) => entry.sets).join(", ")}`
            : last && (
                <>
                  Sidst{" "}
                  {!checkOnly && (
                    <>
                      {last.sets}
                      <br />
                    </>
                  )}
                  {dayLabel(last.date, today)}
                </>
              )}
        </span>
      </summary>

      {heights.size > 0 && (
        <p className="muted">
          Ringhøjde sidst: {[...heights].map(([area, height]) => `${area} ${height}`).join(" · ")}
        </p>
      )}
      {exercise.pr != null && <p className="muted">PR: {exercise.pr}</p>}
      {exercise.superset && <p className="muted">Superset: {exercise.superset}</p>}
      {exercise.nextStep && <p className="muted">Næste trin: {exercise.nextStep}</p>}
      {logged.map((entry, i) => (
        <p key={i}>✓ I dag: {entry.sets}</p>
      ))}

      {checkOnly ? (
        <ActionForm action={logExercise.bind(null, exercise.id, session)} label="Udført">
          <input type="hidden" name="sets" value="Udført" />
        </ActionForm>
      ) : (
        <ActionForm action={logExercise.bind(null, exercise.id, session)} label="Log">
          <label>
            Sæt × reps / s
            <input name="sets" placeholder={last?.sets ?? "8/8/7"} required />
          </label>
          <label>
            RIR
            <input name="rir" inputMode="numeric" />
          </label>
          {rings && (
            <>
              <label>
                Område
                <input name="area" placeholder="A" defaultValue={heights.keys().next().value} />
              </label>
              <label>
                Ringhøjde
                <input name="ringHeight" inputMode="decimal" />
              </label>
            </>
          )}
          <label className="full">
            Variation
            <input name="variation" defaultValue={exercise.variation} />
          </label>
          <label className="full">
            Note
            <input name="note" />
          </label>
        </ActionForm>
      )}
    </details>
  );
}
