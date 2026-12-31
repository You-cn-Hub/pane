// Adapted from Opensky 5a99f75. Local parser only, without executable discovery or model tools. See LICENSE.
const {
  quickCommand,
  spoken,
  withoutCommandPrefix,
  withoutTrailingPunctuation,
} = require("./languages");
const { shortcut } = require("./shortcuts");
const windowsApps = ["chrome","edge","word","excel","vscode","whatsapp","teams"];
const folders = ["desktop", "downloads", "documents", "pictures", "videos"];
const programs = {
  calendar: ["Calendar", "outlookcal:"],
  mail: ["Mail", "mailto:"],
  calculator: ["Calculator", "calc.exe"],
  notes: ["Notes", "notepad.exe"],
  files: ["Finder", "explorer.exe"],
  browser: ["Safari", "https://www.google.com"],
  settings: ["System Settings", "ms-settings:"],
  music: ["Music", "spotify:"],
  camera: ["Photo Booth", "microsoft.windows.camera:"],
  spotify: ["Spotify", "spotify:"],
  chrome: ["Google Chrome"],
  slack: ["Slack", "slack:"],
  discord: ["Discord", "discord:"],
  textedit: ["TextEdit", "notepad.exe"],
  notepad: ["TextEdit", "notepad.exe"],
};
const appNames = [...Object.keys(programs), ...folders];
if (process.platform === "win32")
  for (const name of windowsApps)
    if (!appNames.includes(name)) appNames.push(name);
// Names models often use for the same programs.
const aliases = {
  safari: "browser",
  "web browser": "browser",
  "default browser": "browser",
  "google chrome": "chrome",
  "microsoft edge": "edge",
  "microsoft word": "word",
  "microsoft excel": "excel",
  "microsoft teams": "teams",
  "visual studio code": "vscode",
  "vs code": "vscode",
  finder: "files",
  "file explorer": "files",
  "system settings": "settings",
  "system preferences": "settings",
  "photo booth": "camera",
  "apple music": "music",
};
// "Chrome", "Google Chrome.app" and "Safari" mean listed programs.
function appName(text) {
  const name = text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\.app$/, "");
  return Object.hasOwn(aliases, name) ? aliases[name] : name;
}
// Keep the initial instructions and first-call correction in sync.
const openHint =
  "Use open only for listed app and folder names. It cannot search. For an unlisted app, use a clearly identified icon on the current screen or explain the limitation. Never substitute a different app. For a website, open browser, press primary+l, type its address and press enter.";
const shortcutHint =
  "Use press for one key or chord such as down, enter, primary+l or primary+c. Modifiers (primary for Cmd or Ctrl, ctrl, alt, shift, meta) cannot be pressed alone.";

// Every desktop driver accepts these chords.
const chordPattern =
  "(?:(?:primary|ctrl|alt|shift|meta)\\s*\\+\\s*){0,4}(?:[a-z0-9,./=[\\]-]|space|enter|tab|escape|backspace|delete|home|end|left|right|up|down|pageup|pagedown)";
const chordOnly = new RegExp("^" + chordPattern + "$", "i");
// Models and people spell the same keys many ways. Map every alias onto a
// canonical chord the drivers and chordPattern already accept.
const aliasKeys = {
  control: "ctrl",
  ctl: "ctrl",
  cmd: "primary",
  command: "primary",
  win: "meta",
  windows: "meta",
  super: "meta",
  os: "meta",
  gui: "meta",
  option: "alt",
  opt: "alt",
  return: "enter",
  cr: "enter",
  esc: "escape",
  del: "delete",
  bs: "backspace",
  spacebar: "space",
  "space bar": "space",
  arrowup: "up",
  arrow_up: "up",
  "arrow up": "up",
  arrowdown: "down",
  arrow_down: "down",
  "arrow down": "down",
  arrowleft: "left",
  arrow_left: "left",
  "arrow left": "left",
  arrowright: "right",
  arrow_right: "right",
  "arrow right": "right",
  pgup: "pageup",
  page_up: "pageup",
  "page up": "pageup",
  prior: "pageup",
  pgdn: "pagedown",
  page_down: "pagedown",
  "page down": "pagedown",
  next: "pagedown",
  equal: "=",
  equals: "=",
  minus: "-",
  dash: "-",
  hyphen: "-",
  comma: ",",
  period: ".",
  dot: ".",
  slash: "/",
  forwardslash: "/",
  bracketleft: "[",
  leftbracket: "[",
  bracketright: "]",
  rightbracket: "]",
};
// Empty components stay in the result so chordOnly and the drivers reject
// "+delete", "ctrl++a" and "ctrl+enter+" instead of dropping them. A literal
// plus stays unsupported: unshifted "=" types "=" on a US layout.
function normalizeShortcut(value) {
  return value
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s*\+\s*/g, "+")
    .split("+")
    .map((part) => (Object.hasOwn(aliasKeys, part) ? aliasKeys[part] : part))
    .join("+");
}

function cleanTranscript(input, language) {
  const line = input.trim();
  // A literal period can be the key in an otherwise complete shortcut.
  if (/[+\s]\.$/.test(line)) {
    const step = local(line, language);
    if (step?.action === "press" && step.text.endsWith(".")) return line;
  }
  const cleaned = line.replace(/[.!?。]+$/u, "").trimEnd();
  // Dropping the entire input in "run workflow note with ..." would
  // turn the argument marker into part of a different name, "note-with".
  if (
    /\swith$/i.test(cleaned) &&
    /^run\s+workflow\s+/i.test(withoutCommandPrefix(cleaned))
  )
    return line;
  return cleaned;
}
const chineseCommands = (language = "auto") =>
  ["auto", "zh", "zh-Hans", "zh-Hant"].includes(language);
