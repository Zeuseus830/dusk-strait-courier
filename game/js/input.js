/*
 * input.js — keyboard and mouse controls. Keys are tracked as a set so
 * combinations (bank while climbing, throttle while turning) just work;
 * the mouse can steer gently when the pilot prefers it.
 */
(function (global) {
  "use strict";

  function createInput(canvas) {
    var keys = Object.create(null);
    var input = {
      mouseSteer: false,
      mouseX: 0, mouseY: 0,       // -1..1 from screen centre
      pressed: Object.create(null), // edge-triggered, cleared each frame
      controls: null
    };

    function onKey(down) {
      return function (event) {
        var code = event.code;
        if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"]
            .indexOf(code) >= 0) event.preventDefault();
        if (down && !keys[code]) input.pressed[code] = true;
        keys[code] = down;
      };
    }
    global.addEventListener("keydown", onKey(true));
    global.addEventListener("keyup", onKey(false));
    global.addEventListener("blur", function () { keys = Object.create(null); });

    canvas.addEventListener("pointermove", function (event) {
      var rect = canvas.getBoundingClientRect();
      input.mouseX = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      input.mouseY = ((event.clientY - rect.top) / rect.height) * 2 - 1;
    });
    canvas.addEventListener("pointerdown", function () {
      input.pressed.Pointer = true;
    });

    function held() {
      for (var i = 0; i < arguments.length; i++) {
        if (keys[arguments[i]]) return true;
      }
      return false;
    }

    // Fold the raw keys into one controls object for the flight model.
    input.read = function () {
      var pitch = (held("ArrowUp", "KeyW") ? 1 : 0) -
                  (held("ArrowDown", "KeyS") ? 1 : 0);
      var roll = (held("ArrowRight", "KeyD") ? 1 : 0) -
                 (held("ArrowLeft", "KeyA") ? 1 : 0);
      if (input.mouseSteer) {
        if (Math.abs(input.mouseX) > 0.08) roll = clamp(input.mouseX * 1.6);
        if (Math.abs(input.mouseY) > 0.08) pitch = clamp(-input.mouseY * 1.6);
      }
      var throttleDelta = (held("ShiftLeft", "ShiftRight", "KeyR") ? 0.55 : 0) -
                          (held("ControlLeft", "ControlRight", "KeyF") ? 0.55 : 0);
      input.controls = {
        pitch: pitch,
        roll: roll,
        rudder: (held("KeyE") ? 1 : 0) - (held("KeyQ") ? 1 : 0),
        throttleDelta: throttleDelta,
        brake: held("Space", "KeyB")
      };
      return input.controls;
    };

    input.consume = function (code) {
      var was = !!input.pressed[code];
      input.pressed[code] = false;
      return was;
    };
    input.endFrame = function () { input.pressed = Object.create(null); };

    return input;
  }

  function clamp(v) { return Math.min(1, Math.max(-1, v)); }

  global.DuskInput = { createInput: createInput };
})(window);
