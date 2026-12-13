import { clsx, type ClassValue } from "clsx";

/** Join class names. Lives outside any "use client" module so server components can call it too. */
export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}
