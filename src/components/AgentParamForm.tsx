import type { FormValues, ToolFieldSpec } from "@/lib/agent-console";
import type { Category } from "@/lib/types";

function renderField(
  field: ToolFieldSpec,
  values: FormValues,
  categories: readonly Category[],
  onChange: (key: string, value: string | boolean) => void,
  onSubmit: () => void,
) {
  const raw = values[field.key];
  const strValue = typeof raw === "string" ? raw : "";

  if (field.kind === "boolean") {
    return (
      <label key={field.key} className={`agent-form-check ${field.half ? "is-half" : ""}`}>
        <input
          type="checkbox"
          checked={raw === true}
          onChange={(event) => onChange(field.key, event.target.checked)}
        />
        <span>{field.label}</span>
      </label>
    );
  }

  return (
    <label key={field.key} className={`field ${field.half ? "is-half" : ""}`}>
      <span className="field-label">
        {field.label}
        {field.required ? <span className="agent-req"> *</span> : null}
      </span>
      {field.kind === "select" ? (
        <select
          className="text-input"
          value={strValue}
          onChange={(event) => onChange(field.key, event.target.value)}
        >
          {(field.options ?? []).map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      ) : field.kind === "category" ? (
        <select
          className="text-input"
          value={strValue}
          onChange={(event) => onChange(field.key, event.target.value)}
        >
          <option value="">All categories</option>
          <option value="uncategorized">Uncategorized</option>
          {categories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </select>
      ) : (
        <input
          type={field.kind === "number" ? "number" : field.kind === "date" ? "date" : "text"}
          className="text-input"
          min={field.min}
          max={field.max}
          placeholder={field.placeholder}
          value={strValue}
          onChange={(event) => onChange(field.key, event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              (event.metaKey || event.ctrlKey || field.kind === "text")
            ) {
              event.preventDefault();
              onSubmit();
            }
          }}
        />
      )}
      {field.hint ? <span className="field-hint">{field.hint}</span> : null}
    </label>
  );
}

export default function AgentParamForm({
  fields,
  values,
  categories,
  mode,
  argsText,
  jsonError,
  onChangeField,
  onChangeArgsText,
  onSubmit,
}: {
  fields: readonly ToolFieldSpec[];
  values: FormValues;
  categories: readonly Category[];
  mode: "form" | "json";
  argsText: string;
  jsonError: string | null;
  onChangeField: (key: string, value: string | boolean) => void;
  onChangeArgsText: (next: string) => void;
  onSubmit: () => void;
}) {
  if (mode === "json") {
    return (
      <label className="field">
        <span className="field-label">Arguments (JSON)</span>
        <textarea
          className="agent-textarea"
          rows={6}
          spellCheck={false}
          aria-label="Tool arguments JSON"
          value={argsText}
          onChange={(event) => onChangeArgsText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              onSubmit();
            }
          }}
        />
        {jsonError ? (
          <span className="agent-inline-error" role="alert">
            {jsonError}
          </span>
        ) : (
          <span className="field-hint">Press ⌘Enter / Ctrl+Enter to run.</span>
        )}
      </label>
    );
  }

  if (fields.length === 0) {
    return (
      <div className="agent-empty-params">
        No parameters required — click <strong>Run tool</strong> to query your local archive.
      </div>
    );
  }

  return (
    <div className="agent-form-grid">
      {fields.map((field) => renderField(field, values, categories, onChangeField, onSubmit))}
    </div>
  );
}
