/*
 * world.js — the sunset archipelago: terrain height, islands, the runway,
 * courier rings, and the little landmarks that make the place recognisable.
 * Everything here is deterministic data and pure functions; no drawing.
 */
(function (global) {
  "use strict";

  var WORLD_RADIUS = 3400; // metres from origin to the soft edge of the map

  // Island peaks: x, z in metres (x east, z south), height and spread.
  var ISLANDS = [
    { x: 0,     z: 0,     height: 150, spread: 980,  name: "Harbour Isle" },
    { x: -1500, z: -1250, height: 285, spread: 700,  name: "Twin Peak" },
    { x: 1450,  z: -1050, height: 225, spread: 640,  name: "Lantern Rock" },
    { x: -1250, z: 1150,  height: 165, spread: 680,  name: "Palm Cay" },
    { x: 1350,  z: 1250,  height: 310, spread: 760,  name: "Old Volcano" },
    { x: 250,   z: -2100, height: 365, spread: 690,  name: "Northwall" },
    // Northwall Range: layered peaks across the strait beyond the canyon
    // mouth, so the view through Harbour Gate is mountains, not a flat
    // patchwork plain. Shoulders flank the ring 1 -> ring 2 corridor;
    // none of them sits on a ring-to-ring flight path.
    { x: 780,   z: -1400, height: 320, spread: 430,  name: "Gate Shoulder East" },
    { x: -900,  z: -760,  height: 300, spread: 430,  name: "Gate Shoulder West" },
    { x: 720,   z: -1560, height: 390, spread: 570,  name: "Cinder Peak" },
    { x: 430,   z: -1820, height: 305, spread: 510,  name: "Northwall Foothill" },
    { x: -420,  z: -1980, height: 345, spread: 610,  name: "Sable Peak" },
    { x: -1180, z: -1820, height: 365, spread: 600,  name: "Twin Peak Sister" },
    { x: 1300,  z: -1920, height: 350, spread: 630,  name: "Lantern Sister" },
    { x: -300,  z: 2150,  height: 135, spread: 600,  name: "South Shoal" },
    { x: 2300,  z: 150,   height: 95,  spread: 460,  name: "East Sandbar" },
    { x: -2350, z: -150,  height: 105, spread: 500,  name: "West Sandbar" }
  ];

  // The runway sits on a flattened shelf on Harbour Isle, heading north.
  var RUNWAY = {
    x: 0, z: 60,            // centre of the strip
    headingDeg: 0,          // 0 = north (towards -z)
    length: 620, width: 46,
    elevation: 26           // metres above the sea
  };

  // Courier rings, flown in order. Each faces the pilot who approaches
  // roughly along `headingDeg`, so the hoop reads as a circle on approach.
  var RINGS = [
    { x: 0,     y: 235, z: -950,  radius: 72, headingDeg: 0,   label: "Harbour Gate" },
    { x: -820,  y: 300, z: -1500, radius: 66, headingDeg: 305, label: "Twin Peak Pass" },
    { x: -1650, y: 265, z: -620,  radius: 66, headingDeg: 235, label: "West Channel" },
    { x: -1080, y: 215, z: 520,   radius: 66, headingDeg: 150, label: "Palm Cay Bend" },
    { x: 60,    y: 320, z: 1180,  radius: 70, headingDeg: 95,  label: "South Climb" },
    { x: 1180,  y: 285, z: 760,   radius: 66, headingDeg: 55,  label: "Volcano Shoulder" },
    { x: 1420,  y: 240, z: -420,  radius: 66, headingDeg: 345, label: "Lantern Drop" },
    { x: 620,   y: 210, z: -980,  radius: 66, headingDeg: 300, label: "Home Turn" }
  ];

  var LIGHTHOUSE = { x: 1180, z: -880 };
  var VILLAGE = { x: -260, z: 330 };

  // Deterministic pseudo-random from a seed, so trees and houses are the
  // same on every visit without storing a giant table.
  function seeded(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function ridgeNoise(x, z) {
    return (
      Math.sin(x * 0.0041 + z * 0.0017) * 0.55 +
      Math.sin(z * 0.0053 - x * 0.0023) * 0.35 +
      Math.sin((x + z) * 0.0091) * 0.22 +
      Math.sin(x * 0.021) * Math.cos(z * 0.017) * 0.12
    );
  }

  // Harbour Canyon: the first mail leg threads a terracotta gorge north
  // of the runway. The centreline meanders gently; the floor stays low
  // with the river on it, and the walls climb steeply on both sides so
  // the flight path to Harbour Gate reads as one clear corridor.
  function canyonCentreX(z) {
    return Math.sin((z + 950) * 0.0022) * 55;
  }

  // Returns the gorge profile height and how strongly it overrides the
  // island underneath (0 = plain island, 1 = full canyon).
  function canyonProfile(x, z) {
    // Corridor runs from just north of the runway shelf to past ring 1.
    // Walls fade just past Harbour Gate so the gorge opens onto the
    // Northwall foothills and the turn toward Twin Peak Pass is clear.
    var along = smoothstep(-180, -420, z) * smoothstep(-1260, -1060, z);
    if (along <= 0) return null;
    var dx = Math.abs(x - canyonCentreX(z));
    var floor = 16 + Math.sin(z * 0.01) * 3;
    var wall = floor + 395 * Math.pow(smoothstep(135, 410, dx), 1.35);
    // Rocky ribs along the walls so the faces are not smooth ramps.
    wall += Math.sin(z * 0.021 + dx * 0.008) * 16 * smoothstep(180, 380, dx);
    var weight = along * (1 - smoothstep(430, 640, dx));
    return weight > 0.01 ? { height: wall, weight: weight } : null;
  }

  // Terrain height in metres; <= 0 is under the sea.
  function terrainHeight(x, z) {
    var h = -26;
    for (var i = 0; i < ISLANDS.length; i++) {
      var isle = ISLANDS[i];
      var dx = x - isle.x, dz = z - isle.z;
      var d2 = (dx * dx + dz * dz) / (isle.spread * isle.spread);
      if (d2 < 4) {
        var bump = isle.height * Math.exp(-d2 * 1.35);
        bump *= 1 + ridgeNoise(x, z) * 0.28 * Math.min(1, bump / 90);
        if (bump - 26 > h) h = bump - 26;
      }
    }
    // Flatten a shelf for the runway and village so landing is fair.
    var rx = Math.abs(x - RUNWAY.x), rz = Math.abs(z - RUNWAY.z);
    var shelf = smoothstep(430, 180, Math.max(rx * 1.6, rz));
    if (shelf > 0) h = h * (1 - shelf) + RUNWAY.elevation * shelf;
    // Carve Harbour Canyon over the island's north slope.
    var canyon = canyonProfile(x, z);
    if (canyon) h = h * (1 - canyon.weight) + canyon.height * canyon.weight;
    return h;
  }

  function smoothstep(edge0, edge1, v) {
    var t = Math.min(1, Math.max(0, (v - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  function isOverRunway(x, z, margin) {
    var m = margin || 0;
    return Math.abs(x - RUNWAY.x) <= RUNWAY.width / 2 + m &&
           Math.abs(z - RUNWAY.z) <= RUNWAY.length / 2 + m;
  }

  // Scattered set dressing, generated once: pines on the slopes, village
  // houses with lit windows, and fishing boats with sails on the strait.
  function buildScenery() {
    var rand = seeded(20261219);
    var trees = [], houses = [], boats = [], rocks = [], bushes = [], i, x, z, h;
    for (i = 0; i < 3200 && trees.length < 950; i++) {
      x = (rand() * 2 - 1) * 2900;
      z = (rand() * 2 - 1) * 2900;
      h = terrainHeight(x, z);
      if (h > 12 && h < 170 && !isOverRunway(x, z, 90)) {
        trees.push({ x: x, z: z, y: h, size: 11 + rand() * 16, tone: rand() });
      }
    }
    // Boulders on the slopes and shore, bushes in the meadows: the
    // small stuff that keeps a hillside from reading as bare facets.
    for (i = 0; i < 1400 && rocks.length < 260; i++) {
      x = (rand() * 2 - 1) * 2900;
      z = (rand() * 2 - 1) * 2900;
      h = terrainHeight(x, z);
      if (h > 1 && h < 330 && !isOverRunway(x, z, 80)) {
        rocks.push({
          x: x, z: z, y: h, size: 5 + rand() * 13,
          squash: 0.45 + rand() * 0.5, tone: rand()
        });
      }
    }
    for (i = 0; i < 1600 && bushes.length < 420; i++) {
      x = (rand() * 2 - 1) * 2800;
      z = (rand() * 2 - 1) * 2800;
      h = terrainHeight(x, z);
      if (h > 8 && h < 120 && !isOverRunway(x, z, 80)) {
        bushes.push({ x: x, z: z, y: h, size: 4 + rand() * 7, tone: rand() });
      }
    }
    for (i = 0; i < 46; i++) {
      var angle = rand() * Math.PI * 2, dist = 40 + rand() * 260;
      x = VILLAGE.x + Math.cos(angle) * dist;
      z = VILLAGE.z + Math.sin(angle) * dist * 0.72;
      h = terrainHeight(x, z);
      if (h > 6 && !isOverRunway(x, z, 70)) {
        houses.push({
          x: x, z: z, y: h, w: 16 + rand() * 14, d: 14 + rand() * 12,
          hgt: 10 + rand() * 9, rot: rand() * Math.PI, lit: rand()
        });
      }
    }
    for (i = 0; i < 26; i++) {
      x = (rand() * 2 - 1) * 2700;
      z = (rand() * 2 - 1) * 2700;
      if (terrainHeight(x, z) < -8) {
        boats.push({ x: x, z: z, rot: rand() * Math.PI * 2, drift: 0.6 + rand() });
      }
    }
    return { trees: trees, houses: houses, boats: boats, rocks: rocks, bushes: bushes };
  }

  global.DuskWorld = {
    WORLD_RADIUS: WORLD_RADIUS,
    ISLANDS: ISLANDS,
    RUNWAY: RUNWAY,
    RINGS: RINGS,
    LIGHTHOUSE: LIGHTHOUSE,
    VILLAGE: VILLAGE,
    terrainHeight: terrainHeight,
    canyonCentreX: canyonCentreX,
    isOverRunway: isOverRunway,
    buildScenery: buildScenery
  };
})(window);
