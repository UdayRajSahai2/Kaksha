# Help

What each page shows, what every control does, and where each number comes from (spec WEB-14). The same text is in the repository at `docs/help.md`.

Kaksha predicts where satellites are from **public orbit data** (element sets) with the standard SGP4 model. Its positions are **screening-grade**: typically good to about a kilometre near the element set's epoch, and worse as the data ages. It is not an operational collision-avoidance tool. What it ignores is listed under [Known limits](/limits); where each piece of data comes from, and on what terms, is under [Data sources](/sources).

## The bar on every page

- **Pages** across the top: Globe, Your sky, Passes, Close approaches, Beyond Earth and Launches, described below.
- **More**: this Help page, Known limits (what the numbers ignore), Data sources (where they come from), the Workbench and Telemetry.
- **Dotted underline**: tap or click the word to see what it means.
- **Amber note**: the data behind the page is old. It says how old, and what that does to the numbers.
- **Sun / moon button**: switches between light and dark colours. Kaksha remembers the choice in this browser.

## Time control: Play, Pause and the slider

The Globe, Your sky, Passes and Beyond Earth pages have a time bar at the bottom. Kaksha has one **view time** (a simulation clock) that every page shares. Everything drawn or listed for "now" is computed for the view time, not for your wall clock.

- **The clock** is the view time, in UTC. Under it: the same moment on your device's own clock, with its offset, and whether time is playing or paused.
- **Play / Pause** (the large button): starts or stops the view time. While playing, it runs at the chosen speed.
- **1 h back / 1 h forward**: steps the view time by an hour.
- **Speed**: 1×, 10×, 60×, 600× or 3600× real time. At 60× a minute passes every second, so you can watch a satellite move along its orbit.
- **Now**: jumps back to the current time and plays at 1×.
- **The slider**: drag to any time from 3 days before to 7 days after the moment the page opened.

Keyboard, anywhere outside a text field (the keyboard button on the bar lists these too):

| Key | Does |
| --- | --- |
| Space | Play or pause |
| Left / Right arrow | One minute back / forward |
| Shift + arrow | One hour back / forward |
| `[` and `]` | Slower / faster |
| N | Now |

The map on the Launches page also draws positions at the view time ("Positions at …" above the map), but has no time bar of its own: it shows whatever time you last set on another page.

Positions further from an element set's epoch are less accurate. The selected satellite's panel shows how much.

## Globe

The front page: every object with a public element set, on a 3D globe and, further down, a flat map that shows the same positions.

- **Take the one-minute tour**: six steps that explain what you are looking at. It uses the same filters and camera you have, and you can leave it at any step.
- **Space Station, Tiangong, Hubble …**: well-known satellites, one click away.
- **Day and night** are computed from the Sun's direction at the view time. The Earth's surface and city lights are NASA images made from many days of data, not a live picture.
- **The stars** are real ones in their real directions. **The Moon** is at its true size and distance; zoom far out to see it.
- **The ringed dot** on the ground is your station.

- **Drag** the globe to turn it; **scroll** to zoom. **Click a point** to select that satellite. Its orbit line is drawn only once it is selected.
- **Find a satellite**: type a catalogue number (25544) or part of a name (ISS) and pick a result.
- **Orbit class buttons** (Low orbit, Medium and other, Geostationary, Long ovals): show or hide each class. The numbers are how many objects are in each.
  - **LEO**: below 2,000 km altitude.
  - **MEO and other**: everything that is not one of the other three.
  - **GEO**: within 200 km of the geostationary altitude, 35,786 km.
  - **HEO**: highly elliptical, eccentricity 0.25 or more.
  - The classes follow the IADC protected regions.
- **Map**: the same positions on a flat (equirectangular) map, with the selected satellite's ground track.
- **Performance** (bottom of the globe): how long one propagation of all objects took, and the frame rate. These show how the browser is coping; they are not data.

**Selected satellite** panel, which starts with a sentence saying where it is and how it moves:

