"""Bright stars and constellation figures for the web app (spec SKY-02), from the Yale Bright Star Catalogue.

Source: Hoffleit D., Warren Jr W.H., 1991, The Bright Star Catalogue, 5th Revised Ed.
(Preliminary Version), Astronomical Data Center, NSSDC/ADC; CDS catalogue V/50.
Download once: http://tdc-www.harvard.edu/catalogs/bsc5.dat.gz to data/raw/bsc5/ (gitignored).

Run:  uv run python bright_stars.py
Writes: apps/web/src/sky/bright-stars.json

Positions are J2000 (the catalogue's equinox and epoch), moved to EPOCH with its own annual
proper motions (pmRA is already multiplied by cos(dec)). Proper names are the IAU Working Group on
Star Names' names; each is checked here against the star's Bayer designation in the catalogue.
"""

import gzip
import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "data" / "raw" / "bsc5" / "bsc5.dat.gz"
OUT = ROOT / "apps" / "web" / "src" / "sky" / "bright-stars.json"
EPOCH = 2026.5
FAINTEST_MAG = 5.5

# HR number: (IAU name, Bayer designation expected in the catalogue).
NAMES = {
    2491: ("Sirius", "Alp CMa"), 2326: ("Canopus", "Alp Car"), 5340: ("Arcturus", "Alp Boo"),
    5459: ("Rigil Kentaurus", "Alp1Cen"), 7001: ("Vega", "Alp Lyr"), 1708: ("Capella", "Alp Aur"),
    1713: ("Rigel", "Bet Ori"), 2943: ("Procyon", "Alp CMi"), 472: ("Achernar", "Alp Eri"),
    2061: ("Betelgeuse", "Alp Ori"), 5267: ("Hadar", "Bet Cen"), 7557: ("Altair", "Alp Aql"),
    4730: ("Acrux", "Alp1Cru"), 1457: ("Aldebaran", "Alp Tau"), 5056: ("Spica", "Alp Vir"),
    6134: ("Antares", "Alp Sco"), 2990: ("Pollux", "Bet Gem"), 8728: ("Fomalhaut", "Alp PsA"),
    4853: ("Mimosa", "Bet Cru"), 7924: ("Deneb", "Alp Cyg"), 3982: ("Regulus", "Alp Leo"),
    2891: ("Castor", "Alp Gem"), 424: ("Polaris", "Alp UMi"), 4301: ("Dubhe", "Alp UMa"),
    617: ("Hamal", "Alp Ari"), 15: ("Alpheratz", "Alp And"), 4534: ("Denebola", "Bet Leo"),
    936: ("Algol", "Bet Per"),
}

# Conventional stick figures between catalogue stars, by Bayer designation. A figure is a drawing aid, not data.
FIGURES = {
    "Orion": [["Alp Ori", "Gam Ori", "Del Ori", "Eps Ori", "Zet Ori", "Alp Ori"],
              ["Del Ori", "Bet Ori", "Kap Ori", "Zet Ori"]],
    "Big Dipper": [["Eta UMa", "Zet UMa", "Eps UMa", "Del UMa", "Gam UMa", "Bet UMa", "Alp UMa", "Del UMa"]],
    "Cassiopeia": [["Bet Cas", "Alp Cas", "Gam Cas", "Del Cas", "Eps Cas"]],
    "Southern Cross": [["Alp1Cru", "Gam Cru"], ["Bet Cru", "Del Cru"]],
    "Scorpius": [["Bet1Sco", "Del Sco", "Pi  Sco"],
                 ["Del Sco", "Sig Sco", "Alp Sco", "Tau Sco", "Eps Sco", "Mu 1Sco", "Zet2Sco", "Eta Sco",
                  "The Sco", "Iot1Sco", "Kap Sco", "Lam Sco"]],
    "Leo": [["Alp Leo", "Eta Leo", "Gam1Leo", "Zet Leo", "Mu  Leo", "Eps Leo"],
            ["Gam1Leo", "Del Leo", "Bet Leo", "The Leo", "Alp Leo"]],
    "Northern Cross": [["Alp Cyg", "Gam Cyg", "Eta Cyg", "Bet1Cyg"], ["Del Cyg", "Gam Cyg", "Eps Cyg"]],
    "Great Square of Pegasus": [["Alp And", "Bet Peg", "Alp Peg", "Gam Peg", "Alp And"]],
    "Little Dipper": [["Alp UMi", "Del UMi", "Eps UMi", "Zet UMi", "Bet UMi", "Gam UMi", "Eta UMi", "Zet UMi"]],
}


def read_stars():
    stars = {}
    with gzip.open(SOURCE, "rt", encoding="latin-1") as f:
        for row in f:
            if len(row) < 107 or not row[75:77].strip():
                continue  # the 14 novae and extragalactic entries carry no position
            hr = int(row[0:4])
            ra = 15 * (int(row[75:77]) + int(row[77:79]) / 60 + float(row[79:83]) / 3600)
            dec = int(row[84:86]) + int(row[86:88]) / 60 + int(row[88:90]) / 3600
            dec = -dec if row[83] == "-" else dec
            years = EPOCH - 2000.0
            pm_ra, pm_dec = (float(row[a:b].strip() or 0) for a, b in ((148, 154), (154, 160)))
            ra += pm_ra * years / 3600 / math.cos(math.radians(dec))
            dec += pm_dec * years / 3600
            bv = row[109:114].strip()
            stars[hr] = {"bayer": row[7:14], "ra": ra % 360, "dec": dec, "mag": float(row[102:107]),
                         "bv": float(bv) if bv else None}
    return stars


def main():
    stars = read_stars()
    for hr, (name, bayer) in NAMES.items():
        if stars[hr]["bayer"] != bayer:
            raise ValueError(f"HR {hr} is {stars[hr]['bayer']!r}, not {name} ({bayer})")
    chosen = sorted((s["mag"], hr) for hr, s in stars.items() if s["mag"] <= FAINTEST_MAG)
    index = {hr: i for i, (_, hr) in enumerate(chosen)}
    # Two stars can share a designation (components); the brighter one, first in `chosen`, is drawn.
    by_bayer = {}
    for _, hr in chosen:
        by_bayer.setdefault(stars[hr]["bayer"], index[hr])

    out = {
        "source": "Yale Bright Star Catalogue, 5th Revised Ed. (Hoffleit and Warren, 1991)",
        "epoch": EPOCH,
        # Right ascension and declination (ICRF, deg), V magnitude, B-V colour index (null if none), brightest first.
        "stars": [[round(s["ra"], 4), round(s["dec"], 4), s["mag"], s["bv"]] for s in (stars[hr] for _, hr in chosen)],
        "names": {str(index[hr]): name for hr, (name, _) in NAMES.items()},
        "figures": [{"name": name, "lines": [[by_bayer[b] for b in line] for line in lines]}
                    for name, lines in FIGURES.items()],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(f"wrote {len(chosen)} stars to {OUT.relative_to(ROOT)}, {OUT.stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
