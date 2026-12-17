/**
 * The ten levels. The player is sealed in a flooding signal station and the only voice left is Wren, the station
 * intelligence, speaking over the old telegraph line. Every clue is in the sound. Text on screen only frames the
 * question, it never gives the answer away.
 */
export type Puzzle =
  | { kind: "yesno"; q: string; yes: boolean }
  | { kind: "pick"; q: string; options: string[]; answer: string }
  | { kind: "type"; q: string; answer: string; charset: "letters" | "digits" | "mixed" }
  | { kind: "order"; q: string; options: string[]; answer: string[] }
  | { kind: "send"; q: string; text: string };

export interface Step {
  /** What Wren sends down the line. */
  transmission: string;
  puzzle: Puzzle;
}

export interface LevelSpec {
  id: string;
  n: number;
  title: string;
  place: string;
  brief: string;
  charWpm: number;
  effWpm: number;
  noise: number;
  steps: Step[];
  win: string;
}

const yn = (q: string, yes: boolean): Step => ({ transmission: yes ? "T" : "E", puzzle: { kind: "yesno", q, yes } });

export const LEVELS: readonly LevelSpec[] = [
  {
    id: "l01", n: 1, title: "The Cellar", place: "Cellar", charWpm: 12, effWpm: 6, noise: 0,
    brief: "The lights are dead and the door will not move. A telegraph on the wall clicks. Wren is on the line. A long sound means yes. A short sound means no.",
    steps: [
      yn("Wren asks: is the water rising?", true),
      yn("Wren asks: is the door unlocked?", false),
      yn("Wren asks: are you alone down here?", false),
      yn("Wren asks: can you hear me clearly?", true),
    ],
    win: "The first latch gives. Wren sounds relieved. There is a stair going up.",
  },
  {
    id: "l02", n: 2, title: "Keypad Landing", place: "Landing", charWpm: 12, effWpm: 6, noise: 0,
    brief: "A brass keypad guards the landing. Wren will send three letters. Type them in.",
    steps: [{ transmission: "MUK", puzzle: { kind: "type", q: "Type the three letters Wren sent.", answer: "MUK", charset: "letters" } }],
    win: "The keypad clunks. Cold air rushes in from above.",
  },
  {
    id: "l03", n: 3, title: "Rope Locker", place: "Locker", charWpm: 13, effWpm: 7, noise: 0,
    brief: "A locker full of gear. Wren needs one thing from it. Listen for the word.",
    steps: [{ transmission: "ROPE", puzzle: { kind: "pick", q: "Which item does Wren want?", options: ["LAMP", "ROPE", "PIPE", "BELL"], answer: "ROPE" } }],
    win: "You tie off the rope. The next ledge is reachable.",
  },
  {
    id: "l04", n: 4, title: "Pump Room", place: "Pump Room", charWpm: 14, effWpm: 8, noise: 0,
    brief: "A dead pump and a numbered panel. The code is made of digits only.",
    steps: [{ transmission: "4719", puzzle: { kind: "type", q: "Enter the four digit code.", answer: "4719", charset: "digits" } }],
    win: "The pump coughs, then roars. The water drops a hand span.",
  },
  {
    id: "l05", n: 5, title: "Colour Switches", place: "Switch Hall", charWpm: 14, effWpm: 9, noise: 0.05,
    brief: "Three switches must be thrown in the order Wren sends. Wrong order trips the breaker.",
    steps: [{ transmission: "BLUE RED GOLD", puzzle: { kind: "order", q: "Tap the colours in the order sent.", options: ["RED", "GOLD", "BLUE", "GREEN"], answer: ["BLUE", "RED", "GOLD"] } }],
    win: "Three clicks and the corridor lights flicker on.",
  },
  {
    id: "l06", n: 6, title: "Relay Hall", place: "Relay Hall", charWpm: 15, effWpm: 10, noise: 0.08,
    brief: "Wren cannot hear you. The relay needs a reply keyed by hand. Listen for what to send, then send it on the key.",
    steps: [{ transmission: "SEND OK", puzzle: { kind: "send", q: "Key back the two letters Wren asked for.", text: "OK" } }],
    win: "The relay answers with a solid clack. Wren can hear you now.",
  },
  {
    id: "l07", n: 7, title: "Boiler Stairs", place: "Boiler Stairs", charWpm: 15, effWpm: 11, noise: 0.12,
    brief: "Three actions, in the right order, or the boiler vents steam on the stairs.",
    steps: [{
      transmission: "CLOSE VALVE THEN TURN WHEEL THEN OPEN HATCH",
      puzzle: { kind: "order", q: "Tap the actions in the order Wren sent.", options: ["TURN WHEEL", "CUT ROPE", "OPEN HATCH", "CLOSE VALVE", "LIGHT LAMP"], answer: ["CLOSE VALVE", "TURN WHEEL", "OPEN HATCH"] },
    }],
    win: "Steam hisses out harmlessly. The hatch swings open.",
  },
  {
    id: "l08", n: 8, title: "Storm Gallery", place: "Gallery", charWpm: 16, effWpm: 12, noise: 0.4,
    brief: "Wind and static. The signal is thin. Wren sends a code with a letter and digits mixed.",
    steps: [{ transmission: "THE CODE IS B7K2", puzzle: { kind: "type", q: "Type the code from the end of the message.", answer: "B7K2", charset: "mixed" } }],
    win: "Lightning shows the way across the gallery. You run.",
  },
  {
    id: "l09", n: 9, title: "Lamp Room", place: "Lamp Room", charWpm: 17, effWpm: 13, noise: 0.35,
    brief: "The great lamp is dark. Wren wants a word keyed back before the circuit will feed it.",
    steps: [{ transmission: "SEND LIGHT", puzzle: { kind: "send", q: "Key back the word Wren asked for.", text: "LIGHT" } }],
    win: "The lamp catches. A beam sweeps the water below. Almost there.",
  },
  {
    id: "l10", n: 10, title: "The Harbor Gate", place: "Harbor Gate", charWpm: 18, effWpm: 14, noise: 0.45,
    brief: "The last door. Three messages, fast and noisy. Wren has been with you the whole way.",
    steps: [
      { transmission: "THE EXIT IS THE HARBOR", puzzle: { kind: "pick", q: "Where is the exit?", options: ["CELLAR", "TOWER", "HARBOR", "LADDER"], answer: "HARBOR" } },
      { transmission: "GATE CODE 8261", puzzle: { kind: "type", q: "Enter the gate code.", answer: "8261", charset: "digits" } },
      { transmission: "SEND V", puzzle: { kind: "send", q: "One last signal. Key the letter Wren asked for.", text: "V" } },
    ],
    win: "The gate opens onto grey dawn. Wren's last message is one long, steady tone. You are out.",
  },
];
