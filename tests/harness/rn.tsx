import { createElement, type ReactNode } from "react";

function host(name: string) {
  return function Stub({ children, ...props }: { children?: ReactNode } & Record<string, unknown>) {
    return createElement(name, props, children);
  };
}
export const View = host("View");
export const Text = host("Text");
export const Pressable = host("Pressable");
export const ScrollView = host("ScrollView");
export const TextInput = host("TextInput");
export const StyleSheet = { create: <T,>(styles: T) => styles };
export const Platform = { OS: "web" };

/** Animated, enough for a looping value: views render as plain views and loops never tick. */
class AnimatedValue {
  constructor(public value: number) {}
  interpolate(config: unknown) {
    return config;
  }
}
export const Animated = {
  View: host("Animated.View"),
  Value: AnimatedValue,
  timing: () => ({}),
  loop: () => ({ start() {}, stop() {} }),
};
