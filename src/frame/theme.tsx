"use client";

import { Icon } from "@/ui/icon";
import { showToast } from "@/ui/toast";
import { rememberOnDevice } from "@/lib/device-memory";

export function ThemeButton({ small }: { small?: boolean }) {
  const size = small ? 16 : 19;
  const change = () => {
    const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    rememberOnDevice("theme", theme);
    showToast(theme === "dark" ? "Dark view" : "Light view");
  };
  return (
    <button
      type="button"
      className={small ? "btn sm ghost icon" : undefined}
      title="Light or dark"
      aria-label="Switch light or dark"
      onClick={change}
    >
      <Icon name="moon" size={size} className="in-light" />
      <Icon name="sun" size={size} className="in-dark" />
    </button>
  );
}
