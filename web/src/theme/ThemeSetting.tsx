"use client";

import { useState, useSyncExternalStore } from "react";
import { applyTheme, readTheme, type Theme } from "./theme";

const CHOICES: { value: Theme; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "Match device" },
];

const subscribe = () => () => {};

export function ThemeSetting() {
  const saved = useSyncExternalStore(subscribe, readTheme, () => "system");
  const [picked, setPicked] = useState<Theme | null>(null);
  const theme = picked ?? saved;

  return (
    <fieldset>
      <legend className="sr-only">Appearance</legend>
      <div className="flex flex-wrap gap-2">
        {CHOICES.map(({ value, label }) => (
          <label
            key={value}
            className="inline-flex min-h-control-sm cursor-pointer items-center rounded-full border-2 border-control px-4 text-sm font-semibold has-checked:border-transparent has-checked:bg-block has-checked:text-onblock has-focus-visible:outline-3 has-focus-visible:outline-offset-3 has-focus-visible:outline-focus"
          >
            <input
              type="radio"
              name="theme"
              value={value}
              checked={theme === value}
              onChange={() => {
                setPicked(value);
                applyTheme(value);
              }}
              className="sr-only"
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
