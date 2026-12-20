"use server";

import { refresh } from "next/cache";
import { notion, numberOrNull, richText } from "@/lib/notion";
import { normalizeTime } from "@/lib/runs";

export async function updateRun(pageId: string, planKm: number | null, formData: FormData) {
  const time = normalizeTime(String(formData.get("time") ?? ""));
  // Er tiden skrevet ind, er passet løbet, også selvom status ikke er ændret.
  const status = time && formData.get("status") === "Planlagt" ? "Gennemført" : String(formData.get("status"));
  // Faktiske km gemmes kun for gennemførte pas. Står feltet tomt, bruges de planlagte km.
  const km = status === "Gennemført" ? String(formData.get("km") ?? "").trim() || String(planKm ?? "") : "";

  await notion.pages.update({
    page_id: pageId,
    properties: {
      Dato: { date: { start: String(formData.get("date")) } },
      Status: { select: { name: status } },
      "Faktisk km": numberOrNull(km),
      Tid: richText(time),
      "Snit-puls": numberOrNull(formData.get("avgHr")),
      "Maks-puls": numberOrNull(formData.get("maxHr")),
      Knæsmerte: numberOrNull(formData.get("knee")),
      Note: richText(formData.get("note")),
    },
  });
  refresh();
}
