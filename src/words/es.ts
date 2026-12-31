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
    "Este día cambió mientras tanto, aquí o en otro equipo. Debajo de lo que escribiste está como quedó: elige cuál se queda",
  leaveDay: "Dejar el día como está",
  putMine: "Poner lo mío en su lugar",
  dayGone:
    "Este día cambió mientras tanto, aquí o en otro equipo. Copia lo que escribiste, cancela y ábrelo de nuevo para verlo como quedó.",
  notMade: (day, text) =>
    `Tu corrección${day ? ` del ${day}` : ""} no se hizo. Tus palabras siguen aquí:\n${text}`,
  onToday: "Quedó en la página de hoy",
  unread: "No se pudo leer esta página",
  notDone: "No se pudo hacer",
  lost,
  draftLost: "No se pudo guardar el borrador. Envíalo antes de salir",
  dayDraftLost: "No se pudo guardar el borrador de lo que corriges. Guarda el día antes de salir",
  reasons: {
    "too-big": "Es demasiado largo para guardarlo. Quita algo",
    busy: "Algo más está escribiendo este documento. Inténtalo de nuevo en un momento",
    failed: lost,
    invalid: lost,
  },
  draftReasons: {
    "too-big": draftTooLong,
    full: draftTooLong,
  },
  dayReasons: {
    unfit:
      "Lo que escribiste deja algo abierto, como un bloque de código, y se llevaría lo que sigue. Ciérralo e inténtalo de nuevo",
    invalid: lost,
    failed: lost,
  },
};
