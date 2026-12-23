// Скорость песочницы: рисует ли браузер без видеокарты и счётчик ?stats с sandbox.measure (docs/world/performance.md).

/** WebGL работает без видеокарты: SwiftShader, llvmpipe, Microsoft Basic Render Driver (WARP). */
export function isSoftwareRenderer(renderer) {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return /swiftshader|llvmpipe|basic render|software|warp/i.test(name);
}

/**
 * ?stats в адресе — счётчик для замеров скорости (docs/world/performance.md): кадров в секунду,
 * вызовов отрисовки и треугольников за кадр (вместе с картой теней). window.sandbox.measure(n)
 * рисует n кадров подряд и возвращает среднее время кадра в мс — так можно мерить даже во вкладке,
 * которой браузер не даёт анимацию.
 */
export function showStats(renderer, scene, camera, container, world) {
  const el = document.createElement('div');
  el.className = 'perf-hud';
  container.parentElement.appendChild(el);
  let frames = 0;
  let since = performance.now();
  const render = renderer.render.bind(renderer);
  renderer.render = (s, c) => {
    render(s, c);
    frames++;
    const now = performance.now();
    if (now - since < 500) return;
    const { calls, triangles } = renderer.info.render;
    el.textContent = `${Math.round((frames * 1000) / (now - since))} к/с · ${calls} вызовов · ${(triangles / 1000).toFixed(0)} тыс. треуг.`;
    frames = 0;
    since = now;
  };
  window.sandbox = {
    renderer,
    scene,
    camera,
    /** Долина (или null): в консоли можно посмотреть мир магии — sandbox.world.magic.active.size и т. п. */
    world,
    measure(n = 20) {
      const gl = renderer.getContext();
      const pixel = new Uint8Array(4);
      const t0 = performance.now();
      for (let i = 0; i < n; i++) {
        render(scene, camera);
        // Прочитать пиксель — единственный надёжный способ дождаться, пока видеокарта дорисует
        // (gl.finish на программном рендере возвращается раньше).
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      }
      return { ms: (performance.now() - t0) / n, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    },
  };
}
