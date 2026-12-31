import { call, hello } from "../../sdk/bridge.ts";

const mayKeep = hello.then(({ permissions }) => permissions.includes("store.own"));

/** What it keeps on this computer. Tisty asks the person for what is called without its permission, so without it nothing is called, and what was to be kept is refused here. */
export const store = {
  list: async (): Promise<readonly string[]> =>
    (await mayKeep) ? (await call("store.list", {})).items : [],
  get: async (key: string): Promise<unknown> =>
    (await mayKeep) ? (await call("store.get", { key })).value : null,
  async set(key: string, value: object): Promise<void> {
    if (!(await mayKeep)) throw new Error("the person lets it keep nothing here");
    await call("store.set", { key, value });
  },
  async delete(key: string): Promise<void> {
    if (await mayKeep) await call("store.delete", { key });
  },
};
