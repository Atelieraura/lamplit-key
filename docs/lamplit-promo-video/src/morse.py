"""Morse codec + keying schedule.

A schedule is a list of key-down intervals (t_on, t_off) in seconds plus per-letter decode times, so the
audio synth (beeps), the renderer (lamp, tape, decoded letters) and the cue sheet all read the SAME numbers.
"""
from dataclasses import dataclass, field

MORSE = {
    "A": ".-", "B": "-...", "C": "-.-.", "D": "-..", "E": ".", "F": "..-.", "G": "--.", "H": "....", "I": "..",
    "J": ".---", "K": "-.-", "L": ".-..", "M": "--", "N": "-.", "O": "---", "P": ".--.", "Q": "--.-", "R": ".-.",
    "S": "...", "T": "-", "U": "..-", "V": "...-", "W": ".--", "X": "-..-", "Y": "-.--", "Z": "--..",
    "0": "-----", "1": ".----", "2": "..---", "3": "...--", "4": "....-", "5": ".....", "6": "-....",
    "7": "--...", "8": "---..", "9": "----.",
}


@dataclass
class Pulse:
    t_on: float
    t_off: float
    sym: str          # '.' or '-'
    letter: int       # index into Keying.letters


@dataclass
class Letter:
    ch: str
    code: str
    t_start: float
    t_end: float      # moment the last element of the letter ends = the moment it is "decoded"
    dit: float
    word: int
    pos: int          # index among letters only (spaces skipped)


@dataclass
class Keying:
    text: str
    t0: float
    pulses: list = field(default_factory=list)
    letters: list = field(default_factory=list)
    t_end: float = 0.0

    def key_down(self, t):
        return any(p.t_on <= t < p.t_off for p in self.pulses)

    def coverage(self, a, b):
        """fraction of [a, b) during which the key is down (what a camera shutter would integrate)."""
        if b <= a:
            return 0.0
        s = 0.0
        for p in self.pulses:
            lo, hi = max(a, p.t_on), min(b, p.t_off)
            if hi > lo:
                s += hi - lo
        return min(1.0, s / (b - a))


def key_text(text, t0, dit_for, letter_gap=2, word_gap=4):
    """Key `text` starting at t0. dit_for(i) gives the dit length for the i-th letter (so the transmission can
    start slow enough to be heard as Morse and ramp up to a burst). Gaps are in dits of the letter just sent:
    intra-character 1, between letters `letter_gap` (standard 3), between words `word_gap` (standard 7)."""
    k = Keying(text, t0)
    t, pos, word = t0, 0, 0
    words = text.split(" ")
    for wi, w in enumerate(words):
        for ci, ch in enumerate(w):
            code, d = MORSE[ch], dit_for(pos)
            ts = t
            for si, s in enumerate(code):
                dur = d if s == "." else 3 * d
                k.pulses.append(Pulse(t, t + dur, s, len(k.letters)))
                t += dur
                if si < len(code) - 1:
                    t += d
            k.letters.append(Letter(ch, code, ts, t, d, wi, pos))
            pos += 1
            last_letter = ci == len(w) - 1
            if not (wi == len(words) - 1 and last_letter):
                t += (word_gap if last_letter else letter_gap) * d
    k.t_end = t
    return k


if __name__ == "__main__":
    from cues import WREN, OP
    for k in (WREN, OP):
        print(k.text, round(k.t0, 3), "->", round(k.t_end, 3), "letters", len(k.letters), "pulses", len(k.pulses))
