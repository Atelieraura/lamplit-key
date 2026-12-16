/** International Morse (ITU-R M.1677-1) plus the prosigns the story needs. Symbols are "." and "-". */
export class MorseCodec {
  static readonly TABLE: Readonly<Record<string, string>> = {
    A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.", H: "....", I: "..",
    J: ".---", K: "-.-", L: ".-..", M: "--", N: "-.", O: "---", P: ".--.", Q: "--.-", R: ".-.",
    S: "...", T: "-", U: "..-", V: "...-", W: ".--", X: "-..-", Y: "-.--", Z: "--..",
    "0": "-----", "1": ".----", "2": "..---", "3": "...--", "4": "....-", "5": ".....",
    "6": "-....", "7": "--...", "8": "---..", "9": "----.",
    ".": ".-.-.-", ",": "--..--", "?": "..--..", "/": "-..-.", "=": "-...-", "+": ".-.-.", "-": "-....-",
  };

  /** Prosigns are sent as one unbroken character. Written between angle brackets in text. */
  static readonly PROSIGNS: Readonly<Record<string, string>> = {
    AR: ".-.-.", SK: "...-.-", BT: "-...-", AS: ".-...", KN: "-.--.", SOS: "...---...",
  };

  private static readonly REVERSE: ReadonlyMap<string, string> = new Map(
    Object.entries(MorseCodec.TABLE).map(([ch, code]) => [code, ch]),
  );

  static has(ch: string): boolean {
    return ch.toUpperCase() in MorseCodec.TABLE;
  }

  static encodeChar(ch: string): string | undefined {
    return MorseCodec.TABLE[ch.toUpperCase()];
  }

  /** Encodes text into words of characters of symbols. Unknown characters are skipped. */
  static encode(text: string): string[][] {
    const words: string[][] = [];
    for (const raw of text.trim().split(/\s+/)) {
      if (!raw) continue;
      const chars: string[] = [];
      for (let i = 0; i < raw.length; i += 1) {
        if (raw[i] === "<") {
          const end = raw.indexOf(">", i);
          const name = end > i ? raw.slice(i + 1, end).toUpperCase() : "";
          const code = MorseCodec.PROSIGNS[name];
          if (code) {
            chars.push(code);
            i = end;
            continue;
          }
        }
        const code = MorseCodec.encodeChar(raw[i] as string);
        if (code) chars.push(code);
      }
      if (chars.length) words.push(chars);
    }
    return words;
  }

  /** Decodes one character of symbols. Returns "?" for anything unknown. */
  static decodeChar(code: string): string {
    return MorseCodec.REVERSE.get(code) ?? "?";
  }

  /** Decodes a pattern string such as ".- -... / -.-." (space between characters, slash between words). */
  static decode(pattern: string): string {
    return pattern
      .trim()
      .split(/\s*\/\s*/)
      .map((w) => w.split(/\s+/).filter(Boolean).map((c) => MorseCodec.decodeChar(c)).join(""))
      .join(" ");
  }
}
