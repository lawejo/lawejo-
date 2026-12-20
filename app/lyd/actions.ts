"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { AUTH_COOKIE, isValidSession } from "@/lib/auth";
import { deleteFile, listFiles } from "./r2";

// proxy.ts kræver login, men sletning tjekkes også her, da den ikke kan fortrydes.
async function requireLogin() {
  if (!isValidSession((await cookies()).get(AUTH_COOKIE)?.value)) throw new Error("Ikke logget ind");
}

export async function deleteAudio(pathname: string) {
  await requireLogin();
  if (!/^lyd\/[^/]+$/.test(pathname)) throw new Error("Kun filer i lyd/ kan slettes");
  await deleteFile(pathname);
  refresh();
}

// Sletter alle lydfiler, fx for at komme under lagerets grænse og starte forfra.
export async function deleteAllAudio() {
  await requireLogin();
  const files = await listFiles("lyd/");
  await Promise.all(files.map((f) => deleteFile(f.pathname)));
  refresh();
}
