/*
 * aircraft-view.js — the little mail plane herself: a polygon model seen
 * from the chase camera (cream fuselage, red wings, spinning prop, lit
 * nav lights), and the cockpit you sit in when you press C, with six
 * lit instruments, a moving yoke and a throttle quadrant.
 */
(function (global) {
  "use strict";

  var DEG = Math.PI / 180;

  function planeBasis(plane) {
    var h = plane.headingDeg * DEG, p = plane.pitchDeg * DEG;
    var fwd = {
      x: Math.sin(h) * Math.cos(p), y: Math.sin(p),
      z: -Math.cos(h) * Math.cos(p)
    };
    var right0 = { x: Math.cos(h), y: 0, z: Math.sin(h) };
    var up0 = {
      x: right0.y * fwd.z - right0.z * fwd.y,
      y: right0.z * fwd.x - right0.x * fwd.z,
      z: right0.x * fwd.y - right0.y * fwd.x
    };
    var roll = plane.rollDeg * DEG;
    var cosR = Math.cos(roll), sinR = Math.sin(roll);
    var right = {
      x: right0.x * cosR + up0.x * sinR,
      y: right0.y * cosR + up0.y * sinR,
      z: right0.z * cosR + up0.z * sinR
    };
    var up = {
      x: up0.x * cosR - right0.x * sinR,
      y: up0.y * cosR - right0.y * sinR,
      z: up0.z * cosR - right0.z * sinR
    };
    return { fwd: fwd, right: right, up: up };
  }

  function drawChasePlane(renderer, plane, time) {
    var basis = planeBasis(plane);
    function at(x, y, z) {
      return {
        x: plane.x + basis.right.x * x + basis.up.x * y + basis.fwd.x * z,
        y: plane.y + basis.right.y * x + basis.up.y * y + basis.fwd.y * z,
        z: plane.z + basis.right.z * x + basis.up.z * y + basis.fwd.z * z
      };
    }
    var polys = [];
    function quad(a, b, c, d, color) {
      polys.push({ pts: [a, b, c, d], color: color });
    }
    function tri(a, b, c, color) { polys.push({ pts: [a, b, c], color: color }); }

    // Fuselage as a tapered tube of eight sides, cream over a red belly.
    var sections = [
      { z: 8.2, r: 0.55 }, { z: 7.2, r: 1.0 }, { z: 6.4, r: 1.25 },
      { z: 4.6, r: 1.5 }, { z: 3.2, r: 1.65 }, { z: 1.2, r: 1.68 },
      { z: -0.5, r: 1.6 }, { z: -2.6, r: 1.38 }, { z: -4.5, r: 1.15 },
      { z: -6.4, r: 0.85 }, { z: -8.4, r: 0.5 }
    ];
    var SIDES = 12;
    for (var s = 0; s < sections.length - 1; s++) {
      for (var i = 0; i < SIDES; i++) {
        var a0 = (i / SIDES) * Math.PI * 2, a1 = ((i + 1) / SIDES) * Math.PI * 2;
        var s0 = sections[s], s1 = sections[s + 1];
        var shade = 0.62 + 0.38 * Math.max(0, Math.cos(a0 - 0.7));
        var belly = Math.sin(a0) < -0.45;
        var cheatline = Math.abs(Math.sin(a0) + 0.18) < 0.16 &&
          Math.cos(a0) !== 0;
        var base = belly ? [178, 52, 48]
          : cheatline ? [196, 63, 56] : [246, 232, 205];
        var color = "rgb(" + Math.round(base[0] * shade) + "," +
          Math.round(base[1] * shade) + "," + Math.round(base[2] * shade) + ")";
        quad(
          at(Math.cos(a0) * s0.r, Math.sin(a0) * s0.r, s0.z),
          at(Math.cos(a1) * s0.r, Math.sin(a1) * s0.r, s0.z),
          at(Math.cos(a1) * s1.r, Math.sin(a1) * s1.r, s1.z),
          at(Math.cos(a0) * s1.r, Math.sin(a0) * s1.r, s1.z),
          color
        );
      }
    }
    // Canopy glass.
    quad(at(-1.05, 1.15, 4.6), at(1.05, 1.15, 4.6),
         at(0.8, 1.95, 1.6), at(-0.8, 1.95, 1.6), "#2b5a6e");
    quad(at(-1.05, 1.15, 4.6), at(-0.8, 1.95, 1.6),
         at(-0.85, 1.7, 0.2), at(-1.2, 1.0, 1.2), "#3d7d94");
    quad(at(1.05, 1.15, 4.6), at(1.2, 1.0, 1.2),
         at(0.85, 1.7, 0.2), at(0.8, 1.95, 1.6), "#24505f");

    // Canopy frame bars and cabin windows down both flanks.
    quad(at(-0.09, 1.92, 4.55), at(0.09, 1.92, 4.55),
         at(0.09, 2.02, 1.65), at(-0.09, 2.02, 1.65), "#8a4a44");
    [-1, 1].forEach(function (side) {
      [0.4, -1.4, -3.1].forEach(function (wz) {
        quad(at(side * 1.52, 0.78, wz + 0.55), at(side * 1.52, 0.78, wz - 0.55),
             at(side * 1.38, 0.18, wz - 0.55), at(side * 1.38, 0.18, wz + 0.55),
             "#2b5a6e");
      });
    });

    // High wing with red tips, tailplane and fin.
    wingBox(at, quad, -11.5, 11.5, 1.55, 0.4, 3.1, "#f2e3c4", "#c33f38");
    wingBox(at, quad, -4.4, 4.4, 0.55, -9.0, -7.2, "#f2e3c4", "#c33f38");
    quad(at(0, 0.5, -9.2), at(0, 3.6, -8.6), at(0, 3.4, -6.6), at(0, 0.7, -6.2), "#c33f38");
    tri(at(0, 3.6, -8.6), at(0, 3.4, -6.6), at(0, 2.2, -7.4), "#e8d9b8");

    // Wing struts.
    var ctx = renderer.ctx;
    polys.sort(function (a, b) {
      return avgDepth(renderer, b.pts) - avgDepth(renderer, a.pts);
    });
    polys.forEach(function (poly) { renderer.polygon(poly.pts, poly.color); });

    // Wing panel seams and aileron hinge lines.
    [-8.6, -5.8, 5.8, 8.6].forEach(function (px) {
      line(renderer, at(px, 1.58, 3.05), at(px, 1.58, 0.45),
           "rgba(150,116,88,0.75)", 1.2);
    });
    line(renderer, at(-11.2, 1.58, 1.05), at(-2.2, 1.58, 1.05),
         "rgba(150,116,88,0.8)", 1.2);
    line(renderer, at(2.2, 1.58, 1.05), at(11.2, 1.58, 1.05),
         "rgba(150,116,88,0.8)", 1.2);
    // Fuselage panel rings.
    [5.6, 2.4, -1.8, -5.4].forEach(function (pz) {
      line(renderer, at(-1.45, 0.55, pz), at(0, 1.72, pz),
           "rgba(170,140,108,0.55)", 1);
      line(renderer, at(0, 1.72, pz), at(1.45, 0.55, pz),
           "rgba(170,140,108,0.55)", 1);
    });
    line(renderer, at(-1.2, -0.9, 2.2), at(-6.5, 1.45, 2.0), "rgba(90,60,50,0.9)", 2);
    line(renderer, at(1.2, -0.9, 2.2), at(6.5, 1.45, 2.0), "rgba(90,60,50,0.9)", 2);

    // Landing gear.
    if (plane.gearDown) {
      [-1.7, 1.7].forEach(function (side) {
        line(renderer, at(side * 0.7, -1.2, 2.4), at(side, -3.1, 2.6),
             "rgba(60,55,60,0.95)", 3);
        var wheel = renderer.project(at(side, -3.4, 2.6));
        if (wheel) {
          var r = Math.max(2, 55 / wheel.depth);
          ctx.fillStyle = "#26232c";
          ctx.beginPath();
          ctx.arc(wheel.x, wheel.y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = "#cfc4ae";
          ctx.beginPath();
          ctx.arc(wheel.x, wheel.y, r * 0.42, 0, Math.PI * 2);
          ctx.fill();
        }
      });
      line(renderer, at(0, -0.6, -8.2), at(0, -1.7, -8.4), "rgba(60,55,60,0.95)", 2);
    }

    drawPropeller(renderer, plane, at);
    drawNavLights(renderer, plane, at, time);
  }

  function wingBox(at, quad, x0, x1, y, zBack, zFront, main, tip) {
    var tipAt = x0 + (x1 - x0) * 0.82, tipAtL = x0 + (x1 - x0) * 0.18;
    // Top surface in three bands so the tips read red.
    quad(at(x0, y, zBack), at(tipAtL, y, zBack), at(tipAtL, y, zFront), at(x0, y, zFront), tip);
    quad(at(tipAtL, y, zBack), at(tipAt, y, zBack), at(tipAt, y, zFront), at(tipAtL, y, zFront), main);
    quad(at(tipAt, y, zBack), at(x1, y, zBack), at(x1, y, zFront), at(tipAt, y, zFront), tip);
    // Underside, in shadow.
    quad(at(x0, y - 0.28, zFront), at(x1, y - 0.28, zFront),
         at(x1, y - 0.28, zBack), at(x0, y - 0.28, zBack), "#9a7f68");
    quad(at(x0, y, zFront), at(x1, y, zFront),
         at(x1, y - 0.28, zFront), at(x0, y - 0.28, zFront), "#d8c8a4");
  }

  function avgDepth(renderer, pts) {
    var cam = renderer.camera().pos, sum = 0;
    pts.forEach(function (p) {
      sum += Math.hypot(p.x - cam.x, p.y - cam.y, p.z - cam.z);
    });
    return sum / pts.length;
  }

  function line(renderer, a, b, color, width) {
    var sa = renderer.project(a), sb = renderer.project(b);
    if (!sa || !sb) return;
    var ctx = renderer.ctx;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1, width * 34 / Math.max(20, sa.depth));
    ctx.beginPath();
    ctx.moveTo(sa.x, sa.y);
    ctx.lineTo(sb.x, sb.y);
    ctx.stroke();
  }

  function drawPropeller(renderer, plane, at) {
    var ctx = renderer.ctx;
    var hub = renderer.project(at(0, 0, 8.9));
    if (!hub) return;
    var radius = (4.1 / hub.depth) * renderer.focal;
    // Translucent disc, then two blurred blades at the prop angle.
    ctx.fillStyle = "rgba(40,34,44,0.10)";
    ctx.beginPath();
    ctx.ellipse(hub.x, hub.y, radius * 0.94, radius, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(52,40,36,0.85)";
    ctx.lineWidth = Math.max(2, radius * 0.065);
    ctx.lineCap = "round";
    for (var i = 0; i < 2; i++) {
      var a = plane.propAngle + i * Math.PI;
      ctx.beginPath();
      ctx.moveTo(hub.x - Math.cos(a) * radius, hub.y - Math.sin(a) * radius);
      ctx.lineTo(hub.x + Math.cos(a) * radius, hub.y + Math.sin(a) * radius);
      ctx.stroke();
    }
    ctx.fillStyle = "#c33f38";
    ctx.beginPath();
    ctx.arc(hub.x, hub.y, Math.max(2.5, radius * 0.16), 0, Math.PI * 2);
    ctx.fill();
  }

  function drawNavLights(renderer, plane, at, time) {
    var blink = (time % 1.4) < 0.12;
    var lights = [
      { p: at(-11.5, 1.55, 1.8), color: "#ff4b4b" },
      { p: at(11.5, 1.55, 1.8), color: "#51ff8a" },
      { p: at(0, 0.8, -9.3), color: "#ffffff" }
    ];
    if (blink) lights.push({ p: at(0, 3.7, -7.6), color: "#ff5544" });
    var ctx = renderer.ctx;
    lights.forEach(function (light) {
      var s = renderer.project(light.p);
      if (!s) return;
      var r = Math.max(2, 130 / s.depth);
      var grad = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, r * 2.6);
      grad.addColorStop(0, light.color);
      grad.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r * 2.6, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  /* ---------------- cockpit ---------------- */

  function drawCockpit(renderer, plane, controls, time) {
    var ctx = renderer.ctx, W = renderer.width, H = renderer.height;
    var panelY = H * 0.66;

    // Windshield pillars and glareshield.
    ctx.fillStyle = "#2a2438";
    ctx.beginPath();
    ctx.moveTo(0, H); ctx.lineTo(0, H * 0.3); ctx.lineTo(W * 0.085, panelY);
    ctx.lineTo(W * 0.13, H); ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(W, H); ctx.lineTo(W, H * 0.3); ctx.lineTo(W * 0.915, panelY);
    ctx.lineTo(W * 0.87, H); ctx.closePath(); ctx.fill();
    ctx.fillRect(W * 0.492, 0, W * 0.016, H * 0.055);

    // Dashboard.
    var grad = ctx.createLinearGradient(0, panelY, 0, H);
    grad.addColorStop(0, "#3a3350");
    grad.addColorStop(0.12, "#2c2742");
    grad.addColorStop(1, "#1d1930");
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(W * 0.06, H);
    ctx.lineTo(W * 0.1, panelY + 14);
    ctx.quadraticCurveTo(W * 0.5, panelY - 26, W * 0.9, panelY + 14);
    ctx.lineTo(W * 0.94, H);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = "rgba(255,190,110,0.35)";
    ctx.lineWidth = 2;
    ctx.stroke();

    var knots = plane.speed * 1.944;
    var feet = Math.max(0, plane.y) * 3.281;
    var cy = panelY + H * 0.115, r = H * 0.082;
    var xs = [0.235, 0.365, 0.5, 0.635, 0.765];
    dial(ctx, W * xs[0], cy, r, "AIRSPEED kt", Math.round(knots),
      -225 + clamp01(knots / 180) * 270, "#ffd98a");
    attitude(ctx, W * xs[1], cy, r, plane);
    dial(ctx, W * xs[2], cy, r, "ALTITUDE ft", Math.round(feet),
      -90 + (feet % 1000) / 1000 * 360, "#9fe8ff");
    compass(ctx, W * xs[3], cy, r, plane.headingDeg);
    dial(ctx, W * xs[4], cy, r, "FUEL %", Math.round(plane.fuel),
      -225 + clamp01(plane.fuel / 100) * 270,
      plane.fuel < 18 ? "#ff7a6b" : "#a8ffb0");

    // Warning lamps row.
    var lamps = [
      { label: "STALL", on: plane.speed < 23 && !plane.onGround, color: "#ff5544" },
      { label: "GEAR", on: plane.gearDown, color: "#51ff8a" },
      { label: "FUEL", on: plane.fuel < 18, color: "#ffb84d" },
      { label: "DAMAGE", on: plane.damage > 25, color: "#ff5544" }
    ];
    lamps.forEach(function (lamp, i) {
      var x = W * (0.415 + i * 0.057), y = panelY + H * 0.028;
      ctx.fillStyle = lamp.on ? lamp.color : "rgba(255,255,255,0.13)";
      ctx.shadowColor = lamp.color;
      ctx.shadowBlur = lamp.on ? 12 : 0;
      roundRect(ctx, x - 26, y - 11, 52, 22, 5);
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = lamp.on ? "#241a2e" : "rgba(255,240,220,0.55)";
      ctx.font = "bold 10px 'Trebuchet MS', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(lamp.label, x, y + 3.5);
    });

    // Throttle quadrant on the right, yoke centre-bottom.
    var tx = W * 0.875, ty0 = panelY + H * 0.05, ty1 = H * 0.93;
    ctx.strokeStyle = "rgba(255,220,170,0.5)";
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(tx, ty0); ctx.lineTo(tx, ty1); ctx.stroke();
    var knobY = ty1 - plane.throttle * (ty1 - ty0);
    ctx.fillStyle = "#c33f38";
    ctx.beginPath(); ctx.arc(tx, knobY, 13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffe9c9";
    ctx.font = "bold 11px 'Trebuchet MS', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("THR " + Math.round(plane.throttle * 100) + "%", tx, ty1 + 20);

    var yokeX = W * 0.5 + (controls ? controls.roll * 26 : 0);
    var yokeY = H * 0.94 + (controls ? controls.pitch * -12 : 0);
    ctx.strokeStyle = "#17131f";
    ctx.lineWidth = 13;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(W * 0.5, H + 6);
    ctx.lineTo(yokeX, yokeY);
    ctx.stroke();
    ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.arc(yokeX, yokeY, 44, Math.PI * 1.08, Math.PI * 1.92);
    ctx.stroke();
    ctx.fillStyle = "#c33f38";
    ctx.beginPath(); ctx.arc(yokeX, yokeY - 6, 10, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = "rgba(255,233,201,0.8)";
    ctx.font = "bold 12px 'Trebuchet MS', sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("DUSK STRAIT COURIER", W * 0.125, H * 0.955);
    ctx.textAlign = "right";
    ctx.fillText("MAIL No. 7", W * 0.83, H * 0.955);
    void time;
  }

  function dial(ctx, cx, cy, r, label, value, needleDeg, color) {
    ctx.fillStyle = "#141126";
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(255,214,150,0.75)";
    ctx.lineWidth = 2.5;
    ctx.stroke();
    for (var i = 0; i < 12; i++) {
      var a = (i / 12) * Math.PI * 2;
      ctx.strokeStyle = "rgba(255,240,220,0.65)";
      ctx.lineWidth = i % 3 === 0 ? 2.4 : 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r * 0.82, cy + Math.sin(a) * r * 0.82);
      ctx.lineTo(cx + Math.cos(a) * r * 0.94, cy + Math.sin(a) * r * 0.94);
      ctx.stroke();
    }
    var na = needleDeg * DEG;
    ctx.strokeStyle = color;
    ctx.lineWidth = 3.4;
    ctx.lineCap = "round";
    ctx.shadowColor = color;
    ctx.shadowBlur = 7;
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(na) * r * 0.18, cy - Math.sin(na) * r * 0.18);
    ctx.lineTo(cx + Math.cos(na) * r * 0.78, cy + Math.sin(na) * r * 0.78);
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#ffe9c9";
    ctx.beginPath(); ctx.arc(cx, cy, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.font = "bold " + Math.round(r * 0.34) + "px 'Trebuchet MS', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(String(value), cx, cy + r * 0.52);
    ctx.font = "bold 9.5px 'Trebuchet MS', sans-serif";
    ctx.fillStyle = "rgba(255,233,201,0.75)";
    ctx.fillText(label, cx, cy - r * 0.42);
  }

  function attitude(ctx, cx, cy, r, plane) {
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(-plane.rollDeg * DEG);
    var pitchPx = plane.pitchDeg * r * 0.028;
    ctx.fillStyle = "#3f7fae";
    ctx.fillRect(-r * 1.4, -r * 1.4 + pitchPx, r * 2.8, r * 1.4);
    ctx.fillStyle = "#8a5a3c";
    ctx.fillRect(-r * 1.4, pitchPx, r * 2.8, r * 1.4);
    ctx.fillStyle = "#ffe9c9";
    ctx.fillRect(-r * 1.4, pitchPx - 1.2, r * 2.8, 2.4);
    ctx.restore();
    ctx.strokeStyle = "rgba(255,214,150,0.75)";
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    // Fixed aircraft symbol.
    ctx.strokeStyle = "#ffd23e";
    ctx.lineWidth = 3.4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.62, cy); ctx.lineTo(cx - r * 0.18, cy);
    ctx.lineTo(cx - r * 0.18, cy + r * 0.14);
    ctx.moveTo(cx + r * 0.62, cy); ctx.lineTo(cx + r * 0.18, cy);
    ctx.lineTo(cx + r * 0.18, cy + r * 0.14);
    ctx.stroke();
    ctx.fillStyle = "#ffd23e";
    ctx.beginPath(); ctx.arc(cx, cy, 3.6, 0, Math.PI * 2); ctx.fill();
  }

  function compass(ctx, cx, cy, r, headingDeg) {
    ctx.fillStyle = "#141126";
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(255,214,150,0.75)";
    ctx.lineWidth = 2.5;
    ctx.stroke();
    var labels = ["N", "E", "S", "W"];
    ctx.font = "bold " + Math.round(r * 0.36) + "px 'Trebuchet MS', sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (var i = 0; i < 4; i++) {
      var a = (i * 90 - headingDeg - 90) * DEG;
      ctx.fillStyle = i === 0 ? "#ff8a7a" : "#ffe9c9";
      ctx.fillText(labels[i],
        cx + Math.cos(a) * r * 0.68, cy + Math.sin(a) * r * 0.68);
    }
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = "#ffd23e";
    ctx.beginPath();
    ctx.moveTo(cx, cy - r * 0.96);
    ctx.lineTo(cx - 6, cy - r * 0.78);
    ctx.lineTo(cx + 6, cy - r * 0.78);
    ctx.closePath();
    ctx.fill();
    ctx.font = "bold " + Math.round(r * 0.34) + "px 'Trebuchet MS', sans-serif";
    ctx.fillStyle = "#ffe9c9";
    ctx.fillText(pad3(Math.round(headingDeg)) + "°", cx, cy + r * 0.3);
  }

  function pad3(n) {
    return ("00" + ((n % 360) + 360) % 360).slice(-3);
  }
  function clamp01(v) { return Math.min(1, Math.max(0, v)); }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  global.DuskAircraft = {
    drawChasePlane: drawChasePlane,
    drawCockpit: drawCockpit
  };
})(window);
