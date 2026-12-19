/*
 * hud.js — everything drawn over the 3D view: heading tape, big-number
 * speed and altitude cards, an attitude ball, the mission card, a round
 * minimap, the target marker,
 * warnings, and the title / help / end-of-run cards.
 */
(function (global) {
  "use strict";

  var INK = "#ffe9c9";
  var PANEL = "rgba(24,17,44,0.62)";

  function panel(ctx, x, y, w, h) {
    ctx.fillStyle = PANEL;
    roundRect(ctx, x, y, w, h, 12);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,205,140,0.4)";
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawHud(renderer, state) {
    var ctx = renderer.ctx, W = renderer.width, H = renderer.height;
    var plane = state.plane, run = state.run;
    headingTape(ctx, W, plane.headingDeg);
    if (state.camera !== "cockpit") {
      // In the cockpit the lit gauges carry speed, altitude and fuel.
      speedCard(ctx, H, plane);
      altitudeCard(ctx, W, H, plane);
      attitudeBall(ctx, W, H, plane);
      minimap(ctx, W, H, state);
      statusBars(ctx, H, plane);
    }
    missionCard(ctx, state);
    targetMarker(renderer, state);
    warnings(ctx, W, H, plane, state.time);
    if (run.lastEvent && run.elapsed - run.lastEventAt < 3.4 && !run.finished) {
      banner(ctx, W, run.lastEvent);
    }
  }

  function headingTape(ctx, W, headingDeg) {
    var w = 430, x = W / 2 - w / 2, y = 16;
    panel(ctx, x, y, w, 44);
    ctx.save();
    roundRect(ctx, x, y, w, 44, 12);
    ctx.clip();
    ctx.font = "bold 15px 'Trebuchet MS', sans-serif";
    ctx.textAlign = "center";
    for (var d = -70; d <= 70; d += 10) {
      var deg = ((Math.round(headingDeg / 10) * 10 + d) % 360 + 360) % 360;
      var px = W / 2 + (d - (headingDeg % 10)) * 3.1;
      var label = deg === 0 ? "N" : deg === 90 ? "E" : deg === 180 ? "S"
        : deg === 270 ? "W" : String(deg / 10);
      ctx.fillStyle = deg % 90 === 0 ? "#ffd23e" : INK;
      ctx.fillText(label, px, y + 28);
      ctx.fillRect(px - 1, y + 34, 2, 7);
    }
    ctx.restore();
    ctx.fillStyle = "#ffd23e";
    ctx.beginPath();
    ctx.moveTo(W / 2, y + 44);
    ctx.lineTo(W / 2 - 8, y + 56);
    ctx.lineTo(W / 2 + 8, y + 56);
    ctx.closePath();
    ctx.fill();
    ctx.font = "bold 17px 'Trebuchet MS', sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#241a2e";
    var text = pad3(Math.round(headingDeg)) + "°";
    var tw = ctx.measureText(text).width + 18;
    ctx.fillStyle = "#ffd23e";
    roundRect(ctx, W / 2 - tw / 2, y + 56, tw, 26, 7);
    ctx.fill();
    ctx.fillStyle = "#241a2e";
    ctx.fillText(text, W / 2, y + 75);
  }

  // Big-number instrument cards: one glance tells the pilot speed and
  // height, no hunting along a scrolling tape.
  function bigCard(ctx, x, y, label, value, unit, sub) {
    panel(ctx, x, y, 158, 122);
    ctx.textAlign = "center";
    ctx.fillStyle = "#3ee6ff";
    ctx.font = "bold 14px 'Trebuchet MS', sans-serif";
    ctx.fillText(label, x + 79, y + 26);
    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 52px 'Trebuchet MS', sans-serif";
    ctx.fillText(value, x + 79, y + 80);
    ctx.fillStyle = "rgba(255,233,201,0.85)";
    ctx.font = "bold 12px 'Trebuchet MS', sans-serif";
    ctx.fillText(unit, x + 79, y + 100);
    if (sub) {
      ctx.fillStyle = "#ffd98a";
      ctx.font = "bold 13px 'Trebuchet MS', sans-serif";
      ctx.fillText(sub, x + 79, y + 117);
    }
  }

  function speedCard(ctx, H, plane) {
    var x = 18, y = H * 0.34;
    bigCard(ctx, x, y, "SPD", String(Math.round(plane.speed * 1.944)), "KTS", null);
    // Throttle bar under the number.
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    roundRect(ctx, x + 18, y + 102, 122, 7, 4);
    ctx.fill();
    ctx.fillStyle = "#ffd23e";
    roundRect(ctx, x + 18, y + 102, Math.max(8, 122 * plane.throttle), 7, 4);
    ctx.fill();
    ctx.fillStyle = "#ffd98a";
    ctx.font = "bold 12px 'Trebuchet MS', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("THR " + Math.round(plane.throttle * 100) + "%", x + 79, y + 119);
  }

  function altitudeCard(ctx, W, H, plane) {
    var vsi = Math.round((plane.verticalSpeed || 0) * 196.85);
    bigCard(ctx, W - 176, H * 0.34, "ALT",
      String(Math.round(Math.max(0, plane.y) * 3.281)), "FT",
      "VSI " + (vsi > 0 ? "+" : "") + vsi);
  }

  // Attitude ball: blue over brown, rolling and pitching with the plane.
  function attitudeBall(ctx, W, H, plane) {
    var cx = W - 97, cy = H * 0.34 + 196, r = 58;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(-plane.rollDeg * Math.PI / 180);
    var pitchPx = Math.max(-r, Math.min(r, plane.pitchDeg * 2.4));
    ctx.fillStyle = "#2e7fc2";
    ctx.fillRect(-r - 4, -r - 4 + pitchPx, (r + 4) * 2, r + 4);
    ctx.fillStyle = "#8a5a3c";
    ctx.fillRect(-r - 4, pitchPx, (r + 4) * 2, r + 4);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(-r, pitchPx - 1.5, r * 2, 3);
    ctx.restore();
    ctx.strokeStyle = "rgba(255,205,140,0.65)";
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    // Fixed aircraft symbol in the middle.
    ctx.strokeStyle = "#ffd23e";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(cx - 34, cy); ctx.lineTo(cx - 10, cy);
    ctx.lineTo(cx, cy + 7); ctx.lineTo(cx + 10, cy);
    ctx.lineTo(cx + 34, cy);
    ctx.stroke();
  }

  function missionCard(ctx, state) {
    var run = state.run;
    panel(ctx, 22, 16, 318, 104);
    ctx.textAlign = "left";
    ctx.fillStyle = "#ffd98a";
    ctx.font = "bold 13px 'Trebuchet MS', sans-serif";
    ctx.fillText("EVENING MAIL RUN", 40, 42);
    ctx.fillStyle = INK;
    ctx.font = "bold 17px 'Trebuchet MS', sans-serif";
    wrapText(ctx, global.DuskMissions.objectiveText(run), 40, 66, 286, 20);
    ctx.font = "14px 'Trebuchet MS', sans-serif";
    ctx.fillStyle = "rgba(255,233,201,0.85)";
    var left = Math.max(0, run.timeLimit - run.elapsed);
    ctx.fillText("Score " + run.score + "   ·   Dusk left " +
      Math.floor(left / 60) + ":" + pad2(Math.floor(left % 60)) +
      "   ·   Rings " + run.ringIndex + "/" + run.ringsTotal, 40, 106);
  }

  function minimap(ctx, W, H, state) {
    var world = state.world, plane = state.plane, run = state.run;
    var cx = W - 84, cy = H - 84, r = 64;
    ctx.fillStyle = "rgba(24,32,72,0.72)";
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "rgba(255,205,140,0.55)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r - 2, 0, Math.PI * 2); ctx.clip();
    var scale = (r - 6) / 3600;
    world.ISLANDS.forEach(function (isle) {
      ctx.fillStyle = "rgba(110,160,96,0.9)";
      ctx.beginPath();
      ctx.ellipse(cx + isle.x * scale, cy + isle.z * scale,
        isle.spread * scale * 0.62, isle.spread * scale * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
    });
    // Runway tick.
    ctx.strokeStyle = "#ffe9c9";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy + (world.RUNWAY.z - 310) * scale);
    ctx.lineTo(cx, cy + (world.RUNWAY.z + 310) * scale);
    ctx.stroke();
    // Rings: done green, next glowing cyan and pulsing, later amber.
    world.RINGS.forEach(function (ring, i) {
      var isNext = i === run.ringIndex && run.stage === "rings";
      ctx.fillStyle = i < run.ringIndex ? "#6ee6a0"
        : isNext ? "#30d8ff" : "rgba(255,196,96,0.85)";
      ctx.beginPath();
      ctx.arc(cx + ring.x * scale, cy + ring.z * scale,
        isNext ? 6 + Math.sin(state.time * 4) * 1.6 : 4, 0, Math.PI * 2);
      ctx.fill();
    });
    // The plane as a little arrow.
    var px = cx + plane.x * scale, py = cy + plane.z * scale;
    var a = plane.headingDeg * Math.PI / 180;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(a);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(0, -10); ctx.lineTo(6.5, 7); ctx.lineTo(0, 3.4); ctx.lineTo(-6.5, 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.restore();
    ctx.fillStyle = INK;
    ctx.font = "bold 12px 'Trebuchet MS', sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("N", cx, cy - r + 16);
  }

  function targetMarker(renderer, state) {
    var target = global.DuskMissions.currentTarget(state.run, state.world);
    var s = renderer.project(target);
    var ctx = renderer.ctx, W = renderer.width, H = renderer.height;
    var dist = global.DuskMissions.distanceTo(state.plane, target);
    var x, y, offscreen = false;
    if (s && s.x > 30 && s.x < W - 30 && s.y > 30 && s.y < H - 30) {
      x = s.x; y = s.y;
    } else {
      // Clamp to the edge with an arrow feel when the target is behind.
      offscreen = true;
      var bearing = Math.atan2(target.x - state.plane.x,
        -(target.z - state.plane.z)) * 180 / Math.PI;
      var rel = ((bearing - state.plane.headingDeg + 540) % 360) - 180;
      x = W / 2 + Math.max(-1, Math.min(1, rel / 70)) * (W / 2 - 90);
      y = 128;
    }
    var pulse = 1 + Math.sin(state.time * 4) * 0.12;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = "#30d8ff";
    ctx.lineWidth = 3;
    ctx.shadowColor = "#30d8ff";
    ctx.shadowBlur = 10;
    var size = 13 * pulse;
    ctx.strokeRect(-size, -size, size * 2, size * 2);
    ctx.restore();
    ctx.shadowBlur = 0;
    ctx.font = "bold 14px 'Trebuchet MS', sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#241a2e";
    var label = target.label + " · " + (dist >= 1000
      ? (dist / 1000).toFixed(1) + " km" : Math.round(dist) + " m");
    var tw = ctx.measureText(label).width + 20;
    ctx.fillStyle = "rgba(48,216,255,0.92)";
    roundRect(ctx, x - tw / 2, y + 24, tw, 26, 8);
    ctx.fill();
    ctx.fillStyle = "#241a2e";
    ctx.fillText(label, x, y + 42);
    void offscreen;
  }

  function statusBars(ctx, H, plane) {
    var x = 26, y = H * 0.34 + 168;
    panel(ctx, x - 8, y - 24, 158, 96);
    bar(ctx, x, y, "THR", plane.throttle, "#ffd23e",
      Math.round(plane.throttle * 100) + "%");
    bar(ctx, x, y + 28, "FUEL", plane.fuel / 100,
      plane.fuel < 18 ? "#ff7a6b" : "#a8ffb0", Math.round(plane.fuel) + "%");
    bar(ctx, x, y + 56, "HULL", 1 - plane.damage / 100,
      plane.damage > 40 ? "#ff7a6b" : "#9fe8ff",
      Math.round(100 - plane.damage) + "%");
  }

  function bar(ctx, x, y, label, frac, color, value) {
    ctx.textAlign = "left";
    ctx.font = "bold 11px 'Trebuchet MS', sans-serif";
    ctx.fillStyle = "rgba(255,233,201,0.85)";
    ctx.fillText(label, x, y + 4);
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    roundRect(ctx, x + 66, y - 7, 46, 12, 6);
    ctx.fill();
    ctx.fillStyle = color;
    if (frac > 0.01) {
      roundRect(ctx, x + 66, y - 7, Math.max(8, 46 * Math.min(1, frac)), 12, 6);
      ctx.fill();
    }
    ctx.fillStyle = INK;
    ctx.font = "bold 12px 'Trebuchet MS', sans-serif";
    ctx.fillText(value, x + 116, y + 4);
  }

  function warnings(ctx, W, H, plane, time) {
    var msgs = [];
    if (plane.speed < 23 && !plane.onGround && !plane.crashed) msgs.push("STALL — nose down, add throttle");
    if (plane.fuel < 18 && plane.fuel > 0) msgs.push("LOW FUEL");
    if (plane.fuel <= 0) msgs.push("ENGINE STARVED — glide home");
    if (!plane.gearDown && plane.y < 130) msgs.push("GEAR UP — press G before landing");
    if (plane.y < 60 && !plane.onGround && !plane.crashed) msgs.push("PULL UP");
    msgs.slice(0, 2).forEach(function (msg, i) {
      if (Math.floor(time * 2.4) % 2 === 0 && i === 0 && msg.indexOf("STALL") === 0) return;
      ctx.font = "bold 19px 'Trebuchet MS', sans-serif";
      ctx.textAlign = "center";
      var tw = ctx.measureText(msg).width + 36;
      ctx.fillStyle = "rgba(160,32,32,0.82)";
      roundRect(ctx, W / 2 - tw / 2, H * 0.2 + i * 44, tw, 36, 10);
      ctx.fill();
      ctx.fillStyle = "#fff2df";
      ctx.fillText(msg, W / 2, H * 0.2 + i * 44 + 25);
    });
  }

  function banner(ctx, W, text) {
    ctx.font = "bold 22px 'Trebuchet MS', sans-serif";
    ctx.textAlign = "center";
    var tw = ctx.measureText(text).width + 48;
    ctx.fillStyle = "rgba(24,17,44,0.72)";
    roundRect(ctx, W / 2 - tw / 2, 104, tw, 44, 12);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,210,62,0.7)";
    ctx.stroke();
    ctx.fillStyle = "#ffe9c9";
    ctx.fillText(text, W / 2, 133);
  }

  /* ---------- cards: title, help, pause, end ---------- */

  function titleCard(renderer, state) {
    var ctx = renderer.ctx, W = renderer.width, H = renderer.height;
    var grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, "rgba(20,12,40,0.25)");
    grad.addColorStop(1, "rgba(20,12,40,0.62)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    ctx.shadowColor = "rgba(0,0,0,0.55)";
    ctx.shadowBlur = 16;
    ctx.fillStyle = "#ffe9c9";
    ctx.font = "bold 76px Georgia, 'Times New Roman', serif";
    ctx.fillText("Dusk Strait Courier", W / 2, H * 0.3);
    ctx.shadowBlur = 8;
    ctx.font = "italic 23px Georgia, serif";
    ctx.fillStyle = "#ffd9a8";
    ctx.fillText("Eight rings of evening mail over the archipelago — home before dark.",
      W / 2, H * 0.3 + 44);
    ctx.shadowBlur = 0;
    panel(ctx, W / 2 - 330, H * 0.52, 660, 168);
    ctx.fillStyle = INK;
    ctx.font = "17px 'Trebuchet MS', sans-serif";
    var lines = [
      "W / S or ↑ / ↓   climb and dive        A / D or ← / →   bank and turn",
      "Shift / Ctrl or R / F   throttle        Q / E   rudder      Space   brake",
      "C   cockpit / chase camera        G   landing gear        M   mouse steering",
      "P   pause        H   help        Enter   start / restart"
    ];
    lines.forEach(function (line, i) {
      ctx.fillText(line, W / 2, H * 0.52 + 42 + i * 32);
    });
    var pulse = 0.72 + 0.28 * Math.sin(state.time * 3);
    ctx.globalAlpha = pulse;
    ctx.fillStyle = "#ffd23e";
    ctx.font = "bold 26px 'Trebuchet MS', sans-serif";
    ctx.fillText("Press ENTER to take off into the sunset", W / 2, H * 0.52 + 208);
    ctx.globalAlpha = 1;
  }

  function endCard(renderer, state) {
    var ctx = renderer.ctx, W = renderer.width, H = renderer.height;
    ctx.fillStyle = "rgba(18,11,36,0.55)";
    ctx.fillRect(0, 0, W, H);
    panel(ctx, W / 2 - 340, H * 0.3, 680, 250);
    ctx.textAlign = "center";
    ctx.fillStyle = "#ffd98a";
    ctx.font = "bold 42px Georgia, serif";
    ctx.fillText(state.plane.crashed ? "The mail got wet" : "Run complete",
      W / 2, H * 0.3 + 64);
    ctx.fillStyle = INK;
    ctx.font = "18px 'Trebuchet MS', sans-serif";
    wrapText(ctx, state.run.verdict, W / 2, H * 0.3 + 108, 600, 26, true);
    ctx.font = "bold 30px 'Trebuchet MS', sans-serif";
    ctx.fillStyle = "#ffd23e";
    ctx.fillText("Score " + state.run.score, W / 2, H * 0.3 + 178);
    ctx.font = "17px 'Trebuchet MS', sans-serif";
    ctx.fillStyle = INK;
    ctx.fillText("Rings " + state.run.ringIndex + "/" + state.run.ringsTotal +
      "   ·   Fuel left " + Math.round(state.plane.fuel) + "%" +
      "   ·   Airframe " + Math.round(100 - state.plane.damage) + "%",
      W / 2, H * 0.3 + 210);
    ctx.font = "bold 19px 'Trebuchet MS', sans-serif";
    ctx.fillText("Press ENTER to fly the run again", W / 2, H * 0.3 + 282);
  }

  function pauseCard(renderer) {
    var ctx = renderer.ctx, W = renderer.width, H = renderer.height;
    ctx.fillStyle = "rgba(18,11,36,0.45)";
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "center";
    ctx.fillStyle = INK;
    ctx.font = "bold 44px Georgia, serif";
    ctx.fillText("Paused", W / 2, H / 2 - 10);
    ctx.font = "18px 'Trebuchet MS', sans-serif";
    ctx.fillText("P to resume · H for help · Enter to restart", W / 2, H / 2 + 30);
  }

  function wrapText(ctx, text, x, y, maxWidth, lineHeight, centred) {
    var words = text.split(" "), line = "", yy = y;
    var prevAlign = ctx.textAlign;
    if (!centred) ctx.textAlign = "left";
    words.forEach(function (word) {
      var test = line ? line + " " + word : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, x, yy);
        line = word;
        yy += lineHeight;
      } else line = test;
    });
    if (line) ctx.fillText(line, x, yy);
    ctx.textAlign = prevAlign;
    return yy;
  }

  function pad2(n) { return ("0" + n).slice(-2); }
  function pad3(n) { return ("00" + ((n % 360) + 360) % 360).slice(-3); }

  global.DuskHud = {
    drawHud: drawHud,
    titleCard: titleCard,
    endCard: endCard,
    pauseCard: pauseCard
  };
})(window);
