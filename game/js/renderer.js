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
    // Supersample: draw everything at 1.5x into an offscreen canvas in
    // logical 1280x720 coordinates, then present() downsamples it onto
    // the visible canvas. Edges, HUD text and ring hoops come out
    // anti-aliased instead of stair-stepped.
    var SS = 1.5;
    var W = canvas.width, H = canvas.height;
    var renderCanvas = document.createElement("canvas");
    renderCanvas.width = Math.round(W * SS);
    renderCanvas.height = Math.round(H * SS);
    var ctx = renderCanvas.getContext("2d");
    ctx.setTransform(SS, 0, 0, SS, 0, 0);
    var visibleCtx = canvas.getContext("2d");
    var focal = H * 1.05;
    var cam = { pos: { x: 0, y: 0, z: 0 }, right: null, up: null, fwd: null };
    var time = 0;

    // Precompute the terrain grid once; heights never change.
    var STEP = 58, EXTENT = 3450;
    var grid = [];
    for (var gz = -EXTENT; gz <= EXTENT; gz += STEP) {
      var row = [];
      for (var gx = -EXTENT; gx <= EXTENT; gx += STEP) {
        row.push(Math.max(-4, world.terrainHeight(gx, gz)));
      }
      grid.push(row);
    }
    var clouds = [];
    for (var i = 0; i < 46; i++) {
      var a = i * 2.39996; // golden-angle scatter
      clouds.push({
        x: Math.cos(a) * (900 + (i * 173) % 2600),
        y: 520 + (i * 67) % 300,
        z: Math.sin(a) * (900 + (i * 211) % 2600),
        size: 90 + (i * 53) % 130
      });
    }

    // Terrain triangles with static colour, precomputed once: heights,
    // normals and shading never change, only fog and depth do.
    var terrainTris = null;
    function buildTerrainTris() {
      terrainTris = [];
      var n = grid.length;
      for (var j = 0; j < n - 1; j++) {
        for (var i = 0; i < n - 1; i++) {
          var x = -EXTENT + i * STEP, z = -EXTENT + j * STEP;
          var h00 = grid[j][i], h10 = grid[j][i + 1];
          var h01 = grid[j + 1][i], h11 = grid[j + 1][i + 1];
          if (h00 <= 0 && h10 <= 0 && h01 <= 0 && h11 <= 0) continue;
          var p00 = { x: x, y: h00, z: z };
          var p10 = { x: x + STEP, y: h10, z: z };
          var p01 = { x: x, y: h01, z: z + STEP };
          var p11 = { x: x + STEP, y: h11, z: z + STEP };
          addTri(p00, p10, p11);
          addTri(p00, p11, p01);
        }
      }
      function addTri(a, b, c) {
        var normal = normalize(cross(sub(b, a), sub(c, a)));
        if (normal.y < 0) { normal.x *= -1; normal.y *= -1; normal.z *= -1; }
        var shade = Math.max(0, dot(normal, SUN_DIR));
        var cx = (a.x + b.x + c.x) / 3, cz = (a.z + b.z + c.z) / 3;
        terrainTris.push({
          pts: [a, b, c],
          centre: { x: cx, y: (a.y + b.y + c.y) / 3, z: cz },
          color: terrainColor((a.y + b.y + c.y) / 3,
            (1 - normal.y) * 1.6, shade, cx, cz),
          depth: 0
        });
      }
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
      // Fast path: everything comfortably in front of the camera.
      var allFront = true;
      for (var k = 0; k < points.length; k++) {
        if (dot(sub(points[k], cam.pos), cam.fwd) < 2) { allFront = false; break; }
      }
      if (allFront) {
        ctx.beginPath();
        for (var m = 0; m < points.length; m++) {
          var sp = project(points[m]);
          if (!sp) return;
          if (m === 0) ctx.moveTo(sp.x, sp.y); else ctx.lineTo(sp.x, sp.y);
        }
        ctx.closePath();
        if (fill) { ctx.fillStyle = fill; ctx.fill(); }
        if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
        return;
      }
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
      var t = Math.min(1, Math.max(0, (depth - 750) / 3100));
      return mixColor(color, [242, 150, 105], t * 0.78);
    }

    // Colour ramp by height: interpolated stops instead of hard bands,
    // so meadow melts into forest, forest into crag, crag into summit.
    var RAMP = [
      [-4, [232, 190, 138]], [2, [248, 205, 142]], [10, [196, 196, 116]],
      [26, [104, 172, 86]], [52, [66, 150, 78]], [86, [40, 118, 70]],
      [120, [92, 116, 72]], [152, [156, 98, 72]], [196, [198, 130, 88]],
      [250, [222, 164, 122]], [320, [242, 210, 188]], [420, [252, 232, 214]]
    ];
    function rampColor(h) {
      for (var i = 1; i < RAMP.length; i++) {
        if (h <= RAMP[i][0]) {
          var t = (h - RAMP[i - 1][0]) / (RAMP[i][0] - RAMP[i - 1][0]);
          return mixColor(RAMP[i - 1][1], RAMP[i][1],
            t * t * (3 - 2 * t));
        }
      }
      return RAMP[RAMP.length - 1][1];
    }

    function terrainColor(h, slope, shade, x, z) {
      var base = rampColor(h);
      // Steep faces: layered canyon strata, blended in smoothly by
      // slope and banded by a soft sine of height (no hard stripes).
      var steep = Math.min(1, Math.max(0, (slope - 0.22) / 0.5));
      if (h > 18 && steep > 0) {
        var bandT = 0.5 + 0.5 * Math.sin(h * 0.16 + Math.sin(x * 0.01 + z * 0.013) * 1.6);
        var strata = mixColor([148, 78, 56], [218, 142, 86], bandT);
        base = mixColor(base, strata, steep * 0.9);
      }
      // Surface grain: two scales of deterministic noise so grass and
      // rock never read as one flat fill.
      var grain = Math.sin(x * 0.11 + z * 0.07) * Math.sin(z * 0.13 - x * 0.05);
      var grain2 = Math.sin(x * 0.031 - z * 0.043) * Math.sin((x + z) * 0.021);
      var tint = 1 + grain * 0.045 + grain2 * 0.07;
      var lit = (0.52 + shade * 0.66) * tint;
      return [
        Math.min(255, base[0] * lit * 1.13),
        Math.min(255, base[1] * lit),
        Math.min(255, base[2] * lit * 0.93)
      ];
    }

    function drawSky() {
      var grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, "#1b1440");
      grad.addColorStop(0.2, "#3c2260");
      grad.addColorStop(0.42, "#6e2f68");
      grad.addColorStop(0.6, "#a84468");
      grad.addColorStop(0.74, "#dd6a5c");
      grad.addColorStop(0.88, "#f59a5e");
      grad.addColorStop(1, "#ffc078");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);

      // Early stars up high.
      for (var i = 0; i < 190; i++) {
        var sx = (i * 197.3 + (i % 7) * 31.7) % W;
        var sy = Math.pow(((i * 89.7) % 100) / 100, 1.6) * H * 0.46;
        var tw = 0.55 + 0.45 * Math.sin(time * (1 + (i % 5) * 0.4) + i * 1.7);
        ctx.globalAlpha = Math.max(0, (0.5 - sy / H) * 1.5) * tw *
          (0.35 + ((i * 37) % 10) / 14);
        ctx.fillStyle = i % 6 === 0 ? "#cfe4ff" : "#fff4d6";
        var sr = i % 11 === 0 ? 1.7 : 1.05;
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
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
      var SEA_STEP = 270, SEA_EXTENT = 5200;
      for (var z = -SEA_EXTENT; z < SEA_EXTENT; z += SEA_STEP) {
        for (var x = -SEA_EXTENT; x < SEA_EXTENT; x += SEA_STEP) {
          var cx = x + SEA_STEP / 2, cz = z + SEA_STEP / 2;
          var d = sub({ x: cx, y: 0, z: cz }, cam.pos);
          var depth = dot(d, cam.fwd);
          if (depth < -200) continue;
          if (depth > 0 && Math.abs(dot(d, cam.right)) > depth * 1.3 + 420) continue;
          cells.push({ x: x, z: z, depth: depth, dist: Math.hypot(d.x, d.z) });
        }
      }
      cells.sort(function (a, b) { return b.depth - a.depth; });
      cells.forEach(function (cell) {
        var near = Math.max(0, 1 - cell.dist / 5200);
        // Deep teal strait: the cool water is the contrast foil for the
        // warm cliffs, and the channel between islands guides the eye.
        // Shallow turquoise near the islands, deep indigo far out, with
        // a slow wave grain so the surface is never one flat fill.
        var shallow = Math.max(0, 1 - Math.hypot(cell.x, cell.z) / 3300);
        var base = mixColor([18, 58, 102], [30, 128, 146], shallow * shallow);
        var wave = Math.sin(cell.x * 0.018 + time * 0.7) *
                   Math.sin(cell.z * 0.021 - time * 0.5);
        base = mixColor(base, [86, 178, 196], 0.1 + wave * 0.07);
        void near;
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
      if (!terrainTris) buildTerrainTris();
      var visible = [];
      for (var i = 0; i < terrainTris.length; i++) {
        var t = terrainTris[i];
        var d = sub(t.centre, cam.pos);
        var depth = dot(d, cam.fwd);
        if (depth < -STEP) continue;
        if (depth > 0 &&
            (Math.abs(dot(d, cam.right)) > depth * 1.25 + 260 ||
             Math.abs(dot(d, cam.up)) > depth * 0.85 + 260)) continue;
        t.depth = depth;
        visible.push(t);
      }
      visible.sort(function (a, b) { return b.depth - a.depth; });
      for (var k = 0; k < visible.length; k++) {
        var tri = visible[k];
        polygon(tri.pts, css(fogMix(tri.color, tri.depth)));
      }
    }

    function drawRiver() {
      // The river runs down the canyon floor, under the flight path to
      // Harbour Gate: a bright blue ribbon between the terracotta walls.
      var path = [];
      for (var i = 0; i <= 62; i++) {
        var z = -215 - i * 16;
        path.push({ x: world.canyonCentreX(z), z: z });
      }
      // Passes: pale sand banks, sunlit water, then a bright centre
      // streak that shimmers as it flows.
      var passes = [
        { half: 36, color: function () { return "rgba(243,210,152,0.92)"; } },
        { half: 25, color: function (j) {
            var t = 0.5 + 0.5 * Math.sin(j * 0.55 - time * 1.6);
            var c = mixColor([26, 140, 196], [64, 196, 232], t);
            return css(c, 0.96);
          } },
        { half: 9, color: function (j) {
            var t = 0.5 + 0.5 * Math.sin(j * 0.9 - time * 2.6);
            return "rgba(190,240,255," + (0.16 + t * 0.3).toFixed(3) + ")";
          } }
      ];
      passes.forEach(function (pass) {
        for (var j = 0; j < path.length - 1; j++) {
          var a = path[j], b = path[j + 1];
          var dx = b.x - a.x, dz = b.z - a.z;
          var len = Math.hypot(dx, dz) || 1;
          var nx = -dz / len * pass.half, nz = dx / len * pass.half;
          var bank = function (p, sign) {
            return {
              x: p.x + nx * sign,
              y: Math.max(2, world.terrainHeight(p.x, p.z)) + 1.4,
              z: p.z + nz * sign
            };
          };
          polygon([bank(a, 1), bank(b, 1), bank(b, -1), bank(a, -1)],
            pass.color(j));
        }
      });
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
        if (depth > 0 && depth < 2150) items.push({ kind: "tree", o: t, depth: depth });
      });
      scenery.houses.forEach(function (hs) {
        var depth = dot(sub(hs, cam.pos), cam.fwd);
        if (depth > 0 && depth < 3000) items.push({ kind: "house", o: hs, depth: depth });
      });
      (scenery.rocks || []).forEach(function (r) {
        var depth = dot(sub(r, cam.pos), cam.fwd);
        if (depth > 0 && depth < 1750) items.push({ kind: "rock", o: r, depth: depth });
      });
      (scenery.bushes || []).forEach(function (b) {
        var depth = dot(sub(b, cam.pos), cam.fwd);
        if (depth > 0 && depth < 1500) items.push({ kind: "bush", o: b, depth: depth });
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
        else if (item.kind === "rock") drawRock(item.o);
        else if (item.kind === "bush") drawBush(item.o);
        else drawBoat(item.o);
      });
    }

    function drawTree(tree) {
      var s = project({ x: tree.x, y: tree.y, z: tree.z });
      if (!s) return;
      var hPx = (tree.size / s.depth) * focal;
      if (hPx < 2) return;
      var tones = ["#27543c", "#2e5d43", "#3c6e4a", "#4a7d4e", "#5d8a52"];
      var green = tones[Math.floor(tree.tone * tones.length) % tones.length];
      var warm = "rgba(255,170,110,0.30)";
      // Trunk first, so the canopy sits on something.
      ctx.strokeStyle = "rgba(84,56,40,0.9)";
      ctx.lineWidth = Math.max(1, hPx * 0.045);
      ctx.beginPath();
      ctx.moveTo(s.x, s.y);
      ctx.lineTo(s.x, s.y - hPx * 0.22);
      ctx.stroke();
      if (tree.tone > 0.78) {
        // Round broadleaf: three overlapping canopy blobs.
        ctx.fillStyle = green;
        ellipse(s.x, s.y - hPx * 0.62, hPx * 0.34, hPx * 0.3);
        ellipse(s.x - hPx * 0.2, s.y - hPx * 0.45, hPx * 0.24, hPx * 0.21);
        ellipse(s.x + hPx * 0.2, s.y - hPx * 0.45, hPx * 0.24, hPx * 0.21);
        ctx.fillStyle = warm;
        ellipse(s.x - hPx * 0.12, s.y - hPx * 0.72, hPx * 0.2, hPx * 0.16);
        return;
      }
      // Pine: three stacked tiers, sunlit on the left flank.
      for (var tier = 0; tier < 3; tier++) {
        var baseY = s.y - hPx * (0.12 + tier * 0.27);
        var apexY = baseY - hPx * 0.42;
        var halfW = hPx * (0.3 - tier * 0.075);
        ctx.fillStyle = green;
        ctx.beginPath();
        ctx.moveTo(s.x, apexY);
        ctx.lineTo(s.x - halfW, baseY);
        ctx.lineTo(s.x + halfW, baseY);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = warm;
        ctx.beginPath();
        ctx.moveTo(s.x, apexY);
        ctx.lineTo(s.x - halfW, baseY);
        ctx.lineTo(s.x, baseY);
        ctx.closePath();
        ctx.fill();
      }
    }

    function drawRock(rock) {
      var s = project({ x: rock.x, y: rock.y, z: rock.z });
      if (!s) return;
      var wPx = (rock.size / s.depth) * focal;
      if (wPx < 2) return;
      var hPx = wPx * rock.squash;
      var tones = ["#8a6a58", "#9a7a62", "#7a5c4e", "#a8896e"];
      ctx.fillStyle = tones[Math.floor(rock.tone * tones.length) % tones.length];
      ctx.beginPath();
      ctx.moveTo(s.x - wPx * 0.5, s.y);
      ctx.lineTo(s.x - wPx * 0.34, s.y - hPx * 0.72);
      ctx.lineTo(s.x - wPx * 0.05, s.y - hPx);
      ctx.lineTo(s.x + wPx * 0.3, s.y - hPx * 0.8);
      ctx.lineTo(s.x + wPx * 0.5, s.y - hPx * 0.3);
      ctx.lineTo(s.x + wPx * 0.42, s.y);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "rgba(255,190,130,0.38)";
      ctx.beginPath();
      ctx.moveTo(s.x - wPx * 0.34, s.y - hPx * 0.72);
      ctx.lineTo(s.x - wPx * 0.05, s.y - hPx);
      ctx.lineTo(s.x + wPx * 0.08, s.y - hPx * 0.35);
      ctx.lineTo(s.x - wPx * 0.12, s.y);
      ctx.lineTo(s.x - wPx * 0.5, s.y);
      ctx.closePath();
      ctx.fill();
    }

    function drawBush(bush) {
      var s = project({ x: bush.x, y: bush.y, z: bush.z });
      if (!s) return;
      var wPx = (bush.size / s.depth) * focal;
      if (wPx < 2) return;
      var tones = ["#3f7a4c", "#548c50", "#6da05a", "#87a856"];
      ctx.fillStyle = tones[Math.floor(bush.tone * tones.length) % tones.length];
      ellipse(s.x, s.y - wPx * 0.22, wPx * 0.5, wPx * 0.3);
      ellipse(s.x - wPx * 0.28, s.y - wPx * 0.14, wPx * 0.32, wPx * 0.2);
      ellipse(s.x + wPx * 0.28, s.y - wPx * 0.14, wPx * 0.32, wPx * 0.2);
      ctx.fillStyle = "rgba(255,190,120,0.28)";
      ellipse(s.x - wPx * 0.14, s.y - wPx * 0.34, wPx * 0.3, wPx * 0.16);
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
        // A cluster of soft puffs, lit pink on top, violet underneath,
        // each puff a radial gradient so the edges melt into the sky.
        for (var i = 0; i < 9; i++) {
          var off = (i - 4) * w * 0.21;
          var puffR = w * (0.36 - Math.abs(i - 4) * 0.04) *
            (0.82 + ((ci * 7 + i * 13) % 10) / 30);
          puff(s.x + off, s.y + puffR * 0.3, puffR, "146,84,128", 0.26);
          puff(s.x + off, s.y, puffR, "255,183,154", 0.34);
          puff(s.x + off - puffR * 0.16, s.y - puffR * 0.22,
            puffR * 0.68, "255,226,188", 0.34);
        }
      });
    }

    function puff(x, y, r, rgb, alpha) {
      var g = ctx.createRadialGradient(x, y, r * 0.08, x, y, r);
      g.addColorStop(0, "rgba(" + rgb + "," + alpha + ")");
      g.addColorStop(0.65, "rgba(" + rgb + "," + (alpha * 0.55).toFixed(3) + ")");
      g.addColorStop(1, "rgba(" + rgb + ",0)");
      ctx.fillStyle = g;
      ellipse(x, y, r, r * 0.55);
    }

    function ellipse(x, y, rx, ry) {
      ctx.beginPath();
      ctx.ellipse(x, y, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
      ctx.fill();
    }

    return {
      ctx: ctx, width: W, height: H, focal: focal,
      setSupersample: function (scale) {
        SS = scale;
        renderCanvas.width = Math.round(W * SS);
        renderCanvas.height = Math.round(H * SS);
        ctx.setTransform(SS, 0, 0, SS, 0, 0);
      },
      present: function () {
        visibleCtx.imageSmoothingEnabled = true;
        visibleCtx.imageSmoothingQuality = "high";
        visibleCtx.drawImage(renderCanvas, 0, 0, W, H);
      },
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
