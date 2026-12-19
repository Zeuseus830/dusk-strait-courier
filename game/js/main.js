/*
 * main.js — boot and game loop for Dusk Strait Courier. Owns the state
 * machine (title -> flying -> paused -> done), wires input, flight model,
 * missions, renderer, aircraft view, HUD and audio together, and offers
 * a photo mode (?scene=cover|cockpit|ring|home) that poses the plane for
 * screenshots of the real game.
 */
(function () {
  "use strict";

  var canvas = document.getElementById("game");
  if (!canvas || !canvas.getContext) {
    document.getElementById("fallback").hidden = false;
    return;
  }

  var world = window.DuskWorld;
  var scenery = world.buildScenery();
  var renderer = window.DuskRenderer.createRenderer(canvas, world, scenery);
  var input = window.DuskInput.createInput(canvas);
  var audio = window.DuskAudio.createAudio();

  var state = {
    mode: "title",            // title | flying | paused | done
    camera: "chase",          // chase | cockpit
    plane: window.DuskFlight.createPlane(),
    run: window.DuskMissions.createRun(world),
    world: world,
    time: 0,
    help: false,
    photo: false
  };

  function resetRun() {
    state.plane = window.DuskFlight.createPlane();
    state.run = window.DuskMissions.createRun(world);
    state.mode = "flying";
    state.help = false;
  }

  /* Photo mode: deterministic poses of the real simulation, for the
   * screenshots that ship with the game. Physics is held still; every
   * pixel is still drawn by the game's own renderer and HUD. */
  function poseScene(name) {
    var plane = state.plane, run = state.run;
    state.photo = true;
    state.mode = "flying";
    state.time = 12.3;
    plane.propAngle = 0.7;
    if (name === "cover") {
      state.camera = "chase";
      // Inside Harbour Canyon, walls either side, ring dead ahead.
      plane.x = world.canyonCentreX(-560); plane.y = 238; plane.z = -560;
      plane.headingDeg = 354; plane.pitchDeg = 1; plane.rollDeg = -9;
      plane.speed = 55; plane.throttle = 0.78; plane.fuel = 86;
      run.ringIndex = 0; run.elapsed = 38; run.score = 0;
    } else if (name === "cockpit") {
      state.camera = "cockpit";
      plane.x = 6; plane.y = 96; plane.z = 835;
      plane.headingDeg = 359; plane.pitchDeg = -4; plane.rollDeg = -3;
      plane.speed = 35; plane.throttle = 0.36; plane.fuel = 41;
      plane.gearDown = true;
      run.stage = "land"; run.ringIndex = 8; run.elapsed = 252; run.score = 5210;
    } else if (name === "ring") {
      state.camera = "chase";
      plane.x = -430; plane.y = 322; plane.z = 1152;
      plane.headingDeg = 93; plane.pitchDeg = 6; plane.rollDeg = 34;
      plane.speed = 58; plane.throttle = 0.84; plane.fuel = 63;
      run.ringIndex = 4; run.elapsed = 154; run.score = 2680;
    } else if (name === "home") {
      state.camera = "chase";
      plane.x = -560; plane.y = 138; plane.z = 700;
      plane.headingDeg = 48; plane.pitchDeg = 2; plane.rollDeg = 21;
      plane.speed = 44; plane.throttle = 0.52; plane.fuel = 38;
      run.stage = "land"; run.ringIndex = 8; run.elapsed = 268; run.score = 5210;
    } else {
      state.photo = false;
      state.mode = "title";
    }
  }

  var sceneParam = new URLSearchParams(window.location.search).get("scene");
  if (sceneParam) poseScene(sceneParam);

  var lastStamp = null;
  var prevRingIndex = 0, wasOnGround = false, wasCrashed = false;

  function frame(stamp) {
    requestAnimationFrame(frame);
    if (lastStamp === null) lastStamp = stamp;
    var dt = Math.min(0.05, (stamp - lastStamp) / 1000);
    lastStamp = stamp;
    if (!state.photo) state.time += dt;

    handleKeys();
    var controls = input.read();

    if (state.mode === "title") {
      // Attract mode: a slow circle over Harbour Isle behind the title.
      var t = state.time * 0.05;
      state.plane.x = Math.cos(t) * 950;
      state.plane.z = Math.sin(t) * 950 - 150;
      state.plane.y = 285 + Math.sin(state.time * 0.4) * 18;
      state.plane.headingDeg = ((Math.atan2(-Math.sin(t), -Math.cos(t)) *
        180 / Math.PI) + 360) % 360;
      state.plane.rollDeg = -18;
      state.plane.pitchDeg = 2;
      state.plane.propAngle += dt * 30;
    } else if (state.mode === "flying" && !state.photo) {
      var prev = { x: state.plane.x, y: state.plane.y, z: state.plane.z };
      window.DuskFlight.step(state.plane, controls, dt, world);
      window.DuskMissions.update(state.run, state.plane, prev, dt, world);
      reactToEvents();
      if (state.run.finished) state.mode = "done";
    }

    audio.update(state.plane, state.mode === "flying" && !state.photo);
    var drawStart = performance.now();
    draw(controls);
    adaptQuality(performance.now() - drawStart);
    input.endFrame();
  }

  // Adaptive supersampling: full 1.5x anti-aliasing while the machine
  // keeps up, stepping down if frames run long so play stays smooth
  // on weaker hardware. Photo mode always keeps full quality.
  var qualitySteps = [1.5, 1.25, 1.0], qualityIndex = 0;
  var frameMsEma = 0, framesSinceAdapt = 0;
  function adaptQuality(ms) {
    if (state.photo) return;
    frameMsEma = frameMsEma === 0 ? ms : frameMsEma * 0.92 + ms * 0.08;
    if (++framesSinceAdapt < 50) return;
    framesSinceAdapt = 0;
    if (frameMsEma > 26 && qualityIndex < qualitySteps.length - 1) {
      qualityIndex++;
      renderer.setSupersample(qualitySteps[qualityIndex]);
      frameMsEma = 0;
    }
  }

  function reactToEvents() {
    if (state.run.ringIndex !== prevRingIndex) {
      audio.chime();
      prevRingIndex = state.run.ringIndex;
    }
    if (state.plane.onGround && !wasOnGround) audio.thump(false);
    if (state.plane.crashed && !wasCrashed) audio.thump(true);
    wasOnGround = state.plane.onGround;
    wasCrashed = state.plane.crashed;
  }

  function handleKeys() {
    if (input.consume("Enter") || input.consume("NumpadEnter")) {
      audio.start();
      if (state.mode !== "flying") {
        resetRun();
        prevRingIndex = 0; wasOnGround = false; wasCrashed = false;
      }
    }
    if (input.consume("Pointer")) audio.start();
    if (input.consume("KeyC") && state.mode === "flying") {
      state.camera = state.camera === "chase" ? "cockpit" : "chase";
    }
    if (input.consume("KeyG") && state.mode === "flying" && !state.plane.onGround) {
      state.plane.gearDown = !state.plane.gearDown;
    }
    if (input.consume("KeyM")) input.mouseSteer = !input.mouseSteer;
    if (input.consume("KeyN")) audio.toggleMute();
    if (input.consume("KeyP")) {
      if (state.mode === "flying") state.mode = "paused";
      else if (state.mode === "paused") state.mode = "flying";
    }
    if (input.consume("KeyH")) {
      state.help = !state.help;
      if (state.help && state.mode === "flying") state.mode = "paused";
      else if (!state.help && state.mode === "paused") state.mode = "flying";
    }
  }

  function draw(controls) {
    renderer.drawWorld(state.plane, state.run, state.camera, state.time);
    if (state.camera === "chase") {
      window.DuskAircraft.drawChasePlane(renderer, state.plane, state.time);
    }
    if (state.mode !== "title") {
      window.DuskHud.drawHud(renderer, state);
    }
    if (state.camera === "cockpit" && state.mode !== "title") {
      window.DuskAircraft.drawCockpit(renderer, state.plane, controls, state.time);
    }
    if (state.mode === "title" || state.help) {
      window.DuskHud.titleCard(renderer, state);
    } else if (state.mode === "paused") {
      window.DuskHud.pauseCard(renderer);
    } else if (state.mode === "done") {
      window.DuskHud.endCard(renderer, state);
    }
    renderer.present();
  }

  requestAnimationFrame(frame);
})();
