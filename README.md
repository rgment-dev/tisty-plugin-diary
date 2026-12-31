# Diary

Your diary in [Tisty](https://www.tisty.app/), day by day, with a place to write what
happened today.

- Write above your days, or stick a short note on the day.
- Click a day to correct it, or remove a note or an entry with its ×.
- Write from anywhere with the **Diary** mode of the quick capture.

It is one of Tisty's official plugins, and comes with it, turned on.

## Your diary

- Tisty keeps your days as Markdown. The plugin reads everything you wrote in your
  diary, to show your days and let you correct them.
- Tisty asks you before anything is removed.
- What you have not sent yet stays as a draft that Tisty holds on this computer. It is
  not synced, and it is never sent by itself.
- A day you left half corrected is a draft too. It is offered again when you go back to
  its month. If the day changed meanwhile, you see both and choose which one stays.
- A sound or a video plays in the day, or shows as a card that opens it, depending on
  your computer.
- If you turn the plugin off, your days stay where they are.
- It never connects to the internet and includes no libraries.

## Develop

Requires [Node.js](https://nodejs.org) 22.18 or later, and Edge or Chrome for the
tests.

```sh
npm ci
npm run build    # builds the plugin in package/
npm run check    # runs the tests and every check of the directory
npm run update   # brings the latest sdk/
```

Tisty reserves the id of this plugin, so **Install it from its folder** does not
accept it. To see it in the app,
[build Tisty with it](https://github.com/rgment-dev/Tisty/blob/main/CONTRIBUTING.md#the-official-plugins).

## The code

| Where | What it has |
| :-- | :-- |
| `manifest.json` | What the plugin adds and each permission, with its reason |
| `src/sheet.ts` | The page: the place to write, and the days under it |
| `src/index.ts`, `src/handlers/keep-capture.ts` | What arrives from the quick capture |
| `src/handlers/days.ts` | The days, and the one being corrected |
| `src/api/unsaved.ts` | The draft of what is written today |
| `src/api/corrections.ts` | The draft of each day being corrected |
| `src/ui/` | What is drawn. It never calls Tisty. |
| `src/api/` | The calls to Tisty |
| `src/core/` | The plugin's own rules, with no screen and no Tisty |
| `src/words/`, `locales/` | The texts, in each language |
| `sdk/` | Comes from Tisty. Do not edit it. |

Before changing anything, read [AGENTS.md](AGENTS.md). To make your own plugin,
start with [Create your first plugin](https://plugins.tisty.app/first-plugin).

## Publish a version

It goes through the same review as any other plugin.

1. [Propose it](https://plugins.tisty.app/propose) the first time, or publish a
   [new version](https://plugins.tisty.app/versions). Its folder is
   `community-plugins/rgment-dev/diary/`.
2. Approve its signature in
   [tisty-plugins](https://github.com/rgment-dev/tisty-plugins/actions).
3. [Fix the version](https://github.com/rgment-dev/Tisty/blob/main/CONTRIBUTING.md#the-official-plugins)
   that the next Tisty includes.

## License

[MIT with the AI Reciprocity Terms 1.0](LICENSE). `sdk/` is the template's, and
stays under MIT alone.

Some of its styles and pieces began in Tisty's own window, which is
AGPL-3.0-only; its author gives these copies under this license. The icons are
Lucide's, under the ISC License: [icons-notice.txt](icons-notice.txt).

The French words began in the translation of Tisty by
[sebasconvert-tech](https://github.com/sebasconvert-tech).

AI reciprocity (training, research, and study): see [ART.md](ART.md).