- **Catalogue number** (NORAD ID), **international designator** (launch year, launch number, piece) and **orbit class**.
- **Height above WGS-84**, **sub-satellite point** and **position**: where it is at the view time.
- **Perigee × apogee (mean)**, **inclination** and **period**: the shape of its orbit.
- **How far off it may be, at this data age**: the measured typical error for an element set this old, from Kaksha's own history. It is a typical value, not a guarantee. On the globe it is the sphere drawn around the satellite (95 % radius). A manoeuvre after the epoch is not included.
- At the bottom: who published the element set, its epoch, and how far the view time is from it.
- The buttons open its passes, orbit history and workbench. The **×** deselects it.

Sources: CelesTrak GP element sets, refreshed every 2 hours.

## Your sky

What stands above your own horizon at the view time.

- **Drag** to look around, or use the arrow keys once the sky has focus. Compass points run along the horizon.
- **Change place**: pick a city or enter coordinates. The place is kept in this browser only and never sent to the server.
- **Constellations** and **Satellites**: show or hide them. A satellite is bright while it is in sunlight and faint in the Earth's shadow. Most satellites are too dim to see by eye.
- **Go to tonight**: appears while the Sun is up, and moves the view time to your next dark sky.
- **Moon and planets**: which are up, how high, and in which direction. Pick one to face it.
- **Worth going outside for**: when the Space Station, Tiangong or Hubble will cross your dark sky while still in sunlight. Weather is not considered. With orbit data more than 30 days old nothing is listed, because the times would be guesses.

Stars come from the Yale Bright Star Catalogue. The places of the planets agree with the independent Skyfield library to 0.007°.

## Passes

When does a satellite pass over your ground station?

- **Next pass**, at the top: when it is, where to look, and whether you could see it.
- **Satellite**: search for one, or arrive here from the Globe with one selected.
- **Ground station**: pick a city, or **Custom coordinates…** and enter a name, latitude (north positive), longitude (east positive) and height. The station is kept in this browser only and never sent to the server.
- **Elevation mask (°)**: how high above the horizon a satellite must be to count, from 0 to 60. Raise it if hills or buildings block your low sky.
- **Window**: the next 24 hours, 3 days or 7 days from the view time.
- **Passes table**: each row is one pass.
  - **Rise (UTC)**: when it comes above the elevation mask.
  - **Rises in** and **Sets in**: the compass direction of rise and set, as a name and in degrees (azimuth).
  - **Max elevation**: the highest point in the sky, in degrees; 90° is straight overhead.
  - **Duration**: how long it stays above the mask.
  - **Visible to the eye**: yes when the satellite is in sunlight while your sky is dark. If not, it says which one fails.
  - **Show**: opens that pass below the table.
    - A **sky plot**: the path across your sky, with compass directions around the edge and elevation increasing inward.
    - **Elevation over time**.
    - **Downlink frequency (MHz)**: enter the satellite's radio frequency to also chart the Doppler shift you would receive.

Passes are found on a 30-second grid, then rise, set and peak are refined; they agree with the independent Skyfield library to 0.17 s. Passes are computed in your browser.

## Close approaches

Close approaches (conjunctions) to three primaries: the **ISS**, **Tiangong** and the **Hubble Space Telescope**. Pick one with the buttons at the top.

- **Closest**, at the top: the nearest approach in the window. If the window is already over, an amber note says so.
- **Where they pass**: each mark is another object (a secondary) at its time of closest approach, drawn relative to the primary in its RTN frame:
  - **R** (radial) is up, away from the Earth;
  - **T** (transverse) is along the direction of travel;
  - **N** (normal) is out of the orbit plane.
- **Close approaches** table, one row per approach:
  - **TCA (UTC)**: the time of closest approach.
  - **Secondary**: the other object.
  - **Miss, km**: the closest distance.
  - **Speed, km/s**: how fast the two pass each other.
  - **R / T / N, km**: the miss distance split along those three axes.
  - **Element age, d**: how old the older of the two element sets is at TCA. Older means less certain.
  - **Public CDM (local)**: on a local instance with Space-Track access only, the matching official conjunction data message and its probability of collision.

