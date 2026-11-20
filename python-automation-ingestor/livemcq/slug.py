"""Bengali → ASCII slug (same rules as backfill-question-slugs.ts). First 4 words."""

from __future__ import annotations

import re
import unicodedata

CONSONANT = {
    "\u0995": "k",
    "\u0996": "kh",
    "\u0997": "g",
    "\u0998": "gh",
    "\u0999": "ng",
    "\u099A": "ch",
    "\u099B": "chh",
    "\u099C": "j",
    "\u099D": "jh",
    "\u099E": "ny",
    "\u099F": "t",
    "\u09A0": "th",
    "\u09A1": "d",
    "\u09A2": "dh",
    "\u09A3": "n",
    "\u09A4": "t",
    "\u09A5": "th",
    "\u09A6": "d",
    "\u09A7": "dh",
    "\u09A8": "n",
    "\u09AA": "p",
    "\u09AB": "ph",
    "\u09AC": "b",
    "\u09AD": "bh",
    "\u09AE": "m",
    "\u09AF": "j",
    "\u09B0": "r",
    "\u09B2": "l",
    "\u09B6": "sh",
    "\u09B7": "sh",
    "\u09B8": "s",
    "\u09B9": "h",
    "\u09CE": "t",
    "\u09DC": "r",
    "\u09DD": "rh",
    "\u09DF": "y",
}
VOWEL = {
    "\u0985": "o",
    "\u0986": "a",
    "\u0987": "i",
    "\u0988": "i",
    "\u0989": "u",
    "\u098A": "u",
    "\u098B": "ri",
    "\u098F": "e",
    "\u0990": "oi",
    "\u0993": "o",
    "\u0994": "ou",
}
MATRA = {
    "\u09BE": "a",
    "\u09BF": "i",
    "\u09C0": "i",
    "\u09C1": "u",
    "\u09C2": "u",
    "\u09C3": "ri",
    "\u09C7": "e",
    "\u09C8": "oi",
    "\u09CB": "o",
    "\u09CC": "ou",
}
HASANTA = "\u09CD"
NUKTA = "\u09BC"


def _is_bengali(ch: str) -> bool:
    return "\u0980" <= ch <= "\u09FF"


