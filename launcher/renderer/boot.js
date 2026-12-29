(function () {
  const FILES = ["icons.js", "markdown.js", "features.js", "renderer-base.js", "renderer-sesion.js", "renderer-instancias.js",
    "renderer-moderacion.js", "renderer-cuenta.js", "renderer-soporte.js", "renderer-comunidad.js", "renderer-inicio.js"];

  document.querySelector("#splash img").src = window.Theme.logo;

  const painted = new Promise((done) => { requestAnimationFrame(() => requestAnimationFrame(done)); setTimeout(done, 300); });

  painted.then(() => window.L.boot())
    .catch((e) => console.error("[Arranque]", e))
    .then(() => {
      for (const file of FILES) {
        const s = document.createElement("script");
        s.src = file; s.async = false;
        document.body.appendChild(s);
      }
    });
})();