Kaksha computes **miss distance only**. It gives no probability of collision, because public element sets carry no uncertainty (covariance). Screening runs every 8 hours.

## Telemetry

A simulated spacecraft, **KAKSHA-SIM-1**: not a real satellite. Kaksha's simulator makes its telemetry, packs it into standard CCSDS packets and injects faults on a schedule, so the alarm system has something to catch.

- **Now**: the latest value of each channel, with its limit state.
  - **OK** (●): within limits.
  - **Caution** (▲): past the yellow limit.
  - **Alarm** (■): past the red limit.
  - The state is shown as a symbol and a word, never by colour alone. Click a channel to chart it.
- **Channels**:
  - battery voltage, state of charge and temperature;
  - solar panel temperature;
  - solar array and load current;
  - body rotation rate;
  - operating mode (SAFE, NOMINAL, SCIENCE);
  - whether the Sun sensor sees the Sun.
- **Trend**: the chosen channel over the last **30 minutes**, **3 hours** or **24 hours**, with its limits and with alarms marked.
- **Alarms**: every alarm raised, with its channel and rule, severity, when it was raised and cleared, and whether someone acknowledged it. **Acknowledge** marks one as seen; it stays in the history.

Rules include limits, rate-of-change, statistical outliers, and a combined rule: a panel temperature that does not change when the spacecraft enters or leaves sunlight means a stuck sensor. Live values arrive at most once a second.

## Orbit history

Open it from a selected satellite (**Orbit history**). It answers two questions: did it manoeuvre recently, and when will it come down?

- **Last detected manoeuvre**, at the top: the newest one, and how sure the detector is.
- **Trends**: charts of the orbit's mean elements over time.
  - **Perigee and apogee height**: the lowest and highest altitude, km.
  - **Inclination**: the tilt of the orbit plane, degrees.
  - **Eccentricity**: how far from circular the orbit is.
  - **Right ascension of the ascending node (RAAN)**: where the orbit crosses the equator going north.
  - Detected manoeuvres are marked on the charts.
- **Detected manoeuvres**: newest first, one row per jump in the elements that is too large to be noise.
  - **Between (UTC)**: the two element sets it falls between.
  - **Kind**: which element jumped.
  - **Step**: the size of the jump.
  - **Step / noise**: how many times the normal scatter it is.
  - **Confidence**: high or low.
- **Orbital decay**: for low objects, a **range** of dates for reentry, never a single date, with the space weather (solar activity) it assumed. It assumes no further manoeuvre: the Space Station, for one, is raised several times a year.

History is kept only for a tracked subset (about 200 objects). Others show "Not enough history yet".

## Beyond Earth

The Sun, the Moon, the planets and deep-space spacecraft at the view time.

- **Light times**, at the top: how long light takes to reach the Earth from the Moon, the Sun, Mars and the farthest object listed.
- **Drag** to rotate and **scroll** to zoom. A name is hidden where it would cover another.
- **True scale / Logarithmic**: true scale shows real distances, where the inner planets crowd the Sun. Logarithmic compresses distance so that everything fits.
- **Objects table**: click a row to centre the view on that object. For each one:
  - **From Earth, au** and **From Sun, au** (1 au is the Earth–Sun distance, 149.6 million km);
  - **Light time**: how long its signal takes to reach Earth;
  - **Speed, km/s**.
- **Spacecraft paths** are solid up to when Kaksha last asked JPL Horizons and dashed after it, where they are predictions. Spacecraft marked "predicted" in the table are past that point.
- **≈** before a spacecraft value: Kaksha has its state once a day and fills in between. Near a close pass of a planet or the Sun, that can be off by thousands to hundreds of thousands of km, so the value is rounded to what is reliable. Hover it for the size.

Bodies come from the astronomy-engine library, checked against JPL ephemerides through Skyfield to within 1 arcminute. Spacecraft come from JPL Horizons, downloaded weekly (first on 21 November 2026).

## Launches

How many objects are in orbit, whose they are, and what is launching.