const arrows = { 左: "left", 右: "right", 上: "up", 下: "down" };

function local(input, language, platform = process.platform) {
  const typed = /^type ([\s\S]+)$/i.exec(input.trimStart());
  if (typed && typed[1].trim()) return { action: "type", text: typed[1] };
  const label = /^label ([\s\S]+)$/i.exec(input.trim());
  if (label) return { action: "label", text: label[1], x: 500, y: 400 };
  if (chineseCommands(language)) {
    if (
      /^(?:打开|打開|开启|開啟) *(?:Google +)?Chrome[。！.!]?$/i.test(
        input.trim(),
      )
    )
      return { action: "open", text: "chrome" };
    const arrow = /^按下?向([左右上下])[键鍵][。！.!]?$/.exec(input.trim());
    if (arrow) return { action: "press", text: arrows[arrow[1]] };
  }
  const text = spoken(input);
  // "Open up Safari", "open the calculator app" and "open my pictures folder".
  const open =
    /^open (?:up )?(?:(?:my|the) )?([a-z ]+?)(?: (app|folder))?$/.exec(text);
  if (open) {
    const kind = open[2];
    // Whisper sometimes drops the final s in “my Downloads folder”.
    const name =
      kind === "folder" && open[1] === "download"
        ? "downloads"
        : appName(open[1]);
    if (
      (kind !== "app" && folders.includes(name)) ||
      (kind !== "folder" &&
        (Object.hasOwn(programs, name) ||
          (platform === "win32" && windowsApps.includes(name))))
    )
      return { action: "open", text: name };
  }
  const step = shortcut(text, platform);
  if (step) return step;
  // Keep punctuation keys (press primary+.) intact and accept key aliases.
  // Normalize and validate each candidate in order: the raw text, then
  // prefixes stripped with the literal period kept, then the spoken form.
  // An invalid candidate falls through, so negations and added actions that
  // merely contain "press ..." stay rejected.
  const key = /^press ([\s\S]+)$/i;
  const spaced = input.trim().replace(/\s+/g, " ");
  for (const candidate of [input.trim(), withoutCommandPrefix(spaced), text]) {
    const chord = key.exec(candidate);
    if (!chord) continue;
    // Speech often omits the plus signs. Only split leading modifiers,
    // leaving names like "page down" and the model's grammar intact.
    // A hyphen between words joins them, as in "Ctrl-C" or "Page-Down".
    let press = normalizeShortcut(
      chord[1].replace(/([a-z])-(?=[a-z0-9])/gi, "$1 "),
    );
    // Whisper can write just one plus in “Command Shift + P”. Preserve
    // every explicit separator, including the empty keys in “Ctrl ++ P”.
    if (press.includes(" "))
      press = press
        .split("+")
        .map((part) => {
          const words = part.split(" ");
          const modifiers = [];
          while (modifiers.length < 4 && words.length > 1) {
            const key = normalizeShortcut(words[0]);
            if (!/^(primary|ctrl|alt|shift|meta)$/.test(key)) break;
            modifiers.push(key);
            words.shift();
          }
          // “Left arrow” names the same key with a modifier as on its own.
          const name = words
            .join(" ")
            .replace(/^(left|right|up|down) arrow(?: key)?$/, "$1");
          return [...modifiers, normalizeShortcut(name)].join("+");
        })
        .join("+");
    if (chordOnly.test(press)) return { action: "press", text: press };
  }
  if (text === "click") return { action: "click" };
  const record = /^record (\d+)(?: seconds?)?$/.exec(text);
  if (record) return { action: "record", seconds: +record[1] };
  return quickCommand(input, language);
}

// Exact navigation commands can run locally after a short pause.
function navigation(step) {
  return (
    step?.action === "scroll" ||
    step?.action === "open" ||
    (step?.action === "press" &&
      /^(?:primary\+[0-9tfl=-]|ctrl\+(?:shift\+)?tab|pageup|pagedown|left|right|up|down)$/.test(
        step.text,
      ))
  );
}

// Resolve a short follow-up only after a successful local scroll. Never infer
// clicks, target coordinates, or a direction from a model's previous actions.
class LocalCommands {
  constructor(now = () => performance.now()) {
    this.now = now;
  }
  reset() {
    this.previous = null;
  }
  match(input, language) {
    const step = this.peek(input, language);
    this.reset();
    return step;
  }
  // The same answer, without using up the follow-up.
  peek(input, language = "auto", platform = process.platform) {
    const { previous } = this;
    if (
      previous &&
      this.now() - previous.at < 15000 &&
      (/^(?:a little more|a bit more|scroll a little more)$/.test(
        spoken(input),
      ) ||
        (chineseCommands(language) &&
          /^(?:再滚动一点|再滾動一點|再捲動一點)[。！？.!?]?$/.test(
            input.trim(),
          )))
    )
      return { action: "scroll", dy: previous.direction * 200 };
    // A person who says "Press Next" means a button. These names for Page Down
    // and Page Up are only for a model's shortcuts and saved workflow steps.
    if (/^press (?:next|prior)$/.test(spoken(input))) return;
    return local(input, language, platform);
  }
  completed(step) {
    if (step.action === "scroll" && step.dy)
      this.previous = { at: this.now(), direction: Math.sign(step.dy) };
  }
}
module.exports = { LocalCommands, folders };
