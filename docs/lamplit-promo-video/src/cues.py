"""THE CUE SHEET. Single source of truth for time. Audio (score.py) and picture (scenes.py) both import this,
so every flash, hit, pulse and letter lands on the same sample/frame.

13.000 s, 30 fps = 390 frames. Tempo 75 BPM -> beat 0.8 s, bar 3.2 s. 0.1 s = 3 frames (32nd grid),
0.13333 s = 4 frames (sextuplet grid, used for the level ladder).

    0.0 -  0.8   COLD     rain, incoming call alert
    0.8 -  4.0   WREN     female agent keys GHOST PROTOCOL            (burst-speed Morse)
    4.0 -  6.4   OPERATIVE male agent keys SHADOW ACTIVE
    6.4 -  7.2   REVEAL   the lamp catches, LAMPLIT KEY
    7.2 -  9.6   LADDER   ten levels, one row per sextuplet
    9.6 - 11.2   KEY      Wren: SEND V -> the player keys V -> the gate opens
   11.2 - 13.0   LOCKUP   wordmark, tagline, URL
"""
from morse import key_text

FPS, W, H = 30, 720, 1280
DUR = 13.0
NF = int(round(DUR * FPS))
BPM = 75
BEAT = 60.0 / BPM          # 0.8
BAR = 4 * BEAT             # 3.2
SIX = BEAT / 6             # 0.13333 = 4 frames

SCENES = dict(cold=(0.0, 0.8), wren=(0.8, 4.0), op=(4.0, 6.4), reveal=(6.4, 7.2), ladder=(7.2, 9.6),
              key=(9.6, 11.2), lock=(11.2, 13.0))

# ---------------------------------------------------------------- Morse (burst transmission)
# First letters are slow enough for the ear to catch that it IS Morse, then the key ramps to burst speed.
# Change these to slow the whole thing down (the promo is only 13 s, so full-speed 12 WPM would take 9 s).
WREN_DITS = {0: 0.034, 1: 0.026, 2: 0.020}
OP_DITS = {0: 0.030, 1: 0.022}
BURST_DIT = 0.0155          # ~ 77 WPM character speed


def _dits(table):
    return lambda i: table.get(i, BURST_DIT)


WREN = key_text("GHOST PROTOCOL", 1.15, _dits(WREN_DITS))
OP = key_text("SHADOW ACTIVE", 4.35, _dits(OP_DITS))
WREN_LOCK = WREN.t_end + 0.06       # message complete: hit + lock
OP_LOCK = OP.t_end + 0.06

# ---------------------------------------------------------------- weather
# (time, tint, strength). Flash + thunder crack share this exact time.
STRIKES = [(0.8, "cool", 1.00), (4.0, "red", 0.38), (6.4, "amber", 1.00), (SCENES["ladder"][0] + 0.4 + 7 * SIX, "cool", 0.95)]
STORM_T = STRIKES[3][0]      # row 8 of the ladder: Storm Gallery

# ---------------------------------------------------------------- hits (time, weight)
HITS = [(0.8, 1.0), (WREN_LOCK, 0.7), (4.0, 0.8), (OP_LOCK, 0.7), (6.4, 1.0), (7.2, 0.85), (7.6, 0.45),
        (STORM_T, 0.9), (7.6 + 9 * SIX, 0.8), (9.6, 0.85), (11.2, 1.0), (6.8, 0.6)]

# ---------------------------------------------------------------- incoming-call pings (cold open)
PINGS = [0.2, 0.5]

# ---------------------------------------------------------------- ladder
LADDER_T0 = 7.6
ROW_T = [LADDER_T0 + i * SIX for i in range(10)]
LEVELS = [  # (n, title, effective WPM, noise) straight from lamplit-key/src/content/levels.ts
    (1, "THE CELLAR", 6, 0.0), (2, "KEYPAD LANDING", 6, 0.0), (3, "ROPE LOCKER", 7, 0.0), (4, "PUMP ROOM", 8, 0.0),
    (5, "COLOUR SWITCHES", 9, 0.05), (6, "RELAY HALL", 10, 0.08), (7, "BOILER STAIRS", 11, 0.12),
    (8, "STORM GALLERY", 12, 0.40), (9, "LAMP ROOM", 13, 0.35), (10, "THE HARBOR GATE", 14, 0.45),
]

# ---------------------------------------------------------------- KEY scene (level 10: SEND V)
SENDV_T = 9.7                                   # Wren's tape starts printing
KEY_DIT = 0.10
KEY_T0 = 10.05
V_PULSES = []                                   # (on, off, sym) the player keys ...-
_t = KEY_T0
for _s in "...-":
    _d = KEY_DIT if _s == "." else 3 * KEY_DIT
    V_PULSES.append((_t, _t + _d, _s))
    _t += _d + KEY_DIT
V_END = V_PULSES[-1][1]
GATE_T = V_END                                  # lamp catches, gate opens

# ---------------------------------------------------------------- lockup
BRAND_LETTERS_T0 = 6.4                           # LAMPLIT letters slam at 0.1 s each from the ignition
LOCK_MORSE_T0 = 11.6                             # L A M P L I T glyphs light, one per 0.1 s

# ---------------------------------------------------------------- music grid (shared with score.py)
CHORDS = [(0.0, "Dm"), (3.2, "Dm_Eb"), (6.4, "Bb"), (9.6, "Gm_A"), (11.2, "D")]
KICK_8TH = (6.4, 9.6)       # four-on-the-floor drive under reveal + ladder


# ---------------------------------------------------------------- rhythm (shared by score.py and the camera pulses)
HEARTS = [round(BEAT * k, 4) for k in range(1, 8)]                 # lub-dub, one per beat 0.8 .. 5.6
CLOCK = [round(4.0 + 0.2 * i, 4) for i in range(0, 10)]            # tension ticks under the operative
ROLL = [5.8 + 0.1 * i for i in range(0, 3)] + [6.1 + 0.05 * i for i in range(0, 6)]   # snare build into the reveal
KICKS = [round(6.4 + 0.4 * i, 4) for i in range(8)] + [9.6, 10.4]
SNARES = [7.2, 8.8, 8.4, 8.6, 7.0, 7.1]                              # backbeat + march ghost notes
LADDER_NOTES = [293.66, 349.23, 392.00, 440.00, 523.25, 587.33, 622.25, 698.46, 783.99, 880.00]  # D4 F4 G4 A4 C5 D5 Eb5 F5 G5 A5


def frame_t(f):
    return f / FPS


if __name__ == "__main__":
    print("WREN", WREN.t0, round(WREN.t_end, 3), "lock", round(WREN_LOCK, 3))
    print("OP  ", OP.t0, round(OP.t_end, 3), "lock", round(OP_LOCK, 3))
    print("storm", round(STORM_T, 4), "rows", [round(x, 3) for x in ROW_T])
    print("V", V_PULSES, V_END)
