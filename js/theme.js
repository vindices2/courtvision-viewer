/* Charcoal or light. Loaded before the page is drawn, so it does not flash. */
(() => {
  const root = document.documentElement;
  let light = false;
  try { light = localStorage.getItem("cv-theme") === "light"; } catch (_) { /* charcoal */ }

  function show() {
    root.dataset.theme = light ? "light" : "dark";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", light ? "#ffffff" : "#141414");
    const button = document.getElementById("themeBtn");
    if (button) button.textContent = light ? "다크" : "라이트";
    document.dispatchEvent(new Event("theme"));            // app.js: jersey colours need another edge
  }
  show();
  document.addEventListener("DOMContentLoaded", () => {
    show();
    document.getElementById("themeBtn").addEventListener("click", () => {
      light = !light;
      try { localStorage.setItem("cv-theme", light ? "light" : "dark"); } catch (_) { /* this visit only */ }
      show();
    });
  });
})();
