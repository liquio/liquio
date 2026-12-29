import { PluginContext, PluginLoader } from "@liquio/plugin-sdk";

import { XroadProvider } from "./index";

const sdkManifest = require("@liquio/plugin-sdk/package.json");

const manifest = require("../package.json");

describe("plugin loading", () => {
  it("loads into the registry of the installed SDK's PluginLoader", async () => {
    const logSave = jest.fn();
    const log: Partial<PluginContext["log"]> = { save: logSave };
    // The default dependencies require the built dist, which CI does not create before tests.
    const loader = new PluginLoader(log as PluginContext["log"], {
      requirePackageJson: () => manifest,
      // Untyped like the real require: the SDK types plugin options as unknown.
      requireModule: () => require("./index").default,
    });

    const registry = await loader.load({
      pluginsDir: "/plugins",
      plugins: [
        {
          name: "xroad",
          package: manifest.name,
          version: manifest.version,
          isEnabled: true,
        },
      ],
    });

    expect(registry.get("xroad")).toBeInstanceOf(XroadProvider);
    expect(logSave).toHaveBeenCalledWith("plugin-load-success", {
      name: "xroad",
      package: manifest.name,
    });
    expect(logSave).not.toHaveBeenCalledWith(
      "plugin-load-error",
      expect.anything(),
      "error",
    );
  });

  it("runs against plugin SDK 1.x", () => {
    expect(sdkManifest.version).toMatch(/^1\./);
  });
});
