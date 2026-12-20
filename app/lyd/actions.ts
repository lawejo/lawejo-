"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { del } from "@vercel/blob";
import { AUTH_COOKIE, isValidSession } from "@/lib/auth";

export async function deleteAudio(pathname: string) {
  // proxy.ts kræver login, men sletning tjekkes også her, da den ikke kan fortrydes.
  if (!isValidSession((await cookies()).get(AUTH_COOKIE)?.value)) throw new Error("Ikke logget ind");
  if (!/^lyd\/[^/]+$/.test(pathname)) throw new Error("Kun filer i lyd/ kan slettes");
  await del(pathname);
  refresh();
}
