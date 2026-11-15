# Performance measurements

Spec section 4 (performance budget), weeks 6 to 8. Machine: the dev laptop (Ryzen 5 2500U, 4 cores, 8 GB, Windows 10). Measured 12 November 2026 on the real catalogue: 16,899 objects in CelesTrak's active group, 17,027 objects served by the API.

| Metric | Target | Measured | How |
| --- | --- | --- | --- |
| Propagate the catalogue once (SGP4, Earth-fixed, geodetic) | Under 15 ms across workers | 34 ms on one thread in Node (SGP4 20 ms, rotation 3.5 ms, geodetic 10 ms), so about 12 ms expected across 3 workers. In headless Chrome on this laptop the workers reported a median of 58 to 90 ms, minimum 24 ms | `propagateInto` on the cached active group; in-app readout |
| Frame time with 17,000 points | Under 16 ms | Not measured on a GPU. Headless Chrome renders WebGL in software (SwiftShader), so its 25 ms CPU and 3 fps say nothing about a real browser | In-app readout (Frame ... ms CPU, fps) |
| Pass prediction, one satellite, 7 days | Under 200 ms | 38 ms (ISS over Bengaluru, 16 passes), in Node; the browser runs the same code | `predictPasses` |
| Bulk latest elements | — | 7.0 MB JSON, 1.07 MB gzipped; 304 on revalidation | curl against `/v1/elements/latest` |
| Web bundle | First render under 3 s | 1.17 MB JS, 358 KB gzipped (three.js, d3, the verification fixtures) | `pnpm build` |

**Gap.** The propagation budget is met in Node but not shown in a browser: the headless measurements ran beside software WebGL, the Vite dev server, the API and the editor on four cores. Re-measure in a normal Chrome window with the production build (`pnpm build`, then `pnpm --filter @kaksha/web preview`): the globe view's performance panel shows the propagation and frame times live. If it is still over budget, the cheapest saving is the geodetic conversion (10 of 34 ms), which only the map needs.
