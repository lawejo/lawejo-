"use server";

import { refresh } from "next/cache";
import { del } from "@vercel/blob";

export async function deleteAudio(pathname: string) {
  if (!pathname.startsWith("lyd/")) throw new Error("Kun filer i lyd/ kan slettes");
  await del(pathname);
  refresh();
}
