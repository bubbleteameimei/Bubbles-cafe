import * as React from "react";

// Toast variants types
export type ToastVariant = "default" | "destructive" | "success";

// Import action element type
import type { ToastActionElement } from "@/components/ui/toast";

// Toast interface
export interface Toast {
  id: string;
  title?: React.ReactNode;
  description?: React.ReactNode;
  variant?: ToastVariant;
  duration?: number; // Duration in milliseconds
  action?: ToastActionElement;
}

// Toast input without id
export type ToastInput = Omit<Toast, "id"> & {
  variant?: ToastVariant;
  action?: ToastActionElement;
};

// Toast actions types
type ToastActionType = 
  | { type: "ADD_TOAST"; toast: ToastInput }
  | { type: "DISMISS_TOAST"; id: string }
  | { type: "DISMISS_ALL" };

// Toast context state
interface ToastState {
  toasts: Toast[];
}

// Maximum number of toasts
const TOAST_LIMIT = 3;

// Generate unique ID for toast
let count = 0;
function generateId() {
  return (count++).toString();
}

// Toast reducer
const toastReducer = (state: ToastState, action: ToastActionType): ToastState => {
  switch (action.type) {
    case "ADD_TOAST":
      // Only allow up to TOAST_LIMIT toasts
      return {
        ...state,
        toasts: [
          { id: generateId(), ...action.toast },
          ...state.toasts,
        ].slice(0, TOAST_LIMIT),
      };

    case "DISMISS_TOAST":
      return {
        ...state,
        toasts: state.toasts.filter((toast) => toast.id !== action.id),
      };
    
    case "DISMISS_ALL":
      return {
        ...state,
        toasts: [],
      };

    default:
      return state;
  }
};

// One shared list for the whole app. (Each component used to keep its own list, so
// messages sent from pages never reached the <Toaster /> that draws them: "saved",
// "deleted" and error messages were silently dropped.)
let memoryState: ToastState = { toasts: [] };
const listeners = new Set<(state: ToastState) => void>();

function dispatch(action: ToastActionType) {
  memoryState = toastReducer(memoryState, action);
  listeners.forEach((listener) => listener(memoryState));
}

/** Show a message. Can be called from anywhere, not only components. */
export function toast(props: ToastInput) {
  dispatch({ type: "ADD_TOAST", toast: props });
}

function dismiss(id: string) {
  dispatch({ type: "DISMISS_TOAST", id });
}

function dismissAll() {
  dispatch({ type: "DISMISS_ALL" });
}

export function useToast() {
  const [state, setState] = React.useState<ToastState>(memoryState);

  React.useEffect(() => {
    listeners.add(setState);
    setState(memoryState);
    return () => {
      listeners.delete(setState);
    };
  }, []);

  return {
    toasts: state.toasts,
    toast,
    dismiss,
    dismissAll,
  };
}
