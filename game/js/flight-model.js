/*
 * flight-model.js — a friendly little flight model for the mail plane:
 * throttle, drag, gravity along the nose, banked turns, a gentle stall,
 * fuel burn, and landing / crash judgement. Pure state updates, no drawing.
 */
(function (global) {
  "use strict";

  var DEG = Math.PI / 180;
  var STALL_SPEED = 23;      // m/s, about 45 knots
  var MAX_SPEED = 92;        // m/s in a dive
  var CRUISE = 54;           // m/s at full throttle, level

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function createPlane() {
    return {
      x: 0, y: 235, z: 420,          // airborne south of Harbour Isle
      headingDeg: 0,                  // 0 north, 90 east
      pitchDeg: 0, rollDeg: 0,
      speed: 52,                      // m/s
      throttle: 0.68,                 // 0..1
      verticalSpeed: 0,
      fuel: 100,                      // percent
      damage: 0,                      // percent; 100 = wrecked
      gearDown: true,
      onGround: false,
      crashed: false,
      landed: false,
      propAngle: 0,
      windDeg: 250, windSpeed: 4.5    // a steady evening sea breeze
    };
  }

  function forwardVector(plane) {
    var h = plane.headingDeg * DEG, p = plane.pitchDeg * DEG;
    return {
      x: Math.sin(h) * Math.cos(p),
      y: Math.sin(p),
      z: -Math.cos(h) * Math.cos(p)
    };
  }

  // controls: { pitch: -1..1 (1 = climb), roll: -1..1 (1 = bank right),
  //             rudder: -1..1, throttleDelta: per-second change, brake }
  function step(plane, controls, dt, world) {
    if (plane.crashed) return;
    plane.propAngle += dt * (6 + plane.throttle * 46);

    plane.throttle = clamp(plane.throttle + controls.throttleDelta * dt, 0, 1);
    if (plane.fuel <= 0) plane.throttle = Math.max(0, plane.throttle - dt * 0.4);
    else plane.fuel = Math.max(0, plane.fuel - dt * (0.16 + plane.throttle * 0.5));

    if (plane.onGround) {
      stepGroundRoll(plane, controls, dt, world);
      return;
    }

    // Attitude: controls ease the nose and wings toward their targets, so
    // the plane feels weighty instead of snapping like a cursor.
    var authority = clamp(plane.speed / 46, 0.35, 1.15);
    var targetPitch = controls.pitch * 26;
    var targetRoll = controls.roll * 62;
    plane.pitchDeg += (targetPitch - plane.pitchDeg) * Math.min(1, dt * 2.1 * authority);
    plane.rollDeg += (targetRoll - plane.rollDeg) * Math.min(1, dt * 2.6 * authority);
    if (Math.abs(controls.roll) < 0.05) {
      plane.rollDeg -= plane.rollDeg * Math.min(1, dt * 0.9); // wings level themselves
    }

    // Banked turn plus a whisper of rudder.
    var turnRate = Math.tan(plane.rollDeg * DEG) * 9.81 /
      Math.max(18, plane.speed) / DEG;
    plane.headingDeg = (plane.headingDeg +
      (turnRate + controls.rudder * 7) * dt + 360) % 360;

    // Speed: engine thrust against drag, gravity helping or hindering.
    var thrust = plane.throttle * 13.5;
    var drag = 0.0042 * plane.speed * plane.speed +
      Math.abs(plane.rollDeg) * 0.012;
    var gravity = -Math.sin(plane.pitchDeg * DEG) * 9.81;
    plane.speed = clamp(plane.speed + (thrust - drag + gravity) * dt, 6, MAX_SPEED);
    if (controls.brake) plane.speed = Math.max(18, plane.speed - 9 * dt);

    // Stall: too slow and the nose drops, lift fades, the plane mushes down.
    var stalling = plane.speed < STALL_SPEED;
    if (stalling) {
      plane.pitchDeg -= dt * 16;
      plane.rollDeg += Math.sin(plane.propAngle * 0.7) * dt * 14;
    }

    var fwd = forwardVector(plane);
    var sink = stalling ? (STALL_SPEED - plane.speed) * 0.55 : 0;
    plane.verticalSpeed = fwd.y * plane.speed - sink;
    plane.x += fwd.x * plane.speed * dt;
    plane.z += fwd.z * plane.speed * dt;
    plane.y += plane.verticalSpeed * dt;

    // Evening breeze nudges the plane sideways a little.
    plane.x += Math.sin(plane.windDeg * DEG) * plane.windSpeed * dt * 0.35;
    plane.z += -Math.cos(plane.windDeg * DEG) * plane.windSpeed * dt * 0.35;

    // Soft world edge: a gentle turn back toward the strait.
    var dist = Math.hypot(plane.x, plane.z);
    if (dist > world.WORLD_RADIUS) {
      var home = (Math.atan2(-plane.x, plane.z) / DEG + 360) % 360;
      var diff = ((home - plane.headingDeg + 540) % 360) - 180;
      plane.headingDeg = (plane.headingDeg + clamp(diff, -1, 1) * dt * 14 + 360) % 360;
    }
    plane.y = Math.min(plane.y, 950);

    touchGround(plane, world);
  }

  function touchGround(plane, world) {
    var ground = Math.max(0, world.terrainHeight(plane.x, plane.z));
    // The flattened shelf around the strip counts as airfield ground, so
    // touching down a little short on the centreline is not a wreck.
    var overStrip = world.isOverRunway(plane.x, plane.z, 6) ||
      (Math.abs(plane.x - world.RUNWAY.x) < 42 &&
       Math.abs(plane.z - world.RUNWAY.z) < world.RUNWAY.length / 2 + 240);
    var floor = overStrip ? world.RUNWAY.elevation : ground;
    if (plane.y > floor + 2.2) return;

    var gentle = plane.verticalSpeed > -6.5 && plane.speed < 58 &&
      Math.abs(plane.rollDeg) < 22;
    if (overStrip && plane.gearDown && gentle) {
      plane.y = floor + 2.2;
      plane.onGround = true;
      plane.pitchDeg = Math.max(0, plane.pitchDeg * 0.4);
      plane.rollDeg *= 0.4;
      if (plane.verticalSpeed < -4.2) plane.damage += 18; // a thump, not a wreck
      plane.verticalSpeed = 0;
    } else if (ground <= 0.5 && !overStrip) {
      plane.crashed = true;               // ditched in the strait
      plane.damage = 100;
      plane.y = 1.5;
    } else if (gentle && plane.gearDown && ground > 0.5) {
      plane.y = floor + 2.2;              // rough-field landing: bent, alive
      plane.onGround = true;
      plane.damage += 14;
      plane.verticalSpeed = 0;
    } else {
      plane.crashed = true;
      plane.damage = 100;
      plane.y = floor + 1.2;
    }
  }

  function stepGroundRoll(plane, controls, dt, world) {
    var fwd = forwardVector(plane);
    var accel = plane.throttle * 11 - 0.006 * plane.speed * plane.speed -
      (controls.brake ? 10 : 0) - 1.4;
    plane.speed = clamp(plane.speed + accel * dt, 0, MAX_SPEED);
    plane.headingDeg = (plane.headingDeg +
      controls.rudder * clamp(plane.speed, 0, 14) * dt * 1.6 + 360) % 360;
    plane.x += fwd.x * plane.speed * dt;
    plane.z += fwd.z * plane.speed * dt;
    var ground = Math.max(0, world.terrainHeight(plane.x, plane.z));
    plane.y = (world.isOverRunway(plane.x, plane.z, 6)
      ? world.RUNWAY.elevation : ground) + 2.2;
    plane.rollDeg -= plane.rollDeg * Math.min(1, dt * 4);
    plane.pitchDeg -= plane.pitchDeg * Math.min(1, dt * 3);
    // Rotate and climb away again if the pilot asks with enough speed.
    if (controls.pitch > 0.45 && plane.speed > 34) {
      plane.onGround = false;
      plane.pitchDeg = 9;
      plane.y += 1.5;
    }
    if (plane.speed < 1.2 && plane.throttle < 0.05) plane.landed = true;
    else if (plane.speed > 4) plane.landed = false;
  }

  global.DuskFlight = {
    STALL_SPEED: STALL_SPEED,
    CRUISE: CRUISE,
    createPlane: createPlane,
    forwardVector: forwardVector,
    step: step
  };
})(window);