- **Catalogued objects**, **In orbit** and **Active**: totals from CelesTrak's satellite catalogue (SATCAT). Each has its definition underneath. "Active" is CelesTrak's status code, which does not require power or communications.
- **Where they are**: an equal-area map of objects at the view time.
  - Zoomed out, it shows **density cells**: a stronger colour means more objects.
  - Zoom in, or set a filter, and it shows **points**.
  - **Filters**: All in orbit, Active or Not active; an object type; an owner.
  - **Zoom buttons** (+, −, whole Earth), **drag** to pan, **Ctrl or Cmd + wheel** or **double-click** to zoom.
  - **Triangles** are launch sites: filled if a launch in the upcoming list uses the site, hollow otherwise.
  - **Click** a triangle or a point to open its details.
- **Launches**:
  - **Upcoming**: the next 100 orbital launches. Any whose time passed more than a day ago is left out, and a note says when the list is old.
    - **When**: a countdown (T−), but only when the launch time is known to the hour or better. Otherwise it shows the day, month or quarter that is known, plus the "no earlier than" (NET) time and its precision.
    - **Launch**: mission name, provider, vehicle and target orbit.
    - **Site**: where it launches from.
    - **Status**: Go, TBD, Success and so on.
    - "Live" (top right) means status changes arrive without reloading the page. Kaksha checks every 10 minutes.
  - **Flown, with objects**: the latest 100 launches that have flown.
    - **SATCAT group**: the catalogued objects matched to the launch (its `YYYY-NNN` designator), how many there are, and the match confidence.
    - "None catalogued yet" is normal for the first days after a launch.
- **Details panel** (top right): opens when you click a launch, site, vehicle, owner or object. The **×** closes it, and so does the browser's back button.
  - **Satellite**: its catalogue entry, owner, launch, orbit and status.
  - **Launch**: status, time, vehicle, site, and the objects it put in orbit, with how they were matched.
  - **Launch site**: position, its SATCAT code, catalogue counts, and upcoming and recent launches.
  - **Vehicle**: provider, and outcomes among the launches Kaksha holds.
  - **Owner**: a country or organisation's objects by type, and where they launched from.
  - Every panel ends with its source and download time.
- **By operational status**, **In orbit, by type** and **Active, by owner**: the counts behind the totals. Click an owner's name for its details.

**Match confidence** is a stated rule, not a probability.

- **High**: the only launch and the only catalogued group from the same site on the same UTC day.
- **Medium**: several on one site and day, paired in launch order.
- **Low**: one day apart, or matched on the date alone.

On the 2026 launches checked, every match agreed with Launch Library 2's own record.

Sources: CelesTrak SATCAT (daily), The Space Devs Launch Library 2, Natural Earth outlines.

## Workbench

A page for checking the orbit mathematics by eye. Everything runs in your browser.

- **Element set**: paste a two-line element set (TLE) or an OMM, or pick a sample. Kaksha shows the name, catalogue number and epoch, and whether the TLE checksums match.
- **Time**: compute at the element set's epoch, follow the clock (now), or type a UTC time.
- **Sub-satellite point**: latitude, longitude and altitude at that time.
- **State vectors**: position and velocity in two frames.
  - **TEME**: SGP4's own frame.
  - **Earth-fixed (ECEF)**: fixed to the rotating Earth.
- **Ground track**: the path over the Earth.
- **Passes**: the next day's passes over your station.
- **SGP4 against the published verification vectors**: re-runs the official SGP4 test cases live and shows the largest error (0.12 mm).

## Words used throughout

- **Element set (TLE / OMM)**: a satellite's published orbit at one moment (its **epoch**), in the form SGP4 needs.
- **SGP4**: the standard model that predicts a position from an element set.
- **UTC**: every time in Kaksha is UTC. Where your local time is shown as well, it stands beside the UTC time with its offset, such as GMT+5:30.
- **NORAD ID / catalogue number**: a satellite's number in the US catalogue, for example 25544 for the ISS.
- **International designator (COSPAR ID)**: launch year, launch number and piece, for example 1998-067A.
- **NET**: "no earlier than", a launch's planned time.
- **Screening-grade**: good enough to spot something worth a closer look; not good enough to act on.
