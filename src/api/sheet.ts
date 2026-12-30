import { call, hello, unminded } from "../../sdk/bridge.ts";

/** Takes the person to a page of the diary, where they let it. */
export const openPage = (id: string): void =>
  unminded(
    hello.then(({ permissions }) =>
      permissions.includes("ui.open") ? call("ui.open", { kind: "doc", id }) : null,
    ),
  );
