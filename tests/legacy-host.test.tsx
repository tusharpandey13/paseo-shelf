import { act, create } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { notify, resetWorld, world } from "./harness/client";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// An app without getPaseoClient: only the selected host's API exists.
vi.mock("@getpaseo/plugin/client", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  getPaseoClient: undefined,
}));

const { useHostApis } = await import("../client/archive");

function apis(): (hostId: string) => unknown {
  let out: (hostId: string) => unknown = () => null;
  function Probe() {
    out = useHostApis();
    return null;
  }
  act(() => void create(<Probe />));
  return out;
}

describe("2: host API fallback", () => {
  it("never maps another host to the selected host's API", () => {
    resetWorld();
    world.hosts = [
      { serverId: "mac", label: "Mac", status: "online" },
      { serverId: "home", label: "Home", status: "online" },
    ];
    notify();
    expect(apis()("home")).toBeNull();
    expect(apis()("mac")).toBeNull();
  });

  it("serves the one host an installation can have", () => {
    resetWorld();
    world.hosts = [{ serverId: "mac", label: "Mac", status: "online" }];
    notify();
    expect(apis()("mac")).not.toBeNull();
    expect(apis()("home")).toBeNull();
  });
});
