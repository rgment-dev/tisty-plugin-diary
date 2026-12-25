# Diary

Tisty's official plugin for the diary. It ships with the installer, turned
on; turn it off and your days stay where they are, as Markdown.

- Above the days it adds the place to write today and to stick a short note.
- In the quick capture it adds the Diary mode.

Tisty keeps the days, draws them, dates what you write and decides who reads
them: the plugin only hands over your words. It reaches the diary and nothing
else, and never the network. It brings no libraries.

What you write and do not send stays on this computer, in the plugin's own
place, until you send it or empty the box. There is one draft for the whole
diary; it is never synced, and it goes with the plugin when you remove it.

## What is where

Read `manifest.json` first: what the plugin is, what it adds to Tisty and each
permission it asks for, with its reason.

```text
manifest.json     what it is, what it adds and what it asks for
CHANGELOG.md      what changes in each version, for whoever uses it
locales/          what Tisty says of it without opening it, by language
src/
  index.ts        behind the window: gives the quick capture to its handler
  handlers/       behind the window: one file for each thing Tisty asks
  sheet.ts        above the days: joins what Tisty says with what is drawn
  sheet.css       how the place to write looks, over what sdk/look.css gives
  ui/             above the days: draws, and never calls Tisty
  api/            the calls to Tisty, by name
  core/           what an entry is, with no screen and no Tisty
  words/          what its pages say, by language
tests/            unit, integration and e2e
sdk/            what comes from Tisty: do not edit it
package/          what the build leaves, out of git
```

## How it acts

1. You write above the days. `src/ui/composer.ts` hands the entry to
   `src/sheet.ts`, which adds it to today through `src/api/diary.ts`.
2. If today is not the page on screen, Tisty takes you to it.
3. If Tisty says no, the box says why and your words stay in it. If Tisty is
   busy, the entry waits its turn there, even once you leave the page.

The quick capture goes by `src/index.ts` and `src/handlers/keep-capture.ts`, and
Tisty shows the reason when it was not kept.

The box is always in one of four states: empty, written, being kept, or not kept
and saying why. All it reads is its own draft, never your days.

`src/api/unsaved.ts` keeps the draft: after a pause in the typing, when you go
elsewhere, and when Tisty is about to let the page go. Sending an entry takes it
off the draft at once, and it comes back if Tisty says no. Another page of the
diary finds the draft when you turn to it; if both were written at once, the box
shows the two. While the draft cannot be read, what you write is kept apart, and
the box joins the two once it can.

## Work on it

You need [Node](https://nodejs.org) 22.18 or later, and Edge or Chrome. You do not need
Tisty's code.

```sh
npm ci
npm run build    # leaves the plugin in package/, which is not kept in git
npm run check    # everything a plugin has to pass, with its tests
```

Tisty does not install this one from its folder: its id is kept for the one Tisty signs.
To see it in the app, take a clone of [Tisty](https://github.com/rgment-dev/Tisty) and zip what
`package/` holds, with `manifest.json` at the root, as
`app/src-tauri/officials-published/diary-<version>.zip` there. Write that version and the sha256 of
the file for `diary` in `app/src-tauri/officials.json`, and build it. Commit neither of the two.

What comes from Tisty is `sdk/`, and nobody edits it here. `npm run update` brings the
last one Tisty published, with its types, its rules and the languages it speaks: run
`npm run check` after it, which says what this plugin still lacks.

The rules for whoever changes it, people and coding agents alike, are in
[AGENTS.md](AGENTS.md).

## Make a new version

A version is published once: to change anything, make another.

1. **Raise the number,** in a branch, with what changes. The first line writes it in
   `package.json` and its lock; write the same one in `version`, in `manifest.json`, and
   say what changes in `CHANGELOG.md`, under `## 1.2.3`: each new permission, each new
   site it talks to and all that it does in another way.

   ```sh
   npm version 1.2.3 --no-git-tag-version
   npm run check
   ```

2. **Bring it to `main`** with a pull request, and wait for *Check* to end well on `main`
   itself. It runs the tests, and nobody runs them again after it.
3. **Tag that same commit,** once every check it has is green:

   ```sh
   git switch main
   git pull
   git tag v1.2.3
   git push origin v1.2.3
   ```

4. **Propose it in Tisty,** with a pull request that changes two files of
   `community-plugins/rgment-dev/diary/`: `manifest.json`, byte for byte the one of
   that tag, and `source.json`, with the commit, the number of this repository and the
   number of its account. These say the three, in that order:

   ```sh
   git rev-parse "v1.2.3^{commit}"
   gh api repos/rgment-dev/tisty-plugin-diary --jq '.id, .owner.id'
   ```

   [Its guide](https://github.com/rgment-dev/Tisty/blob/main/community-plugins/README.md)
   says how to write that pull request, with images or a video of the plugin. Nothing is
   skipped for being Tisty's own: a first version waits for the label `plugin: run`, and
   every one passes the same checks.
5. **Approve the signature** in
   [tisty-plugins](https://github.com/rgment-dev/tisty-plugins/actions), once it has
   built and checked it. It makes the only `.zip` there is.
6. **Take it into the installer** of the next Tisty: `app/src-tauri/officials.json` names
   the version it carries, with the SHA-256 of that `.zip`.

## License

[MIT with the AI Reciprocity Terms 1.0](LICENSE). `sdk/` is the template's, and
stays under MIT alone.

Some of its styles and pieces began in Tisty's own window, which is
AGPL-3.0-only; its author gives these copies under this license. The icons are
Lucide's, under the ISC License: [icons-notice.txt](icons-notice.txt).

The French words began in the translation of Tisty by
[sebasconvert-tech](https://github.com/sebasconvert-tech).

AI reciprocity (training, research, and study): see [ART.md](ART.md).
