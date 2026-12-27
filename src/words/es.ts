import type { Words } from "./index.ts";

const lost = "No se pudo guardar. Lo que escribiste sigue aquí";
const draftTooLong = "Es demasiado largo para quedar como borrador. Envíalo antes de salir";

export const es: Words = {
  writing: "¿Qué pasó hoy?",
  note: (most) => `Una nota corta, de ${most} caracteres como mucho`,
  stick: "Pegar nota",
  keep: "Guardar",
  cancel: "Cancelar",
  dayWords: "Las palabras de este día",
  empty: "Lo que escribas hoy aparece aquí",
  unstick: "Quitar esta nota",
  strike: "Borrar esta entrada",
  closed: (many) => (many === 1 ? "1 tarea cerrada" : `${many} tareas cerradas`),
  dayChanged:
    "Este día cambió mientras tanto, aquí o en otro equipo. Copia lo que escribiste, cancela y ábrelo de nuevo para verlo como quedó.",
  notEmptied:
    "Este día tiene más de una parte y una nota, así que no se puede vaciar de una vez. Quita antes una nota o una entrada con su ×, o deja algo escrito",
  unread: "No se pudo leer esta página",
  notDone: "No se pudo hacer",
  lost,
  draftLost: "No se pudo guardar el borrador. Envíalo antes de salir",
  reasons: {
    "too-big": "Es demasiado largo para guardarlo. Quita algo",
    busy: "Algo más está escribiendo este documento. Inténtalo de nuevo en un momento",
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
      "Lo que escribiste deja algo abierto, como un bloque de código, y se llevaría lo que sigue. Ciérralo e inténtalo de nuevo",
    invalid: lost,
    failed: lost,
  },
};
