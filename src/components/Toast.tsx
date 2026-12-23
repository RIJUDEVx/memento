import { useAppSelector, useController } from "@/components/AppContext";
import Icon from "@/components/Icon";

export default function Toast() {
  const controller = useController();
  const toast = useAppSelector((state) => state.toast);
  if (!toast) return null;
  return (
    <div className={`toast toast-${toast.kind}`} role="status" aria-live="polite">
      <Icon name={toast.kind === "error" ? "alert" : "tick"} size={16} />
      <span>{toast.message}</span>
      <button
        type="button"
        className="toast-close"
        aria-label="Dismiss notification"
        onClick={() => controller.dismissToast()}
      >
        <Icon name="cancel" size={14} />
      </button>
    </div>
  );
}
