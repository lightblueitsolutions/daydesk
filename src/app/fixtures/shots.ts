import type { Shot, ShotsDay } from "@/modules/screenshots/shots";
import { demoDay, demoPeople } from "./activity";

/** A made-up window with a few grey lines, as a picture file. */
export const small =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAUAAAAC4AgMAAADvSN35AAAADFBMVEX////o6OTJycOKioSvubD+AAAACXBIWXMAAAsTAAALEwEAmpwYAAAAcElEQVRo3u3WsQnAIAAEQOs0rmbjfqmdzg20NhBQFKv7Aa7750P+JoW9AIFAIBA4gLH9pAKBQOBJ0GIDgcA74FNW8wKBqgcEWmygxQYCgdtdBgJVDwj0sYE+NhAIBAKBQCAQCAQCgUAgEAgEAoHA6XTc6QrKXsjupQAAAABJRU5ErkJggg==";

const shot = (time: string, app: string, title: string, more: Partial<Shot> = {}): Shot => ({
  id: time,
  at: `${demoDay.day}T${time}:00+05:30`,
  device: "DEV-001",
  screen: 1,
  small,
  blurred: false,
  idle: false,
  app,
  title,
  ...more,
});

const base: ShotsDay = {
  choices: demoPeople.people.map(({ number, name }) => ({ key: number, name })),
  who: "40128338",
  name: "Divya Nair",
  time_zone: "Asia/Kolkata",
  expired: null,
  off: false,
  blur: false,
  setting: { level: "default", minutes: 5, use: "personal", location: "Head Office" },
  hour: 10,
  begins: 120,
  hours: Array.from({ length: 10 }, (_, n) => ({ hour: 9 + n, shots: 6 })),
  screens: [{ device: "DEV-001", screen: 1 }],
  shots: [
    shot("10:06", "Microsoft Outlook", "Visitor log"),
    shot("10:16", "Microsoft Excel", "Courier register.xlsx"),
    shot("10:26", "youtube.com", "YouTube"),
    shot("10:36", "web.whatsapp.com", "WhatsApp"),
    shot("10:46", "Google Chrome", "Courier tracking", { idle: true }),
    shot("10:56", "Microsoft Outlook", "Visitor log"),
  ],
  locked: [],
};

/** Divya Nair's day in the prototype. */
export const demoShots = base;

/** What the prototype doesn't show together: blur, a locked screen, two screens, the night, and pictures without a store. */
export const oddShots: ShotsDay = {
  ...base,
  blur: true,
  setting: { ...base.setting!, level: "location", minutes: 10, location: "Mumbai Branch" },
  hours: [...base.hours, { hour: 22, shots: 1 }],
  screens: [
    { device: "DEV-001", screen: 1 },
    { device: "DEV-001", screen: 2 },
  ],
  shots: [
    shot("10:06", "Microsoft Outlook", "Visitor log", { blurred: true }),
    shot("10:07", "Microsoft Excel", "Courier register.xlsx", { screen: 2, blurred: true, idle: true }),
    shot("10:56", "Microsoft Outlook", "Visitor log", { small: null }),
  ],
  locked: [{ from: `${demoDay.day}T10:20:00+05:30`, minutes: 30, device: "DEV-001" }],
};

export const shotsOff: ShotsDay = {
  ...base,
  off: true,
  setting: { ...base.setting!, level: "person" },
  hour: null,
  hours: [],
  screens: [],
  shots: [],
};
export const noShots: ShotsDay = { ...shotsOff, off: false, setting: base.setting };
