import type { ESLint } from "eslint";

declare const plugin: ESLint.Plugin;
export default plugin;
export function isDayFirstPattern(pattern: string): boolean;
export function printsAClock(pattern: string): boolean;
