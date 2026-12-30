// tools/assets/hero/pieces.mjs - the hero props: where each one comes from and
// how build.mjs turns the raw download into a game asset.
//
//   uid      Sketchfab uid (raw file: <cache>/hero_<uid>/<uid>.glb), or `raw` for a cached path
//   size     [axis, meters]: real-world length of one side of the finished bounding box
//   rot      degrees around Y that turn the front to +Z
//   tris     triangle target (left alone if the source is already below it)
//   tex      longest texture side
//   keep / drop   regexes tested against "node name|material name"
//   pose     moves applied in the source's own units before scaling (shut an open door)
//   parts    movable parts: { name: { match: regex, hinge: fn(bounds) -> [x, y, z] } }
//   tint     multiplies the base color (linear), to age pieces that look showroom new
//   smooth   throw away the source normals and rebuild smooth ones (photo scans)
//   atlas    pack all materials into one, so the piece is one draw call
//   roll, pitch   degrees that level a crooked scan
//   plain    materials whose noisy metal-rough map is replaced by plainRough
//   license  overrides an outdated license string inside the raw file; licenseNote says why
//   use      placement notes for the game code (goes into the catalog)
//   metal, rough, bump   multiply metalness, set roughness, set normal strength
//   bone, grayBlue, tags   one-off fixes, see build.mjs
//   tangents keep the source tangents (needed when the normal map UVs are degenerate)
//   tags     paint out white paper tags inside these boxes (finished meters)
//   cut      drop the triangles inside these boxes: [[minX, maxX], [minY, maxY], [minZ, maxZ]]
//   scrap    same, but only triangles that show pale wall paint
//   casing   add plain side and top panels, in the texture color closest to `color`

