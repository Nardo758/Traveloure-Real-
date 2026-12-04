/**
 * The traveler Checklist rail (PR C, ledger `2026-12-03-r3-occasion-layouts-pr-c`).
 *
 * Owner-only by the page's fetch gate; this component only renders/writes the rows it is given.
 * Unlike Budget-by-event it renders for an empty list — the owner needs a way to add the first
 * item (D8). The empty/add copy is DRAFT until Leon stamps it.
 */
import { useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { BOARD_BORDER, BOARD_INK, BOARD_LINE, BOARD_SLATE } from "@/components/r3/tokens";
import type { R3ChecklistRowModel } from "@/lib/r3-occasion-facts";
import { apiRequest } from "@/lib/queryClient";

export const R3_CHECKLIST_EMPTY = "Add what you still need to do.";
export const R3_CHECKLIST_ADD = "Add an item";
export const R3_CHECKLIST_PLACEHOLDER = "What do you need to do?";
export const R3_CHECKLIST_DUE_LABEL = "Due date";
export const R3_CHECKLIST_ERROR = "Couldn't save. Try again.";

export function ChecklistPanel({
  tripId,
  items,
  countdown,
}: {
  tripId: string;
  items: readonly R3ChecklistRowModel[];
  countdown: string | null;
}) {
  const queryClient = useQueryClient();
  const [newTitle, setNewTitle] = useState("");
  const [newDue, setNewDue] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cancelEditRef = useRef(false);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: [`/api/trips/${tripId}/checklist`] });

  async function send(method: string, path: string, body?: unknown): Promise<boolean> {
    setError(null);
    setBusy(true);
    try {
      await apiRequest(method, path, body);
      await invalidate();
      setError(null);
      return true;
    } catch {
      setError(R3_CHECKLIST_ERROR);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    const saved = await send("POST", `/api/trips/${tripId}/checklist`, {
      title,
      dueAt: newDue || null,
    });
    if (saved) {
      setNewTitle("");
      setNewDue("");
    }
  }

  function beginEdit(row: R3ChecklistRowModel) {
    cancelEditRef.current = false;
    setEditing(row.id);
    setEditTitle(row.title);
  }

  async function commitEdit(row: R3ChecklistRowModel) {
    if (cancelEditRef.current) {
      cancelEditRef.current = false;
      return;
    }
    const title = editTitle.trim();
    setEditing(null);
    if (!title || title === row.title) return;
    await send("PATCH", `/api/trips/${tripId}/checklist/${row.id}`, { title });
  }

  return (
    <section
      className="w-[280px] shrink-0 rounded-xl border p-3 max-lg:w-full"
      style={{ borderColor: BOARD_BORDER }}
      aria-labelledby="r3-checklist-heading"
      data-testid="r3-panel-checklist"
    >
      <h2
        id="r3-checklist-heading"
        tabIndex={-1}
        className="text-[13px] font-semibold outline-none"
        style={{ color: BOARD_INK }}
      >
        Checklist
      </h2>
      {countdown ? (
        <p className="mt-0.5 text-[11px]" style={{ color: BOARD_SLATE }} data-testid="r3-checklist-countdown">
          {countdown}
        </p>
      ) : null}

      {items.length === 0 ? (
        <p className="mt-2 text-[11.5px] leading-snug" style={{ color: BOARD_SLATE }} data-testid="r3-checklist-empty">
          {R3_CHECKLIST_EMPTY}
        </p>
      ) : (
        <div className="mt-2 space-y-2">
          {items.map((row) => (
            <div
              key={row.id}
              className="rounded-lg border px-2 py-1.5"
              style={{ borderColor: BOARD_LINE }}
              data-testid="r3-checklist-row"
              data-completed={row.done ? "true" : "false"}
            >
              <div className="flex items-start gap-1.5">
                <input
                  type="checkbox"
                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                  checked={row.done}
                  disabled={busy}
                  aria-label={`Mark ${row.title} ${row.done ? "not done" : "done"}`}
                  onChange={() =>
                    send("PATCH", `/api/trips/${tripId}/checklist/${row.id}`, { completed: !row.done })
                  }
                />
                {editing === row.id ? (
                  <input
                    autoFocus
                    className="min-w-0 flex-1 rounded border px-1 text-[12px] outline-none"
                    style={{ borderColor: BOARD_LINE, color: BOARD_INK }}
                    value={editTitle}
                    aria-label={`Edit ${row.title}`}
                    onChange={(e) => setEditTitle(e.target.value)}
                    onBlur={() => {
                      if (cancelEditRef.current) {
                        cancelEditRef.current = false;
                        setEditing(null);
                        return;
                      }
                      void commitEdit(row);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        e.currentTarget.blur();
                      }
                      if (e.key === "Escape") {
                        e.preventDefault();
                        cancelEditRef.current = true;
                        e.currentTarget.blur();
                      }
                    }}
                  />
                ) : (
                  <button
                    type="button"
                    className={`min-w-0 flex-1 text-left text-[12px] leading-snug ${row.done ? "line-through" : ""}`}
                    style={{ color: row.done ? BOARD_SLATE : BOARD_INK }}
                    aria-label={`Edit ${row.title}`}
                    onClick={() => beginEdit(row)}
                  >
                    {row.title}
                  </button>
                )}
                <button
                  type="button"
                  className="shrink-0 text-[13px] leading-none"
                  style={{ color: BOARD_SLATE }}
                  aria-label="Remove"
                  disabled={busy}
                  onClick={() => send("DELETE", `/api/trips/${tripId}/checklist/${row.id}`)}
                >
                  ×
                </button>
              </div>
              <div className="mt-1 flex items-center justify-between gap-2">
                {editing === row.id ? (
                  <input
                    type="date"
                    className="min-w-0 rounded border px-1 text-[10.5px]"
                    style={{ borderColor: BOARD_LINE, color: BOARD_SLATE }}
                    value={row.dueAt ?? ""}
                    aria-label={`Due date for ${row.title}`}
                    disabled={busy}
                    onChange={(e) =>
                      send("PATCH", `/api/trips/${tripId}/checklist/${row.id}`, {
                        dueAt: e.target.value || null,
                      })
                    }
                  />
                ) : null}
                <span className="ml-auto shrink-0 text-[10.5px] tabular-nums" style={{ color: BOARD_SLATE }}>
                  {row.doneText ?? row.dueText}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      <form className="mt-3 space-y-1.5" onSubmit={add}>
        <input
          className="w-full rounded border px-2 py-1 text-[12px] outline-none"
          style={{ borderColor: BOARD_LINE, color: BOARD_INK }}
          placeholder={R3_CHECKLIST_PLACEHOLDER}
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          disabled={busy}
          data-testid="r3-checklist-new-title"
        />
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            className="min-w-0 flex-1 rounded border px-1 text-[11px]"
            style={{ borderColor: BOARD_LINE, color: BOARD_SLATE }}
            aria-label={R3_CHECKLIST_DUE_LABEL}
            value={newDue}
            onChange={(e) => setNewDue(e.target.value)}
            disabled={busy}
          />
          <button
            type="submit"
            className="rounded border px-2 py-1 text-[11px] font-semibold"
            style={{ borderColor: BOARD_LINE, color: BOARD_INK }}
            disabled={busy || !newTitle.trim()}
            data-testid="r3-checklist-add"
          >
            {R3_CHECKLIST_ADD}
          </button>
        </div>
      </form>
      {error ? (
        <p className="mt-2 text-[11px]" style={{ color: BOARD_INK }} role="alert" data-testid="r3-checklist-error">
          {error}
        </p>
      ) : null}
    </section>
  );
}
