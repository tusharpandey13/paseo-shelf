import { createElement, type ReactNode } from "react";

const stub = (name: string) =>
  function Stub({ children, ...props }: { children?: ReactNode } & Record<string, unknown>) {
    return createElement(name, props, children);
  };
export const Icon = stub("Icon");
export const TextInput = stub("TextInput");
export const ScrollView = stub("ScrollView");

export function Modal({ open, title, children }: { open: boolean; title: string; children: ReactNode }) {
  return open ? createElement("Modal", { title }, children) : null;
}
Modal.Content = stub("ModalContent");

export function FlatList<T>({
  data,
  renderItem,
  ListEmptyComponent,
}: {
  data: readonly T[];
  renderItem: (info: { item: T; index: number }) => ReactNode;
  ListEmptyComponent?: ReactNode;
}) {
  return createElement(
    "FlatList",
    null,
    data.length === 0 ? ListEmptyComponent : data.map((item, index) => createElement("Cell", { key: index }, renderItem({ item, index }))),
  );
}

export const toasts: { message: string; variant?: string }[] = [];
export function useToast() {
  return {
    show: (message: string, options?: { variant?: string }) => void toasts.push({ message, variant: options?.variant }),
    error: (message: string) => void toasts.push({ message, variant: "error" }),
  };
}
export async function copyText(): Promise<void> {}
