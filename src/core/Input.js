// Keyboard + mouse input with pointer lock. If pointer lock is not available
// (some embedded browsers), holding the right mouse button and moving also looks around.
export class Input {
  constructor(el) {
    this.el = el;
    this.keys = new Set();
    this.pressed = new Set(); // keys pressed since last consume
    this.mouse = { left: false, right: false, dx: 0, dy: 0 };
    this.locked = false;
    this.enabled = false;
    this.wheel = 0;
    this.lastX = null; this.lastY = null;

    this.onKeyDown = (e) => {
      if (!this.enabled) return;
      if (['Space', 'Tab', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
    };
    this.onKeyUp = (e) => this.keys.delete(e.code);
    this.onMouseDown = (e) => {
      if (!this.enabled) return;
      if (e.button === 0) this.mouse.left = true;
      if (e.button === 2) this.mouse.right = true;
      if (!this.locked) this.requestLock();
    };
    this.onMouseUp = (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    };
    this.onMouseMove = (e) => {
      if (!this.enabled) return;
      if (this.locked) {
        this.mouse.dx += e.movementX || 0;
        this.mouse.dy += e.movementY || 0;
      } else if (this.lockFailed) {
        if (this.lastX !== null) {
          this.mouse.dx += (e.clientX - this.lastX) * 1.5;
          this.mouse.dy += (e.clientY - this.lastY) * 1.5;
        }
        this.lastX = e.clientX; this.lastY = e.clientY;
      }
    };
    this.onWheel = (e) => { if (this.enabled) this.wheel += Math.sign(e.deltaY); };
    this.onLockChange = () => {
      this.locked = document.pointerLockElement === this.el;
      if (!this.locked) { this.mouse.left = false; this.mouse.right = false; }
      this.onLock?.(this.locked);
    };
    this.onContext = (e) => e.preventDefault();
    this.onBlur = () => { this.keys.clear(); this.mouse.left = this.mouse.right = false; };

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    el.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    window.addEventListener('mousemove', this.onMouseMove);
    window.addEventListener('wheel', this.onWheel, { passive: true });
    document.addEventListener('pointerlockchange', this.onLockChange);
    el.addEventListener('contextmenu', this.onContext);
    window.addEventListener('blur', this.onBlur);
  }

  requestLock() {
    try {
      const p = this.el.requestPointerLock?.();
      if (p && p.catch) p.catch(() => { this.lockFailed = true; });
      else if (!this.el.requestPointerLock) this.lockFailed = true;
    } catch {
      this.lockFailed = true;
    }
  }

  releaseLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  down(code) { return this.keys.has(code); }

  consumePressed(code) {
    if (this.pressed.has(code)) { this.pressed.delete(code); return true; }
    return false;
  }

  consumeMouse() {
    const d = { dx: this.mouse.dx, dy: this.mouse.dy };
    this.mouse.dx = 0; this.mouse.dy = 0;
    return d;
  }

  consumeWheel() {
    const w = this.wheel; this.wheel = 0; return w;
  }

  clearPressed() { this.pressed.clear(); }
}
