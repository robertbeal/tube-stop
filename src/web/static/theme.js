(() => {
    const darkMode = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => document.documentElement.setAttribute("data-bs-theme", darkMode.matches ? "dark" : "light");
    apply();
    darkMode.addEventListener("change", apply);
})();
