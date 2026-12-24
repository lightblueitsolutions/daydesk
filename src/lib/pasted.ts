const pairs: Record<string, string> = { '"': '"', "'": "'", "“": "”", "‘": "’" };

/** Settings are pasted by hand, so spaces and quotes may come along. */
export function pasted(setting = ""): string {
  const text = setting.trim();
  return text.length > 1 && pairs[text[0]!] === text.at(-1) ? pasted(text.slice(1, -1)) : text;
}
