import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "@tanstack/react-router";
import { ApiError } from "../api/client";
import type { ItemLanguage, ListItem } from "../api/types";
import {
  useAddItem,
  useCatalog,
  useCurrentUser,
  useList,
  useRemoveItem,
} from "../api/hooks";
import { searchCatalog, type Suggestion } from "../search";
import { formatQuantity, splitQuantity } from "../units";

type Toast = { kind: "added" | "already" | "removed"; name: string } | null;

/** The shared list (docs/ui.md "List"): add box, items, remove by hand. */
export function ListView() {
  const { t } = useTranslation();
  const { data: user } = useCurrentUser();
  const { data, error, isPending } = useList();
  const add = useAddItem();
  const remove = useRemoveItem();
  const catalog = useCatalog();
  const [text, setText] = useState("");
  const [toast, setToast] = useState<Toast>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  if (!user) return null;
  const language = user.item_language as ItemLanguage;
  const groups = data?.groups ?? [];
  const count = groups.reduce((total, group) => total + group.items.length, 0);
  const onListIds = new Set(
    groups.flatMap((group) => group.items.map((item) => item.product_id)),
  );
  // "Яблоки 6шт" searches for «Яблоки»; the 6 pcs go on the list line.
  const typed = splitQuantity(text);
  const search = searchCatalog(
    typed.name,
    catalog.data?.products ?? [],
    onListIds,
    language,
  );

  async function addText(name: string) {
    if (!name) return;
    setActionError(null);
    try {
      const { data: item, status } = await add.mutateAsync({ text: name });
      setToast({ kind: status === 200 ? "already" : "added", name: item.name });
      setText("");
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : t("common.genericError"),
      );
    }
  }

  function onAdd(event: FormEvent) {
    event.preventDefault();
    void addText(text.trim());
  }

  async function addSuggestion(suggestion: Suggestion) {
    setActionError(null);
    try {
      const { data: item, status } = await add.mutateAsync({
        product_id: suggestion.product.id,
        ...(typed.quantity !== null
          ? { quantity: typed.quantity, unit: typed.unit ?? undefined }
          : {}),
      });
      setToast({ kind: status === 200 ? "already" : "added", name: item.name });
      setText("");
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : t("common.genericError"),
      );
    }
  }

  async function onRemove(item: ListItem) {
    setActionError(null);
    try {
      await remove.mutateAsync(item.id);
      setToast({ kind: "removed", name: item.name });
    } catch (err) {
      setActionError(
        err instanceof ApiError ? err.message : t("common.genericError"),
      );
    }
  }

  return (
    <main className="page pt-10 pb-6">
      <h1 className="screen-title">{t("list.title")}</h1>
      <p className="mt-1 text-muted">{t("list.count", { count })}</p>

      <form onSubmit={onAdd} className="relative mt-5 flex items-center gap-2">
        <label htmlFor="add-item" className="sr-only">
          {t("list.addLabel")}
        </label>
        <input
          id="add-item"
          className="input min-w-0 flex-1"
          placeholder={t("list.addPlaceholder")}
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoComplete="off"
        />
        <button
          type="submit"
          className="btn btn-primary btn-inline"
          disabled={add.isPending || !text.trim()}
        >
          {t("list.add")}
        </button>
        {text.trim() ? (
          <div
            className="suggestions"
            role="listbox"
            aria-label={t("list.suggestions")}
          >
            {search.layoutQuery ? (
              <p className="suggestion-hint">
                {t("list.layoutHint", { text: search.layoutQuery })}
              </p>
            ) : null}
            {search.suggestions.map((s) => (
              <button
                key={s.product.id}
                type="button"
                role="option"
                aria-selected={false}
                className="suggestion-row"
                onClick={() => addSuggestion(s)}
                disabled={add.isPending}
              >
                <span className="min-w-0 flex-1 text-left [overflow-wrap:anywhere]">
                  {s.label}
                </span>
                {s.onList ? (
                  <span className="tag tag-neutral">{t("list.onList")}</span>
                ) : s.product.purchases_90d > 0 ? (
                  <span className="tag tag-positive">
                    {t("list.bought", { count: s.product.purchases_90d })}
                  </span>
                ) : (
                  <span className="tag tag-positive">
                    {t("list.inCatalog")}
                  </span>
                )}
              </button>
            ))}
            <button
              type="button"
              className="suggestion-row suggestion-new"
              onClick={() => void addText(text.trim())}
              disabled={add.isPending}
            >
              {t("list.addAsNew", { name: text.trim() })}
            </button>
          </div>
        ) : null}
      </form>

      {toast ? (
        <p role="status" className="toast mt-3">
          {toast.kind === "added" && t("list.added", { name: toast.name })}
          {toast.kind === "already" &&
            t("list.alreadyOnList", { name: toast.name })}
          {toast.kind === "removed" && t("list.removed", { name: toast.name })}
        </p>
      ) : null}
      {actionError ? (
        <p role="alert" className="mt-3 text-warn-text">
          {actionError}
        </p>
      ) : null}

      {isPending ? null : error ? (
        <p role="alert" className="mt-6 text-warn-text">
          {t("common.genericError")}
        </p>
      ) : count === 0 ? (
        <p className="mt-8 text-muted">{t("list.empty")}</p>
      ) : (
        groups.map((group) => (
          <section
            key={group.section_id}
            className="mt-6"
            aria-label={group.name}
          >
            <h2 className="field-label flex justify-between">
              <span>{group.name}</span>
              <span className="font-normal normal-case tracking-normal">
                {group.items.length}
              </span>
            </h2>
            <ul className="card divide-y divide-line-soft">
              {group.items.map((item) => (
                <li
                  key={item.id}
                  className="flex min-h-14 items-center gap-3 px-4 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <span className="[overflow-wrap:anywhere]">
                      {item.name}
                    </span>
                    {item.name_is_fallback ? (
                      <span className="tag tag-warn ml-2">
                        {item.name_language.toUpperCase()}
                      </span>
                    ) : null}
                    {item.quantity !== null ? (
                      <div className="text-sm text-muted">
                        {formatQuantity(item.quantity, item.unit, language)}
                      </div>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    className="btn-icon"
                    aria-label={t("list.remove", { name: item.name })}
                    disabled={remove.isPending}
                    onClick={() => onRemove(item)}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}

      <Link to="/shop" className="btn btn-primary mt-8 w-full">
        {t("list.goShopping")}
      </Link>
    </main>
  );
}
