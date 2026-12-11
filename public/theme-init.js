// Applies the saved theme before the first paint so the page never flashes the wrong one.
// A file of its own because the site's Content-Security-Policy allows no inline script.
try {
  const saved = localStorage.getItem("theme");
  if (saved === "dark" || saved === "light") document.documentElement.dataset.theme = saved;
} catch {
  // Storage is blocked: the page keeps its default theme.
}
