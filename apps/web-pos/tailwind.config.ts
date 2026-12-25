import type { Config } from "tailwindcss";
import forms from "@tailwindcss/forms";

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        navy: "#0C3359",
        ocean: "#1D6F8A",
        coral: "#D9531E",
        nautical: "#C89B3C",
        day: "#F4F7FA",
        night: "#081C30",
      },
    },
  },
  plugins: [forms],
} satisfies Config;
