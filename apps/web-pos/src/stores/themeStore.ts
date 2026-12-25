import { create } from "zustand";

type Theme = "light" | "dark";
type ThemeState = { theme: Theme; toggle: () => void };

function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  localStorage.setItem("lared.theme", theme);
}

const initialTheme: Theme = localStorage.getItem("lared.theme") === "dark" ? "dark" : "light";
applyTheme(initialTheme);

export const useThemeStore = create<ThemeState>((set) => ({
  theme: initialTheme,
  toggle: () => set((state) => {
    const theme = state.theme === "light" ? "dark" : "light";
    applyTheme(theme);
    return { theme };
  }),
}));