export const PIECES = [
  { name: 'wardrobe', uid: 'd9892e64d3194bc3843be84ecf589b1c', size: ['y', 2.2], tris: 30000, tex: 1024, tint: [0.6, 0.5, 0.42],
    use: 'Open the doors with getObjectByName("door_left").rotation.y = -1.9 and getObjectByName("door_right").rotation.y = 1.9 (0 is shut). Hiding space starts 0.74 m above the floor, behind the doors.',
    room: 'master bedroom, parlor (hide in, or burst out of)',
    desc: 'Big old wardrobe in worn blue-green paint: two doors on hinge pivots, a modeled inside with hanging rail, three brass-handled drawers below.',
    pose: [
      { match: /^(Door01|HandleTB02|HandleT02)/, pivot: [-2.48, 0, 1.01], turn: 105 },
      { match: /^(Door02|HandleTB01|HandleT01)/, pivot: [2.48, 0, 1.01], turn: -95 },
      { match: /^(BottomDrawer|HandleB)/, move: [0, 0, -2.0] },
      { match: /^(Draw0|HandleM)/, move: [0, 0, -1.0] },
    ],
    parts: {
      door_left: { match: /^(Door01|HandleTB02|HandleT02)/, hinge: (b) => [b.min[0], b.min[1], 0.262] },
      door_right: { match: /^(Door02|HandleTB01|HandleT01)/, hinge: (b) => [b.max[0], b.min[1], 0.262] },
    } },
  { name: 'armoire', uid: 'b3a99e956be64ab6958f7f5e1895f031', size: ['y', 2.31], tris: 30000, tex: 1024, atlas: true, plain: /^Wardrobe$/, plainRough: 0.68, bump: 0.6,
    room: 'master bedroom, study', desc: 'Dark worn French armoire with a carved crest, brass hinges and lock plates; doors are closed and fixed.' },
  { name: 'secretary', uid: '9e194868da754d55afc876127dc8f74b', size: ['y', 2.1], rot: -90, tris: 30000, tex: 1024, tint: [0.75, 0.7, 0.68],
    room: 'study, parlor', desc: 'Tall carved secretary bookcase: glazed upper doors over a writing ledge and cupboard (sold as a wardrobe, but nobody fits inside).' },
  { name: 'bathtub', uid: '2f1706233a3248cf9a74586fc2e7120c', size: ['x', 1.75], rot: 90, tris: 30000, tex: 1024,
    room: 'bathroom', desc: 'Cast-iron bathtub on four feet, chipped black paint outside and stained white enamel inside; long side faces +Z.' },
  { name: 'pedestal_sink', uid: 'c0c2077d4ee04851b202d7428e82e1d4', size: ['y', 1.0], rot: -90, keep: /white/, tris: 14000, tex: 1024, tint: [0.62, 0.57, 0.48],
    room: 'bathroom', desc: 'Ornate porcelain pedestal sink on a fluted column with gilt trim and brass taps.' },
  { name: 'toilet', uid: 'a37513c8c94c454ea5cf19732f6ff493', size: ['y', 2.1], drop: /FloorTiles/, tris: 12000, tex: 1024, grayBlue: true, tint: [0.72, 0.66, 0.56],
    use: 'The cistern hangs at the back (min z), so stand it against a wall.',
    room: 'bathroom', desc: 'Victorian high-tank toilet: filthy bowl, wooden seat, long flush pipe, pull chain and wall cistern.' },
  { name: 'kitchen_sink', uid: '83b0c871f6c64962b7a24b59a4f2156c', size: ['y', 1.17], rot: 90, drop: /Pilalambert2SG/, tris: 9000, tex: 1024, tint: [0.8, 0.77, 0.7],
    room: 'kitchen', desc: 'Victorian enamel kitchen sink with a high splashback, brass taps and turned iron legs.' },
  { name: 'range', uid: 'da4bd868e0c04fc59678391b0128ede8', size: ['y', 0.82], drop: /Fire Grate|Arrow_|\|Fire$|Material\.008|Bread-Crust/, tris: 26000, tex: 1024, error: 0.004, atlas: true,
    room: 'kitchen', desc: 'Black cast-iron "Star 6" cook stove with embossed doors, side shelf and cabriole legs, scanned from a real cabin.' },
  { name: 'potbelly_stove', uid: 'bf6c5ab4f24f4dbcb1c3df537c860c24', size: ['y', 2.2], tris: 12000, tex: 1024,
    use: 'The flue ends in the open at 2.2 m; run a plain cylinder from there to the wall or ceiling.',
    room: 'kitchen, cellar, study', desc: 'Weathered cast-iron potbelly stove with an ash grate and a bent flue pipe.' },
  { name: 'fireplace', uid: 'd74fe57bb6e04a218280415d40ad34d8', size: ['y', 2.75], rot: -84.2, roll: 1.2, pitch: 6, tris: 29900, tex: 1024, smooth: true, rough: 0.75, tint: [0.62, 0.58, 0.54],
    tags: [
      { box: [[-0.32, -0.19], [1.72, 1.91], [-1, 1]], above: 140, color: [104, 76, 56] },
      { box: [[-0.55, -0.39], [0.29, 0.5], [0.2, 1]], above: 95, color: [40, 36, 33] },
      { box: [[0.01, 0.14], [0.31, 0.49], [-1, 1]], above: 95, color: [40, 36, 33] },
      { box: [[0.34, 0.5], [0.13, 0.33], [0.2, 1]], above: 95, color: [40, 36, 33] },
      { box: [[-0.43, -0.23], [0.068, 0.19], [0.2, 0.42]], above: 205, color: [176, 162, 150] },
    ],
    cut: [
      [[-9, -1.25], [-9, 9], [-9, 9]], [[1.2, 9], [-9, 9], [-9, 9]],
      [[-9, -1.12], [1.66, 2.6], [-9, 9]], [[1.06, 9], [1.66, 2.55], [-9, 9]],
      [[-9, -1.13], [-1, 1.42], [-9, 9]], [[1.075, 9], [-1, 1.42], [-9, 9]],
      [[-9, -0.81], [-1, 0.15], [0.19, 9]], [[0.72, 9], [-1, 0.15], [0.19, 9]],
    ],
    scrap: [[[-9, -1.09], [-9, 9], [-9, 9]], [[1.03, 9], [-9, 9], [-9, 9]]],
    casing: { box: [[-1.12, 1.065], [0, 2.68], [-0.52, 0.07]], color: [52, 36, 27] },
    use: 'A chimney breast in one piece: put the back (min z) against or slightly into the wall. The back is open, so do not leave it free-standing.',
    room: 'parlor or dining room', desc: 'Museum scan of a carved oak fireplace with a full-height overmantel, stone surround, fire basket and andirons.' },
  { name: 'marble_fireplace', uid: 'ef34f6e6943c4d658f5629cb9cda55a8', size: ['y', 1.25], tris: 16000, tex: 1024, tint: [0.7, 0.67, 0.62], atlas: true, bump: 0.7,
    room: 'dining room, master bedroom', desc: 'Stained marble chimneypiece with a cast-iron arched grate.' },
  { name: 'fire_irons', uid: 'c125309f1c1340a5adfbd8de48d38165', size: ['y', 0.85], tris: 20000, tex: 1024, atlas: true, tint: [0.75, 0.7, 0.62],
    room: 'parlor hearth', desc: 'Wrought-iron log rack with logs, bellows, poker, tongs, shovel and brush hanging on it.' },
  { name: 'fire_screen', uid: '26d5738d98f746279f50946808f5c68e', size: ['y', 1.5], rot: -90, tris: 9000, tex: 512, atlas: true, rough: 0.7,
    room: 'parlor hearth, bedroom', desc: 'Antique pole screen: a shield of painted flowers on a tall turned mahogany tripod.' },
  { name: 'grand_piano', uid: 'c7c82e2445544191b541f2240ae8c4e7', size: ['x', 1.51], tris: 30000, tex: 1024, tint: [0.7, 0.62, 0.58],
    room: 'parlor, foyer', desc: 'Closed walnut grand piano with ivory keys, lyre and brass pedals; keyboard faces +Z.' },
  { name: 'gramophone', uid: 'a7508a4233a344008029d21a2f0024bd', size: ['y', 0.72], tris: 12000, tex: 1024,
    room: 'parlor side table', desc: 'Gramophone with a tarnished brass flower horn, chipped wooden case, crank and record.' },
  { name: 'music_box', uid: 'a2f9d3e31f5045579881b3d671a1120f', size: ['x', 0.42], rot: 180, tris: 12000, tex: 1024, atlas: true,
    room: 'nursery, master bedroom dresser', desc: 'Open wooden disc music box with a crank and worn brass corners.' },
  { name: 'crib', raw: 'objaverse_crib_LincolnLabs/c05d9d2c510d4ddfa98bd25f08358211.glb', uid: 'c05d9d2c510d4ddfa98bd25f08358211', size: ['x', 1.4], tangents: true, tris: 12000, tex: 1024,
    use: 'Keep its tangents: the normal map has collapsed UVs on the slats and they turn black without them.',
    room: 'nursery', desc: 'Weathered grey wooden baby crib with slatted sides, a plank headboard and a stained mattress.' },
  { name: 'cradle', uid: '045b13a746ce49f1a38977af3012d479', size: ['z', 1.0], keep: /model-material/, tris: 18000, tex: 1024, smooth: true, rough: 0.75,
    room: 'nursery', desc: 'Scan of a real dark oak hooded cradle on rockers with turned finials.' },
  { name: 'rocking_horse', uid: 'ce01eb59154c488f851bd16d84d76651', size: ['y', 1.05], tris: 20000, tex: 1024,
    room: 'nursery', desc: 'Scan of a real painted rocking horse, cream with faded floral tack and an open red mouth.' },
  { name: 'toy_chest', uid: '44290c25cd034114b9a01b0783feca5a', size: ['x', 0.95], keep: /Painted_Flowers/, license: 'CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)',
    licenseNote: 'The mirrored file from the 2022 snapshot has COPYRIGHT TO Mad_Lobster_Workshop in its embedded license field, but the live Sketchfab page and API said CC Attribution on 2026-12-30.',
    tris: 9000, tex: 768, tint: [0.8, 0.74, 0.66],
    room: 'nursery', desc: 'Open dome-top wooden trunk with flowers painted on the front: a child\'s toy chest.' },
  { name: 'porcelain_doll', uid: '5be2b6019f804566a8a390c6e0725e25', size: ['y', 0.42], rot: 180, tris: 12000, tex: 1024, smooth: true, rough: 0.8, tint: [0.8, 0.76, 0.7],
    room: 'nursery, on the crib or toy chest', desc: 'Museum scan of an antique bisque doll in a yellowed lace dress with matted hair.' },
  { name: 'doll_head', uid: '05466f98b03e4a6bb35ee0d89d02ed18', size: ['y', 0.16], tris: 8000, tex: 512, rough: 0.6,
    room: 'nursery, cellar', desc: 'Scan of a severed antique doll head with empty eye sockets and mildewed skin.' },
  { name: 'nail_doll', uid: '5c9c1294796144249021535eea25aef2', size: ['y', 0.42], tris: 12000, tex: 512,
    room: 'nursery (scare prop)', desc: 'Seated jointed doll with a cracked face and rusty nails driven into its scalp.' },
  { name: 'wheelchair', uid: '851385df23ca45f9ba8ece8f36c9b98a', size: ['y', 1.2], tris: 26000, tex: 1024, tint: [0.36, 0.31, 0.28], atlas: true,
    room: 'back hall, master bedroom', desc: 'Antique high-back wooden wheelchair with cane panels, spoked wheels and split leg rests.' },
  { name: 'dress_form', uid: '6353b94707ae4e799509364efb4480c1', size: ['y', 1.6], tris: 10000, tex: 512,
    room: 'master bedroom, back hall', desc: 'Headless grey dressmaker\'s form from about 1900 on a turned wooden tripod; reads as a person in the dark.' },
  { name: 'corset_form', raw: 'khronos_Corset/Corset.glb', size: ['y', 0.85], tris: 12000, tex: 1024,
    room: 'master bedroom, on a dresser or low table', desc: 'Dress-form torso in a dark red brocade corset and choker on a round base.' },
  { name: 'deer_head', uid: 'd28946e401a5474a8d63f2184704b5db', size: ['y', 0.9], tris: 12000, tex: 1024, tint: [0.7, 0.66, 0.6], rough: 0.95,
    use: 'Hangs on a wall: its back is min z and the antler tips are max y, so raise the group to about y = 1.6.',
    room: 'study, dining room, foyer walls', desc: 'Mounted whitetail deer head with antlers; the flat back goes against the wall.' },
  { name: 'stuffed_bird', uid: 'abb60727b81c4c309eea4e785ac6bb8e', size: ['y', 0.36], rot: 5, tris: 11700, tex: 1024, error: 0.02, smooth: true, rough: 0.85,
    room: 'study shelf or desk', desc: 'Museum scan of a taxidermy kingfisher with a ragged crest on a branch and dark oval base.' },
  { name: 'skull', raw: 'khronos_ScatteringSkull/ScatteringSkull.glb', size: ['z', 0.19], tris: 10000, tex: 512, bone: true, smooth: true, rough: 0.62,
    use: 'No textures: color comes from vertex colors, so the material must keep vertexColors on.',
    room: 'study desk, cellar', desc: 'Anatomically accurate human skull; aged bone color with dark cavities baked into vertex colors.' },
];
