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
    "Ce jour a changé entre-temps, ici ou sur un autre ordinateur. Il est sous ce que tu as écrit, tel qu'il est maintenant : choisis lequel reste",
  leaveDay: "Laisser le jour tel quel",
  putMine: "Mettre le mien à sa place",
  dayGone:
    "Ce jour a changé entre-temps, ici ou sur un autre ordinateur. Copie ce que tu as écrit, puis annule et rouvre-le pour le voir tel qu'il est maintenant.",
  notMade: (day, text) =>
    `La correction que tu avais laissée le ${day} n'a pas été faite. Tes mots sont toujours là :\n${text}`,
  onToday: "C'est sur la page d'aujourd'hui",
  unread: "Impossible de lire cette page",
  notDone: "Impossible de le faire",
  lost,
  draftLost: "Le brouillon n'a pas pu être gardé. Envoie-le avant de partir",
  dayDraftLost: "Le brouillon de ta correction n'a pas pu être gardé. Garde le jour avant de partir",
  reasons: {
    "too-big": "C'est trop long pour être gardé. Retires-en quelque chose",
    busy: "Autre chose est en train d'écrire ce document. Réessaie dans un instant",
    failed: lost,
    invalid: lost,
  },
  draftReasons: {
    "too-big": draftTooLong,
    full: draftTooLong,
  },
  dayReasons: {
    unfit:
      "Ce que tu as écrit laisse quelque chose d'ouvert, comme un bloc de code, et prendrait la suite avec lui. Ferme-le et réessaie",
    invalid: lost,
    failed: lost,
  },
};
