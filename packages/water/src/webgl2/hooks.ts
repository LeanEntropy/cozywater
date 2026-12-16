export type WaterHook = "beforeColor" | "afterColor" | "foam";
export function inject(source: string, anchor: string, code: string) {
  const at = source.indexOf(anchor);
  if (at < 0 || at !== source.lastIndexOf(anchor))
    throw Error(`Missing or ambiguous shader hook: ${anchor}`);
  return source.slice(0, at) + code + source.slice(at + anchor.length);
}
export function extendShader(source: string, hook: WaterHook, code: string) {
  const marker = `// cozywater:${hook}`;
  return inject(source, marker, `${code}\n${marker}`);
}
