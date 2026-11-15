# Backlog

Ideas parked to protect the milestone order (scope creep is a named risk in [`kaksha-spec.md`](kaksha-spec.md)). Add a line here instead of building it. Promote an item only by giving it a spec ID.

- The workbench bundles the 150 KB verification fixtures; split them into a lazily loaded chunk if first render approaches the 3 s budget.
- The Hallmark render sweep ran in light mode only (the OS default in headless Chrome); add a dark-mode pass when the globe lands.
- The workbench's time and element-set panels are still local state; the station now comes from the store (WEB-01). Move its time into the store if linking it to the globe proves useful.
- API passes endpoint (API-04 lists passes): passes are computed in the browser instead so a visitor's station never reaches the server (privacy rule). Add the endpoint, with station coordinates kept out of logs, when the telemetry simulator needs passes server-side.
- Detector v2 candidates (from HIST-03): widen the bracket when the element-set gap is long (GPS), and flag steps seen on several unrelated objects on the same day as space weather rather than manoeuvres.
- Decay v2: scale the fitted density by SWPC's predicted F10.7 (`json/solar-cycle/predicted-solar-cycle.json`) over the remaining time, and re-calibrate on reentries from a solar minimum. Only if the v1 bias shows up at solar minimum.
- Staleness split into along-track, cross-track and radial components, for an ellipsoid on the globe instead of a sphere.
- Faster map geodetic conversion (closed-form Bowring) if the browser propagation measurement stays over budget.
- Split three.js and the verification fixtures into lazily loaded chunks (bundle is 358 KB gzipped).

