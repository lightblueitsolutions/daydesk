"use client";

import { Icon } from "@/ui/icon";
import { showToast } from "@/ui/toast";
import { rememberOnDevice } from "@/lib/device-memory";

export function ThemeButton() {
  const change = () => {
    const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    rememberOnDevice("theme", theme);
    showToast(theme === "dark" ? "Dark view" : "Light view");
  };
  return (
    <button type="button" title="Light or dark" aria-label="Switch light or dark" onClick={change}>
      <Icon name="moon" size={19} className="in-light" />
      <Icon name="sun" size={19} className="in-dark" />
    </button>
  );
}