def transliterate_bengali(text: str) -> str:
    # NFC does not compose ড়/ঢ়/য় (Unicode composition exclusions).
    text = (
        unicodedata.normalize("NFC", text or "")
        .replace("\u09A1\u09BC", "\u09DC")
        .replace("\u09A2\u09BC", "\u09DD")
        .replace("\u09AF\u09BC", "\u09DF")
    )
    chars = list(text)
    out = []
    word_start = True
    i = 0
    n = len(chars)
    while i < n:
        ch = chars[i]
        nxt = chars[i + 1] if i + 1 < n else ""
        c2 = chars[i + 2] if i + 2 < n else ""
        c3 = chars[i + 3] if i + 3 < n else ""
        next_is_bengali = bool(nxt) and _is_bengali(nxt)

        if ch in CONSONANT:
            r1 = CONSONANT[ch]
            if nxt == HASANTA and c2 in CONSONANT:
                if ch == "\u0995" and c2 == "\u09B7":
                    out.append("kh" if word_start else "kkh")
                    i += 2
                    if c3 in MATRA:
                        out.append(MATRA[c3])
                        i += 1
                    elif _is_bengali(c3):
                        out.append("o")
                    word_start = False
                    i += 1
                    continue
                if ch == "\u09B9" and c2 == "\u09AE":
                    out.append("mmh")
                    i += 2
                    if c3 in MATRA:
                        out.append(MATRA[c3])
                        i += 1
                    elif _is_bengali(c3):
                        out.append("o")
                    word_start = False
                    i += 1
                    continue
                if ch == "\u09B9" and c2 == "\u09A8":
                    out.append("nn")
                    i += 2
                    if c3 in MATRA:
                        out.append(MATRA[c3])
                        i += 1
                    elif _is_bengali(c3):
                        out.append("o")
                    word_start = False
                    i += 1
                    continue
                if ch == "\u09B9" and c2 == "\u09AC":
                    out.append("bb")
                    i += 2
                    if c3 in MATRA:
                        out.append(MATRA[c3])
                        i += 1
                    elif _is_bengali(c3):
                        out.append("o")
                    word_start = False
                    i += 1
                    continue
                if ch == "\u09B9" and c2 == "\u09B2":
                    out.append("llh")
                    i += 2
                    if c3 in MATRA:
                        out.append(MATRA[c3])
                        i += 1
                    elif _is_bengali(c3):
                        out.append("o")
                    word_start = False
                    i += 1
                    continue
                if ch == "\u099C" and c2 == "\u099E":
                    out.append("gy" if word_start else "gg")
                    i += 2
                    if c3 in MATRA:
                        out.append(MATRA[c3])
                        i += 1
                    elif _is_bengali(c3):
                        out.append("o")
                    word_start = False
                    i += 1
                    continue
                if ch == "\u09B6" and c2 == "\u09B0":
                    out.append("s")
                    i += 1
                    word_start = False
                    i += 1
                    continue
                if c2 == "\u09AF":
                    if word_start:
                        if c3 in MATRA:
                            out.append(r1 + "y" + MATRA[c3])
                            i += 3
                        else:
                            out.append(r1 + "e")
                            i += 2
                    elif c3 in MATRA:
                        out.append(r1 + r1 + MATRA[c3])
                        i += 3
                    else:
                        out.append(r1 + r1 + "o")
                        i += 2
                    word_start = False
                    i += 1
                    continue
                if c2 == "\u09AC":
                    out.append(r1 if word_start else r1 + r1)
                    i += 2
                    if c3 in MATRA:
                        out.append(MATRA[c3])
                        i += 1
                    elif _is_bengali(c3):
                        out.append("o")
                    word_start = False
                    i += 1
                    continue
                if c2 == "\u09AE":
                    if word_start:
                        out.append(r1 + "m")
                        i += 2
                        if c3 in MATRA:
                            out.append(MATRA[c3])
                            i += 1
                        elif _is_bengali(c3):
                            out.append("o")
                    else:
                        out.append(r1 + r1)
                        i += 2
                        if c3 in MATRA:
                            out.append(MATRA[c3])
                            i += 1
                        else:
                            out.append("o")
                    word_start = False
                    i += 1
                    continue
                out.append(r1)
                i += 1
                word_start = False
                i += 1
                continue

            out.append(r1)
            if nxt == HASANTA:
                i += 1
            elif nxt in MATRA:
                out.append(MATRA[nxt])
                i += 1
            elif next_is_bengali:
                out.append("o")
            word_start = False
            i += 1
            continue

        if ch in VOWEL:
            out.append(VOWEL[ch])
            word_start = False
        elif ch in MATRA:
            out.append(MATRA[ch])
            word_start = False
        elif ch == "\u0982":
            out.append("ng")
        elif ch == "\u0983":
            nxt2 = chars[i + 1] if i + 1 < n else ""
            if nxt2 in CONSONANT:
                rom = CONSONANT[nxt2]
                out.append(rom + rom if len(rom) == 1 else rom[0] + rom)
            else:
                out.append("h")
        elif ch == "\u0981":
            out.append("n")
        elif ch in (HASANTA, NUKTA):
            pass
        elif "\u09e6" <= ch <= "\u09ef":
            out.append(str(ord(ch) - 0x09E6))
            word_start = False
        elif ch.isalnum() and ord(ch) < 128:
            out.append(ch.lower())
            word_start = False
        elif ch in " \t\n":
            out.append(" ")
            word_start = True
        i += 1

    return "".join(out).strip()


def to_slug(question_text: str, used: set[str] | None = None) -> str:
    text = re.sub(r"^[\d\u09E6-\u09EF]+\s*[.)।\]]\s*", "", question_text or "")
    text = transliterate_bengali(text)
    text = re.sub(r"[^\w\s]", " ", text, flags=re.ASCII)
    text = re.sub(r"\s+", " ", text).strip()
    words = [w for w in text.split(" ") if w]
    base = "-".join(words[:4]).lower() or "question"
    base = re.sub(r"-+", "-", base).strip("-")
    if used is None:
        return base
    slug = base
    n = 2
    while slug in used:
        slug = f"{base}-{n}"
        n += 1
    used.add(slug)
    return slug
