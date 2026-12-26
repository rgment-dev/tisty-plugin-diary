import { call, unminded } from "../../sdk/bridge.ts";

/** Takes the person to a page of the diary, where they let it. */
export const openPage = (id: string): void => unminded(call("ui.open", { kind: "doc", id }));
