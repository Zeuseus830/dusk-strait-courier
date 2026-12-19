/*
 * missions.js — the evening mail run: thread every glowing ring in order,
 * then bring the plane home to the Harbour Isle runway before the light
 * (and the fuel) runs out. Scoring rewards smooth, quick, undamaged flying.
 */
(function (global) {
  "use strict";

  var DEG = Math.PI / 180;

  function createRun(world) {
    return {
      stage: "rings",           // rings -> land -> done
      ringIndex: 0,
      ringsTotal: world.RINGS.length,
      score: 0,
      elapsed: 0,
      timeLimit: 360,           // six minutes of usable dusk
      lastEvent: "",
      lastEventAt: -10,
      finished: false,
      verdict: ""
    };
  }

  function currentTarget(run, world) {
    if (run.stage === "rings") {
      var ring = world.RINGS[run.ringIndex];
      return { x: ring.x, y: ring.y, z: ring.z, label: ring.label, ring: ring };
    }
    return {
      x: world.RUNWAY.x, y: world.RUNWAY.elevation + 4, z: world.RUNWAY.z,
      label: "Harbour Isle runway", ring: null
    };
  }

  function distanceTo(plane, target) {
    return Math.hypot(plane.x - target.x, plane.y - target.y, plane.z - target.z);
  }

  // A ring counts when the plane crosses its plane inside the hoop.
  function crossedRing(plane, prev, ring) {
    var h = ring.headingDeg * DEG;
    var nx = Math.sin(h), nz = -Math.cos(h); // ring's facing direction
    var before = (prev.x - ring.x) * nx + (prev.z - ring.z) * nz;
    var after = (plane.x - ring.x) * nx + (plane.z - ring.z) * nz;
    if (before === 0 || (before < 0) === (after < 0)) return false;
    var t = Math.abs(before) / (Math.abs(before) + Math.abs(after));
    var cx = prev.x + (plane.x - prev.x) * t;
    var cy = prev.y + (plane.y - prev.y) * t;
    var cz = prev.z + (plane.z - prev.z) * t;
    var off = Math.hypot(cx - ring.x, cy - ring.y, cz - ring.z);
    return off < ring.radius * 0.92;
  }

  function update(run, plane, prev, dt, world) {
    if (run.finished) return;
    run.elapsed += dt;

    if (plane.crashed) {
      finish(run, plane, "The mail got wet. The strait keeps this one.");
      return;
    }
    if (run.elapsed > run.timeLimit) {
      finish(run, plane, "Too dark to read the addresses. Run over.");
      return;
    }

    if (run.stage === "rings") {
      var ring = world.RINGS[run.ringIndex];
      if (crossedRing(plane, prev, ring)) {
        var centred = 1 - Math.min(1,
          Math.hypot(plane.x - ring.x, plane.y - ring.y) / ring.radius);
        var gained = 400 + Math.round(centred * 250);
        run.score += gained;
        run.lastEvent = ring.label + " delivered  +" + gained;
        run.lastEventAt = run.elapsed;
        run.ringIndex += 1;
        if (run.ringIndex >= run.ringsTotal) {
          run.stage = "land";
          run.lastEvent = "All mail delivered — bring her home to the runway";
          run.lastEventAt = run.elapsed;
        }
      }
    } else if (run.stage === "land" && plane.landed &&
               world.isOverRunway(plane.x, plane.z, 30)) {
      var timeBonus = Math.max(0, Math.round((run.timeLimit - run.elapsed) * 4));
      var fuelBonus = Math.round(plane.fuel * 6);
      var gentleBonus = Math.max(0, 600 - Math.round(plane.damage * 9));
      run.score += 1000 + timeBonus + fuelBonus + gentleBonus;
      finish(run, plane,
        "Home before dark. Time +" + timeBonus + ", fuel +" + fuelBonus +
        ", gentle hands +" + gentleBonus + ".");
    }
  }

  function finish(run, plane, verdict) {
    run.finished = true;
    run.stage = "done";
    run.verdict = verdict;
    if (plane.crashed) run.score = Math.round(run.score * 0.6);
  }

  function objectiveText(run) {
    if (run.stage === "rings") {
      return "Deliver through ring " + (run.ringIndex + 1) + " of " + run.ringsTotal;
    }
    if (run.stage === "land") return "Land on the Harbour Isle runway";
    return "Run complete";
  }

  global.DuskMissions = {
    createRun: createRun,
    currentTarget: currentTarget,
    distanceTo: distanceTo,
    update: update,
    objectiveText: objectiveText
  };
})(window);
