/*
 * renderer.js — a small hand-written 3D polygon renderer on Canvas 2D.
 * It projects the archipelago (terrain, sea, runway, rings, lighthouse,
 * village, trees, boats, clouds) from a chase or cockpit camera and
 * paints it back-to-front in sunset light. No libraries, no images.
 */
(function (global) {
  "use strict";

  var DEG = Math.PI / 180;
  var SUN_DIR = normalize({ x: -0.62, y: 0.16, z: -0.77 }); // low in the NW

  function normalize(v) {
    var len = Math.hypot(v.x, v.y, v.z) || 1;
    return { x: v.x / len, y: v.y / len, z: v.z / len };
  }
  function sub(a, b) { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z }; }
  function cross(a, b) {
    return {
      x: a.y * b.z - a.z * b.y,
      y: a.z * b.x - a.x * b.z,
      z: a.x * b.y - a.y * b.x
    };
  }
  function dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
  function mixColor(c1, c2, t) {
    return [
      Math.round(c1[0] + (c2[0] - c1[0]) * t),
      Math.round(c1[1] + (c2[1] - c1[1]) * t),
      Math.round(c1[2] + (c2[2] - c1[2]) * t)
    ];
  }
  function css(c, alpha) {
    return "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," +
      (alpha === undefined ? 1 : alpha) + ")";
  }

  function createRenderer(canvas, world, scenery) {
    var ctx = canvas.getContext("2d");
    var W = canvas.width, H = canvas.height;
    var focal = H * 1.05;
    var cam = { pos: { x: 0, y: 0, z: 0 }, right: null, up: null, fwd: null };
    var time = 0;

    // Precompute the terrain grid once; heights never change.
    var STEP = 90, EXTENT = 3450;
    var grid = [];
    for (var gz = -EXTENT; gz <= EXTENT; gz += STEP) {
      var row = [];
      for (var gx = -EXTENT; gx <= EXTENT; gx += STEP) {
        row.push(Math.max(-4, world.terrainHeight(gx, gz)));
      }
      grid.push(row);
    }
    var clouds = [];
    for (var i = 0; i < 34; i++) {
      var a = i * 2.39996; // golden-angle scatter
      clouds.push({
        x: Math.cos(a) * (900 + (i * 173) % 2600),
        y: 520 + (i * 67) % 300,
        z: Math.sin(a) * (900 + (i * 211) % 2600),
        size: 90 + (i * 53) % 130
      });
    }

    function placeCamera(plane, mode) {
      var fwd = global.DuskFlight.forwardVector(plane);
      var look, pos;
      if (mode === "cockpit") {
        pos = { x: plane.x, y: plane.y + 2.4, z: plane.z };
        look = {
          x: pos.x + fwd.x * 100, y: pos.y + fwd.y * 100 - 4,
          z: pos.z + fwd.z * 100
        };
      } else {
        // Chase: behind and above, easing with the bank so turns feel alive.
        var back = 46, up = 15;
        pos = {
          x: plane.x - fwd.x * back,
          y: plane.y - fwd.y * back * 0.55 + up,
          z: plane.z - fwd.z * back
        };
        look = {
          x: plane.x + fwd.x * 90, y: plane.y + fwd.y * 90 + 2,
          z: plane.z + fwd.z * 90
        };
      }
      cam.pos = pos;
      cam.fwd = normalize(sub(look, pos));
      cam.right = normalize(cross(cam.fwd, { x: 0, y: 1, z: 0 }));
      cam.up = cross(cam.right, cam.fwd);
      // Roll the whole view with the wings (less in chase, full in cockpit).
      var roll = plane.rollDeg * DEG * (mode === "cockpit" ? 0.92 : 0.55);
      var cosR = Math.cos(roll), sinR = Math.sin(roll);
      var r = cam.right, u = cam.up;
      cam.right = {
        x: r.x * cosR + u.x * sinR,
        y: r.y * cosR + u.y * sinR,
        z: r.z * cosR + u.z * sinR
      };
      cam.up = {
        x: u.x * cosR - r.x * sinR,
        y: u.y * cosR - r.y * sinR,
        z: u.z * cosR - r.z * sinR
      };
    }

    function project(p) {
      var d = sub(p, cam.pos);
      var cz = dot(d, cam.fwd);
      if (cz < 1.5) return null;
      return {
        x: W / 2 + (dot(d, cam.right) / cz) * focal,
        y: H / 2 - (dot(d, cam.up) / cz) * focal,
        depth: cz
      };
    }

    // Clip a 3D polygon against the near plane, then fill it.
    function polygon(points, fill, stroke) {
      var clipped = [];
      for (var i = 0; i < points.length; i++) {
        var a = points[i], b = points[(i + 1) % points.length];
        var da = dot(sub(a, cam.pos), cam.fwd) - 2;
        var db = dot(sub(b, cam.pos), cam.fwd) - 2;
        if (da >= 0) clipped.push(a);
        if ((da >= 0) !== (db >= 0)) {
          var t = da / (da - db);
          clipped.push({
            x: a.x + (b.x - a.x) * t,
            y: a.y + (b.y - a.y) * t,
            z: a.z + (b.z - a.z) * t
          });
        }
      }
      if (clipped.length < 3) return;
      ctx.beginPath();
      for (var j = 0; j < clipped.length; j++) {
        var s = project(clipped[j]);
        if (!s) return;
        if (j === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y);
      }
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
    }

    function fogMix(color, depth) {
      var t = Math.min(1, Math.max(0, (depth - 900) / 3600));
      return mixColor(color, [242, 150, 105], t * 0.72);
    }

    function terrainColor(h, slope, shade) {
      var base;
      if (h < 2.2) base = [246, 196, 128];        // bright wet sand
      else if (h < 46) base = [74, 158, 74];      // bold meadow green
      else if (h < 95) base = [34, 112, 66];      // deep pine forest
      else if (h < 150) base = [150, 92, 70];     // terracotta cliff band
      else if (h < 210) base = [196, 128, 88];    // sun-baked ochre crag
      else base = [238, 205, 190];                // rose-lit summit
      // Steep faces read as layered canyon strata, alternating warm bands
      // by height so a cliff face never melts into the meadow above it.
      if ((slope > 0.3 && h > 20) || h > 130) {
        var band = Math.floor(h / 34) % 3;
        var strata = [[186, 102, 62], [146, 76, 56], [214, 138, 84]][band];
        base = mixColor(base, strata, 0.88);
      }
      var lit = 0.55 + shade * 0.62;
      return [
        Math.min(255, base[0] * lit * 1.12),
        Math.min(255, base[1] * lit),
        Math.min(255, base[2] * lit * 0.94)
      ];
    }

    function drawSky() {
      var grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, "#241a4d");
      grad.addColorStop(0.34, "#5b2a63");
      grad.addColorStop(0.58, "#b34a6b");
      grad.addColorStop(0.76, "#f07f52");
      grad.addColorStop(1, "#f7b267");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // Early stars up high.
      ctx.fillStyle = "rgba(255,244,214,0.75)";
      for (var i = 0; i < 70; i++) {
        var sx = (i * 197.3) % W, sy = (i * 89.7) % (H * 0.34);
        ctx.globalAlpha = 0.25 + ((i * 37) % 10) / 16;
        ctx.fillRect(sx, sy, 2, 2);
      }
      ctx.globalAlpha = 1;

      // The sun, wherever the camera points.
      var sunPos = {
        x: cam.pos.x + SUN_DIR.x * 6000,
        y: cam.pos.y + SUN_DIR.y * 6000,
        z: cam.pos.z + SUN_DIR.z * 6000
      };
      var s = project(sunPos);
      if (s) {
        var glow = ctx.createRadialGradient(s.x, s.y, 4, s.x, s.y, 340);
        glow.addColorStop(0, "rgba(255,214,140,0.95)");
        glow.addColorStop(0.18, "rgba(255,166,88,0.55)");
        glow.addColorStop(1, "rgba(255,140,80,0)");
        ctx.fillStyle = glow;
        ctx.fillRect(s.x - 340, s.y - 340, 680, 680);
        ctx.beginPath();
        ctx.arc(s.x, s.y, 34, 0, Math.PI * 2);
        ctx.fillStyle = "#ffe3a3";
        ctx.fill();
      }
    }

    function drawSea() {
      var cells = [];
      var SEA_STEP = 420, SEA_EXTENT = 5200;
      for (var z = -SEA_EXTENT; z < SEA_EXTENT; z += SEA_STEP) {
        for (var x = -SEA_EXTENT; x < SEA_EXTENT; x += SEA_STEP) {
          var cx = x + SEA_STEP / 2, cz = z + SEA_STEP / 2;
          var d = sub({ x: cx, y: 0, z: cz }, cam.pos);
          var depth = dot(d, cam.fwd);
          if (depth < -200) continue;
          cells.push({ x: x, z: z, depth: depth, dist: Math.hypot(d.x, d.z) });
        }
      }
      cells.sort(function (a, b) { return b.depth - a.depth; });
      cells.forEach(function (cell) {
        var near = Math.max(0, 1 - cell.dist / 5200);
        // Deep teal strait: the cool water is the contrast foil for the
        // warm cliffs, and the channel between islands guides the eye.
        var base = mixColor([24, 96, 128], [16, 64, 104], near);
        // Sun glitter path toward the NW.
        var toCell = normalize({ x: cell.x - cam.pos.x, y: 0, z: cell.z - cam.pos.z });
        var glitter = Math.max(0, dot(toCell, normalize({ x: SUN_DIR.x, y: 0, z: SUN_DIR.z })));
        var sparkle = Math.pow(glitter, 9) *
          (0.55 + 0.45 * Math.sin(time * 2.4 + cell.x * 0.05 + cell.z * 0.07));
        base = mixColor(base, [255, 170, 96], Math.min(0.75, sparkle));
        var s = SEA_STEP;
        polygon([
          { x: cell.x, y: 0, z: cell.z }, { x: cell.x + s, y: 0, z: cell.z },
          { x: cell.x + s, y: 0, z: cell.z + s }, { x: cell.x, y: 0, z: cell.z + s }
        ], css(fogMix(base, cell.depth)));
      });
    }

    function drawTerrain() {
      var quads = [];
      var n = grid.length;
      for (var j = 0; j < n - 1; j++) {
        for (var i = 0; i < n - 1; i++) {
          var x = -EXTENT + i * STEP, z = -EXTENT + j * STEP;
          var h00 = grid[j][i], h10 = grid[j][i + 1];
          var h01 = grid[j + 1][i], h11 = grid[j + 1][i + 1];
          if (h00 <= 0 && h10 <= 0 && h01 <= 0 && h11 <= 0) continue;
          var centre = { x: x + STEP / 2, y: (h00 + h10 + h01 + h11) / 4, z: z + STEP / 2 };
          var depth = dot(sub(centre, cam.pos), cam.fwd);
          if (depth < -STEP) continue;
          quads.push({ x: x, z: z, h00: h00, h10: h10, h01: h01, h11: h11, depth: depth });
        }
      }
      quads.sort(function (a, b) { return b.depth - a.depth; });
      quads.forEach(function (q) {
        var hAvg = (q.h00 + q.h10 + q.h01 + q.h11) / 4;
        var slope = Math.max(Math.abs(q.h10 - q.h00), Math.abs(q.h01 - q.h00)) / STEP;
        var normal = normalize({
          x: (q.h00 - q.h10) / STEP, y: 1, z: (q.h00 - q.h01) / STEP
        });
        var shade = Math.max(0, dot(normal, SUN_DIR));
        var vary = 0.94 + ((Math.sin(q.x * 12.9898 + q.z * 78.233) * 43758.5453) % 1 + 1) % 1 * 0.12;
        var tc = terrainColor(hAvg, slope, shade);
        var color = fogMix([tc[0] * vary, tc[1] * vary, tc[2] * vary], q.depth);
        polygon([
          { x: q.x, y: q.h00, z: q.z },
          { x: q.x + STEP, y: q.h10, z: q.z },
          { x: q.x + STEP, y: q.h11, z: q.z + STEP },
          { x: q.x, y: q.h01, z: q.z + STEP }
        ], css(color));
      });
    }

    // A bright river winds down Harbour Isle to the north shore: a cool
    // ribbon through the warm fields that pulls the eye toward the first
    // ring and gives low flying a line to follow.
    function drawRiver() {
      // The river runs down the canyon floor, under the flight path to
      // Harbour Gate: a bright blue ribbon between the terracotta walls.
      var path = [];
      for (var i = 0; i <= 30; i++) {
        var z = -230 - i * 32;
        path.push({ x: world.canyonCentreX(z), z: z });
      }
      for (var pass = 0; pass < 2; pass++) {
        var halfWidth = pass === 0 ? 34 : 22;
        for (var j = 0; j < path.length - 1; j++) {
          var a = path[j], b = path[j + 1];
          var dx = b.x - a.x, dz = b.z - a.z;
          var len = Math.hypot(dx, dz) || 1;
          var nx = -dz / len * halfWidth, nz = dx / len * halfWidth;
          function bank(p, sign) {
            return {
              x: p.x + nx * sign,
              y: Math.max(2, world.terrainHeight(p.x, p.z)) + 1.4,
              z: p.z + nz * sign
            };
          }
          polygon([bank(a, 1), bank(b, 1), bank(b, -1), bank(a, -1)],
            pass === 0 ? "rgba(240,205,150,0.9)" : "rgba(38,176,224,0.95)");
        }
      }
    }

    function drawRunway() {
      var r = world.RUNWAY, y = r.elevation + 0.4;
      var hw = r.width / 2, hl = r.length / 2;
      polygon([
        { x: r.x - hw, y: y, z: r.z - hl }, { x: r.x + hw, y: y, z: r.z - hl },
        { x: r.x + hw, y: y, z: r.z + hl }, { x: r.x - hw, y: y, z: r.z + hl }
      ], "#33313e");
      // Centreline dashes and threshold bars.
      ctx.fillStyle = "#f5ecd7";
      for (var d = -hl + 30; d < hl - 20; d += 56) {
        polygon([
          { x: r.x - 1.6, y: y + 0.2, z: r.z + d },
          { x: r.x + 1.6, y: y + 0.2, z: r.z + d },
          { x: r.x + 1.6, y: y + 0.2, z: r.z + d + 30 },
          { x: r.x - 1.6, y: y + 0.2, z: r.z + d + 30 }
        ], "#f5ecd7");
      }
      [-hl + 14, hl - 14].forEach(function (off) {
        for (var b = -3; b <= 3; b++) {
          if (b === 0) continue;
          polygon([
            { x: r.x + b * 6 - 1.8, y: y + 0.2, z: r.z + off - 11 },
            { x: r.x + b * 6 + 1.8, y: y + 0.2, z: r.z + off - 11 },
            { x: r.x + b * 6 + 1.8, y: y + 0.2, z: r.z + off + 11 },
            { x: r.x + b * 6 - 1.8, y: y + 0.2, z: r.z + off + 11 }
          ], "#f5ecd7");
        }
      });
      // Edge lights and the approach light bar to the south.
      glowDots(edgeLightPositions(r), "#ffd98a", 3.2);
      var approach = [];
      for (var k = 1; k <= 6; k++) {
        approach.push({ x: r.x, y: r.elevation + 1, z: r.z + hl + k * 42 });
      }
      glowDots(approach, "#fff3c4", 3.6);
    }

    function edgeLightPositions(r) {
      var pts = [];
      for (var d = -r.length / 2; d <= r.length / 2; d += 52) {
        pts.push({ x: r.x - r.width / 2 - 3, y: r.elevation + 1.2, z: r.z + d });
        pts.push({ x: r.x + r.width / 2 + 3, y: r.elevation + 1.2, z: r.z + d });
      }
      return pts;
    }

    function glowDots(points, color, radius) {
      points.forEach(function (p) {
        var s = project(p);
        if (!s) return;
        var r = Math.max(1.4, radius * 60 / Math.max(30, s.depth));
        var grad = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r * 3);
        grad.addColorStop(0, color);
        grad.addColorStop(1, "rgba(255,190,90,0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(s.x, s.y, r * 3, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    function drawRings(run) {
      world.RINGS.forEach(function (ring, index) {
        var state = index < run.ringIndex ? "done"
          : index === run.ringIndex && run.stage === "rings" ? "next" : "later";
        var h = ring.headingDeg * DEG;
        var right = { x: Math.cos(h), y: 0, z: Math.sin(h) };
        var pts = [];
        for (var i = 0; i <= 40; i++) {
          var a = (i / 40) * Math.PI * 2;
          pts.push({
            x: ring.x + right.x * Math.cos(a) * ring.radius,
            y: ring.y + Math.sin(a) * ring.radius,
            z: ring.z + right.z * Math.cos(a) * ring.radius
          });
        }
        var centre = project(ring);
        if (!centre) return;
        if (state === "next") {
          // A translucent cyan disc plus a light pillar to the sky, so the
          // target is unmissable even across the strait or in a thumbnail.
          polygon(pts, "rgba(64,224,255,0.13)");
          var pillarTop = project({ x: ring.x, y: ring.y + 520, z: ring.z });
          var pillarBase = project({ x: ring.x, y: Math.max(0, ring.y - ring.radius), z: ring.z });
          if (pillarTop && pillarBase) {
            var pillarGrad = ctx.createLinearGradient(pillarBase.x, pillarBase.y, pillarTop.x, pillarTop.y);
            pillarGrad.addColorStop(0, "rgba(64,224,255,0.34)");
            pillarGrad.addColorStop(1, "rgba(64,224,255,0)");
            ctx.strokeStyle = pillarGrad;
            ctx.lineWidth = Math.max(3, 2600 / Math.max(60, centre.depth));
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(pillarBase.x, pillarBase.y);
            ctx.lineTo(pillarTop.x, pillarTop.y);
            ctx.stroke();
          }
        }
        // The hoop itself, stroked twice for the next ring: a fat glowing
        // cyan outer ring and a thin white-hot inner ring inside it.
        var pulse = 0.82 + 0.18 * Math.sin(time * 3.2);
        var hoopPasses = state === "next"
          ? [{ scale: 1, width: Math.max(5, 900 / Math.max(40, centre.depth)) * pulse,
               style: "rgba(48,216,255,0.98)", blur: 26 },
             { scale: 0.86, width: Math.max(2, 300 / Math.max(40, centre.depth)),
               style: "rgba(240,253,255,0.95)", blur: 10 }]
          : [{ scale: 1, width: Math.max(1.6, 220 / Math.max(40, centre.depth)),
               style: state === "done" ? "rgba(110,230,160,0.5)" : "rgba(255,196,96,0.55)",
               blur: 6 }];
        hoopPasses.forEach(function (pass) {
          ctx.beginPath();
          var started = false;
          pts.forEach(function (p) {
            var scaled = {
              x: ring.x + (p.x - ring.x) * pass.scale,
              y: ring.y + (p.y - ring.y) * pass.scale,
              z: ring.z + (p.z - ring.z) * pass.scale
            };
            var s = project(scaled);
            if (!s) return;
            if (!started) { ctx.moveTo(s.x, s.y); started = true; }
            else ctx.lineTo(s.x, s.y);
          });
          ctx.lineWidth = pass.width;
          ctx.strokeStyle = pass.style;
          ctx.shadowColor = pass.style;
          ctx.shadowBlur = pass.blur;
          ctx.stroke();
          ctx.shadowBlur = 0;
        });
        // Lamps around the hoop and a chevron at its heart pointing the
        // way through, so the ring reads at a glance.
        if (state === "next") {
          var lamps = pts.filter(function (_, i) { return i % 4 === 0; });
          glowDots(lamps, "#bffbff", 3.4);
          var chev = Math.max(7, 5200 / Math.max(60, centre.depth));
          ctx.strokeStyle = "rgba(240,253,255,0.92)";
          ctx.lineWidth = Math.max(2, chev * 0.22);
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(centre.x - chev, centre.y - chev * 0.7);
          ctx.lineTo(centre.x, centre.y + chev * 0.35);
          ctx.lineTo(centre.x + chev, centre.y - chev * 0.7);
          ctx.stroke();
        }
      });
    }

    function drawLighthouse() {
      var base = world.LIGHTHOUSE;
      var groundY = Math.max(0, world.terrainHeight(base.x, base.z));
      var height = 64, segments = 10;
      for (var band = 0; band < 4; band++) {
        var y0 = groundY + (height / 4) * band;
        var y1 = groundY + (height / 4) * (band + 1);
        var r0 = 13 - band * 1.6, r1 = 13 - (band + 1) * 1.6;
        for (var i = 0; i < segments; i++) {
          var a0 = (i / segments) * Math.PI * 2;
          var a1 = ((i + 1) / segments) * Math.PI * 2;
          var shade = 0.55 + 0.45 * Math.max(0, Math.cos(a0 + 2.2));
          var col = band % 2 === 0
            ? [Math.round(238 * shade), Math.round(232 * shade), Math.round(220 * shade)]
            : [Math.round(196 * shade), Math.round(62 * shade), Math.round(58 * shade)];
          polygon([
            { x: base.x + Math.cos(a0) * r0, y: y0, z: base.z + Math.sin(a0) * r0 },
            { x: base.x + Math.cos(a1) * r0, y: y0, z: base.z + Math.sin(a1) * r0 },
            { x: base.x + Math.cos(a1) * r1, y: y1, z: base.z + Math.sin(a1) * r1 },
            { x: base.x + Math.cos(a0) * r1, y: y1, z: base.z + Math.sin(a0) * r1 }
          ], css(col));
        }
      }
      var lamp = { x: base.x, y: groundY + height + 6, z: base.z };
      // Rotating beam.
      var beamAngle = time * 0.55;
      var beamEnd = {
        x: lamp.x + Math.cos(beamAngle) * 620,
        y: lamp.y - 26,
        z: lamp.z + Math.sin(beamAngle) * 620
      };
      var ls = project(lamp), bs = project(beamEnd);
      if (ls && bs) {
        var grad = ctx.createLinearGradient(ls.x, ls.y, bs.x, bs.y);
        grad.addColorStop(0, "rgba(255,240,190,0.5)");
        grad.addColorStop(1, "rgba(255,240,190,0)");
        ctx.strokeStyle = grad;
        ctx.lineWidth = Math.max(2, 900 / Math.max(60, ls.depth));
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(ls.x, ls.y);
        ctx.lineTo(bs.x, bs.y);
        ctx.stroke();
      }
      glowDots([lamp], "#fff6cf", 6);
    }

    function drawScenery() {
      var items = [];
      scenery.trees.forEach(function (t) {
        var depth = dot(sub(t, cam.pos), cam.fwd);
        if (depth > 0 && depth < 2600) items.push({ kind: "tree", o: t, depth: depth });
      });
      scenery.houses.forEach(function (hs) {
        var depth = dot(sub(hs, cam.pos), cam.fwd);
        if (depth > 0 && depth < 3000) items.push({ kind: "house", o: hs, depth: depth });
      });
      scenery.boats.forEach(function (b) {
        var p = { x: b.x, y: 0, z: b.z };
        var depth = dot(sub(p, cam.pos), cam.fwd);
        if (depth > 0 && depth < 3200) items.push({ kind: "boat", o: b, depth: depth });
      });
      items.sort(function (a, b) { return b.depth - a.depth; });
      items.forEach(function (item) {
        if (item.kind === "tree") drawTree(item.o);
        else if (item.kind === "house") drawHouse(item.o);
        else drawBoat(item.o);
      });
    }

    function drawTree(tree) {
      var s = project({ x: tree.x, y: tree.y, z: tree.z });
      if (!s) return;
      var hPx = (tree.size / s.depth) * focal;
      if (hPx < 2) return;
      var wPx = hPx * 0.42;
      var green = tree.tone > 0.5 ? "#2e5d43" : "#3c6e4a";
      ctx.fillStyle = green;
      ctx.beginPath();
      ctx.moveTo(s.x, s.y - hPx);
      ctx.lineTo(s.x - wPx, s.y);
      ctx.lineTo(s.x + wPx, s.y);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(255,170,110,0.35)";
      ctx.beginPath();
      ctx.moveTo(s.x, s.y - hPx);
      ctx.lineTo(s.x - wPx, s.y);
      ctx.lineTo(s.x, s.y);
      ctx.closePath();
      ctx.fill();
    }

    function drawHouse(house) {
      var cos = Math.cos(house.rot), sin = Math.sin(house.rot);
      function corner(dx, dy, dz) {
        return {
          x: house.x + dx * cos - dz * sin,
          y: house.y + dy,
          z: house.z + dx * sin + dz * cos
        };
      }
      var w = house.w / 2, d = house.d / 2, hgt = house.hgt;
      var walls = house.lit > 0.5 ? "#e8d9c0" : "#d9c3a5";
      polygon([corner(-w, 0, d), corner(w, 0, d), corner(w, hgt, d), corner(-w, hgt, d)], walls);
      polygon([corner(w, 0, d), corner(w, 0, -d), corner(w, hgt, -d), corner(w, hgt, d)], "#c9ae8d");
      polygon([corner(-w - 2, hgt, d + 2), corner(w + 2, hgt, d + 2),
               corner(0, hgt + hgt * 0.62, 0)], "#8a4a44");
      polygon([corner(w + 2, hgt, d + 2), corner(w + 2, hgt, -d - 2),
               corner(0, hgt + hgt * 0.62, 0)], "#74403c");
      polygon([corner(w + 2, hgt, -d - 2), corner(-w - 2, hgt, -d - 2),
               corner(0, hgt + hgt * 0.62, 0)], "#653832");
      // One warm window glowing against the dusk.
      var win = project(corner(0, hgt * 0.55, d + 0.3));
      if (win && win.depth < 1400) {
        ctx.fillStyle = "rgba(255,205,110,0.95)";
        var s = Math.max(1.6, 260 / win.depth);
        ctx.fillRect(win.x - s / 2, win.y - s / 2, s, s);
      }
    }

    function drawBoat(boat) {
      var bob = Math.sin(time * 0.9 + boat.x * 0.01) * 0.7;
      var hull = project({ x: boat.x, y: 1 + bob, z: boat.z });
      if (!hull) return;
      var scale = focal / hull.depth;
      var len = 17 * scale, mast = 21 * scale;
      if (len < 3) return;
      var dir = Math.cos(boat.rot) >= 0 ? 1 : -1;
      ctx.fillStyle = "#5a3d33";
      ctx.beginPath();
      ctx.moveTo(hull.x - len / 2, hull.y);
      ctx.lineTo(hull.x + len / 2, hull.y);
      ctx.lineTo(hull.x + len / 3, hull.y + len * 0.22);
      ctx.lineTo(hull.x - len / 3, hull.y + len * 0.22);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(250,240,224,0.96)";
      ctx.beginPath();
      ctx.moveTo(hull.x, hull.y - mast);
      ctx.lineTo(hull.x, hull.y - 2);
      ctx.lineTo(hull.x + dir * len * 0.55, hull.y - 2);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(255,190,130,0.5)";
      ctx.beginPath();
      ctx.moveTo(hull.x, hull.y - mast);
      ctx.lineTo(hull.x, hull.y - 2);
      ctx.lineTo(hull.x - dir * len * 0.34, hull.y - 2);
      ctx.closePath();
      ctx.fill();
    }

    function drawClouds() {
      clouds.forEach(function (cloud, ci) {
        var drift = (time * 6) % 40;
        var s = project({ x: cloud.x + drift, y: cloud.y, z: cloud.z });
        if (!s) return;
        var w = (cloud.size / s.depth) * focal;
        if (w < 14 || s.x < -w * 1.6 || s.x > W + w * 1.6 || s.y < -80) return;
        // A cluster of soft puffs, lit pink on top, violet underneath.
        for (var i = 0; i < 7; i++) {
          var off = (i - 3) * w * 0.26;
          var puffR = w * (0.34 - Math.abs(i - 3) * 0.045) *
            (0.85 + ((ci * 7 + i * 13) % 10) / 34);
          ctx.fillStyle = "rgba(146,84,128,0.30)";
          ellipse(s.x + off, s.y + puffR * 0.34, puffR, puffR * 0.52);
          ctx.fillStyle = "rgba(255,183,154,0.36)";
          ellipse(s.x + off, s.y, puffR, puffR * 0.56);
          ctx.fillStyle = "rgba(255,222,182,0.30)";
          ellipse(s.x + off - puffR * 0.18, s.y - puffR * 0.2,
            puffR * 0.66, puffR * 0.36);
        }
      });
    }

    function ellipse(x, y, rx, ry) {
      ctx.beginPath();
      ctx.ellipse(x, y, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
      ctx.fill();
    }

    return {
      ctx: ctx, width: W, height: H, focal: focal,
      project: project,
      polygon: polygon,
      camera: function () { return cam; },
      drawWorld: function (plane, run, mode, now) {
        time = now;
        placeCamera(plane, mode);
        drawSky();
        drawSea();
        drawTerrain();
        drawRiver();
        drawRunway();
        drawScenery();
        drawLighthouse();
        drawRings(run);
        drawClouds();
      }
    };
  }

  global.DuskRenderer = { createRenderer: createRenderer };
})(window);
