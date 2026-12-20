"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { del, list } from "@vercel/blob";
import { AUTH_COOKIE, isValidSession } from "@/lib/auth";

// proxy.ts kræver login, men sletning tjekkes også her, da den ikke kan fortrydes.
async function requireLogin() {
  if (!isValidSession((await cookies()).get(AUTH_COOKIE)?.value)) throw new Error("Ikke logget ind");
}

export async function deleteAudio(pathname: string) {
  await requireLogin();
  if (!/^lyd\/[^/]+$/.test(pathname)) throw new Error("Kun filer i lyd/ kan slettes");
  await del(pathname);
  refresh();
}

// Sletter alle lydfiler, fx for at komme under lagerets grænse og starte forfra.
export async function deleteAllAudio() {
  await requireLogin();
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: "lyd/", cursor });
    if (page.blobs.length) await del(page.blobs.map((b) => b.pathname));
    cursor = page.cursor;
  } while (cursor);
  refresh();
}
