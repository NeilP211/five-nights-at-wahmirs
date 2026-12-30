# tools/assets

Builds the furniture and finishes library from Poly Haven (all CC0). Raw
downloads and the built files live outside the repo; only these scripts and the
two pick lists are committed. Run from the repo root, in this order:

1. `node tools/assets/fetch-polyhaven.mjs --kind model --out <rawModels> <slug...>`
   and the same with `--kind texture --out <rawTextures>`: download at 1k,
   check md5 against the API, record sha256, authors and URLs.
2. `node tools/assets/optimize-models.mjs --raw <rawModels> --out <models> --report <report.json>`:
   one `.glb` per entry of `furniture-library.json` (WebP textures, simplified
   meshes, meshopt, node names and pivots kept, glass flattened to alpha blend).
3. `node tools/assets/finishes.mjs --raw <rawTextures> --out <textures> <slug...>`:
   the surface sets of `finishes-library.json` as quality 80 JPEGs.
4. `node tools/assets/sheets.mjs --dir models --list tools/assets/furniture-library.json --out <sheets> --measure <measure.json>`:
   loads every model in three r160 through `viewer.html`, measures it and
   writes contact sheets. `--dir` is relative to the repo root, so link the
   built folder into the worktree first (untracked).
5. `node tools/assets/build-catalog.mjs ...`: writes the catalog the room
   dressers read and the provenance manifest, and fails on any gap.

6. `node tools/assets/build-models.mjs`: rewrites `src/world/models.js` (file,
   bounding box, front, mount and scale of every model) from the two catalogs.
   The house is dressed from that table, and `tests/dressing.test.js` fails
   until it matches the catalogs.

After any change to the files or records under `assets/` or `textures/`, run
`node tools/assets/build-manifest.mjs`. It checks every binary against the
per-track manifests (`assets/manifest-*.json`) and rewrites
`assets/manifest.json` and `CREDITS.md`; `tests/assets.test.js` fails until it
has been run.

`viewer.html` also works by hand: `python3 serve.py 8137`, then open
`/tools/assets/viewer.html?model=/models/gothicbed_01.glb`.

The game loads a model with `GLTFLoader` plus
`loader.setMeshoptDecoder(MeshoptDecoder)` from
`three/addons/libs/meshopt_decoder.module.js`.

Needs: node 18+, `npx` (or `GLTF_TRANSFORM` pointing at an installed
gltf-transform 4 binary), `djpeg` and `cjpeg`, python3, and Playwright with
Chromium for the sheets.
