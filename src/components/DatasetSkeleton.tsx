import { CircleHelp, Columns3, EllipsisVertical } from "lucide-react";

import { useI18n } from "#i18n/index.tsx";

export function DatasetSkeleton({ title, version }: { title: string; version: string | null }) {
  const { t } = useI18n();
  return (
    <section className="page page-skeleton" aria-busy="true" aria-label={t("skeleton.loading", { dataset: title })}>
      <header className="page-head">
        <div>
          <h1 className="page-title">{t("page.heading", { dataset: title })}</h1>
          <div className="page-facts">
            <span className="skeleton skeleton-text skeleton-facts-count" />
            <span className="skeleton skeleton-text skeleton-facts-props" />
            <span>{version ?? "—"}</span>
          </div>
        </div>
      </header>

      <div className="toolbar">
        <div className="search-column">
          <div className="search-control is-disabled">
            <div className="search-editor">
              <input
                className="search-input shell-placeholder"
                disabled
                placeholder={t("skeleton.loading", { dataset: title })}
              />
            </div>
            <span className="search-shortcut">/</span>
            <button type="button" className="icon-btn" disabled aria-label={t("help.label")}>
              <CircleHelp size={15} />
            </button>
          </div>
        </div>
        <div className="toolbar-actions">
          <button type="button" className="button columns-button" disabled>
            <Columns3 size={15} />
            <span>{t("columns.button")}</span>
            <span className="skeleton skeleton-text skeleton-badge" />
          </button>
          <button type="button" className="button menu-button" disabled aria-label={t("menu.more")}>
            <EllipsisVertical size={16} />
          </button>
        </div>
      </div>

      <div className="query-preview">
        <span className="skeleton skeleton-chip" />
        <span className="skeleton skeleton-chip is-wide" />
      </div>

      <div className="table-area skeleton-table-area">
        <div className="skeleton-table" aria-hidden="true">
          <div className="skeleton-row skeleton-row-head">
            {Array.from({ length: 6 }, (_, column) => (
              <div className="skeleton-cell" key={column}>
                <span className="skeleton skeleton-label" />
                <span className="skeleton skeleton-filter" />
              </div>
            ))}
          </div>
          {Array.from({ length: 9 }, (_, row) => (
            <div className="skeleton-row" key={row}>
              {Array.from({ length: 6 }, (_cell, column) => (
                <div className="skeleton-cell" key={column}>
                  <span className="skeleton skeleton-value" />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
