"use client";

import { Icon } from "@/ui/icon";
import { showToast } from "@/ui/toast";
import { rememberOnDevice } from "@/lib/device-memory";

/** Also remembers it. */
export function changeTheme() {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = theme;
  rememberOnDevice("theme", theme);
  showToast(theme === "dark" ? "Dark view" : "Light view");
}

/** For a page without a menu. */
export const ThemeButton = () => (
  <button
    type="button"
    className="btn sm ghost icon"
    title="Light or dark"
    aria-label="Switch light or dark"
    onClick={changeTheme}
  >
    <Icon name="moon" size={16} className="in-light" />
    <Icon name="sun" size={16} className="in-dark" />
  </button>
);
