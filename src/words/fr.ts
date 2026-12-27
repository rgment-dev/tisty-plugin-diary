import type { Words } from "./index.ts";

const lost = "Impossible de garder. Ce que tu as écrit est toujours ici";
const draftTooLong = "C'est trop long pour rester en brouillon. Envoie-le avant de partir";

export const fr: Words = {
  writing: "Que s'est-il passé aujourd'hui ?",
  note: (most) => `Une note courte, ${most} caractères au plus`,
  stick: "Coller une note",
  keep: "Garder",
  cancel: "Annuler",
  dayWords: "Les mots de ce jour",
  empty: "Ce que tu écris aujourd'hui apparaît ici",
  unstick: "Retirer cette note",
  strike: "Supprimer cette entrée",
  closed: (many) => (many === 1 ? "1 tâche fermée" : `${many} tâches fermées`),
  dayChanged:
    "Ce jour a changé entre-temps, ici ou sur un autre ordinateur. Copie ce que tu as écrit, puis annule et rouvre-le pour le voir tel qu'il est maintenant.",
  notEmptied:
    "Ce jour a plus d'une partie et une note : il ne peut pas être vidé d'un coup. Retire d'abord une note ou une entrée avec sa ×, ou laisse quelque chose d'écrit",
  unread: "Impossible de lire cette page",
  notDone: "Impossible de le faire",
  lost,
  draftLost: "Le brouillon n'a pas pu être gardé. Envoie-le avant de partir",
  reasons: {
    "too-big": "C'est trop long pour être gardé. Retires-en quelque chose",
    busy: "Autre chose est en train d'écrire ce document. Réessaie dans un instant",
    failed: lost,
    invalid: lost,
  },
  draftReasons: {
    "too-big": draftTooLong,
    full: draftTooLong,
    denied: "",
  },
  dayReasons: {
    unfit:
      "Ce que tu as écrit laisse quelque chose d'ouvert, comme un bloc de code, et prendrait la suite avec lui. Ferme-le et réessaie",
    invalid: lost,
    failed: lost,
  },
};
