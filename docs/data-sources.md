# Data sources

Every external source Kaksha uses, its terms, when those terms were last checked, and what is and is not republished. Mirrored by the **Data sources** page in the app (spec LIM-02). This is a practical record, not legal advice.

**Rule:** read a source's current terms and fill in "Terms last checked" before its ingestion client is merged.

| Source | Site | Data | Phase | Public demo? | Terms last checked | Republish |
| --- | --- | --- | --- | --- | --- | --- |
| CelesTrak | celestrak.org | GP data (OMM JSON); SATCAT (`pub/satcat.csv`, downloaded once on 15 Nov 2026 to choose the decay validation cases), SATCAT ingestion later | 1, 3 | Yes | 12 Nov 2026: [usage policy](https://celestrak.org/usage-policy.php) and [GP documentation](https://celestrak.org/NORAD/documentation/gp-data-formats.php). 15 Nov 2026: [SATCAT format](https://celestrak.org/satcat/satcat-format.php) ("The SATCAT updates manually once or twice a day"; one download per update). They set download limits but state no redistribution or attribution terms | Derived results and element sets through the API, credited. No bulk raw files in the repo; test fixtures are synthetic. The 24 reentry cases (catalogue number, name, type, decay day) are in `apps/worker/src/validation/reentry-cases.ts`, credited |
| Space-Track | space-track.org | GP history (gp_history); the latest GP catalogue (class gp) and public CDMs (class cdm_public), at most every 8 hours | 1 | **No, local only** | 12 Nov 2026: public [API use guidelines](https://www.space-track.org/documentation) (30 requests a minute, 300 an hour; gp_history "1 / lifetime" per object, store it and do not download it again). The user agreement and detailed API pages are behind login: read them when the account is active | Nothing raw. Code, tests and own summary results only. The public API never reads Space-Track rows unless KAKSHA_LOCAL_FEATURES=true |
| NOAA SWPC | services.swpc.noaa.gov | Planetary Kp (3-hourly, `products/noaa-planetary-k-index.json`) and observed 10.7 cm flux (`json/f107_cm_flux.json`, noon reading) | 1 | Yes | 15 Nov 2026: the product pages and the service index state no terms of use, rate limit or automated-access policy; the SWPC disclaimer link returned 404. SWPC data are US Government works. Fetched at most every 3 hours, through the polite client | Yes, as stored values and charts, credited "NOAA SWPC" |
| U.S. Standard Atmosphere, 1976 | ntrs.nasa.gov (NASA-TM-X-74335) | Density against altitude, 110 to 1,000 km (Table I) | 1 | Yes | 15 Nov 2026: NTRS lists it as public distribution; a US Government publication | 40 values transcribed into `packages/astro/src/atmosphere.ts`, cited |
| Vallado et al. SGP4 verification set | celestrak.org/publications/AIAA/2006-6753/ (copied from python-sgp4 2.27 on PyPI) | Test TLEs and expected states | 1 | Tests only | 11 Nov 2026 (MIT, via python-sgp4) | Yes, as test fixtures with the licence, in `packages/astro/src/__fixtures__/sgp4-verification/` |
| JPL Horizons | ssd.jpl.nasa.gov/api/horizons.api | Daily heliocentric state vectors of 15 deep-space spacecraft, a year either side of the fetch, weekly | 2 | Yes | 15 Nov 2026: [API documentation](https://ssd-api.jpl.nasa.gov/doc/horizons.html) and the SSD API fair-use policy ([ssd-api.jpl.nasa.gov](https://ssd-api.jpl.nasa.gov/)): one request at a time, cache rather than repeat, back off on errors, a User-Agent with contact details (so the client needs `KAKSHA_CONTACT`), and the APIs may not be embedded in a website (only the worker calls Horizons) | Stored states through the API, with the citation the Horizons manual asks for (Giorgini and JPL SSD, NASA/JPL Horizons On-Line Ephemeris System) |
| The Space Devs, Launch Library 2 | thespacedevs.com | Launches, sites, vehicles, providers | 3 | Yes | Not yet | No bulk copy; credit in app and README |
| Natural Earth | naturalearthdata.com | Country outlines | 1, 3 | Yes | Not yet | Public domain |
| NASA imagery | (link each texture used) | Earth and planet textures | 1, 2 | Yes | Not yet | Public domain, credited |

## Client behaviour (all sources)

- Per-source rate limit; CelesTrak groups at most once every 2 hours. CelesTrak answers a second download inside one update with HTTP 403, and firewalls an address after 50 errors (301, 403, 404) in 2 hours.
- Every raw response cached under `data/raw/` (gitignored).
- Descriptive User-Agent with a contact address taken from an environment variable.
- Backoff on network errors; honour `Retry-After` on 429; stop on any other non-200 status (redirects, 403, 404, 5xx), as CelesTrak's usage policy asks. A stopped run halts later scheduled runs for that source until a human runs `pnpm ingest --resume`.
- Implemented once in `apps/worker/src/sources/http.ts`; each source configures it.
- Space-Track credentials only in environment variables.
